import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import { stripGraph, workflowIdProperty } from './helpers';
import type { Workflow } from './types';

/** `GET /api/workflows/{workflowId}` - one workflow: its state, tags and next scheduled run. */
export const description: INodeProperties[] = [
	workflowIdProperty('workflow', 'get'),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['workflow'], operation: ['get'] } },
		options: [
			{
				displayName: 'Include Canvas',
				name: 'includeCanvas',
				type: 'boolean',
				default: false,
				description: 'Whether to keep the workflow canvas (`graph`) in the item. It is the size of a whole canvas.',
			},
		],
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const workflowId = this.getNodeParameter('workflowId', index) as string;
	const options = this.getNodeParameter('options', index, {}) as { includeCanvas?: boolean };

	const workflow = (await oneAiApiRequest.call(this, {
		method: 'GET',
		endpoint: `/api/workflows/${encodeURIComponent(workflowId)}`,
	})) as unknown as Workflow;

	return [
		{
			json: stripGraph(workflow, options.includeCanvas === true),
			pairedItem: { item: index },
		},
	];
}
