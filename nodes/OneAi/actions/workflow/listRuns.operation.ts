import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import { collectPages, pagingProperties, workflowIdProperty } from './helpers';
import type { Paged, WorkflowRunSummary } from './helpers';

/** `GET /api/workflows/{workflowId}/runs`, paged by `page` / `pageSize` (maximum 50, rejected not clamped). */
export const description: INodeProperties[] = [
	workflowIdProperty('workflow', 'listRuns'),
	...pagingProperties('workflow', 'listRuns'),
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const workflowId = this.getNodeParameter('workflowId', index) as string;
	const returnAll = this.getNodeParameter('returnAll', index) as boolean;
	const limit = returnAll ? undefined : (this.getNodeParameter('limit', index) as number);

	const runs = await collectPages<WorkflowRunSummary>(async (page, pageSize) => {
		const response = (await oneAiApiRequest.call(this, {
			method: 'GET',
			endpoint: `/api/workflows/${encodeURIComponent(workflowId)}/runs`,
			qs: { page, pageSize },
		})) as Paged<'runs', WorkflowRunSummary>;
		return {
			rows: response.runs ?? [],
			hasNextPage: response.hasNextPage === true,
		};
	}, limit);

	return this.helpers.returnJsonArray(runs.map((run) => ({ ...run, workflowId }))).map((item) => ({
		...item,
		pairedItem: { item: index },
	}));
}
