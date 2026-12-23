import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
import { oneAiApiRequest } from '../../transport';
import { stripGraph, workflowIdProperty } from './helpers';
import type { Workflow } from './types';

/**
 * `PUT /api/workflows/{workflowId}/active` - switch a workflow on or off.
 *
 * 🔴 On: its triggers (a schedule, an app's event, "From the chat") start runs by themselves, and
 * every run costs money. Off pauses them; a run by hand still works and runs in progress finish.
 * Switching off always succeeds. Switching on is refused with a reason when the workflow is
 * archived, has no trigger that starts it alone, or could not run now.
 */
export const description: INodeProperties[] = [
	workflowIdProperty('workflow', 'setActive'),
	{
		displayName: 'Switched On',
		name: 'active',
		type: 'boolean',
		default: false,
		description:
			'Whether the workflow is on. On lets its triggers start runs by themselves, and every run costs money; a schedule continues from its next time, without catching up. Off stops the triggers, and a run by hand still works.',
		displayOptions: { show: { resource: ['workflow'], operation: ['setActive'] } },
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const workflowId = this.getNodeParameter('workflowId', index) as string;
	const active = this.getNodeParameter('active', index) as boolean;

	const workflow = (await oneAiApiRequest.call(this, {
		method: 'PUT',
		endpoint: `/api/workflows/${encodeURIComponent(workflowId)}/active`,
		body: { active },
	})) as unknown as Workflow;

	// The canvas is the size of a whole canvas and nobody switching a workflow on wants it back.
	return [{ json: stripGraph(workflow, false), pairedItem: { item: index } }];
}
