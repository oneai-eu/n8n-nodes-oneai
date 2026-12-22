import type { IDataObject, INodeProperties } from 'n8n-workflow';

/**
 * Pure logic of the `app` resource (Canvas apps). Nothing here talks to the network, so
 * `test/app.test.mjs` can exercise every rule against the built output.
 *
 * An app's bound reads and writes are NAMED SQL written by the app's author. The node never sends
 * SQL: it sends the name and the parameters, and oneAI runs the statements the app stored.
 */

/** Names starting with this prefix are filled in by the platform and must not be sent. */
export const PLATFORM_PARAM_PREFIX = 'oneai_';

/** Body of `POST …/canvas-query` and `POST …/canvas-write`: `additionalProperties: false`. */
// The types below are written out of the spec and are `type` aliases, not interfaces extending
// `IDataObject`: an alias of an object type is assignable to `IDataObject`, so no loose record is
// needed. `IDataObject` remains for exactly two things the spec calls only "object": the app
// author's `params` and the rows a bound query returns (columns the node cannot know).
export type CanvasCallBody = {
	name: string;
	params?: IDataObject;
};

/** `POST …/canvas-query` 200. */
export type CanvasQueryResponse = {
	rows: IDataObject[];
	rowCount: number;
	truncated: boolean;
};

/** `POST …/canvas-write` 200. */
export type CanvasWriteResponse = {
	ok: boolean;
	changes: number;
	results: Array<{ changes: number; rows: IDataObject[]; truncated: boolean }>;
	version: number;
};

export type CanvasRead = { name: string; sql: string; maxRows?: number };
export type CanvasWrite = { name: string; statements: string[]; public?: boolean };

/** `GET …/artifacts/{artifactId}/canvas` 200; the node reads only `canvas.dataBindings`. */
export type CanvasBindings = {
	canvas: {
		html: string;
		dataBindings?: { space: string; reads?: CanvasRead[]; writes?: CanvasWrite[] };
		fileBindings?: { space: string; files?: Array<{ name: string; path: string }>; writePrefix?: string };
		files?: Array<{ path: string; content: string }>;
		runtimeVersion?: 'esm-1';
	};
	theme?: { primary: string; accent: string };
	publishing: { publishedVersion?: number; draftUnpublished: boolean };
};

/**
 * Reads the `Parameters` field. It is a JSON object whose keys are the app author's own, so it is
 * a genuine `IDataObject` (the same justified use as a dataset row). Returns undefined when empty.
 */
export function parseParams(raw: unknown): IDataObject | undefined {
	let value: unknown = raw;
	if (typeof raw === 'string') {
		if (raw.trim() === '') return undefined;
		let parsed = false;
		try {
			value = JSON.parse(raw);
			parsed = true;
		} catch {
			parsed = false;
		}
		if (!parsed) {
			throw new Error('Parameters is not valid JSON. Use an object such as {"customerId": 42}.');
		}
	}
	if (value === undefined || value === null) return undefined;
	if (typeof value !== 'object' || Array.isArray(value)) {
		throw new Error(
			'Parameters must be a JSON object of name/value pairs, not a list or a single value.',
		);
	}
	const params = value as IDataObject;
	const reserved = Object.keys(params).filter((k) => k.startsWith(PLATFORM_PARAM_PREFIX));
	if (reserved.length > 0) {
		throw new Error(
			`Parameter names starting with "${PLATFORM_PARAM_PREFIX}" are filled in by oneAI and cannot be sent: ${reserved.join(', ')}.`,
		);
	}
	return Object.keys(params).length === 0 ? undefined : params;
}

/** The request body for a bound read or write. `params` is left out when there are none. */
export function buildCallBody(name: string, rawParams: unknown): CanvasCallBody {
	if (typeof name !== 'string' || name.trim() === '') {
		throw new Error('Name is required: the name of a bound query or write of the app.');
	}
	const params = parseParams(rawParams);
	return params === undefined ? { name } : { name, params };
}

export function spaceIdProperty(operation: string): INodeProperties {
	return {
		displayName: 'Space ID',
		name: 'spaceId',
		type: 'string',
		required: true,
		default: '',
		description: 'The ID of the space that holds the app',
		displayOptions: { show: { resource: ['app'], operation: [operation] } },
	};
}

export function artifactIdProperty(operation: string): INodeProperties {
	return {
		displayName: 'App ID',
		name: 'artifactId',
		type: 'string',
		required: true,
		default: '',
		description:
			'The ID of the Canvas app. Apps are artifacts, so Artifact → List by Space returns it.',
		displayOptions: { show: { resource: ['app'], operation: [operation] } },
	};
}

export function nameAndParamsProperties(
	operation: string,
	kind: 'query' | 'write',
): INodeProperties[] {
	return [
		{
			displayName: 'Name',
			name: 'bindingName',
			type: 'string',
			required: true,
			default: '',
			description:
				kind === 'query'
					? "The name of one of the app's bound queries. Get Bindings lists them with their SQL."
					: "The name of one of the app's bound writes. It runs the SQL statements the app stored under that name, in one transaction, and changes data. Get Bindings shows them first.",
			displayOptions: { show: { resource: ['app'], operation: [operation] } },
		},
		{
			displayName: 'Parameters',
			name: 'bindingParams',
			type: 'json',
			default: '{}',
			description:
				'Values for the statement\'s named parameters, as a JSON object: text, numbers, booleans (bound as 0/1) or null. Names starting with "oneai_" are filled in by oneAI.',
			displayOptions: { show: { resource: ['app'], operation: [operation] } },
		},
	];
}
