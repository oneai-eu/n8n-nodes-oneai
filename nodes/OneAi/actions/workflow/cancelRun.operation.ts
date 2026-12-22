import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import { workflowIdProperty } from './helpers';

/** `POST /api/workflows/{workflowId}/runs/{runId}/cancel` - stops a running run. */
export const description: INodeProperties[] = [
	workflowIdProperty('workflow', 'cancelRun'),
	{
		displayName: 'Run ID',
		name: 'runId',
		type: 'string',
		required: true,
		default: '',
		description: 'The run to stop. A run that already finished cannot be cancelled.',
		displayOptions: { show: { resource: ['workflow'], operation: ['cancelRun'] } },
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const workflowId = this.getNodeParameter('workflowId', index) as string;
	const runId = this.getNodeParameter('runId', index) as string;

	const response = await oneAiApiRequest.call(this, {
		method: 'POST',
		endpoint: `/api/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}/cancel`,
	});

	return [{ json: { ...response, workflowId, runId }, pairedItem: { item: index } }];
}
