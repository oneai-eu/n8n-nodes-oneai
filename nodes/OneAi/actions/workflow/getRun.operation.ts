import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import { stripGraph, workflowIdProperty } from './helpers';
import type { WorkflowRun } from './helpers';

/**
 * `GET /api/workflows/{workflowId}/runs/{runId}`. oneAI keeps only the 20 newest finished runs of
 * a workflow, so an old run ID answers 404.
 */
export const description: INodeProperties[] = [
	workflowIdProperty('workflow', 'getRun'),
	{
		displayName: 'Run ID',
		name: 'runId',
		type: 'string',
		required: true,
		default: '',
		description: 'The run ID returned by Run. oneAI keeps only the 20 newest finished runs.',
		displayOptions: { show: { resource: ['workflow'], operation: ['getRun'] } },
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['workflow'], operation: ['getRun'] } },
		options: [
			{
				displayName: 'Include Canvas',
				name: 'includeCanvas',
				type: 'boolean',
				default: false,
				description: 'Whether to keep the workflow canvas (`graph`) in the output',
			},
		],
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const workflowId = this.getNodeParameter('workflowId', index) as string;
	const runId = this.getNodeParameter('runId', index) as string;
	const options = this.getNodeParameter('options', index, {}) as { includeCanvas?: boolean };

	const run = (await oneAiApiRequest.call(this, {
		method: 'GET',
		endpoint: `/api/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}`,
	})) as WorkflowRun;

	return [
		{
			json: stripGraph(run, options.includeCanvas === true),
			pairedItem: { item: index },
		},
	];
}
