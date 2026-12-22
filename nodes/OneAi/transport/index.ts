import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError, sleep } from 'n8n-workflow';
import { isIdempotent, retryDelayMs } from './retry';

export interface OneAiApiRequestOptions {
	method: IHttpRequestMethods;
	endpoint: string;
	body?: IDataObject;
	qs?: IDataObject;
	/**
	 * Whether sending this request twice has the same effect as sending it once. Defaults to
	 * true for GET and HEAD and false for everything else; see `retry.ts` for what it decides.
	 */
	idempotent?: boolean;
}

/**
 * Request-ish shapes an HTTP client attaches to a rejected request. Only the
 * parts that can carry the credential are named; everything else is left alone,
 * because `NodeApiError` reads other fields to derive its message and status.
 */
interface ErrorWithRequestConfig {
	config?: { headers?: IDataObject; data?: unknown };
	request?: unknown;
	response?: { config?: { headers?: IDataObject; data?: unknown }; request?: unknown };
	cause?: unknown;
}

/**
 * Remove the credential from a failed request before the error is handed to
 * `NodeApiError`.
 *
 * 🔴 Why this exists. `NodeApiError` keeps the original error as `cause`, and
 * whether that survives serialization into n8n's saved execution record depends
 * on the host's `n8n-workflow`: the base class declares a `cause` class field
 * from 1.99.0 onward (n8n 1.102.0), which shadows it out of `toJSON()`. Before
 * that it is an own enumerable property, so `Authorization: Bearer oai_…` is
 * written into `execution_data` and is readable by anyone who can open a failed
 * execution or read n8n's database.
 *
 * We declare `"n8n-workflow": "*"` as a peer dependency and no `engines`, so we
 * cannot assume the newer host. Scrubbing here makes the outcome independent of
 * the host version instead of dependent on it, which is the property worth
 * having: a mitigation that only works on hosts that did not need it is not a
 * mitigation.
 *
 * The error object is about to be discarded, so it is scrubbed in place — that
 * keeps its prototype and every other field intact for `NodeApiError`'s own
 * parsing. Header names are matched case-insensitively because clients
 * normalize them inconsistently.
 *
 * n8n-core wraps the client's error in its own `NodeApiError` before this node
 * sees it, so the whole `cause` chain is scrubbed. The raw request objects and
 * the request body go too: the former repeat the header, the latter would be
 * persisted with every failed execution on older hosts.
 */
function withoutCredential(error: unknown): JsonObject {
	const SENSITIVE = new Set(['authorization', 'cookie', 'x-api-key', 'proxy-authorization']);
	const seen = new Set<unknown>();

	let current = error;
	while (typeof current === 'object' && current !== null && !seen.has(current)) {
		seen.add(current);
		const candidate = current as ErrorWithRequestConfig;

		for (const config of [candidate.config, candidate.response?.config]) {
			if (!config) continue;
			delete config.data;
			for (const name of Object.keys(config.headers ?? {})) {
				if (SENSITIVE.has(name.toLowerCase())) {
					delete config.headers?.[name];
				}
			}
		}
		delete candidate.request;
		delete candidate.response?.request;

		current = candidate.cause;
	}

	return error as JsonObject;
}

/**
 * The URL of an endpoint, refused when a path segment is `.` or `..`. `encodeURIComponent` leaves
 * dots alone, so a value such as a table name of `..` would otherwise be folded away by URL
 * resolution and the request would reach the parent endpoint: `DELETE …/tables/..` is
 * `DELETE …/spaces/{id}`, which deletes the whole space.
 */
