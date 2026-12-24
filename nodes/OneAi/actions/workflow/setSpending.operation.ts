import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import { workflowIdProperty } from './helpers';
import type { WorkflowSpending } from './types';

/**
 * `PUT /api/workflows/{workflowId}/spending` - the most one run of the workflow may cost.
 *
 * Only the workflow's own limit is set here. The endpoint also takes the limits of the agents on
 * the canvas, and "an agent left out keeps its own", so none is named: an agent's limit belongs to
 * whoever created that agent, and this operation has no business replacing it.
 *
 * Takes effect from the next step a run starts and makes no new version of the workflow.
 */

/** Micro-cents in one euro: oneAI's unit is "micro-cents of what the organization is charged". */
const MICRO_PER_EUR = 100_000_000;
/** `SPEND_LIMIT_MAX_MICRO` of the platform, in euro. */
const MAX_EUR = 100_000;

export const description: INodeProperties[] = [
	workflowIdProperty('workflow', 'setSpending'),
	{
		displayName: 'Remove Limit',
		name: 'removeLimit',
		type: 'boolean',
		default: false,
		description: 'Whether to remove the limit, so a run of this workflow may cost any amount',
		displayOptions: { show: { resource: ['workflow'], operation: ['setSpending'] } },
	},
	{
		displayName: 'Most One Run May Cost (EUR)',
		name: 'maxCostEur',
		type: 'number',
		required: true,
		default: 1,
		typeOptions: { minValue: 0.00000001, maxValue: MAX_EUR, numberPrecision: 8 },
		description:
			'A run is stopped when it reaches this amount in euro, as the organization is charged for it',
		displayOptions: {
			show: { resource: ['workflow'], operation: ['setSpending'], removeLimit: [false] },
		},
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: {
			show: { resource: ['workflow'], operation: ['setSpending'], removeLimit: [false] },
		},
		options: [
			{
				displayName: 'Overspend Percent',
				name: 'overspendPercent',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 100, numberPrecision: 0 },
				default: 10,
				description:
					'How many percent over the limit a run may go before it is stopped. Without it a run stops at the limit.',
			},
		],
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const workflowId = this.getNodeParameter('workflowId', index) as string;
	const removeLimit = this.getNodeParameter('removeLimit', index) as boolean;

	let limit: IDataObject | null = null;
	if (!removeLimit) {
		const eur = this.getNodeParameter('maxCostEur', index) as number;
		const maxCostMicro = Math.round(eur * MICRO_PER_EUR);
		if (!Number.isFinite(maxCostMicro) || maxCostMicro < 1) {
			throw new NodeOperationError(
				this.getNode(),
				'"Most One Run May Cost" must be at least 0.00000001 euro.',
				{ itemIndex: index },
			);
		}
		if (eur > MAX_EUR) {
			throw new NodeOperationError(
				this.getNode(),
				`"Most One Run May Cost" must be at most ${MAX_EUR} euro.`,
				{ itemIndex: index },
			);
		}
		const options = this.getNodeParameter('options', index, {}) as { overspendPercent?: number };
		// A numeric string from an expression is as good as a number, as it is for the euro field.
		const percent =
			options.overspendPercent === undefined ? undefined : Number(options.overspendPercent);
		// The editor limits this field, an expression does not: oneAI wants a whole 1 to 100.
		if (percent !== undefined && (!Number.isInteger(percent) || percent < 1 || percent > 100)) {
			throw new NodeOperationError(
				this.getNode(),
				'"Overspend Percent" must be a whole number from 1 to 100.',
				{ itemIndex: index },
			);
		}
		limit = { maxCostMicro, overspendPercent: percent ?? null };
	}

	const spending = (await oneAiApiRequest.call(this, {
		method: 'PUT',
		endpoint: `/api/workflows/${encodeURIComponent(workflowId)}/spending`,
		body: { workflow: limit, agents: [] },
	})) as unknown as WorkflowSpending;

	return [{ json: { workflowId, ...spending }, pairedItem: { item: index } }];
}
