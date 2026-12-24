// Runs against the BUILT node (`dist/`): `npm test`. The 0.5.0 operations and fixes, driven through
// the same transport the node uses, with a recording stand-in for oneAI.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const actions = '../dist/nodes/OneAi/actions';
const create = require(`${actions}/ai/createResponse.operation.js`);
const decide = require(`${actions}/chat/decideToolCall.operation.js`);
const getTurn = require(`${actions}/chat/getTurn.operation.js`);
const setSpending = require(`${actions}/workflow/setSpending.operation.js`);
const setActive = require(`${actions}/workflow/setActive.operation.js`);
const getSpending = require(`${actions}/workflow/getSpending.operation.js`);
const getWorkflow = require(`${actions}/workflow/get.operation.js`);
const usage = require(`${actions}/usage/get.operation.js`);
const patternList = require(`${actions}/compliancePattern/list.operation.js`);
const refSpaces = require(`${actions}/reference/listSpaces.operation.js`);
const refFiles = require(`${actions}/reference/listFiles.operation.js`);
const { router } = require(`${actions}/router.js`);
const { loadFailure } = require('../dist/nodes/OneAi/v1/OneAiV1.js');
const { OPERATIONS, RESOURCES } = require('../dist/nodes/OneAi/modes.js');

const NODE = { id: 'n', name: 'oneAI', type: 'oneAi', typeVersion: 1, position: [0, 0], parameters: {} };

/** A stand-in for the n8n execution context. `respond(options)` answers each request. */
function context(parameters, respond, extra = {}) {
	const calls = [];
	const hints = [];
	return {
		calls,
		hints,
		getCredentials: async () => ({ url: 'https://oneai.example' }),
		getNode: () => NODE,
		getNodeParameter: (name, _i, fallback) => (name in parameters ? parameters[name] : fallback),
		getInputData: () => [{ json: {} }],
		continueOnFail: () => false,
		addExecutionHints: (h) => hints.push(h),
		getExecutionCancelSignal: () => ({ aborted: false }),
		logger: { warn: () => {} },
		helpers: {
			httpRequestWithAuthentication: async (_t, options) => {
				calls.push(options);
				return respond(options);
			},
			returnJsonArray: (v) => (Array.isArray(v) ? v : [v]).map((json) => ({ json })),
		},
		...extra,
	};
}

const path = (o) => new URL(o.url).pathname;
const at = (calls, method, p) => calls.filter((c) => c.method === method && path(c) === p);

const messages = { messageValues: [{ role: 'user', content: 'hi' }] };
function createParams(over = {}) {
	return {
		model: 'm',
		inputMode: 'messages',
		messages,
		associateChat: false,
		additionalOptions: {},
		chatOptions: {},
		...over,
	};
}
const oneAi = (o) => {
	const p = path(o);
	if (p === '/api/auth/check') return { personalProject: 'proj-1' };
	if (p === '/api/chats' && o.method === 'POST') return { chatId: 'chat-1' };
	if (p.endsWith('/http')) return { status: 'completed', response: 'answer', messageId: 'm1', chatId: 'chat-1' };
	return {};
};

