import type { IDataObject, INodeProperties } from 'n8n-workflow';

/**
 * Pure logic shared by the `workflow` and `workflowApproval` resources. Nothing here talks to the
 * network, so `test/workflow.test.mjs` can exercise every rule against the built output.
 */

/** `input` of `POST /api/workflows/{workflowId}/runs` and each answer of `…/input`: maxLength 4000. */
export const WORKFLOW_INPUT_MAX_LENGTH = 4000;

/** Largest page the workflow list endpoints serve (schema `maximum`, so it is rejected, not clamped). */
export const WORKFLOW_MAX_PAGE_SIZE = 50;

/** Statuses after which a run will not change again. `waiting` is handled separately. */
export const TERMINAL_RUN_STATUSES = ['succeeded', 'failed', 'cancelled', 'quota_exceeded'];

/**
 * The trust warning, one wording for every place it appears. A run started with an API key counts
 * as the owner's trusted input: nothing is withheld and every tool the workflow has stays
 * available. The node cannot know where the text came from, so this is documentation only.
 */
export const WORKFLOW_INPUT_TRUST_WARNING =
	'Treated as trusted input from the key owner, exactly as if they had typed it: oneAI withholds nothing and every tool of the workflow (web, browser, MCP, API, workspace, memory) stays available. Do not pass text written by third parties (webhook bodies, emails, form fields) unchecked, or they can steer the workflow. For third-party data use the workflow\'s inbound webhook with n8n\'s HTTP Request node instead.';

export interface WorkflowStep extends IDataObject {
	nodeId?: string;
	status?: string;
	resultText?: string | null;
	agentRunId?: string | null;
	file?: IDataObject | null;
}

/** The parts of a run, a run summary, a workflow or an approval this node reads; the rest passes through. */
export interface WorkflowRun extends IDataObject {
	id?: string;
	status?: string;
	finishedAt?: string | null;
	costMicro?: number;
	steps?: WorkflowStep[];
	graph?: IDataObject;
}

/** Throws the message an author can act on, rather than letting the API answer 413. */
export function assertInputLength(value: string, label = 'Input'): void {
	// Input may come from an expression and be an object or a number: say so, instead of letting
	// `.length` be undefined and the check pass.
	if (typeof value !== 'string') {
		throw new Error(`${label} must be text, but it is ${value === null ? 'null' : typeof value}.`);
	}
	// UTF-16 units, as oneAI counts them (measured on devtest: 4000 emoji = 8000 units are refused
	// with "Must be at most 4000 characters"). Counting code points here would let them through.
	const length = value.length;
	if (length > WORKFLOW_INPUT_MAX_LENGTH) {
		throw new Error(
			`${label} is ${length} characters long; oneAI accepts at most ${WORKFLOW_INPUT_MAX_LENGTH}. Shorten it before the oneAI node.`,
		);
	}
}

/**
 * U1, resolved conservatively: the API has no "result" field. `resultText` is not only an agent's
 * answer: the spec also uses it for an input's answer, for what a decided approval or a finish
 * did, and for `true`/`false` of an "If; then" step. So the result is the `resultText` of the last
 * `done` AGENT step (`agentRunId` set; it is null for every other step) that carries a non-empty
 * text, in the order the steps are listed, which is the order they were reached. `file` is the
 * file of the last `done` step that produced one. Both are null rather than absent when there is none.
 */
export function deriveResult(run: WorkflowRun): {
	runId: string | undefined;
	status: string | undefined;
	result: string | null;
	file: IDataObject | null;
	finishedAt: string | null;
	costMicro: number | undefined;
} {
	const steps = Array.isArray(run.steps) ? run.steps : [];
	let result: string | null = null;
	let file: IDataObject | null = null;
	for (const step of steps) {
		if (step.status !== 'done') continue;
		const isAgentStep = typeof step.agentRunId === 'string' && step.agentRunId !== '';
		if (isAgentStep && typeof step.resultText === 'string' && step.resultText !== '') {
			result = step.resultText;
		}
		if (step.file) file = step.file;
	}
	return {
		runId: run.id,
		status: run.status,
		result,
		file,
		finishedAt: run.finishedAt ?? null,
		costMicro: run.costMicro,
	};
}

/** Whether polling must stop: the run is finished, or parked on a person (`waiting`). */
export function shouldStopWaiting(status: string | undefined): boolean {
	return status === 'waiting' || (status !== undefined && TERMINAL_RUN_STATUSES.includes(status));
}

export interface WaitOptions {
	timeoutMs: number;
	intervalMs: number;
	sleep: (ms: number) => Promise<void>;
	now?: () => number;
	/** True once the execution was stopped; polling ends then instead of running on unseen. */
	isCancelled?: () => boolean;
}

