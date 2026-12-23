import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import type { ChatTurn } from './types';

/**
 * `GET /api/chats/{chatId}/turns/{messageId}` - where a headless chat turn stands.
 *
 * A turn started with "Tool Calls That Need Approval: Wait for Approval" answers
 * `waiting_confirmation` and a `messageId`. This reads that turn again later, without sending
 * anything: `waiting_confirmation` while a person has yet to decide, `completed` with the answer
 * once every call is decided and the turn finished.
 */
export const description: INodeProperties[] = [
	{
		displayName: 'Chat ID',
		name: 'chatId',
		type: 'string',
		required: true,
		default: '',
		description: 'The chat the turn belongs to',
		displayOptions: { show: { resource: ['chat'], operation: ['getTurn'] } },
	},
	{
		displayName: 'Message ID',
		name: 'messageId',
		type: 'string',
		required: true,
		default: '',
		description:
			'The turn\'s assistant message ID, as Create Response or Decide Tool Call returned it',
		displayOptions: { show: { resource: ['chat'], operation: ['getTurn'] } },
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const chatId = this.getNodeParameter('chatId', index) as string;
	const messageId = this.getNodeParameter('messageId', index) as string;

	const turn = (await oneAiApiRequest.call(this, {
		method: 'GET',
		endpoint: `/api/chats/${encodeURIComponent(chatId)}/turns/${encodeURIComponent(messageId)}`,
	})) as unknown as ChatTurn;

	return [{ json: { text: turn.response, ...turn }, pairedItem: { item: index } }];
}
