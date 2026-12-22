// Runs against the BUILT node (`dist/`): `npm test`. Canvas apps, dataset delete, dropdown sets.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const actions = '../dist/nodes/OneAi/actions';
const h = require(`${actions}/app/helpers.js`);
const runQuery = require(`${actions}/app/runQuery.operation.js`);
const runWrite = require(`${actions}/app/runWrite.operation.js`);
const getBindings = require(`${actions}/app/getBindings.operation.js`);
const del = require(`${actions}/dataset/delete.operation.js`);
const providers = require(`${actions}/space/providers.js`);
const audit = require(`${actions}/auditLog/helpers.js`);
const createResponse = require(`${actions}/ai/createResponse.operation.js`);
const listFiles = require(`${actions}/space/listFiles.operation.js`);
const spaceList = require(`${actions}/space/list.operation.js`);

const NODE = { id: 'n', name: 'oneAI', type: 'oneAi', typeVersion: 1, position: [0, 0], parameters: {} };

function context(parameters, respond) {
	const calls = [];
	return {
		calls,
		getCredentials: async () => ({ url: 'https://oneai.example' }),
		getNode: () => NODE,
		getNodeParameter: (name, _i, fallback) => parameters[name] ?? fallback,
		getExecutionCancelSignal: () => undefined,
		logger: { warn: () => {} },
		helpers: {
			httpRequestWithAuthentication: async (_t, options) => {
				calls.push(options);
				return respond(options);
			},
		},
	};
}

const values = (props, name) =>
	props.find((p) => p.name === name).options.map((o) => o.value);

describe('app request bodies', () => {
	it('sends name only when there are no params', () => {
		assert.deepEqual(h.buildCallBody('top', '{}'), { name: 'top' });
		assert.deepEqual(h.buildCallBody('top', ''), { name: 'top' });
	});
	it('sends name and params, nothing else', () => {
		assert.deepEqual(h.buildCallBody('upsert', '{"id": 4, "ok": null}'), {
			name: 'upsert',
			params: { id: 4, ok: null },
		});
		assert.deepEqual(h.buildCallBody('upsert', { id: 4 }), { name: 'upsert', params: { id: 4 } });
	});
	it('refuses bad JSON, non-objects, empty names and platform-filled names', () => {
		assert.throws(() => h.buildCallBody('a', '{nope'), /not valid JSON/);
		assert.throws(() => h.buildCallBody('a', '[1]'), /JSON object/);
		assert.throws(() => h.buildCallBody('', '{}'), /Name is required/);
		assert.throws(() => h.buildCallBody('a', '{"oneai_user": 1}'), /oneai_user/);
	});
});

describe('app operations', () => {
	const params = { spaceId: 's/1', artifactId: 'a1', bindingName: 'top', bindingParams: '{"n": 3}' };

	it('runQuery posts to canvas-query, passes truncated through, names the input item', async () => {
		const ctx = context(params, () => ({ rows: [{ x: 1 }, { x: 2 }], rowCount: 2, truncated: true }));
		const out = await runQuery.execute.call(ctx, 4);
		assert.equal(ctx.calls[0].method, 'POST');
		assert.equal(ctx.calls[0].url, 'https://oneai.example/api/spaces/s%2F1/artifacts/a1/canvas-query');
		assert.deepEqual(ctx.calls[0].body, { name: 'top', params: { n: 3 } });
		assert.deepEqual(out[0].json, { rows: [{ x: 1 }, { x: 2 }], rowCount: 2, truncated: true });
		assert.deepEqual(out[0].pairedItem, { item: 4 });
	});
	it('runWrite posts to canvas-write and returns the write result', async () => {
		const ctx = context(params, () => ({ ok: true, changes: 2, results: [], version: 9 }));
		const out = await runWrite.execute.call(ctx, 1);
		assert.equal(ctx.calls[0].url, 'https://oneai.example/api/spaces/s%2F1/artifacts/a1/canvas-write');
		assert.equal(out[0].json.changes, 2);
		assert.equal(out[0].json.version, 9);
		assert.deepEqual(out[0].pairedItem, { item: 1 });
	});
	it('getBindings is a GET of canvas and drops the html', async () => {
		const ctx = context(params, () => ({
			canvas: {
				html: '<html/>',
				dataBindings: { space: 'sp', reads: [{ name: 'top', sql: 'select 1' }], writes: [] },
			},
		}));
		const out = await getBindings.execute.call(ctx, 2);
		assert.equal(ctx.calls[0].method, 'GET');
		assert.ok(ctx.calls[0].url.endsWith('/artifacts/a1/canvas'));
		assert.deepEqual(Object.keys(out[0].json).sort(), ['reads', 'space', 'writes']);
		assert.deepEqual(out[0].pairedItem, { item: 2 });
	});
	it('says plainly that runWrite changes data', () => {
		const modes = require('../dist/nodes/OneAi/modes.js');
		const w = modes.OPERATIONS.app.find((o) => o.value === 'runWrite');
		assert.match(w.action, /changes dataset data/);
		assert.match(w.description, /SQL statements/);
		const d = modes.OPERATIONS.dataset.find((o) => o.value === 'delete');
		assert.match(d.action, /irreversible/);
	});
});

