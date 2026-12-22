import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import {
	artifactIdProperty,
	buildCallBody,
	nameAndParamsProperties,
	spaceIdProperty,
	type CanvasQueryResponse,
} from './helpers';

/**
 * `POST /api/spaces/{spaceId}/artifacts/{artifactId}/canvas-query`, body `{ name, params? }`.
 *
 * Runs a named, read-only SELECT stored in the app: the only way to get a join or an aggregate
 * out of oneData. oneAI returns at most 200 rows unless the app raised its `maxRows`, and then
 * reports `truncated: true`. That flag is passed through, never hidden, which is why the output is
 * ONE item `{ rows, rowCount, truncated }` rather than a bare row per item. Values are not
 * coerced: booleans come back as 0/1 and JSON as text.
 */
export const description: INodeProperties[] = [
	spaceIdProperty('runQuery'),
	artifactIdProperty('runQuery'),
	...nameAndParamsProperties('runQuery', 'query'),
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const spaceId = this.getNodeParameter('spaceId', index) as string;
	const artifactId = this.getNodeParameter('artifactId', index) as string;
	const name = this.getNodeParameter('bindingName', index) as string;
	const rawParams = this.getNodeParameter('bindingParams', index, '{}');

	// Validated here; `params` is undefined, and so absent from the JSON, when there are none.
	const call = buildCallBody(name, rawParams);

	const response = (await oneAiApiRequest.call(this, {
		method: 'POST',
		endpoint: `/api/spaces/${encodeURIComponent(spaceId)}/artifacts/${encodeURIComponent(artifactId)}/canvas-query`,
		body: { name: call.name, params: call.params },
	})) as CanvasQueryResponse;

	return [
		{
			json: {
				rows: response.rows,
				rowCount: response.rowCount,
				truncated: response.truncated,
			},
			pairedItem: { item: index },
		},
	];
}
