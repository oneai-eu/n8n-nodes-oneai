import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import { workflowIdProperty } from './helpers';
import type { WorkflowSpending } from './types';

/**
 * `GET /api/workflows/{workflowId}/spending` - the most one run may cost, for the workflow and for
 * each of its agents, with the median of what recent runs really cost.
 *
 * Every amount is in micro-cents of what the organization is charged: 100,000,000 is one euro.
 */
export const description: INodeProperties[] = [
	workflowIdProperty('workflow', 'getSpending'),
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const workflowId = this.getNodeParameter('workflowId', index) as string;

	const spending = (await oneAiApiRequest.call(this, {
		method: 'GET',
		endpoint: `/api/workflows/${encodeURIComponent(workflowId)}/spending`,
	})) as unknown as WorkflowSpending;

	return [{ json: { workflowId, ...spending }, pairedItem: { item: index } }];
}
