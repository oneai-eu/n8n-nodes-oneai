import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import { assertInputLength, WORKFLOW_INPUT_TRUST_WARNING } from '../workflow/helpers';

/**
 * `POST …/steps/{nodeId}/input`, body `{ answers: string[1..5] }`, each answer 1 to 4000
 * characters. The number of answers must equal the number of questions of the step (one when it
 * has none); oneAI answers 400 otherwise.
 */
export const description: INodeProperties[] = [
	{
		displayName: 'Workflow ID',
		name: 'workflowId',
		type: 'string',
		required: true,
		default: '',
		description: 'The workflow ID, as returned by List Workflow Approvals',
		displayOptions: { show: { resource: ['workflowApproval'], operation: ['answerInput'] } },
	},
	{
		displayName: 'Run ID',
		name: 'runId',
		type: 'string',
		required: true,
		default: '',
		description: 'The run ID, as returned by List Workflow Approvals',
		displayOptions: { show: { resource: ['workflowApproval'], operation: ['answerInput'] } },
	},
	{
		displayName: 'Node ID',
		name: 'nodeId',
		type: 'string',
		required: true,
		default: '',
		description: 'The ID of the waiting input step, as returned by List Workflow Approvals',
		displayOptions: { show: { resource: ['workflowApproval'], operation: ['answerInput'] } },
	},
	{
		displayName: 'Answers',
		name: 'answers',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, maxValue: 5 },
		placeholder: 'Add Answer',
		default: {},
		description: `WARNING: ${WORKFLOW_INPUT_TRUST_WARNING} Give one answer per question, in their order. One to 5 answers, each at most 4000 characters.`,
		displayOptions: { show: { resource: ['workflowApproval'], operation: ['answerInput'] } },
		options: [
			{
				displayName: 'Answer',
				name: 'answer',
				values: [
					{
						displayName: 'Text',
						name: 'text',
						type: 'string',
						default: '',
						description: 'The answer to one question',
					},
				],
			},
		],
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const workflowId = this.getNodeParameter('workflowId', index) as string;
	const runId = this.getNodeParameter('runId', index) as string;
	const nodeId = this.getNodeParameter('nodeId', index) as string;
	const collection = this.getNodeParameter('answers', index, {}) as {
		answer?: Array<{ text?: string }>;
	};

	const answers = (collection.answer ?? []).map((a) => a.text ?? '');
	if (answers.length < 1 || answers.length > 5) {
		throw new NodeOperationError(this.getNode(), 'Provide between 1 and 5 answers.', {
			itemIndex: index,
		});
	}
	for (const [i, answer] of answers.entries()) {
		if (answer === '') {
			throw new NodeOperationError(this.getNode(), `Answer ${i + 1} is empty.`, {
				itemIndex: index,
			});
		}
		assertInputLength(answer, `Answer ${i + 1}`);
	}

	const response = await oneAiApiRequest.call(this, {
		method: 'POST',
		endpoint: `/api/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}/steps/${encodeURIComponent(nodeId)}/input`,
		body: { answers },
	});

	return [{ json: { ...response, workflowId, runId, nodeId }, pairedItem: { item: index } }];
}
