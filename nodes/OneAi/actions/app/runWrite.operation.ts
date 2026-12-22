import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import {
	artifactIdProperty,
	buildCallBody,
	nameAndParamsProperties,
	spaceIdProperty,
	type CanvasWriteResponse,
} from './helpers';

/**
 * `POST /api/spaces/{spaceId}/artifacts/{artifactId}/canvas-write`, body `{ name, params? }`.
 *
 * 🔴 Runs the SQL statements the APP'S AUTHOR stored under `name`, in order, as one transaction,
 * and CHANGES DATA in the app's dataset space. This node cannot see what a name does; Get Bindings
 * shows the statements and should be read first. Writes run as the key's user, so the key cannot
 * do more than that user may. Only `params` is caller-controlled, and it is bound, not spliced.
 */
export const description: INodeProperties[] = [
	spaceIdProperty('runWrite'),
	artifactIdProperty('runWrite'),
	...nameAndParamsProperties('runWrite', 'write'),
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
		endpoint: `/api/spaces/${encodeURIComponent(spaceId)}/artifacts/${encodeURIComponent(artifactId)}/canvas-write`,
		body: { name: call.name, params: call.params },
	})) as CanvasWriteResponse;

	return [
		{
			json: {
				ok: response.ok,
				changes: response.changes,
				results: response.results,
				version: response.version,
			},
			pairedItem: { item: index },
		},
	];
}
