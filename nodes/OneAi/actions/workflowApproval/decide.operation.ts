import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';

/**
 * `POST /api/workflows/{workflowId}/runs/{runId}/steps/{nodeId}/decision`, body `{ approved }`.
 *
 * 🔴 The most consequential operation of the node: an approval often gates a send or a file action.
 * It is reachable by an AI Agent tool (`usableAsTool` is per node, not per operation), so the
 * default is Reject, and the description says what it does. A 409 means the step is no longer
 * waiting (already decided, cancelled, expired) and is surfaced as the error it is.
 */
export const description: INodeProperties[] = [
	{
		displayName: 'Workflow ID',
		name: 'workflowId',
		type: 'string',
		required: true,
		default: '',
		description: 'The workflow ID, as returned by List Workflow Approvals',
		displayOptions: { show: { resource: ['workflowApproval'], operation: ['decide'] } },
	},
	{
		displayName: 'Run ID',
		name: 'runId',
		type: 'string',
		required: true,
		default: '',
		description: 'The run ID, as returned by List Workflow Approvals',
		displayOptions: { show: { resource: ['workflowApproval'], operation: ['decide'] } },
	},
	{
		displayName: 'Node ID',
		name: 'nodeId',
		type: 'string',
		required: true,
		default: '',
		description: 'The ID of the waiting step, as returned by List Workflow Approvals',
		displayOptions: { show: { resource: ['workflowApproval'], operation: ['decide'] } },
	},
	{
		displayName: 'Decision',
		name: 'decision',
		type: 'options',
		options: [
			{ name: 'Approve', value: 'approve', description: 'Let the workflow continue past this step' },
			{ name: 'Reject', value: 'reject', description: 'Stop the workflow at this step' },
		],
		default: 'reject',
		description:
			'WARNING: Approve lets the workflow carry out whatever this step guards, such as sending an email or writing a file. Do not let a model or text from a third party make this choice unchecked.',
		displayOptions: { show: { resource: ['workflowApproval'], operation: ['decide'] } },
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const workflowId = this.getNodeParameter('workflowId', index) as string;
	const runId = this.getNodeParameter('runId', index) as string;
	const nodeId = this.getNodeParameter('nodeId', index) as string;
	const decision = this.getNodeParameter('decision', index) as string;

	// A rejection cannot be taken back, and the field may be filled by an expression: anything
	// that is not exactly one of the two values is refused rather than read as "reject".
	if (decision !== 'approve' && decision !== 'reject') {
		throw new NodeOperationError(
			this.getNode(),
			`Decision must be "approve" or "reject", not ${JSON.stringify(decision)}. Nothing was sent.`,
			{ itemIndex: index },
		);
	}

	const response = await oneAiApiRequest.call(this, {
		method: 'POST',
		endpoint: `/api/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}/steps/${encodeURIComponent(nodeId)}/decision`,
		body: { approved: decision === 'approve' },
	});

	return [
		{
			json: { ...response, workflowId, runId, nodeId, decision },
			pairedItem: { item: index },
		},
	];
}