describe('dataset delete confirmation', () => {
	it('passes only on an exact match', () => {
		assert.doesNotThrow(() => del.assertConfirmed('customers', 'customers'));
		assert.throws(() => del.assertConfirmed('customers', 'Customers'), /does not equal/);
		assert.throws(() => del.assertConfirmed('customers', 'customers '), /does not equal/);
		assert.throws(() => del.assertConfirmed('customers', ''), /needs a confirmation/);
		assert.throws(() => del.assertConfirmed('', ''), /required/);
	});
	it('sends no request when the confirmation is wrong or missing', async () => {
		for (const confirm of ['other', undefined]) {
			const ctx = context({ spaceId: 's', tableName: 't', confirmTableName: confirm }, () => ({}));
			await assert.rejects(() => del.execute.call(ctx, 0), /Table Name \(Confirm\)|confirmation/);
			assert.equal(ctx.calls.length, 0);
		}
	});
	it('deletes when confirmed, reports rowCount, names the input item', async () => {
		const ctx = context({ spaceId: 's', tableName: 't', confirmTableName: 't' }, () => ({ rowCount: 7, version: 3 }));
		const out = await del.execute.call(ctx, 5);
		assert.equal(ctx.calls[0].method, 'DELETE');
		assert.equal(ctx.calls[0].url, 'https://oneai.example/api/spaces/s/tables/t');
		assert.equal(out[0].json.rowCount, 7);
		assert.deepEqual(out[0].pairedItem, { item: 5 });
	});
	it('makes the confirmation field required', () => {
		const f = del.description.find((p) => p.name === 'confirmTableName');
		assert.equal(f.required, true);
	});
});

describe('dropdown option sets', () => {
	it('reasoning effort gains xhigh and max, keeps the rest and the default', () => {
		const opt = createResponse.description
			.find((p) => p.name === 'additionalOptions')
			.options.find((o) => o.name === 'reasoningEffort');
		const vals = opt.options.map((o) => o.value);
		for (const v of ['low', 'medium', 'high', 'xhigh', 'max']) assert.ok(vals.includes(v), v);
		assert.equal(opt.default, 'medium');
	});
	it('audit origin gains oneai:agent and oneai:api, all nine old values stay', () => {
		const vals = audit.AUDIT_LOG_ORIGIN_OPTIONS.map((o) => o.value);
		assert.equal(vals.length, 11);
		for (const v of ['oneai:agent', 'oneai:api', 'oneai:chat', 'onegateway:pattern']) {
			assert.ok(vals.includes(v), v);
		}
	});
	it('embedding status gains noContent and keeps the default', () => {
		const f = listFiles.description
			.find((p) => p.name === 'filters')
			.options.find((o) => o.name === 'embeddingStatus');
		assert.ok(f.options.map((o) => o.value).includes('noContent'));
		assert.equal(f.default, 'done');
	});
	it('space provider filter keeps its name and default, is loaded, and accepts a typed value', () => {
		const filters = spaceList.description.find((p) => p.name === 'filters');
		const p = filters.options.find((o) => o.name === 'provider');
		assert.equal(p.default, '');
		assert.equal(p.typeOptions.loadOptionsMethod, 'getSpaceProviders');
		assert.ok(filters.options.some((o) => o.name === 'providerTyped'));
	});
	it('provider options: All first, known names kept, unknown offered raw, junk dropped', () => {
		const o = providers.providerFilterOptions(['seaweed', 'brandNew', 'bad value!']);
		assert.deepEqual(o[0], { name: 'All', value: '' });
		assert.ok(o.some((x) => x.value === 'seaweed' && x.name === 'oneAI Storage'));
		assert.ok(o.some((x) => x.value === 'brandNew' && x.name === 'brandNew'));
		assert.ok(!o.some((x) => x.value === 'bad value!'));
	});
	it('chooses the provider: typed wins, legacy values still map, junk is refused', () => {
		assert.equal(providers.chooseProviderFilter('github', 'brandNew'), 'brandNew');
		assert.equal(providers.chooseProviderFilter('local', ''), 'seaweed');
		assert.equal(providers.chooseProviderFilter('', ''), undefined);
		assert.throws(() => providers.chooseProviderFilter('', '1bad'), /not a provider name/);
	});
});

void values;
