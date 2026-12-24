import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';

export const description: INodeProperties[] = [
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: {
			show: {
				resource: ['reference'],
				operation: ['listFiles'],
			},
		},
		options: [
			{
				displayName: 'Search',
				name: 'search',
				type: 'string',
				default: '',
				description: 'Search query to filter files',
			},
			{
				displayName: 'Space ID',
				name: 'spaceId',
				type: 'string',
				default: '',
				description: 'Limit results to a specific space',
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 100 },
				default: 50,
				description: 'Max number of results to return',
			},
			{
				displayName: 'Offset',
				name: 'offset',
				type: 'number',
				typeOptions: { minValue: 0 },
				default: 0,
				description: 'Number of results to skip, to read the next page',
			},
		],
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const options = this.getNodeParameter('options', index) as {
		search?: string;
		spaceId?: string;
		limit?: number;
		offset?: number;
	};

	const qs: {
		search?: string;
		spaceId?: string;
		limit?: number;
		offset?: number;
	} = {};

	if (options.search) {
		qs.search = options.search;
	}
	if (options.spaceId) {
		qs.spaceId = options.spaceId;
	}
	if (options.limit !== undefined) {
		qs.limit = options.limit;
	}
	if (options.offset !== undefined) {
		qs.offset = options.offset;
	}

	const response = await oneAiApiRequest.call(this, {
		method: 'GET',
		endpoint: '/api/references/files',
		qs,
	});

	return this.helpers.returnJsonArray(response).map((item) => ({
		...item,
		pairedItem: { item: index },
	}));
}
