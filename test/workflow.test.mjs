// Runs against the BUILT node (`dist/`): `npm test`. Pure logic of the workflow resources.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const actions = '../dist/nodes/OneAi/actions';
const h = require(`${actions}/workflow/helpers.js`);
const decide = require(`${actions}/workflowApproval/decide.operation.js`);
const answerInput = require(`${actions}/workflowApproval/answerInput.operation.js`);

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

describe('deriveResult', () => {
	it('takes the last done step with text, and the last file', () => {
		const out = h.deriveResult({
			id: 'r1',
			status: 'succeeded',
			finishedAt: 'x',
			costMicro: 5,
			steps: [
				{ status: 'done', agentRunId: 'a1', resultText: 'first' },
				{ status: 'skipped', agentRunId: 'a2', resultText: 'skipped text' },
				{ status: 'done', agentRunId: 'a3', resultText: 'answer', file: { path: '/a.md' } },
				{ status: 'failed', agentRunId: 'a4', resultText: 'late failure' },
				{ status: 'done', agentRunId: 'a5', resultText: null },
			],
		});
		assert.equal(out.result, 'answer');
		assert.deepEqual(out.file, { path: '/a.md' });
		assert.equal(out.runId, 'r1');
	});
	it('is null, not absent, when nothing finished', () => {
		const out = h.deriveResult({ id: 'r', status: 'failed', steps: [] });
		assert.equal(out.result, null);
		assert.equal(out.file, null);
		assert.equal(out.finishedAt, null);
	});
});

describe('waiting', () => {
	it('stops on terminal statuses and on waiting, not on running', () => {
		for (const s of ['succeeded', 'failed', 'cancelled', 'quota_exceeded', 'waiting']) {
			assert.equal(h.shouldStopWaiting(s), true, s);
		}
		assert.equal(h.shouldStopWaiting('running'), false);
		assert.equal(h.shouldStopWaiting(undefined), false);
	});
	it('polls until the run is terminal, sleeping between checks', async () => {
		const statuses = ['running', 'running', 'succeeded'];
		let polls = 0;
		const slept = [];
		const { run, timedOut } = await h.waitForRun(async () => ({ status: statuses[polls++] }), {
			timeoutMs: 60000,
			intervalMs: 1000,
			sleep: async (ms) => void slept.push(ms),
		});
		assert.equal(run.status, 'succeeded');
		assert.equal(timedOut, false);
		assert.deepEqual(slept, [1000, 1000]);
	});
	it('stops on waiting without polling further', async () => {
		let polls = 0;
		const { run } = await h.waitForRun(async () => (polls++, { status: 'waiting' }), {
			timeoutMs: 1000,
			intervalMs: 100,
			sleep: async () => assert.fail('must not sleep'),
		});
		assert.equal(run.status, 'waiting');
		assert.equal(polls, 1);
	});
	it('times out with the last status instead of throwing', async () => {
		let clock = 0;
		const { run, timedOut } = await h.waitForRun(async () => ({ status: 'running' }), {
			timeoutMs: 3000,
			intervalMs: 1000,
			now: () => clock,
			sleep: async (ms) => void (clock += ms),
		});
		assert.equal(timedOut, true);
		assert.equal(run.status, 'running');
		assert.ok(clock <= 3000);
	});
});

describe('input limit', () => {
	it('accepts 4000 characters and refuses 4001 with a clear message', () => {
		h.assertInputLength('a'.repeat(4000));
		assert.throws(() => h.assertInputLength('a'.repeat(4001)), /4001 characters.*at most 4000/);
	});
});

describe('collectPages', () => {
	const pages = (total, size) => async (page, pageSize) => {
		const all = Array.from({ length: total }, (_, i) => i);
		const rows = all.slice(page * pageSize, page * pageSize + pageSize);
		return { rows, hasNextPage: (page + 1) * pageSize < total };
	};
	it('returns everything when no limit', async () => {
		assert.equal((await h.collectPages(pages(120), undefined)).length, 120);
	});
	it('honours a limit above one page with the same page size throughout, and no row twice', async () => {
		const sizes = [];
		const fetch = pages(500);
		const rows = await h.collectPages(async (p, s) => (sizes.push(s), fetch(p, s)), 70);
		// The API's offset is page * pageSize: a smaller second page would start at row 20, not 50.
		assert.deepEqual(sizes, [50, 50]);
		assert.deepEqual(rows, Array.from({ length: 70 }, (_, i) => i));
	});
	it('asks for a page as small as the limit when that is under 50', async () => {
		const sizes = [];
		const fetch = pages(500);
		const rows = await h.collectPages(async (p, s) => (sizes.push(s), fetch(p, s)), 7);
		assert.deepEqual(sizes, [7]);
		assert.deepEqual(rows, [0, 1, 2, 3, 4, 5, 6]);
	});
	it('stops when the API has no next page', async () => {
		assert.equal((await h.collectPages(pages(3), 100)).length, 3);
	});
});

describe('stripGraph', () => {
	it('drops the canvas unless asked', () => {
		assert.equal('graph' in h.stripGraph({ id: 1, graph: {} }, false), false);
		assert.equal('graph' in h.stripGraph({ id: 1, graph: {} }, true), true);
	});
});

describe('workflowApproval requests', () => {
	it('decide defaults to a rejection body and names the input item', async () => {
		const ctx = context(
			{ workflowId: 'w', runId: 'r', nodeId: 'n', decision: 'reject' },
			() => ({ status: 'running' }),
		);
		const out = await decide.execute.call(ctx, 3);
		assert.deepEqual(ctx.calls[0].body, { approved: false });
		assert.match(ctx.calls[0].url, /\/api\/workflows\/w\/runs\/r\/steps\/n\/decision$/);
		assert.deepEqual(out[0].pairedItem, { item: 3 });
	});
	it('decide approve sends approved true', async () => {
		const ctx = context({ workflowId: 'w', runId: 'r', nodeId: 'n', decision: 'approve' }, () => ({}));
		await decide.execute.call(ctx, 0);
		assert.deepEqual(ctx.calls[0].body, { approved: true });
	});
	it('answerInput refuses an over-long answer before any request', async () => {
		const ctx = context(
			{
				workflowId: 'w',
				runId: 'r',
				nodeId: 'n',
				answers: { answer: [{ text: 'a'.repeat(4001) }] },
			},
			() => ({}),
		);
		await assert.rejects(() => answerInput.execute.call(ctx, 0), /at most 4000/);
		assert.equal(ctx.calls.length, 0);
	});
	it('answerInput sends the answers in order', async () => {
		const ctx = context(
			{ workflowId: 'w', runId: 'r', nodeId: 'n', answers: { answer: [{ text: 'a' }, { text: 'b' }] } },
			() => ({ status: 'running' }),
		);
		await answerInput.execute.call(ctx, 0);
		assert.deepEqual(ctx.calls[0].body, { answers: ['a', 'b'] });
	});
});