describe('Create Response', () => {
	it('asks who the caller is once per run, not once per item', async () => {
		const ctx = context(createParams(), oneAi);
		for (let i = 0; i < 3; i++) await create.execute.call(ctx, i);
		assert.equal(at(ctx.calls, 'GET', '/api/auth/check').length, 1);
		assert.equal(at(ctx.calls, 'POST', '/api/chats').length, 3);
	});

	it('does not remember a failed lookup', async () => {
		let n = 0;
		const ctx = context(createParams(), (o) => {
			if (path(o) === '/api/auth/check' && ++n === 1) throw Object.assign(new Error('boom'), { httpCode: '500' });
			return oneAi(o);
		});
		await assert.rejects(() => create.execute.call(ctx, 0));
		await create.execute.call(ctx, 1);
		assert.equal(at(ctx.calls, 'GET', '/api/auth/check').length, 2);
	});

	it('leaves the chat alone unless asked to delete it', async () => {
		const ctx = context(createParams(), oneAi);
		await create.execute.call(ctx, 0);
		assert.equal(ctx.calls.filter((c) => c.method === 'DELETE').length, 0);
	});

	it('deletes the chat it created when asked, and says the chat is gone', async () => {
		const ctx = context(createParams({ chatOptions: { deleteChat: true } }), oneAi);
		const out = await create.execute.call(ctx, 0);
		assert.equal(at(ctx.calls, 'DELETE', '/api/chats/chat-1').length, 1);
		assert.equal(out[0].json.text, 'answer');
		assert.equal(out[0].json.chatDeleted, true);
	});

	it('does not claim a deletion that did not happen', async () => {
		const kept = context(createParams(), oneAi);
		assert.equal('chatDeleted' in (await create.execute.call(kept, 0))[0].json, false);
		const failed = context(createParams({ chatOptions: { deleteChat: true } }), (o) => {
			if (o.method === 'DELETE') throw new Error('nope');
			return oneAi(o);
		});
		assert.equal('chatDeleted' in (await create.execute.call(failed, 0))[0].json, false);
	});

	const failing = (httpCode) => (o) => {
		if (path(o).endsWith('/http')) throw Object.assign(new Error('quota exceeded'), httpCode ? { httpCode } : {});
		return oneAi(o);
	};

	it('deletes the chat it created when oneAI refuses the turn (a 4xx), and raises the original error', async () => {
		for (const code of ['400', '403', '429']) {
			const ctx = context(createParams({ chatOptions: { deleteChat: true } }), failing(code));
			// The transport turns a status into n8n's own NodeApiError; it is that error that comes out.
			await assert.rejects(() => create.execute.call(ctx, 0), (e) => e.name === 'NodeApiError' && String(e.httpCode) === code);
			assert.equal(at(ctx.calls, 'DELETE', '/api/chats/chat-1').length, 1, code);
		}
	});

	it('keeps the chat when the turn may still be running: a timeout, a 5xx, or no status at all', async () => {
		for (const code of ['408', '500', '502', '504', undefined]) {
			const ctx = context(createParams({ chatOptions: { deleteChat: true } }), failing(code));
			await assert.rejects(() => create.execute.call(ctx, 0), (e) => e instanceof Error);
			assert.equal(ctx.calls.filter((c) => c.method === 'DELETE').length, 0, String(code));
		}
	});

	it('reads its options before it makes a chat, so a bad option leaves none behind', async () => {
		const ctx = context(createParams(), oneAi);
		const get = ctx.getNodeParameter;
		ctx.getNodeParameter = (name, i, fallback) => {
			if (name === 'additionalOptions') throw new Error('cannot resolve');
			return get(name, i, fallback);
		};
		await assert.rejects(() => create.execute.call(ctx, 0), /cannot resolve/);
		assert.equal(ctx.calls.filter((c) => c.method === 'POST').length, 0);
	});

	it('Set Spending accepts a numeric string for Overspend Percent', async () => {
		const ctx = context({ workflowId: 'w', removeLimit: false, maxCostEur: 1, options: { overspendPercent: '10' } }, () => ({}));
		await setSpending.execute.call(ctx, 0);
		assert.equal(ctx.calls[0].body.workflow.overspendPercent, 10);
	});

	it('a failing turn still raises its own error when the tidy-up fails too', async () => {
		const ctx = context(createParams({ chatOptions: { deleteChat: true } }), (o) => {
			if (path(o).endsWith('/http')) throw Object.assign(new Error('quota exceeded'), { httpCode: '403' });
			if (o.method === 'DELETE') throw new Error('nope');
			return oneAi(o);
		});
		// The turn's own 403 comes out, not the failed delete's error.
		await assert.rejects(() => create.execute.call(ctx, 0), (e) => String(e.httpCode) === '403');
		assert.match(ctx.hints[0].message, /could not be deleted/);
	});

	it('a failing turn leaves a chat the author gave, and a chat it was not asked to delete, alone', async () => {
		for (const params of [
			createParams({ associateChat: true, chatId: 'mine', chatOptions: { deleteChat: true } }),
			createParams(),
		]) {
			const ctx = context(params, (o) => {
				if (path(o).endsWith('/http')) throw new Error('quota exceeded');
				return oneAi(o);
			});
			await assert.rejects(() => create.execute.call(ctx, 0));
			assert.equal(ctx.calls.filter((c) => c.method === 'DELETE').length, 0);
		}
	});

	it('never deletes a chat the author gave it', async () => {
		const ctx = context(
			createParams({ associateChat: true, chatId: 'mine', chatOptions: { deleteChat: true } }),
			oneAi,
		);
		await create.execute.call(ctx, 0);
		assert.equal(ctx.calls.filter((c) => c.method === 'DELETE').length, 0);
	});

	it('keeps the chat of a turn that waits for an approval', async () => {
		const ctx = context(createParams({ chatOptions: { deleteChat: true } }), (o) =>
			path(o).endsWith('/http')
				? { status: 'waiting_confirmation', response: '', messageId: 'm1', chatId: 'chat-1', pendingConfirmations: [{ callId: 'c1' }] }
				: oneAi(o),
		);
		const out = await create.execute.call(ctx, 0);
		assert.equal(ctx.calls.filter((c) => c.method === 'DELETE').length, 0);
		assert.equal(out[0].json.status, 'waiting_confirmation');
		assert.equal(out[0].json.pendingConfirmations[0].callId, 'c1');
	});

	it('still returns the answer when the tidy-up fails, and says so', async () => {
		const ctx = context(createParams({ chatOptions: { deleteChat: true } }), (o) => {
			if (o.method === 'DELETE') throw new Error('nope');
			return oneAi(o);
		});
		const out = await create.execute.call(ctx, 0);
		assert.equal(out[0].json.text, 'answer');
		assert.match(ctx.hints[0].message, /could not be deleted/);
	});

	it('sends `confirmation` only when the author chose it', async () => {
		const none = context(createParams(), oneAi);
		await create.execute.call(none, 0);
		assert.equal('confirmation' in at(none.calls, 'POST', '/api/chats/chat-1/http')[0].body, false);

		const park = context(createParams({ additionalOptions: { confirmation: 'park' } }), oneAi);
		await create.execute.call(park, 0);
		assert.equal(at(park.calls, 'POST', '/api/chats/chat-1/http')[0].body.confirmation, 'park');
	});
});

