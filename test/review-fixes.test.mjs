// Runs against the BUILT node (`dist/`): `npm test`. The cases a code review of 0.4.0 found.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const actions = '../dist/nodes/OneAi/actions';
const h = require(`${actions}/workflow/helpers.js`);
const run = require(`${actions}/workflow/run.operation.js`);
const decide = require(`${actions}/workflowApproval/decide.operation.js`);
const del = require(`${actions}/dataset/delete.operation.js`);
const { oneAiApiRequest, oneAiApiRequestRaw } = require('../dist/nodes/OneAi/transport/index.js');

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
				return respond(options, calls.length);
			},
		},
	};
}

describe('waiting for a run', () => {
	it('waits the Timeout out when the Poll Interval is longer than it, instead of giving up at once', async () => {
		let clock = 0;
		const slept = [];
		let polls = 0;
		const { run: last, timedOut } = await h.waitForRun(async () => (polls++, { status: 'running' }), {
			timeoutMs: 60_000,
			intervalMs: 120_000,
			now: () => clock,
			sleep: async (ms) => (slept.push(ms), (clock += ms)),
		});
		assert.deepEqual(slept, [60_000]);
		assert.equal(polls, 2, 'it reads the run once more after the last sleep');
		assert.equal(timedOut, true);
		assert.equal(last.status, 'running');
	});

	it('sees a run that finished during that last sleep', async () => {
		let clock = 0;
		const statuses = ['running', 'succeeded'];
		let polls = 0;
		const out = await h.waitForRun(async () => ({ status: statuses[polls++] }), {
			timeoutMs: 5000,
			intervalMs: 60_000,
			now: () => clock,
			sleep: async (ms) => (clock += ms),
		});
		assert.equal(out.timedOut, false);
		assert.equal(out.run.status, 'succeeded');
	});

	it('refuses a Timeout or Poll Interval that is not a positive number', () => {
		for (const bad of [Number.NaN, 0, -5, 'abc', Infinity]) {
			assert.throws(() => h.waitSettings(bad, 5), /Timeout/, String(bad));
			assert.throws(() => h.waitSettings(60, bad), /Poll Interval/, String(bad));
		}
		assert.deepEqual(h.waitSettings('60', '2'), { timeoutMs: 60_000, intervalMs: 2000 });
	});

	it('does not poll for ever on a NaN that reaches it directly', async () => {
		await assert.rejects(
			h.waitForRun(async () => ({ status: 'running' }), {
				timeoutMs: Number.NaN,
				intervalMs: 1000,
				sleep: async () => assert.fail('must not sleep'),
			}),
			/finite/,
		);
	});

	it('stops polling once the execution is cancelled', async () => {
		let polls = 0;
		const out = await h.waitForRun(async () => (polls++, { status: 'running' }), {
			timeoutMs: 3_600_000,
			intervalMs: 1000,
			isCancelled: () => true,
			sleep: async () => assert.fail('must not sleep'),
		});
		assert.equal(polls, 1);
		assert.equal(out.run.status, 'running');
	});
});

describe('Workflow > Run with Wait For Completion', () => {
	const params = (options) => ({ workflowId: 'w1', input: 'hi', options });

	it('names the run in the error when a status poll fails after the start', async () => {
		const ctx = context(params({ waitForCompletion: true, timeout: 60, pollInterval: 1 }), (options, call) => {
			if (call === 1) return { runId: 'run-42' };
			throw Object.assign(new Error('refused'), { httpCode: '400' });
		});
		await assert.rejects(
			run.execute.call(ctx, 0),
			(error) => /run-42/.test(error.message) && /Do not start another/.test(error.message),
		);
	});

	it('returns runId beside the finished run, as it does without waiting', async () => {
		const ctx = context(params({ waitForCompletion: true, timeout: 60, pollInterval: 1 }), (options, call) =>
			call === 1 ? { runId: 'run-7' } : { id: 'run-7', status: 'succeeded', steps: [] },
		);
		const [row] = await run.execute.call(ctx, 2);
		assert.equal(row.json.runId, 'run-7');
		assert.equal(row.json.id, 'run-7');
		assert.equal(row.json.timedOut, false);
		assert.deepEqual(row.pairedItem, { item: 2 });
	});

	it('refuses a bad Timeout before the run is started', async () => {
		const ctx = context(params({ waitForCompletion: true, timeout: 'abc' }), () => ({ runId: 'x' }));
		await assert.rejects(run.execute.call(ctx, 0), /Timeout/);
		assert.equal(ctx.calls.length, 0, 'no run was started');
	});
});

describe('Workflow Approval > Decide', () => {
	for (const value of ['Approve', 'approved', 'true', '', undefined, 'APPROVE']) {
		it(`refuses ${JSON.stringify(value)} instead of reading it as a rejection`, async () => {
			const ctx = context({ workflowId: 'w', runId: 'r', nodeId: 'n', decision: value }, () => ({}));
			await assert.rejects(decide.execute.call(ctx, 0), /"approve" or "reject"/);
			assert.equal(ctx.calls.length, 0, 'nothing was sent');
		});
	}
});

describe('Dataset > Delete cannot reach the space', () => {
	it('refuses a table name that is a path, before any request', async () => {
		for (const name of ['..', '.', '../x', 'a/b', 'a\\b']) {
			assert.throws(() => del.assertConfirmed(name, name), /not a table name/, name);
			const ctx = context({ spaceId: 's', tableName: name, confirmTableName: name }, () => ({}));
			await assert.rejects(del.execute.call(ctx, 0), /not a table name/);
			assert.equal(ctx.calls.length, 0);
		}
	});

	it('still deletes an ordinary table, dots and spaces inside the name included', async () => {
		assert.doesNotThrow(() => del.assertConfirmed('sales.2026 q1', 'sales.2026 q1'));
	});
});

describe('the transport refuses a dotted path segment', () => {
	for (const endpoint of ['/api/spaces/s/tables/..', '/api/spaces/../tables/x', '/api/spaces/s/tables/%2e%2e', '/api/./x']) {
		it(`sends nothing to ${endpoint}`, async () => {
			const ctx = context({}, () => ({}));
			await assert.rejects(oneAiApiRequest.call(ctx, { method: 'DELETE', endpoint }), /"\.\." or "\."|"\." or "\.\."/);
			assert.equal(ctx.calls.length, 0);
		});
	}

	it('also guards the raw download', async () => {
		const ctx = context({}, () => ({}));
		await assert.rejects(oneAiApiRequestRaw.call(ctx, { method: 'GET', endpoint: '/api/files/..' }), /different endpoint/);
		assert.equal(ctx.calls.length, 0);
	});

	it('lets an ordinary endpoint through, query string included', async () => {
		const ctx = context({}, () => ({ ok: true }));
		await oneAiApiRequest.call(ctx, { method: 'GET', endpoint: '/api/spaces/s/files?folder=../x' });
		assert.equal(ctx.calls.length, 1);
	});
});

describe('the reason of a refused download', () => {
	it('is read from oneAI\'s own error shape, not shown as raw JSON', async () => {
		const body = new TextEncoder().encode(
			JSON.stringify({ status: 403, errorMessage: 'You may not read this file.', code: 'forbidden' }),
		).buffer;
		const ctx = context({}, () => ({ statusCode: 403, headers: {}, body }));
		await assert.rejects(
			oneAiApiRequestRaw.call(ctx, { method: 'GET', endpoint: '/api/files/download' }),
			(error) => error.message === 'You may not read this file.',
		);
	});
});
