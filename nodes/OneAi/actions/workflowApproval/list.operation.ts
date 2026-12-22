import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import { collectPages, pagingProperties } from '../workflow/helpers';
import type { Paged, WorkflowApproval } from '../workflow/helpers';

/**
 * `GET /api/workflows/approvals`: the queue of steps waiting for a person right now, oldest first.
 * It is a queue and not an event stream, so a step that was decided disappears from it. To act on
 * each waiting step once, schedule this and pass the items through n8n's Remove Duplicates node on
 * `runId` + `nodeId`.
 *
 * `review` and `then` can hold agent-written text taken from third-party content: do not feed them
 * to a model that is also allowed to decide.
 */
export const description: INodeProperties[] = [
	...pagingProperties('workflowApproval', 'list'),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { resource: ['workflowApproval'], operation: ['list'] } },
		options: [
			{
				displayName: 'Workflow ID',
				name: 'workflowId',
				type: 'string',
				default: '',
				description: 'Only steps of this workflow',
			},
		],
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const returnAll = this.getNodeParameter('returnAll', index) as boolean;
	const limit = returnAll ? undefined : (this.getNodeParameter('limit', index) as number);
	const filters = this.getNodeParameter('filters', index, {}) as { workflowId?: string };

	const qs: { workflowId?: string } = {};
	if (filters.workflowId) qs.workflowId = filters.workflowId;

	const approvals = await collectPages<WorkflowApproval>(async (page, pageSize) => {
		const response = (await oneAiApiRequest.call(this, {
			method: 'GET',
			endpoint: '/api/workflows/approvals',
			qs: { ...qs, page, pageSize },
		})) as Paged<'approvals', WorkflowApproval>;
		return {
			rows: response.approvals ?? [],
			hasNextPage: response.hasNextPage === true,
		};
	}, limit);

	return this.helpers.returnJsonArray(approvals).map((item) => ({
		...item,
		pairedItem: { item: index },
	}));
}