describe('Chat > Decide Tool Call and Get Turn', () => {
	it('sends the verdict and nothing it was not asked to', async () => {
		const ctx = context({ chatId: 'c', callId: 'call-9', approved: true, options: {} }, () => ({
			approved: true,
			resumeAfter: 'x',
		}));
		const out = await decide.execute.call(ctx, 0);
		assert.deepEqual(ctx.calls[0].body, { callId: 'call-9', approved: true });
		assert.equal(path(ctx.calls[0]), '/api/chats/c/confirm');
		assert.equal(out[0].json.chatId, 'c');
	});

	it('declines by default: an unset switch must never approve', async () => {
		const field = decide.description.find((p) => p.name === 'approved');
		assert.equal(field.default, false);
	});

	it('does not read the default `{}` of Edited Arguments as an edit', async () => {
		const ctx = context({ chatId: 'c', callId: 'k', approved: true, options: { edits: '{}' } }, () => ({}));
		await decide.execute.call(ctx, 0);
		assert.equal('edits' in ctx.calls[0].body, false);
	});

	it('sends edits and wait when given, and returns the turn text', async () => {
		const ctx = context(
			{ chatId: 'c', callId: 'k', approved: true, options: { wait: true, edits: '{"to":"a@b.c"}' } },
			() => ({ approved: true, resumeAfter: 'x', turn: { status: 'completed', response: 'done' } }),
		);
		const out = await decide.execute.call(ctx, 0);
		assert.deepEqual(ctx.calls[0].body, { callId: 'k', approved: true, wait: true, edits: { to: 'a@b.c' } });
		assert.equal(out[0].json.text, 'done');
	});

	it('refuses malformed edits instead of sending them', async () => {
		for (const edits of ['{nope', '[1]', '"x"']) {
			const ctx = context({ chatId: 'c', callId: 'k', approved: true, options: { edits } }, () => ({}));
			await assert.rejects(() => decide.execute.call(ctx, 0), /Edited Arguments/);
			assert.equal(ctx.calls.length, 0);
		}
	});

	it('Get Turn reads the turn and does not send anything', async () => {
		const ctx = context({ chatId: 'c', messageId: 'm' }, () => ({
			status: 'waiting_confirmation',
			response: '',
			messageId: 'm',
			chatId: 'c',
		}));
		const out = await getTurn.execute.call(ctx, 0);
		assert.equal(ctx.calls[0].method, 'GET');
		assert.equal(path(ctx.calls[0]), '/api/chats/c/turns/m');
		assert.equal(out[0].json.status, 'waiting_confirmation');
	});
});

