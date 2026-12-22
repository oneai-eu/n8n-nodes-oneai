import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import { collectPages, pagingProperties, stripGraph } from './helpers';
import type { Paged, Workflow } from './helpers';

/** `GET /api/workflows`. Each item carries its whole canvas, so `graph` is dropped by default. */
export const description: INodeProperties[] = [
	...pagingProperties('workflow', 'list'),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { resource: ['workflow'], operation: ['list'] } },
		options: [
			{
				displayName: 'Include Canvas',
				name: 'includeCanvas',
				type: 'boolean',
				default: false,
				description: 'Whether to keep the workflow canvas (`graph`) in each item',
			},
			{
				displayName: 'Search',
				name: 'search',
				type: 'string',
				default: '',
				description: 'Only workflows whose name matches this text',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				options: [
					{ name: 'Active', value: 'active' },
					{ name: 'All', value: 'all' },
					{ name: 'Archived', value: 'archived' },
					{ name: 'Inactive', value: 'inactive' },
				],
				default: 'all',
				description: 'Only workflows in this state',
			},
			{
				displayName: 'Tag IDs',
				name: 'tagIds',
				type: 'string',
				default: '',
				description: 'Comma-separated tag IDs',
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
	const filters = this.getNodeParameter('filters', index, {}) as {
		includeCanvas?: boolean;
		search?: string;
		status?: string;
		tagIds?: string;
	};

	const qs: { search?: string; status?: string; tagIds?: string } = {};
	if (filters.search) qs.search = filters.search;
	if (filters.status) qs.status = filters.status;
	if (filters.tagIds) qs.tagIds = filters.tagIds;

	const workflows = await collectPages<Workflow>(async (page, pageSize) => {
		const response = (await oneAiApiRequest.call(this, {
			method: 'GET',
			endpoint: '/api/workflows',
			qs: { ...qs, page, pageSize },
		})) as Paged<'workflows', Workflow>;
		return {
			rows: response.workflows ?? [],
			hasNextPage: response.hasNextPage === true,
		};
	}, limit);

	return this.helpers
		.returnJsonArray(workflows.map((w) => stripGraph(w, filters.includeCanvas === true)))
		.map((item) => ({
			...item,
			pairedItem: { item: index },
		}));
}
