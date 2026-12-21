import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';

/**
 * `DELETE /api/spaces/{spaceId}/tables/{tableName}`, no body, 200 `{ rowCount, version }`.
 *
 * 🔴 Irreversibly deletes a dataset and every row in it. The owner ruled the confirmation stays:
 * `confirmTableName` is REQUIRED and must equal `tableName` exactly, so an expression that
 * resolved to the wrong table fails instead of deleting. The check runs before any request.
 */
export function assertConfirmed(tableName: string, confirmTableName: string): void {
	if (typeof tableName !== 'string' || tableName === '') {
		throw new Error('Table Name is required.');
	}
	// `..` survives URL encoding, so `…/tables/..` would be read as `DELETE …/spaces/{id}`, which
	// deletes the whole space. A table name with a path character is never a table name.
	const pathLike =
		tableName === '.' ||
		tableName === '..' ||
		[...tableName].some((char) => char === '/' || char === '\\' || char.charCodeAt(0) < 0x20);
	if (pathLike) {
		throw new Error(
			`${JSON.stringify(tableName)} is not a table name (it is a path, or contains a path character). Nothing was deleted.`,
		);
	}
	if (typeof confirmTableName !== 'string' || confirmTableName === '') {
		throw new Error(
			`Deleting a dataset needs a confirmation: type the table name "${tableName}" into Table Name (Confirm).`,
		);
	}
	if (confirmTableName !== tableName) {
		throw new Error(
			`Table Name (Confirm) "${confirmTableName}" does not equal the table name "${tableName}". Nothing was deleted.`,
		);
	}
}

export const description: INodeProperties[] = [
	{
		displayName: 'Space ID',
		name: 'spaceId',
		type: 'string',
		required: true,
		default: '',
		description: 'The ID of the space that holds the dataset',
		displayOptions: { show: { resource: ['dataset'], operation: ['delete'] } },
	},
	{
		displayName: 'Table Name',
		name: 'tableName',
		type: 'string',
		required: true,
		default: '',
		description: 'The name of the dataset to delete. It and ALL its rows are lost, irreversibly.',
		displayOptions: { show: { resource: ['dataset'], operation: ['delete'] } },
	},
	{
		displayName: 'Table Name (Confirm)',
		name: 'confirmTableName',
		type: 'string',
		required: true,
		default: '',
		description:
			'Type the table name again. The operation fails, and deletes nothing, unless it equals Table Name exactly. This guards against a mistyped or mis-resolved name, not against an AI agent: a model that fills both fields from text it was fed fills them alike.',
		displayOptions: { show: { resource: ['dataset'], operation: ['delete'] } },
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const spaceId = this.getNodeParameter('spaceId', index) as string;
	const tableName = this.getNodeParameter('tableName', index) as string;
	const confirmTableName = this.getNodeParameter('confirmTableName', index, '') as string;

	try {
		assertConfirmed(tableName, confirmTableName);
	} catch (error) {
		throw new NodeOperationError(this.getNode(), (error as Error).message, { itemIndex: index });
	}

	const response = (await oneAiApiRequest.call(this, {
		method: 'DELETE',
		endpoint: `/api/spaces/${encodeURIComponent(spaceId)}/tables/${encodeURIComponent(tableName)}`,
	})) as { rowCount: number; version: number };

	return [
		{
			json: {
				deleted: true,
				tableName,
				spaceId,
				rowCount: response.rowCount,
				version: response.version,
			},
			pairedItem: { item: index },
		},
	];
}
