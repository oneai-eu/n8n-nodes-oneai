import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';

export const description: INodeProperties[] = [
	{
		displayName: 'Chat ID',
		name: 'chatId',
		type: 'string',
		required: true,
		default: '',
		description: 'The ID of the chat to update',
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['update'],
			},
		},
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['update'],
			},
		},
		options: [
			{
				displayName: 'Name',
				name: 'name',
				type: 'string',
				default: '',
				description: 'New name for the chat',
			},
			{
				displayName: 'Agent ID',
				name: 'agentId',
				type: 'string',
				default: '',
				description:
					'No longer supported: oneAI runs agents only inside workflows. Leave empty.',
			},
			{
				displayName: 'Current Branch ID',
				name: 'currentBranchId',
				type: 'string',
				default: '',
				description: 'Set the current branch ID',
			},
			{
				displayName: 'Persona ID',
				name: 'personaId',
				type: 'string',
				default: '',
				description:
					'Persona to assign to this chat. Can only be changed before the first assistant response.',
			},
		],
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const chatId = this.getNodeParameter('chatId', index) as string;
	const updateFields = this.getNodeParameter('updateFields', index) as {
		name?: string;
		currentBranchId?: string;
		personaId?: string;
		agentId?: string;
	};

	// `PUT /api/chats/{chatId}` is `additionalProperties: false` and no longer accepts
	// `projectId` - chats live in spaces now, and there is no "move to another project".
	const body: {
		name?: string;
		currentBranchId?: string;
		personaId?: string;
	} = {};

	if (updateFields.name) {
		body.name = updateFields.name;
	}
	if (updateFields.currentBranchId) {
		body.currentBranchId = updateFields.currentBranchId;
	}
	if (updateFields.personaId) {
		body.personaId = updateFields.personaId;
	}
	if (updateFields.agentId) {
		throw new NodeOperationError(this.getNode(), 'oneAI no longer assigns agents to chats', {
			itemIndex: index,
			description: 'Agents now run only inside oneAI workflows. Remove Agent ID from this node.',
		});
	}

	const response = await oneAiApiRequest.call(this, {
		method: 'PUT',
		endpoint: `/api/chats/${encodeURIComponent(chatId)}`,
		body,
	});

	return this.helpers.returnJsonArray(response).map((item) => ({
		...item,
		pairedItem: { item: index },
	}));
}