describe('Workflow control', () => {
	it('Set Spending converts euro to micro-cents and leaves the agents alone', async () => {
		const ctx = context(
			{ workflowId: 'w', removeLimit: false, maxCostEur: 1.5, options: { overspendPercent: 20 } },
			() => ({ workflow: { limit: null }, agents: [] }),
		);
		await setSpending.execute.call(ctx, 0);
		assert.equal(ctx.calls[0].method, 'PUT');
		assert.equal(path(ctx.calls[0]), '/api/workflows/w/spending');
		assert.deepEqual(ctx.calls[0].body, {
			workflow: { maxCostMicro: 150_000_000, overspendPercent: 20 },
			agents: [],
		});
	});

	it('Set Spending without an overspend stops a run at the limit (null)', async () => {
		const ctx = context({ workflowId: 'w', removeLimit: false, maxCostEur: 2, options: {} }, () => ({}));
		await setSpending.execute.call(ctx, 0);
		assert.equal(ctx.calls[0].body.workflow.overspendPercent, null);
	});

	it('Set Spending refuses an Overspend Percent oneAI would refuse, as an expression can supply one', async () => {
		for (const overspendPercent of [7.5, 0, 101, Number.NaN]) {
			const ctx = context({ workflowId: 'w', removeLimit: false, maxCostEur: 1, options: { overspendPercent } }, () => ({}));
			await assert.rejects(() => setSpending.execute.call(ctx, 0), /Overspend Percent/);
			assert.equal(ctx.calls.length, 0);
		}
		const ok = context({ workflowId: 'w', removeLimit: false, maxCostEur: 1, options: { overspendPercent: 100 } }, () => ({}));
		await setSpending.execute.call(ok, 0);
		assert.equal(ok.calls[0].body.workflow.overspendPercent, 100);
	});

	it('Set Spending can remove the limit', async () => {
		const ctx = context({ workflowId: 'w', removeLimit: true }, () => ({}));
		await setSpending.execute.call(ctx, 0);
		assert.deepEqual(ctx.calls[0].body, { workflow: null, agents: [] });
	});

	it('Set Spending refuses what oneAI would: below one micro-cent and above 100,000 euro', async () => {
		for (const maxCostEur of [0, 0.000000001, 100_001, Number.NaN]) {
			const ctx = context({ workflowId: 'w', removeLimit: false, maxCostEur, options: {} }, () => ({}));
			await assert.rejects(() => setSpending.execute.call(ctx, 0), /Most One Run May Cost/);
			assert.equal(ctx.calls.length, 0);
		}
	});

	it('Set Active sends the switch and drops the canvas from the answer', async () => {
		const ctx = context({ workflowId: 'w', active: true }, () => ({ id: 'w', active: true, graph: { big: 1 } }));
		const out = await setActive.execute.call(ctx, 0);
		assert.deepEqual(ctx.calls[0].body, { active: true });
		assert.equal(path(ctx.calls[0]), '/api/workflows/w/active');
		assert.equal('graph' in out[0].json, false);
	});

	it('Set Active is off unless the author turns it on', () => {
		assert.equal(setActive.description.find((p) => p.name === 'active').default, false);
	});

	it('Get keeps the canvas only on request; Get Spending reads', async () => {
		const row = { id: 'w', graph: { big: 1 } };
		const a = context({ workflowId: 'w', options: {} }, () => row);
		assert.equal('graph' in (await getWorkflow.execute.call(a, 0))[0].json, false);
		const b = context({ workflowId: 'w', options: { includeCanvas: true } }, () => row);
		assert.equal('graph' in (await getWorkflow.execute.call(b, 0))[0].json, true);
		const c = context({ workflowId: 'w' }, () => ({ workflow: {}, agents: [] }));
		await getSpending.execute.call(c, 0);
		assert.equal(c.calls[0].method, 'GET');
	});
});