function requestUrl(this: IExecuteFunctions, baseUrl: string, endpoint: string): string {
	const path = endpoint.split(/[?#]/, 1)[0];
	const dotted = path
		.split('/')
		.some((segment) => ['.', '..'].includes(segment.replace(/%2e/gi, '.')));
	if (dotted) {
		throw new NodeOperationError(
			this.getNode(),
			`Not sent: the path ${path} has a segment of "." or "..", which would reach a different endpoint. Check the IDs and names that are part of it.`,
		);
	}
	return `${baseUrl}${endpoint}`;
}

/**
 * The reason oneAI gave for an error status, from a body that was requested as raw bytes.
 * oneAI answers errors as JSON `{ status, errorMessage, code }`; anything else is shown as short
 * text.
 */
function reasonFromBody(body: unknown): string | undefined {
	if (!(body instanceof ArrayBuffer) && !Buffer.isBuffer(body)) return undefined;
	const text = Buffer.from(body as ArrayBuffer).toString('utf8').trim();
	if (!text) return undefined;
	try {
		const parsed = JSON.parse(text) as { errorMessage?: unknown; message?: unknown; error?: unknown };
		const message = parsed.errorMessage ?? parsed.message ?? parsed.error;
		if (typeof message === 'string') return message.slice(0, 300);
	} catch {
		// not JSON: fall through to the plain text
	}
	return text.slice(0, 300);
}

/**
 * The reason oneAI gave for a refused request, wherever the HTTP client left it: the synthetic
 * error of a raw download carries it as `reason`, a JSON request as the body of the response
 * somewhere along the `cause` chain. oneAI answers `{ errorMessage, code }`.
 */
function serverReason(error: unknown): string | undefined {
	const seen = new Set<unknown>();
	let current = error;
	while (typeof current === 'object' && current !== null && !seen.has(current)) {
		seen.add(current);
		const link = current as {
			reason?: unknown;
			response?: { data?: unknown; body?: unknown };
			context?: { data?: unknown };
			cause?: unknown;
		};
		if (typeof link.reason === 'string' && link.reason) return link.reason;
		for (const body of [link.response?.data, link.response?.body, link.context?.data]) {
			let parsed = body;
			if (typeof parsed === 'string') {
				try {
					parsed = JSON.parse(parsed);
				} catch {
					continue;
				}
			}
			if (typeof parsed === 'object' && parsed !== null) {
				const { errorMessage, message } = parsed as { errorMessage?: unknown; message?: unknown };
				const text = [errorMessage, message].find((v) => typeof v === 'string' && v);
				if (typeof text === 'string') return text.slice(0, 500);
			}
		}
		current = link.cause;
	}
	return undefined;
}

/**
 * Send one request to oneAI, retrying the failures `retry.ts` calls transient, and surface
 * anything else as a `NodeApiError` with the credential scrubbed.
 *
 * Each attempt gets its own copy of the options because the credential helper adds the
 * `Authorization` header to the object it is given. The wait between attempts uses
 * `n8n-workflow`'s `sleep` (community nodes may not touch `setTimeout`), and a cancelled
 * execution stops retrying rather than waiting out the backoff.
 */
async function send(
	this: IExecuteFunctions,
	requestOptions: IHttpRequestOptions,
	idempotent: boolean | undefined,
): Promise<unknown> {
	const retryable = isIdempotent(requestOptions.method ?? 'GET', idempotent);
	for (let retry = 1; ; retry++) {
		try {
			const response = await this.helpers.httpRequestWithAuthentication.call(this, 'oneAiApi', {
				...requestOptions,
				headers: { ...requestOptions.headers },
			});
			// A caller that asked to see error statuses itself still gets the retry policy and
			// the same error as everyone else.
			const status = (response as { statusCode?: number } | undefined)?.statusCode;
			if (requestOptions.ignoreHttpStatusErrors && status !== undefined && status >= 400) {
				const reason = reasonFromBody((response as { body?: unknown }).body);
				throw Object.assign(
					new Error(`Request failed with status code ${status}${reason ? `: ${reason}` : ''}`),
					{
						httpCode: String(status),
						reason,
						response: { status, headers: (response as { headers?: IDataObject }).headers },
					},
				);
			}
			return response;
		} catch (error) {
			const delay = retryDelayMs({ error, retry, idempotent: retryable });
			if (delay === undefined || this.getExecutionCancelSignal?.()?.aborted === true) {
				// n8n words a 4xx itself ("Your request is invalid…"); oneAI's own reason is what a
				// person can act on, and with On Error → Continue only the message is emitted.
				const reason = serverReason(error);
				const failure = new NodeApiError(
					this.getNode(),
					withoutCredential(error),
					reason ? { message: reason } : {},
				);
				// A client error n8n-core has already wrapped is passed through by the constructor
				// with its own wording, so the options above are not enough.
				if (reason) failure.message = reason;
				throw failure;
			}
			this.logger.warn(
				`oneAI request ${requestOptions.method ?? 'GET'} ${requestOptions.url} failed transiently; retry ${retry} in ${delay} ms`,
			);
			await sleep(delay);
		}
	}
}

export async function oneAiApiRequest(
	this: IExecuteFunctions,
	options: OneAiApiRequestOptions,
): Promise<JsonObject> {
	const credentials = await this.getCredentials('oneAiApi');

	const baseUrl = (credentials.url as string).replace(/\/$/, '');

	const requestOptions: IHttpRequestOptions = {
		method: options.method,
		url: requestUrl.call(this, baseUrl, options.endpoint),
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
		},
	};

	if (options.body && Object.keys(options.body).length > 0) {
		requestOptions.body = options.body;
	}

	if (options.qs && Object.keys(options.qs).length > 0) {
		requestOptions.qs = options.qs;
	}

	return (await send.call(this, requestOptions, options.idempotent)) as JsonObject;
}

/**
 * Perform a request whose response body is binary (e.g. synthesized speech
 * audio) rather than JSON. Returns the raw bytes as a Buffer. The request body,
 * when present, is still sent as JSON.
 */
export async function oneAiApiRequestRaw(
	this: IExecuteFunctions,
	options: OneAiApiRequestOptions,
): Promise<Buffer> {
	const credentials = await this.getCredentials('oneAiApi');

	const baseUrl = (credentials.url as string).replace(/\/$/, '');

	const requestOptions: IHttpRequestOptions = {
		method: options.method,
		url: requestUrl.call(this, baseUrl, options.endpoint),
		headers: {
			'Content-Type': 'application/json',
		},
		// Force a binary response body. Pre-serialize the request body so the
		// `json` flag (which would coerce the response back to JSON) is not needed.
		encoding: 'arraybuffer',
	};

	if (options.body && Object.keys(options.body).length > 0) {
		requestOptions.body = JSON.stringify(options.body);
	}

	if (options.qs && Object.keys(options.qs).length > 0) {
		requestOptions.qs = options.qs;
	}

	if (options.method !== 'GET') {
		const response = await send.call(this, requestOptions, options.idempotent);
		return Buffer.from(response as ArrayBuffer);
	}

	// oneAI answers file downloads with a redirect to a presigned storage URL. The redirect is
	// followed here, without the API key: it must not reach the storage host, which refuses a
	// presigned URL that also carries one. Older n8n versions would forward it.
	const response = (await send.call(
		this,
		{
			...requestOptions,
			disableFollowRedirect: true,
			ignoreHttpStatusErrors: true,
			returnFullResponse: true,
		},
		options.idempotent,
	)) as { statusCode: number; headers: IDataObject; body: ArrayBuffer };

	const location = response.headers.location as string | undefined;
	if (response.statusCode < 300 || !location) {
		return Buffer.from(response.body);
	}

	return await fetchFromStorage.call(this, new URL(location, requestOptions.url).toString());
}

/**
 * Fetch a presigned storage URL. Deliberately without the credential: the URL carries its own
 * signature, and the storage host must never see the API key.
 */
async function fetchFromStorage(this: IExecuteFunctions, url: string): Promise<Buffer> {
	for (let retry = 1; ; retry++) {
		try {
			const file = await this.helpers.httpRequest({ method: 'GET', url, encoding: 'arraybuffer' });
			return Buffer.from(file as ArrayBuffer);
		} catch (error) {
			// A GET of a presigned URL is safe to repeat, under the same policy as the API hop.
			const delay = retryDelayMs({ error, retry, idempotent: true });
			if (delay === undefined || this.getExecutionCancelSignal?.()?.aborted === true) {
				throw new NodeApiError(this.getNode(), withoutCredential(error), {
					message: 'Downloading the file from oneAI storage failed',
				});
			}
			this.logger.warn(`oneAI storage download failed transiently; retry ${retry} in ${delay} ms`);
			await sleep(delay);
		}
	}
}

export interface OneAiApiBinaryRequestOptions {
	method: IHttpRequestMethods;
	endpoint: string;
	body: Buffer;
	qs?: IDataObject;
	/**
	 * The media type of the raw body. Defaults to `application/octet-stream`, which is what the
	 * file-upload endpoints take. `POST /api/spaces/{spaceId}/tables/{tableName}/import-csv`
	 * declares `text/csv` and nothing else, so it has to be able to say so.
	 */
	contentType?: string;
	/** As on `OneAiApiRequestOptions`. */
	idempotent?: boolean;
}

export async function oneAiApiRequestBinary(
	this: IExecuteFunctions,
	options: OneAiApiBinaryRequestOptions,
): Promise<JsonObject> {
	const credentials = await this.getCredentials('oneAiApi');

	const baseUrl = (credentials.url as string).replace(/\/$/, '');

	const requestOptions: IHttpRequestOptions = {
		method: options.method,
		url: requestUrl.call(this, baseUrl, options.endpoint),
		headers: {
			'Content-Type': options.contentType ?? 'application/octet-stream',
		},
		body: options.body,
	};

	if (options.qs && Object.keys(options.qs).length > 0) {
		requestOptions.qs = options.qs;
	}

	return (await send.call(this, requestOptions, options.idempotent)) as JsonObject;
}

export async function oneAiApiRequestAllItems(
	this: IExecuteFunctions,
	options: Omit<OneAiApiRequestOptions, 'qs'> & {
		qs?: IDataObject;
		itemsKey: string;
		paginationKey?: string;
	},
): Promise<JsonObject[]> {
	const returnData: JsonObject[] = [];
	let page = 0;
	const pageSize = 100;

	let hasMore = true;
	while (hasMore) {
		const responseData = await oneAiApiRequest.call(this, {
			...options,
			qs: {
				...options.qs,
				page,
				pageSize,
			},
		});

		const items = responseData[options.itemsKey] as JsonObject[];
		if (items && Array.isArray(items)) {
			returnData.push(...items);
		}

		page++;

		const pagination = options.paginationKey
			? (responseData[options.paginationKey] as JsonObject)
			: responseData;

		const hasNextPage = pagination?.hasNextPage as boolean;
		const totalCount = pagination?.totalCount as number;

		if (hasNextPage === false || (totalCount !== undefined && returnData.length >= totalCount)) {
			hasMore = false;
		}
	}

	return returnData;
}
