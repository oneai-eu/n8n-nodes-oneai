import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { oneAiApiRequest, oneAiApiRequestAllItems } from '../../transport';

/** The most patterns one page may hold (spec: "maximum is 100"). */
const PATTERN_PAGE_MAX = 100;

export const description: INodeProperties[] = [
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		displayOptions: {
			show: {
				resource: ['compliancePattern'],
				operation: ['list'],
			},
		},
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		default: 50,
		description: 'Max number of results to return',
		typeOptions: {
			minValue: 1,
		},
		displayOptions: {
			show: {
				resource: ['compliancePattern'],
				operation: ['list'],
				returnAll: [false],
			},
		},
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: {
			show: {
				resource: ['compliancePattern'],
				operation: ['list'],
			},
		},
		options: [
			{
				displayName: 'Pattern Type',
				name: 'filter',
				type: 'options',
				options: [
					{ name: 'All', value: 'all' },
					{ name: 'Custom', value: 'custom' },
					{ name: 'Default', value: 'default' },
				],
				default: 'all',
				description: 'Whether to return default patterns, custom patterns, or both',
			},
			{
				displayName: 'Search',
				name: 'search',
				type: 'string',
				default: '',
				description: 'Search patterns by title or description',
			},
		],
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const returnAll = this.getNodeParameter('returnAll', index) as boolean;
	const filters = this.getNodeParameter('filters', index) as {
		filter?: string;
		search?: string;
	};

	const qs: IDataObject = {};
	if (filters.filter) {
		qs.filter = filters.filter;
	}
	if (filters.search) {
		qs.search = filters.search;
	}

	if (returnAll) {
		const patterns = await oneAiApiRequestAllItems.call(this, {
			method: 'GET',
			endpoint: '/api/compliance/pattern',
			qs,
			itemsKey: 'patterns',
			paginationKey: 'pagination',
		});
		return this.helpers.returnJsonArray(patterns).map((item) => ({
			...item,
			pairedItem: { item: index },
		}));
	}

	const limit = this.getNodeParameter('limit', index) as number;

	// The spec allows a page size of at most 100, written in prose rather than as a schema
	// `maximum` (the same shape as the audit-log cap that under-delivered in 0.2.0). A Limit above
	// it is therefore kept by paging, with one page size throughout: the offset is page * pageSize.
	const pageSize = Math.min(limit, PATTERN_PAGE_MAX);
	const patterns: IDataObject[] = [];
	for (let page = 0; patterns.length < limit; page++) {
		const response = await oneAiApiRequest.call(this, {
			method: 'GET',
			endpoint: '/api/compliance/pattern',
			qs: { ...qs, pageSize, page },
		});
		const received = (response.patterns as IDataObject[]) ?? [];
		patterns.push(...received);
		const pagination = response.pagination as { hasNextPage?: boolean } | undefined;
		// An empty page ends the loop whatever `hasNextPage` says: it could never advance.
		if (pagination?.hasNextPage !== true || received.length === 0) break;
	}
	patterns.length = Math.min(patterns.length, limit);

	return this.helpers.returnJsonArray(patterns).map((item) => ({
		...item,
		pairedItem: { item: index },
	}));
}