describe('Usage', () => {
	const response = {
		ai: {
			byDay: {
				'2026-12-01': { byModel: { a: { requests: 2, tokens: 10, cost: 0.5 }, b: { requests: 1, tokens: 4, cost: 0.1 } } },
				'2026-12-02': { byModel: { a: { requests: 1, tokens: 3, cost: 0.2 } } },
			},
			byModel: { a: { requests: 3, cost: 0.7 }, b: { requests: 1, cost: 0.1 } },
			byMember: { u1: { email: 'x@y.z', kind: 'user', byModel: { a: { requests: 3, tokens: 13, cost: 0.7 } } } },
		},
		storage: {},
		storageOrgLimit: '1',
		storageOrgUsedBytes: 0,
	};

	it('splits by day and model into one row each', () => {
		const rows = usage.splitUsage(response, 'day');
		assert.equal(rows.length, 3);
		assert.deepEqual(rows[0], { date: '2026-12-01', model: 'a', requests: 2, tokens: 10, cost: 0.5 });
	});

	it('splits by model and by member', () => {
		assert.equal(usage.splitUsage(response, 'model').length, 2);
		const m = usage.splitUsage(response, 'member');
		assert.deepEqual(m[0], { userId: 'u1', email: 'x@y.z', kind: 'user', model: 'a', requests: 3, tokens: 13, cost: 0.7 });
	});

	it('an empty period gives no rows rather than an error', () => {
		assert.deepEqual(usage.splitUsage({ ai: { byDay: {}, byModel: {}, byMember: {} } }, 'member'), []);
		assert.deepEqual(usage.splitUsage({}, 'day'), []);
	});

	it('a member split without a member breakdown (a non-admin) fails instead of looking like no usage', async () => {
		const noMembers = { ...response, ai: { byDay: {}, byModel: {} } };
		const ctx = context({ startDate: '2026-12-01', endDate: '2026-12-02', options: { split: 'member' } }, () => noMembers);
		await assert.rejects(() => usage.execute.call(ctx, 0), /member breakdown/);
		const admin = context({ startDate: '2026-12-01', endDate: '2026-12-02', options: { split: 'member' } }, () => ({
			...noMembers,
			ai: { ...noMembers.ai, byMember: {} },
		}));
		assert.deepEqual(await usage.execute.call(admin, 0), []);
	});

	it('turns the platform\'s Date text for a day into an ISO date, whatever its time zone', () => {
		assert.equal(usage.isoDay('Mon Dec 21 2026 00:00:00 GMT+0000 (Coordinated Universal Time)'), '2026-12-21');
		assert.equal(usage.isoDay('Tue Jan 05 2027 00:00:00 GMT+0200 (Central European Summer Time)'), '2027-01-05');
		assert.equal(usage.isoDay('2026-12-01'), '2026-12-01');
		assert.equal(usage.isoDay('something else'), 'something else');
		const text = 'Mon Dec 21 2026 00:00:00 GMT+0000 (Coordinated Universal Time)';
		const rows = usage.splitUsage({ ai: { byDay: { [text]: { byModel: { a: { requests: 1, tokens: 2, cost: 3 } } } }, byModel: {} } }, 'day');
		assert.equal(rows[0].date, '2026-12-21');
	});

	it('asks for the period in ISO UTC and returns one item for the whole response by default', async () => {
		const ctx = context(
			{ startDate: '2026-12-01T00:00:00Z', endDate: '2026-12-31T23:59:59Z', options: {} },
			() => response,
		);
		const out = await usage.execute.call(ctx, 0);
		assert.equal(ctx.calls[0].qs.startDate, '2026-12-01T00:00:00.000Z');
		assert.equal(path(ctx.calls[0]), '/api/stats/usage');
		assert.equal(out.length, 1);
		assert.ok(out[0].json.ai);
	});

	it('refuses a bad or reversed period before asking', async () => {
		for (const [startDate, endDate] of [['', '2026-12-01'], ['nope', '2026-12-01'], ['2026-12-02', '2026-12-01']]) {
			const ctx = context({ startDate, endDate, options: {} }, () => response);
			await assert.rejects(() => usage.execute.call(ctx, 0));
			assert.equal(ctx.calls.length, 0);
		}
	});
});

