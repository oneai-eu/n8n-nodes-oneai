import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import {
	artifactIdProperty,
	spaceIdProperty,
	type CanvasBindings,
} from './helpers';

/**
 * `GET /api/spaces/{spaceId}/artifacts/{artifactId}/canvas`. The response also carries the app's
 * whole HTML, which nothing downstream wants, so only the data bindings are returned: the dataset
 * space, every read (name, SQL, maxRows) and every write (name, statements, public).
 */
export const description: INodeProperties[] = [
	spaceIdProperty('getBindings'),
	artifactIdProperty('getBindings'),
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const spaceId = this.getNodeParameter('spaceId', index) as string;
	const artifactId = this.getNodeParameter('artifactId', index) as string;

	const response = (await oneAiApiRequest.call(this, {
		method: 'GET',
		endpoint: `/api/spaces/${encodeURIComponent(spaceId)}/artifacts/${encodeURIComponent(artifactId)}/canvas`,
	})) as CanvasBindings;

	const bindings = response.canvas?.dataBindings;
	return [
		{
			json: {
				space: bindings?.space ?? null,
				reads: bindings?.reads ?? [],
				writes: bindings?.writes ?? [],
			},
			pairedItem: { item: index },
		},
	];
}
