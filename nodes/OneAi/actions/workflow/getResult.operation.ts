import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import { deriveResult, workflowIdProperty } from './helpers';
import type { WorkflowRun } from './helpers';

/**
 * Same endpoint as `getRun`, reduced client-side. The API has no "result" field; see
 * `deriveResult` for the rule, and UNKNOWN U1 of the 0.4.0 proposal for what is still unproven.
 */
export const description: INodeProperties[] = [
	workflowIdProperty('workflow', 'getResult'),
	{
		displayName: 'Run ID',
		name: 'runId',
		type: 'string',
		required: true,
		default: '',
		description:
			'The run ID returned by Run. The result is the answer of the last finished agent step (null if none answered), plus the file of a Create File step. oneAI keeps only the 20 newest finished runs.',
		displayOptions: { show: { resource: ['workflow'], operation: ['getResult'] } },
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const workflowId = this.getNodeParameter('workflowId', index) as string;
	const runId = this.getNodeParameter('runId', index) as string;

	const run = (await oneAiApiRequest.call(this, {
		method: 'GET',
		endpoint: `/api/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}`,
	})) as WorkflowRun;

	return [{ json: deriveResult(run), pairedItem: { item: index } }];
}
