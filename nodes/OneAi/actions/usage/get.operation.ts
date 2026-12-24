import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import type { UsageResponse } from './types';

/**
 * `GET /api/stats/usage` - what the AI cost over a period: by day, by model and, for an admin,
 * by member, plus storage.
 *
 * The response is nested objects keyed by day, model and member, which is the wrong shape for the
 * rest of n8n. "Split Into Items" turns one of the three into a row per day / model / member,
 * so a Sheets or Postgres node can take it as it is.
 */

export const description: INodeProperties[] = [
	{
		displayName: 'Start Date',
		name: 'startDate',
		type: 'dateTime',
		required: true,
		default: '',
		description:
			'The first moment of the period. A date alone (2026-12-21) is read as midnight UTC; a date and time without a time zone is read in the time zone of the n8n server.',
		displayOptions: { show: { resource: ['usage'], operation: ['get'] } },
	},
	{
		displayName: 'End Date',
		name: 'endDate',
		type: 'dateTime',
		required: true,
		default: '',
		description: 'The last moment of the period',
		displayOptions: { show: { resource: ['usage'], operation: ['get'] } },
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['usage'], operation: ['get'] } },
		options: [
			{
				displayName: 'Split Into Items',
				name: 'split',
				type: 'options',
				options: [
					{
						name: 'Day and Model',
						value: 'day',
						description: 'One item per day and model, with requests, tokens and cost',
					},
					{
						name: 'Member and Model',
						value: 'member',
						description: 'One item per member and model. Only an admin gets the members; for anyone else this fails.',
					},
					{
						name: 'Model',
						value: 'model',
						description: 'One item per model over the whole period, with the token and cost breakdown',
					},
					{
						name: 'Whole Response',
						value: 'whole',
						description: 'One item with everything oneAI returned, including storage',
					},
				],
				default: 'whole',
				description: 'How to turn the answer into items',
			},
			{
				displayName: 'User ID',
				name: 'userId',
				type: 'string',
				default: '',
				description: 'Only the usage of this member. Without it you get your own, or the whole organization as an admin.',
			},
		],
	},
];

/** The date the author gave, as oneAI wants it: an ISO 8601 date-time in UTC. */
function toIso(this: IExecuteFunctions, name: string, value: unknown, index: number): string {
	const date = new Date(String(value));
	if (value === '' || value === undefined || Number.isNaN(date.getTime())) {
		throw new NodeOperationError(this.getNode(), `${name} is not a valid date.`, {
			itemIndex: index,
		});
	}
	return date.toISOString();
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * oneAI keys a day with the text of a JavaScript Date ("Mon Dec 21 2026 00:00:00 GMT+0000 (...)").
 * Turn it into "2026-12-21" from the calendar date the text itself names, so the server's time
 * zone cannot move the day. A key in any other shape is passed on unchanged.
 */
export function isoDay(key: string): string {
	const m = /^[A-Za-z]{3} ([A-Za-z]{3}) (\d{2}) (\d{4})\b/.exec(key);
	const month = m ? MONTHS.indexOf(m[1]) : -1;
	if (!m || month < 0) {
		return key;
	}
	return `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[2]}`;
}

/** The rows of one split. Exported for the tests: this is the part that can be wrong silently. */
export function splitUsage(usage: UsageResponse, split: string): IDataObject[] {
	const rows: IDataObject[] = [];
	if (split === 'day') {
		for (const [key, day] of Object.entries(usage.ai?.byDay ?? {})) {
			const date = isoDay(key);
			for (const [model, stats] of Object.entries(day.byModel ?? {})) {
				rows.push({ date, model, ...stats });
			}
		}
	} else if (split === 'model') {
		for (const [model, stats] of Object.entries(usage.ai?.byModel ?? {})) {
			rows.push({ model, ...stats });
		}
	} else if (split === 'member') {
		for (const [userId, member] of Object.entries(usage.ai?.byMember ?? {})) {
			for (const [model, stats] of Object.entries(member.byModel ?? {})) {
				rows.push({ userId, email: member.email, kind: member.kind, model, ...stats });
			}
		}
	}
	return rows;
}

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const startDate = toIso.call(this, 'Start Date', this.getNodeParameter('startDate', index), index);
	const endDate = toIso.call(this, 'End Date', this.getNodeParameter('endDate', index), index);
	if (new Date(startDate) > new Date(endDate)) {
		throw new NodeOperationError(this.getNode(), 'Start Date is after End Date.', {
			itemIndex: index,
		});
	}
	const options = this.getNodeParameter('options', index, {}) as {
		split?: string;
		userId?: string;
	};

	const qs: IDataObject = { startDate, endDate };
	if (options.userId) {
		qs.userId = options.userId;
	}

	const usage = (await oneAiApiRequest.call(this, {
		method: 'GET',
		endpoint: '/api/stats/usage',
		qs,
	})) as unknown as UsageResponse;

	const split = options.split ?? 'whole';
	if (split === 'member' && usage.ai?.byMember === undefined) {
		// Not "no usage": oneAI leaves the member breakdown out for anyone who is not an admin.
		throw new NodeOperationError(
			this.getNode(),
			'oneAI returned no member breakdown. Only an organization admin gets one.',
			{ itemIndex: index },
		);
	}
	if (split === 'whole') {
		return [{ json: { startDate, endDate, ...usage }, pairedItem: { item: index } }];
	}

	// An empty period is a result, not an error: no rows, and the workflow goes on with none.
	return splitUsage(usage, split).map((row) => ({
		json: row,
		pairedItem: { item: index },
	}));
}
