/**
 * Version 1 of the oneAI node — the implementation every workflow saved so far refers to.
 *
 * 🔴 `typeVersion: 1` is stamped into every node anyone has ever placed, and
 * `VersionedNodeType.getNodeType(version)` is a bare map lookup with no fallback. This class must
 * therefore remain reachable as key `1` for the life of the package. A future version 2 is added
 * BESIDE it; it never replaces it.
 *
 * Nothing about this file's behaviour changed when it was split out of `OneAi.node.ts` — the split
 * only moved the implementation so that a second version can exist later without touching this one.
 */
import type {
	IExecuteFunctions,
	INodeTypeBaseDescription,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import * as artifact from '../actions/artifact';
import * as auditLog from '../actions/auditLog';
import * as chat from '../actions/chat';
import * as ai from '../actions/ai';
import * as compliancePattern from '../actions/compliancePattern';
import * as dataset from '../actions/dataset';
import * as datasetRow from '../actions/datasetRow';
import * as checkAuth from '../actions/misc';
import * as project from '../actions/project';
import * as reference from '../actions/reference';
import { router } from '../actions/router';
import * as space from '../actions/space';
import { PROVIDER_OPTIONS, providerFilterOptions } from '../actions/space/providers';
import * as app from '../actions/app';
import * as workflow from '../actions/workflow';
import * as usage from '../actions/usage';
import * as workflowApproval from '../actions/workflowApproval';
import { operationProperties, resourceProperty } from '../modes';

/**
 * What a dropdown shows when its list could not be loaded. Every failure used to read
 * "Unauthenticated", so a 5xx, a timeout or a wrong base URL sent the author to re-check a key
 * that was fine. A 401 or 403 still says so; anything else names what happened.
 */
export function loadFailure(error: unknown): INodePropertyOptions[] {
	const code = Number((error as { httpCode?: unknown }).httpCode);
	if (code === 401 || code === 403) {
		return [{ name: 'Unauthenticated', value: '' }];
	}
	const reason = ((error as { message?: unknown }).message ?? 'unknown error') as string;
	const where = Number.isFinite(code) && code > 0 ? `HTTP ${code}: ` : '';
	return [{ name: `Could not load the list (${where}${reason.slice(0, 120)})`, value: '' }];
}

export class OneAiV1 implements INodeType {
	description: INodeTypeDescription;

	constructor(baseDescription: INodeTypeBaseDescription) {
		// Identity - display name, icon, group, subtitle - comes from the wrapper, so that the
		// `file:` icon paths resolve next to `OneAi.node.ts` where the SVGs actually live, and so
		// that every version keeps one identity in the nodes panel.
		this.description = {
			...baseDescription,
			version: 1,
			defaults: {
				name: 'oneAI',
			},
			inputs: [NodeConnectionTypes.Main],
			outputs: [NodeConnectionTypes.Main],
			credentials: [
				{
					name: 'oneAiApi',
					required: true,
				},
			],
			properties: [
				resourceProperty,
				...operationProperties,
				...app.description,
				...artifact.description,
				...checkAuth.description,
				...auditLog.description,
				...chat.description,
				...ai.description,
				...compliancePattern.description,
				...dataset.description,
				...datasetRow.description,
				...project.description,
				...reference.description,
				...space.description,
				...usage.description,
				...workflow.description,
				...workflowApproval.description,
			],
			usableAsTool: true,
		};
	}

	methods = {
		loadOptions: {
			async getModels(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				try {
					const credentials = await this.getCredentials('oneAiApi');
					const baseUrl = (credentials.url as string).replace(/\/$/, '');
					const response = await this.helpers.httpRequestWithAuthentication.call(
						this,
						'oneAiApi',
						{
							method: 'GET',
							url: `${baseUrl}/api/chats/models`,
							headers: { Accept: 'application/json' },
						},
					);
					const models = response as Array<{
						id: string;
						name: string;
						description: string;
					}>;
					return models.map((m) => ({
						name: m.name,
						value: m.id,
						description: m.description,
					}));
				} catch (error) {
					return loadFailure(error);
				}
			},
			async getSpaceProviders(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				try {
					const credentials = await this.getCredentials('oneAiApi');
					const baseUrl = (credentials.url as string).replace(/\/$/, '');
					const response = (await this.helpers.httpRequestWithAuthentication.call(
						this,
						'oneAiApi',
						{
							method: 'GET',
							url: `${baseUrl}/api/spaces/providers`,
							headers: { Accept: 'application/json' },
						},
					)) as { providers?: string[] };
					return providerFilterOptions(response.providers ?? []);
				} catch {
					// Not signed in or the endpoint is missing: fall back to the static list.
					return [{ name: 'All', value: '' }, ...PROVIDER_OPTIONS];
				}
			},
			async getWorkflows(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				try {
					const credentials = await this.getCredentials('oneAiApi');
					const baseUrl = (credentials.url as string).replace(/\/$/, '');
					const options: INodePropertyOptions[] = [];
					// `GET /api/workflows` cannot omit `graph`, so each page is read and only id and
					// name are kept. Bounded at 20 pages so a huge organization cannot hang the editor.
					for (let page = 0; page < 20; page++) {
						const response = (await this.helpers.httpRequestWithAuthentication.call(
							this,
							'oneAiApi',
							{
								method: 'GET',
								url: `${baseUrl}/api/workflows`,
								qs: { page, pageSize: 50 },
								headers: { Accept: 'application/json' },
							},
						)) as { workflows?: Array<{ id: string; name: string }>; hasNextPage?: boolean };
						const workflows = response.workflows ?? [];
						for (const w of workflows) {
							options.push({ name: w.name, value: w.id });
						}
						if (response.hasNextPage !== true || workflows.length === 0) break;
					}
					return options.sort((a, b) => a.name.localeCompare(b.name));
				} catch (error) {
					return loadFailure(error);
				}
			},
			async getImageModels(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				try {
					const credentials = await this.getCredentials('oneAiApi');
					const baseUrl = (credentials.url as string).replace(/\/$/, '');
					const response = await this.helpers.httpRequestWithAuthentication.call(
						this,
						'oneAiApi',
						{
							method: 'GET',
							url: `${baseUrl}/api/image-models`,
							headers: { Accept: 'application/json' },
						},
					);
					const { models, defaultModelId } = response as {
						models: Array<{ id: string; name: string; provider: string; isDefault: boolean }>;
						defaultModelId: string;
					};
					const options: INodePropertyOptions[] = [
						{
							name: `Organization Default${defaultModelId ? ` (${defaultModelId})` : ''}`,
							value: '',
							description: 'Use the organization default image model',
						},
					];
					for (const m of models) {
						options.push({
							name: `${m.name}${m.isDefault ? ' (default)' : ''}`,
							value: m.id,
							description: `Provider: ${m.provider}`,
						});
					}
					return options;
				} catch (error) {
					return loadFailure(error);
				}
			},
		},
	};

	// continueOnFail() is handled per item inside router() (see actions/router.ts),
	// which owns the item loop and try/catch for every resource/operation.
	// eslint-disable-next-line @n8n/community-nodes/require-continue-on-fail
	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		return router.call(this);
	}
}
