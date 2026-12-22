// Runs against the BUILT node (`dist/`): `npm test`. The cases the third review of 0.4.0 found.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const actions = '../dist/nodes/OneAi/actions';
const h = require(`${actions}/workflow/helpers.js`);
const run = require(`${actions}/workflow/run.operation.js`);

const NODE = { id: 'n', name: 'oneAI', type: 'oneAi', typeVersion: 1, position: [0, 0], parameters: {} };

function context(parameters, respond, cancelled = () => false) {
	const calls = [];
	return {
		calls,
		getCredentials: async () => ({ url: 'https://oneai.example' }),
		getNode: () => NODE,
		getNodeParameter: (name, _i, fallback) => parameters[name] ?? fallback,
		getExecutionCancelSignal: () => ({ get aborted() { return cancelled(); } }),
		logger: { warn: () => {} },
		helpers: {
			httpRequestWithAuthentication: async (_t, options) => {
				calls.push(options);
				return respond(options, calls.length);
			},
		},
	};
}

describe('Get Result takes only what an agent answered', () => {
	const agent = (resultText, extra = {}) => ({ status: 'done', agentRunId: 'ar', resultText, ...extra });

	it('ignores the true/false of an If step that comes last', () => {
		const out = h.deriveResult({
			id: 'r',
			status: 'succeeded',
			steps: [agent('the answer'), { status: 'done', agentRunId: null, resultText: 'true' }],
		});
		assert.equal(out.result, 'the answer');
	});

	it('ignores an approval, an input answer and a finish', () => {
		const out = h.deriveResult({
			id: 'r',
			status: 'succeeded',
			steps: [
				agent('summary'),
				{ status: 'done', agentRunId: null, kind: 'approval', resultText: 'approved by Dana' },
				{ status: 'done', agentRunId: null, resultText: 'my typed answer' },
				{ status: 'done', agentRunId: null, resultText: 'finished' },
			],
		});
		assert.equal(out.result, 'summary');
	});

	it('is null when no agent step produced text, rather than the text of another kind of step', () => {
		const out = h.deriveResult({
			id: 'r',
			status: 'succeeded',
			steps: [{ status: 'done', agentRunId: null, resultText: 'false' }],
		});
		assert.equal(out.result, null);
	});

	it('still returns the file of any done step', () => {
		const out = h.deriveResult({
			id: 'r',
			status: 'succeeded',
			steps: [agent('x'), { status: 'done', agentRunId: null, resultText: null, file: { path: '/f.md' } }],
		});
		assert.deepEqual(out.file, { path: '/f.md' });
		assert.equal(out.result, 'x');
	});
});

describe('input length counts UTF-16 units, as oneAI does', () => {
	it('refuses 4000 emoji (8000 units): oneAI answers "Must be at most 4000 characters" (devtest, img96)', () => {
		assert.throws(() => h.assertInputLength('😀'.repeat(4000)), /8000 characters/);
	});
	it('accepts exactly 4000 units and 2000 emoji', () => {
		assert.doesNotThrow(() => h.assertInputLength('a'.repeat(4000)));
		assert.doesNotThrow(() => h.assertInputLength('😀'.repeat(2000)));
	});
});

describe('input that is not text', () => {
	it('is refused with a clear message instead of passing the length check', () => {
		for (const bad of [{ a: 1 }, 42, null, undefined]) {
			assert.throws(() => h.assertInputLength(bad), /must be text/, String(bad));
		}
	});
});

describe('waiting reports a cancellation apart from a timeout', () => {
	it('returns cancelled, not timedOut', async () => {
		const out = await h.waitForRun(async () => ({ status: 'running' }), {
			timeoutMs: 3_600_000,
			intervalMs: 1000,
			isCancelled: () => true,
			sleep: async () => assert.fail('must not sleep'),
		});
		assert.equal(out.cancelled, true);
		assert.equal(out.timedOut, false);
	});
	it('a plain timeout is not a cancellation', async () => {
		let clock = 0;
		const out = await h.waitForRun(async () => ({ status: 'running' }), {
			timeoutMs: 1000,
			intervalMs: 1000,
			now: () => clock,
			sleep: async (ms) => (clock += ms),
		});
		assert.equal(out.timedOut, true);
		assert.equal(out.cancelled, false);
	});
	it('Run carries both flags in its output', async () => {
		const ctx = context(
			{ workflowId: 'w1', input: 'hi', options: { waitForCompletion: true, timeout: 30, pollInterval: 1 } },
			(o) => (o.method === 'POST' ? { runId: 'r9' } : { id: 'r9', status: 'running', steps: [] }),
			() => true,
		);
		const [row] = await run.execute.call(ctx, 0);
		assert.equal(row.json.executionCancelled, true);
		assert.equal('cancelled' in row.json, false, 'the old field name is gone');
		assert.equal(row.json.timedOut, false);
		assert.equal(row.json.runId, 'r9');
	});
});

describe('a failed status poll keeps the original error and the IDs', () => {
	it('sets the cause and names run and workflow in the description', async () => {
		const ctx = context(
			{ workflowId: 'w1', input: 'hi', options: { waitForCompletion: true, timeout: 30, pollInterval: 1 } },
			(o) => {
				if (o.method === 'POST') return { runId: 'r7' };
				throw Object.assign(new Error('boom'), { httpCode: '502', description: 'upstream said no' });
			},
		);
		await assert.rejects(run.execute.call(ctx, 0), (error) => {
			assert.equal(error.httpCode, '502', 'httpCode is on the top-level error');
			assert.match(String(error.description), /upstream said no/);
			assert.match(error.message, /r7/);
			assert.match(String(error.description), /runId: r7/);
			assert.match(String(error.description), /workflowId: w1/);
			assert.ok(error.cause instanceof Error);
			return true;
		});
	});
});
