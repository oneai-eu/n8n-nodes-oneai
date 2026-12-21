// Runs against the BUILT node (`dist/`), because that is what n8n loads: `npm test`.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const actions = '../dist/nodes/OneAi/actions';
const speech = require(`${actions}/ai/generateSpeech.operation.js`);
const listFolder = require(`${actions}/space/listFolder.operation.js`);
const { oneAiApiRequest, oneAiApiRequestRaw } = require('../dist/nodes/OneAi/transport/index.js');
const { usableImageModel } = require(`${actions}/ai/imageModels.js`);

const NODE = { id: 'n', name: 'oneAI', type: 'oneAi', typeVersion: 1, position: [0, 0], parameters: {} };

/** The slice of IExecuteFunctions these operations touch. */
function context(parameters, respond) {
	const calls = [];
	return {
		calls,
		getCredentials: async () => ({ url: 'https://oneai.example' }),
		getNode: () => NODE,
		getNodeParameter: (name, _index, fallback) => parameters[name] ?? fallback,
		getExecutionCancelSignal: () => undefined,
		logger: { warn: () => {} },
		helpers: {
			httpRequestWithAuthentication: async (_type, options) => {
				calls.push(options);
				return respond(options, calls.length);
			},
			prepareBinaryData: async (data) => ({ data }),
			returnJsonArray: (rows) => rows.map((json) => ({ json })),
		},
	};
}

async function spoken(parameters) {
	const ctx = context(
		{ input: 'Hallo', binaryPropertyName: 'data', voice: 'alloy', ...parameters },
		() => new ArrayBuffer(2),
	);
	await speech.execute.call(ctx, 0);
	const { model, voice } = JSON.parse(ctx.calls[0].body);
	return { model, voice };
}

describe('generate speech', () => {
	it('speaks German with oneAI’s own voice when nothing is chosen', async () => {
		assert.deepEqual(await spoken({}), { model: 'oneai-tts-de', voice: 'thorsten' });
	});

	it('follows the language', async () => {
		assert.deepEqual(await spoken({ language: 'en' }), { model: 'oneai-tts-en', voice: 'kathleen' });
	});

	it('replaces the retired default a saved workflow still names', async () => {
		const additionalOptions = { model: 'gpt-4o-mini-tts' };
		assert.deepEqual(await spoken({ additionalOptions }), { model: 'oneai-tts-de', voice: 'thorsten' });
	});

	it('pairs an explicitly named oneAI model with its voice', async () => {
		const additionalOptions = { model: 'oneai-tts-fr' };
		assert.deepEqual(await spoken({ additionalOptions }), { model: 'oneai-tts-fr', voice: 'siwis' });
	});

	it('passes any other custom model and voice through', async () => {
		const additionalOptions = { model: 'custom-tts' };
		assert.deepEqual(await spoken({ additionalOptions }), { model: 'custom-tts', voice: 'alloy' });
	});
});

describe('list folder', () => {
	it('follows the cursor to the end of the folder', async () => {
		const pages = [
			{ items: [{ name: 'a' }], nextCursor: 'next', orgIndexingTokensExhausted: false },
			{ items: [{ name: 'b' }], nextCursor: null, orgIndexingTokensExhausted: false },
		];
		const ctx = context({ spaceId: 's', folder: '' }, (_options, call) => pages[call - 1]);
		const rows = await listFolder.execute.call(ctx, 0);
		assert.deepEqual(rows.map((row) => row.json.name), ['a', 'b']);
		assert.equal(ctx.calls[1].qs.cursor, 'next');
	});
});

describe('file download', () => {
	const download = (ctx) =>
		oneAiApiRequestRaw.call(ctx, { method: 'GET', endpoint: '/api/files/download' });

	it('follows the storage redirect without the API key', async () => {
		const ctx = context({}, () => ({
			statusCode: 302,
			headers: { location: 'https://storage.example/signed' },
			body: new ArrayBuffer(0),
		}));
		const plain = [];
		ctx.helpers.httpRequest = async (options) => {
			plain.push(options);
			return new TextEncoder().encode('file').buffer;
		};
		assert.equal((await download(ctx)).toString(), 'file');
		assert.equal(ctx.calls[0].disableFollowRedirect, true);
		assert.equal(plain[0].url, 'https://storage.example/signed');
		assert.equal(plain[0].headers, undefined);
	});

	it('still reports an error status as an error', async () => {
		const ctx = context({}, () => ({ statusCode: 404, headers: {}, body: new ArrayBuffer(0) }));
		await assert.rejects(download(ctx), (error) => error.httpCode === '404');
	});

	it('keeps the reason oneAI gave for an error status', async () => {
		const body = new TextEncoder().encode('{"message":"Forbidden: no access to file"}').buffer;
		const ctx = context({}, () => ({ statusCode: 403, headers: {}, body }));
		await assert.rejects(download(ctx), (error) => /no access to file/.test(error.message));
	});

	it('puts the reason oneAI gave for a refused JSON request into the message', async () => {
		const refused = Object.assign(new Error('Request failed with status code 409'), {
			httpCode: '409',
			response: { status: 409, data: { errorMessage: 'Too many runs are open', code: 'conflict' } },
		});
		const ctx = context({}, () => {
			throw refused;
		});
		await assert.rejects(
			oneAiApiRequest.call(ctx, { method: 'POST', endpoint: '/x' }),
			(error) => error.message === 'Too many runs are open',
		);
	});

	it('repeats a storage download that failed transiently', async () => {
		const ctx = context({}, () => ({
			statusCode: 302,
			headers: { location: 'https://storage.example/signed' },
			body: new ArrayBuffer(0),
		}));
		let attempts = 0;
		ctx.helpers.httpRequest = async () => {
			attempts++;
			if (attempts === 1) throw Object.assign(new Error('unavailable'), { httpCode: '503' });
			return new TextEncoder().encode('file').buffer;
		};
		assert.equal((await download(ctx)).toString(), 'file');
		assert.equal(attempts, 2);
	});
});

describe('list folder cursors', () => {
	it('stops when the server hands out a cursor it already gave', async () => {
		const cursors = ['a', 'b', 'a', 'b'];
		const ctx = context({ spaceId: 's', folder: '' }, (_options, call) => ({
			items: [{ name: `p${call}` }],
			nextCursor: cursors[call - 1],
		}));
		const rows = await listFolder.execute.call(ctx, 0);
		assert.equal(rows.length, 3);
	});
});

describe('image models', () => {
	it('replaces a retired or missing model', () => {
		assert.equal(usableImageModel(undefined), 'gpt-image-2');
		assert.equal(usableImageModel('gpt-image-1.5'), 'gpt-image-2');
		assert.equal(usableImageModel('flux-2-pro'), 'flux-2-pro');
	});
});

describe('credential scrub', () => {
	it('reaches the client error n8n-core has already wrapped', async () => {
		const client = {
			config: { headers: { Authorization: 'Bearer oai_secret' }, data: 'body' },
			request: { _header: 'Authorization: Bearer oai_secret' },
			response: { status: 400, config: { headers: { authorization: 'Bearer oai_secret' } } },
		};
		const wrapped = Object.assign(new Error('bad request'), { httpCode: '400', cause: client });
		const ctx = context({}, () => {
			throw wrapped;
		});
		await assert.rejects(oneAiApiRequest.call(ctx, { method: 'POST', endpoint: '/x' }));
		assert.doesNotMatch(JSON.stringify(client), /oai_secret|"body"/);
	});
});