describe('Compliance Pattern > List keeps its Limit by paging', () => {
	const page = (size, total) => (o) => {
		const n = o.qs.pageSize;
		const from = o.qs.page * n;
		const rows = Array.from({ length: Math.max(0, Math.min(n, total - from)) }, (_, i) => ({ id: from + i }));
		return { patterns: rows, pagination: { hasNextPage: from + n < total } };
	};

	it('250 is 3 pages of 100, cut to 250', async () => {
		const ctx = context({ returnAll: false, limit: 250, filters: {} }, page(100, 1000));
		const out = await patternList.execute.call(ctx, 0);
		assert.equal(out.length, 250);
		assert.deepEqual(ctx.calls.map((c) => [c.qs.page, c.qs.pageSize]), [[0, 100], [1, 100], [2, 100]]);
	});

	it('30 is one page of 30', async () => {
		const ctx = context({ returnAll: false, limit: 30, filters: {} }, page(30, 1000));
		const out = await patternList.execute.call(ctx, 0);
		assert.equal(out.length, 30);
		assert.equal(ctx.calls.length, 1);
	});

	it('stops on an empty page even if oneAI still says there is a next one', async () => {
		const ctx = context({ returnAll: false, limit: 250, filters: {} }, (o) =>
			o.qs.page === 0
				? { patterns: [{ id: 1 }], pagination: { hasNextPage: true } }
				: { patterns: [], pagination: { hasNextPage: true } },
		);
		const out = await patternList.execute.call(ctx, 0);
		assert.equal(out.length, 1);
		assert.equal(ctx.calls.length, 2);
	});

	it('stops when oneAI has no more, even below the Limit', async () => {
		const ctx = context({ returnAll: false, limit: 250, filters: {} }, page(100, 120));
		const out = await patternList.execute.call(ctx, 0);
		assert.equal(out.length, 120);
		assert.equal(ctx.calls.length, 2);
	});
});

