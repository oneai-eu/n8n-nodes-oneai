import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { NodeOperationError, sleep } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import {
	assertInputLength,
	stripGraph,
	waitForRun,
	waitSettings,
	WORKFLOW_INPUT_MAX_LENGTH,
	WORKFLOW_INPUT_TRUST_WARNING,
	workflowIdProperty,
} from './helpers';
import type { WorkflowRun } from './helpers';

/**
 * `POST /api/workflows/{workflowId}/runs` starts a run and returns `{ runId }` at once. Each run
 * costs money and a workflow allows three runs at a time (a fourth is answered 409, and that is
 * surfaced as the error it is, not retried).
 */
export const description: INodeProperties[] = [
	workflowIdProperty('workflow', 'run'),
	{
		displayName: 'Input',
		name: 'input',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		description: `WARNING: ${WORKFLOW_INPUT_TRUST_WARNING} The text is handed to the workflow. At most ${WORKFLOW_INPUT_MAX_LENGTH} characters.`,
		displayOptions: { show: { resource: ['workflow'], operation: ['run'] } },
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['workflow'], operation: ['run'] } },
		options: [
			{
				displayName: 'Include Canvas',
				name: 'includeCanvas',
				type: 'boolean',
				default: false,
				description:
					'Whether to keep the workflow canvas (`graph`) in the output of a finished run. Only applies with Wait For Completion.',
			},
			{
				displayName: 'Poll Interval (Seconds)',
				name: 'pollInterval',
				type: 'number',
				default: 5,
				typeOptions: { minValue: 1 },
				description: 'Seconds between status checks while waiting for the run',
			},
			{
				displayName: 'Timeout (Seconds)',
				name: 'timeout',
				type: 'number',
				default: 300,
				typeOptions: { minValue: 1 },
				description:
					'Longest time to wait for the run. On timeout the run keeps going on oneAI and the output reports its current status with `timedOut: true`.',
			},
			{
				displayName: 'Wait For Completion',
				name: 'waitForCompletion',
				type: 'boolean',
				default: false,
				description:
					'Whether to poll until the run has finished or is waiting for a person (an approval or input step). Without it only the run ID is returned.',
			},
		],
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const workflowId = this.getNodeParameter('workflowId', index) as string;
	const input = this.getNodeParameter('input', index, '') as string;
	const options = this.getNodeParameter('options', index, {}) as {
		includeCanvas?: boolean;
		pollInterval?: number;
		timeout?: number;
		waitForCompletion?: boolean;
	};

	assertInputLength(input);

	// Checked BEFORE the run starts: a refusal afterwards would leave a paid run behind.
	let wait: { timeoutMs: number; intervalMs: number } | undefined;
	if (options.waitForCompletion) {
		try {
			wait = waitSettings(options.timeout ?? 300, options.pollInterval ?? 5);
		} catch (error) {
			throw new NodeOperationError(this.getNode(), (error as Error).message, { itemIndex: index });
		}
	}

	const wf = encodeURIComponent(workflowId);
	const body: { input?: string } = {};
	if (input !== '') body.input = input;
	const started = await oneAiApiRequest.call(this, {
		method: 'POST',
		endpoint: `/api/workflows/${wf}/runs`,
		body,
	});
	const runId = started.runId as string;

	if (!wait) {
		return [{ json: { runId, workflowId }, pairedItem: { item: index } }];
	}

	let waited: { run: WorkflowRun; timedOut: boolean; cancelled: boolean };
	try {
		waited = await waitForRun(
			async () =>
				(await oneAiApiRequest.call(this, {
					method: 'GET',
					endpoint: `/api/workflows/${wf}/runs/${encodeURIComponent(runId)}`,
				})) as WorkflowRun,
			{
				...wait,
				sleep,
				isCancelled: () => this.getExecutionCancelSignal?.()?.aborted === true,
			},
		);
	} catch (error) {
		// The run exists and goes on costing money. Name it, so that nobody starts a second one.
		// The IDs are fields of the error rather than only words in its message. n8n's error UI
		// reads `httpCode` and `description` from the top-level error, not from its cause, so both
		// are carried over from the original, which also stays as the cause.
		const original = error instanceof Error ? error : new Error(String(error));
		const carried = original as Error & { httpCode?: string; description?: string | null };
		const ids = `runId: ${runId}, workflowId: ${workflowId}`;
		const wrapped = new NodeOperationError(
			this.getNode(),
			`${original.message} The run ${runId} of workflow ${workflowId} was already started and may still be running. Do not start another: read it with Workflow > Get Run.`,
			{
				itemIndex: index,
				description: carried.description ? `${carried.description} (${ids})` : ids,
			},
		);
		if (carried.httpCode !== undefined) Object.assign(wrapped, { httpCode: carried.httpCode });
		wrapped.cause = original;
		throw wrapped;
	}

	return [
		{
			json: {
				// `runId` as without waiting, so the next node can read the same field either way.
				runId,
				...stripGraph(waited.run, options.includeCanvas === true),
				workflowId,
				timedOut: waited.timedOut,
				// The n8n execution was stopped. Not the run's own `status: 'cancelled'`.
				executionCancelled: waited.cancelled,
			},
			pairedItem: { item: index },
		},
	];
}
