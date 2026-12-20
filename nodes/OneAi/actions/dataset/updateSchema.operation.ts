import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { columnDefinitionValues } from './helpers';

/**
 * oneAI removed `PATCH /api/spaces/{spaceId}/tables/{tableName}` without a replacement. The
 * operation and its parameters stay so saved `typeVersion: 1` workflows still load; running it
 * says what happened.
 */
export const description: INodeProperties[] = [
	{
		displayName: 'oneAI no longer supports changing a dataset schema through its API',
		name: 'updateSchemaRemovedNotice',
		type: 'notice',
		default: '',
		displayOptions: {
			show: {
				resource: ['dataset'],
				operation: ['updateSchema'],
			},
		},
	},
	{
		displayName: 'Space ID',
		name: 'spaceId',
		type: 'string',
		required: true,
		default: '',
		description: 'The ID of the space holding the dataset',
		displayOptions: {
			show: {
				resource: ['dataset'],
				operation: ['updateSchema'],
			},
		},
	},
	{
		displayName: 'Table Name',
		name: 'tableName',
		type: 'string',
		required: true,
		default: '',
		description: 'The name of the dataset whose schema to change',
		displayOptions: {
			show: {
				resource: ['dataset'],
				operation: ['updateSchema'],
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
				resource: ['dataset'],
				operation: ['updateSchema'],
			},
		},
		options: [
			{
				displayName: 'Add Columns',
				name: 'addColumns',
				type: 'fixedCollection',
				typeOptions: {
					multipleValues: true,
					sortable: true,
				},
				placeholder: 'Add Column',
				default: {},
				description: 'Columns to add to the dataset. Existing rows get null in them.',
				options: [
					{
						displayName: 'Column',
						name: 'column',
						values: columnDefinitionValues,
					},
				],
			},
			{
				displayName: 'Clear Description',
				name: 'clearDescription',
				type: 'boolean',
				default: false,
				description:
					"Whether to clear the dataset's description. This wins over the Description field when both are set.",
			},
			{
				displayName: 'Description',
				name: 'description',
				type: 'string',
				default: '',
				description: "Set the dataset's description. Ignored when Clear Description is on.",
			},
			{
				displayName: 'Drop Columns',
				name: 'dropColumns',
				type: 'string',
				default: '',
				placeholder: 'legacy_id,notes',
				description:
					'Comma-separated list of column names to drop. The data in them is discarded.',
			},
			{
				displayName: 'Rename Columns',
				name: 'renameColumns',
				type: 'fixedCollection',
				typeOptions: {
					multipleValues: true,
					sortable: true,
				},
				placeholder: 'Add Rename',
				default: {},
				description: 'Columns to rename, preserving their type and data',
				options: [
					{
						displayName: 'Rename',
						name: 'rename',
						values: [
							{
								displayName: 'From',
								name: 'from',
								type: 'string',
								default: '',
								description: 'The existing column name',
							},
							{
								displayName: 'To',
								name: 'to',
								type: 'string',
								default: '',
								description:
									'The new column name. Identifier only: starts with a letter or underscore, then letters, digits or underscores.',
							},
						],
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
	throw new NodeOperationError(this.getNode(), 'oneAI removed changing a dataset schema', {
		itemIndex: index,
		description:
			'The oneAI API no longer offers this. Change the columns in oneAI itself, or create a new dataset with the columns you need.',
	});
}