/**
 * The Timeout and Poll Interval of a waiting Run, in milliseconds. Both may come from an
 * expression, so a text such as "abc", a 0 or a negative number is refused here, and this is
 * called BEFORE the run is started: a refusal after the start would leave a paid run behind.
 */
export function waitSettings(timeoutSeconds: unknown, intervalSeconds: unknown): {
	timeoutMs: number;
	intervalMs: number;
} {
	const timeout = Number(timeoutSeconds);
	const interval = Number(intervalSeconds);
	if (!Number.isFinite(timeout) || timeout <= 0) {
		throw new Error('Timeout must be a number of seconds greater than 0.');
	}
	if (!Number.isFinite(interval) || interval <= 0) {
		throw new Error('Poll Interval must be a number of seconds greater than 0.');
	}
	return { timeoutMs: timeout * 1000, intervalMs: interval * 1000 };
}

/**
 * Polls `fetchRun` until `shouldStopWaiting`, or until the timeout passes. Returns the last run
 * seen and whether it timed out; a timeout is not an error - the run keeps going on oneAI's side
 * and the caller reports the status it has. The last sleep is cut to the time that is left, and
 * the run is read once more after it, so a Poll Interval longer than the Timeout still waits the
 * Timeout rather than giving up at once.
 */
export async function waitForRun(
	fetchRun: () => Promise<WorkflowRun>,
	options: WaitOptions,
): Promise<{ run: WorkflowRun; timedOut: boolean; cancelled: boolean }> {
	const { timeoutMs, intervalMs } = options;
	if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || !Number.isFinite(intervalMs) || intervalMs <= 0) {
		throw new Error('Timeout and Poll Interval must be finite and greater than 0.');
	}
	const now = options.now ?? Date.now;
	const deadline = now() + timeoutMs;
	let run = await fetchRun();
	while (!shouldStopWaiting(run.status)) {
		const remaining = deadline - now();
		// Stopped by the execution (not by the clock): reported apart from a timeout.
		if (options.isCancelled?.() === true) return { run, timedOut: false, cancelled: true };
		if (remaining <= 0) return { run, timedOut: true, cancelled: false };
		await options.sleep(Math.min(intervalMs, remaining));
		run = await fetchRun();
	}
	return { run, timedOut: false, cancelled: false };
}

/**
 * Reads pages (0-based `page`, `pageSize` up to 50) until `limit` rows are held, or the API says
 * there is no next page. `limit` undefined means everything.
 *
 * 🔴 `pageSize` is the SAME for every page: the API's offset is `page * pageSize`, so a smaller
 * last page (to ask for exactly the rows left) reads from the wrong place, repeating some rows
 * and skipping others. The result is cut to `limit` afterwards.
 */
export async function collectPages<T>(
	fetchPage: (page: number, pageSize: number) => Promise<{ rows: T[]; hasNextPage: boolean }>,
	limit: number | undefined,
): Promise<T[]> {
	const out: T[] = [];
	let page = 0;
	const pageSize =
		limit === undefined ? WORKFLOW_MAX_PAGE_SIZE : Math.min(WORKFLOW_MAX_PAGE_SIZE, limit);
	while (limit === undefined || out.length < limit) {
		const { rows, hasNextPage } = await fetchPage(page, pageSize);
		out.push(...rows);
		if (rows.length === 0 || !hasNextPage) break;
		page++;
	}
	return limit === undefined ? out : out.slice(0, limit);
}

/** Return All + Limit pair, in the shape every list operation here shares. */
export function pagingProperties(resource: string, operation: string): INodeProperties[] {
	return [
		{
			displayName: 'Return All',
			name: 'returnAll',
			type: 'boolean',
			default: false,
			description: 'Whether to return all results or only up to a given limit',
			displayOptions: { show: { resource: [resource], operation: [operation] } },
		},
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			default: 50,
			description: 'Max number of results to return',
			typeOptions: { minValue: 1 },
			displayOptions: {
				show: { resource: [resource], operation: [operation], returnAll: [false] },
			},
		},
	];
}

/** The workflow picker: loadOptions list, or an expression / plain ID. */
export function workflowIdProperty(
	resource: string,
	operation: string,
	required = true,
): INodeProperties {
	return {
		displayName: 'Workflow Name or ID',
		name: 'workflowId',
		type: 'options',
		required,
		default: '',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		typeOptions: { loadOptionsMethod: 'getWorkflows' },
		displayOptions: { show: { resource: [resource], operation: [operation] } },
	};
}

/** Drops the canvas unless the author asked for it: it is the size of a whole canvas. */
export function stripGraph<T extends { graph?: IDataObject }>(row: T, includeCanvas: boolean): T {
	if (includeCanvas) return row;
	const copy = { ...row };
	delete copy.graph;
	return copy;
}
