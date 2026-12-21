import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { sleep } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import {
	assertInputLength,
	stripGraph,
	waitForRun,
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

	const wf = encodeURIComponent(workflowId);
	const body: { input?: string } = {};
	if (input !== '') body.input = input;
	const started = await oneAiApiRequest.call(this, {
		method: 'POST',
		endpoint: `/api/workflows/${wf}/runs`,
		body,
	});
	const runId = started.runId as string;

	if (!options.waitForCompletion) {
		return [{ json: { runId, workflowId }, pairedItem: { item: index } }];
	}

	const { run, timedOut } = await waitForRun(
		async () =>
			(await oneAiApiRequest.call(this, {
				method: 'GET',
				endpoint: `/api/workflows/${wf}/runs/${encodeURIComponent(runId)}`,
			})) as WorkflowRun,
		{
			timeoutMs: (options.timeout ?? 300) * 1000,
			intervalMs: (options.pollInterval ?? 5) * 1000,
			sleep,
		},
	);

	return [
		{
			json: { ...stripGraph(run, options.includeCanvas === true), workflowId, timedOut },
			pairedItem: { item: index },
		},
	];
}
