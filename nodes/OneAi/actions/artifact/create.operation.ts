import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';

export const description: INodeProperties[] = [
	{
		displayName: 'Space ID',
		name: 'spaceId',
		type: 'string',
		required: true,
		default: '',
		description: 'The ID of the space to add the artifact to',
		displayOptions: {
			show: {
				resource: ['artifact'],
				operation: ['create'],
			},
		},
	},
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		default: '',
		description: 'The name of the artifact',
		displayOptions: {
			show: {
				resource: ['artifact'],
				operation: ['create'],
			},
		},
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: {
			show: {
				resource: ['artifact'],
				operation: ['create'],
			},
		},
		options: [
			{
				displayName: 'Source Chat ID',
				name: 'sourceChatId',
				type: 'string',
				default: '',
				description: 'The ID of the source chat',
			},
			{
				displayName: 'Source Message ID',
				name: 'sourceMessageId',
				type: 'string',
				default: '',
				description: 'The ID of the source message',
			},
		],
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const spaceId = this.getNodeParameter('spaceId', index) as string;
	const name = this.getNodeParameter('name', index) as string;
	const additionalFields = this.getNodeParameter('additionalFields', index) as {
		sourceChatId?: string;
		sourceMessageId?: string;
	};

	// oneAI only creates from a file in a space; a chat message as the source is refused.
	if (additionalFields.sourceChatId || additionalFields.sourceMessageId) {
		throw new NodeOperationError(
			this.getNode(),
			'oneAI cannot create an artifact from a chat message',
			{
				itemIndex: index,
				description:
					'Remove Source Chat ID and Source Message ID. To keep a file from a chat, use Chat > Save Blob to Space.',
			},
		);
	}

	const body = { name };

	const response = await oneAiApiRequest.call(this, {
		method: 'POST',
		endpoint: `/api/spaces/${encodeURIComponent(spaceId)}/artifacts`,
		body,
	});

	return this.helpers.returnJsonArray(response).map((item) => ({
		...item,
		pairedItem: { item: index },
	}));
}
