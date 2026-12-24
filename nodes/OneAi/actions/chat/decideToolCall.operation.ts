import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import type { ChatConfirmResult } from './types';

/**
 * `POST /api/chats/{chatId}/confirm` - approve or decline ONE tool call a chat turn is parked at.
 *
 * 🔴 Approving lets the AI carry out whatever the call does, on the account the chat belongs to.
 * That makes it the same kind of operation as Workflow Approval > Decide, and the same caveat
 * holds: n8n cannot hide an operation from the tool variant, so an AI agent that has this node as a
 * tool can approve its own calls. Keep it in a workflow a person drives; do not hand it to a model.
 *
 * The turn is parked by Create Response with "Tool Calls That Need Approval: Wait for Approval".
 * It waits 24 hours; a new message to the chat skips a call still waiting.
 */
export const description: INodeProperties[] = [
	{
		displayName: 'Chat ID',
		name: 'chatId',
		type: 'string',
		required: true,
		default: '',
		description: 'The chat whose turn is waiting',
		displayOptions: { show: { resource: ['chat'], operation: ['decideToolCall'] } },
	},
	{
		displayName: 'Call ID',
		name: 'callId',
		type: 'string',
		required: true,
		default: '',
		description:
			'The waiting tool call, from pendingConfirmations[].callId of Create Response or Get Turn',
		displayOptions: { show: { resource: ['chat'], operation: ['decideToolCall'] } },
	},
	{
		displayName: 'Approve',
		name: 'approved',
		type: 'boolean',
		default: false,
		description:
			'Whether to let the AI carry out this tool call. Approving runs it on your account, with whatever it changes. Off declines the call and the answer goes on without it.',
		displayOptions: { show: { resource: ['chat'], operation: ['decideToolCall'] } },
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['chat'], operation: ['decideToolCall'] } },
		options: [
			{
				displayName: 'Wait for the Answer',
				name: 'wait',
				type: 'boolean',
				default: false,
				description:
					'Whether to also return the turn this call belongs to, waiting until it completes or parks again. Waits 90 seconds at most, then the status is "resuming" and Get Turn reads it later.',
			},
			{
				displayName: 'Edited Arguments (JSON)',
				name: 'edits',
				type: 'json',
				default: '{}',
				description:
					'Changed values for the arguments the call allows to be edited (see editableFields). oneAI declines the call if an edit is malformed.',
			},
		],
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const chatId = this.getNodeParameter('chatId', index) as string;
	const callId = this.getNodeParameter('callId', index) as string;
	const approved = this.getNodeParameter('approved', index) as boolean;
	const options = this.getNodeParameter('options', index, {}) as {
		wait?: boolean;
		edits?: string | IDataObject;
	};

	const body: IDataObject = { callId, approved };
	if (options.wait === true) {
		body.wait = true;
	}
	if (options.edits !== undefined && options.edits !== '') {
		let edits = options.edits;
		if (typeof edits === 'string') {
			try {
				edits = JSON.parse(edits) as IDataObject;
			} catch {
				throw new NodeOperationError(this.getNode(), 'Edited Arguments (JSON) is not valid JSON.', {
					itemIndex: index,
				});
			}
		}
		if (typeof edits !== 'object' || edits === null || Array.isArray(edits)) {
			throw new NodeOperationError(
				this.getNode(),
				'Edited Arguments (JSON) must be an object of argument names and values.',
				{ itemIndex: index },
			);
		}
		// `{}` is "no edits" and is not sent: the default of the field must not read as a change.
		if (Object.keys(edits).length > 0) {
			body.edits = edits;
		}
	}

	const result = (await oneAiApiRequest.call(this, {
		method: 'POST',
		endpoint: `/api/chats/${encodeURIComponent(chatId)}/confirm`,
		body,
	})) as unknown as ChatConfirmResult;

	return [
		{
			json: {
				chatId,
				callId,
				...result,
				...(result.turn ? { text: result.turn.response } : {}),
			},
			pairedItem: { item: index },
		},
	];
}