describe('Reference lists page and filter', () => {
	it('Spaces passes kind, limit and offset on, and only what was set', async () => {
		const ctx = context({ options: { kind: 'dataset', limit: 5, offset: 10 } }, () => ({ items: [] }));
		await refSpaces.execute.call(ctx, 0);
		assert.deepEqual(ctx.calls[0].qs, { kind: 'dataset', limit: 5, offset: 10 });
		const bare = context({ options: {} }, () => ({ items: [] }));
		await refSpaces.execute.call(bare, 0);
		assert.equal('qs' in bare.calls[0], false);
	});

	it('Files passes limit and offset on', async () => {
		const ctx = context({ options: { limit: 2, offset: 4 } }, () => ({ items: [] }));
		await refFiles.execute.call(ctx, 0);
		assert.deepEqual(ctx.calls[0].qs, { limit: 2, offset: 4 });
	});
});

describe('Errors keep what an author branches on', () => {
	it('continue-on-fail carries the HTTP code of a failed request', async () => {
		const ctx = context(
			{ resource: 'workflow', operation: 'get', workflowId: 'w', options: {} },
			() => {
				throw Object.assign(new Error('Not found'), { httpCode: '404' });
			},
			{ continueOnFail: () => true },
		);
		const [rows] = await router.call(ctx);
		assert.equal(rows[0].json.httpCode, '404');
		assert.match(rows[0].json.error, /./);
	});

	it('a validation error has no HTTP code and keeps the bare message', async () => {
		const ctx = context(
			{ resource: 'usage', operation: 'get', startDate: 'nope', endDate: 'nope', options: {} },
			() => ({}),
			{ continueOnFail: () => true },
		);
		const [rows] = await router.call(ctx);
		assert.equal('httpCode' in rows[0].json, false);
		assert.match(rows[0].json.error, /not a valid date/);
	});

	it('a dropdown names a real failure, and keeps "Unauthenticated" for a 401 or 403', () => {
		assert.equal(loadFailure({ httpCode: '401', message: 'x' })[0].name, 'Unauthenticated');
		assert.equal(loadFailure({ httpCode: 403, message: 'x' })[0].name, 'Unauthenticated');
		assert.match(loadFailure({ httpCode: '503', message: 'down' })[0].name, /HTTP 503: down/);
		assert.match(loadFailure(new Error('ECONNREFUSED'))[0].name, /ECONNREFUSED/);
		assert.equal(loadFailure(new Error('x'))[0].value, '');
	});

	it('a dropdown survives an error whose message is not text', () => {
		assert.match(loadFailure({ httpCode: '500', message: { detail: 'bad' } })[0].name, /Could not load the list/);
		assert.match(loadFailure({ message: 42 })[0].name, /42/);
	});

	it('the reference Limit stops at 100, which oneAI enforces, and Overspend Percent is a whole number', () => {
		for (const op of [refSpaces, refFiles]) {
			const limit = op.description[0].options.find((o) => o.name === 'limit');
			assert.deepEqual(limit.typeOptions, { minValue: 1, maxValue: 100 });
		}
		const overspend = setSpending.description.find((p) => p.name === 'options').options[0];
		assert.deepEqual(overspend.typeOptions, { minValue: 1, maxValue: 100, numberPrecision: 0 });
	});
});

describe('Operations a model can reach in one step say what they do', () => {
	const action = (resource, value) => OPERATIONS[resource].find((o) => o.value === value).action;

	it('warn in the action string, which is the only signal a model gets', () => {
		assert.match(action('compliancePattern', 'setEnabled'), /whole organization/);
		assert.match(action('space', 'addUser'), /access/);
		assert.match(action('space', 'addTeam'), /access/);
		assert.match(action('space', 'delete'), /destructive/);
		assert.match(action('artifact', 'delete'), /destructive/);
		assert.match(action('datasetRow', 'delete'), /destructive/);
		assert.match(action('project', 'update'), /settings/);
		assert.match(action('chat', 'decideToolCall'), /AI act/);
		assert.match(action('workflow', 'setActive'), /costs? money/);
	});

	it('the new resource is registered and findable', () => {
		assert.ok(RESOURCES.some((r) => r.value === 'usage'));
		assert.ok(OPERATIONS.usage.some((o) => o.value === 'get'));
	});
});
