import type { IDataObject } from 'n8n-workflow';

/**
 * Response shapes of the `workflow` and `workflowApproval` resources, written out of oneAI's
 * OpenAPI spec (`openapi/openapi.json`, as of the 2026-12-13 release). They are `type` aliases and
 * not interfaces on purpose: an alias of an object type is assignable to n8n's `IDataObject`, so a
 * response can be handed to `returnJsonArray` without widening it to a loose record first.
 *
 * `IDataObject` stays only where the spec itself says "object" without naming its fields: the
 * canvas of a workflow (`graph`) and the two approval blocks `review` and `then`.
 */

export type WorkflowRunStatus =
	| 'running'
	| 'waiting'
	| 'succeeded'
	| 'failed'
	| 'cancelled'
	| 'quota_exceeded';

export type WorkflowStepStatus = 'queued' | 'running' | 'waiting' | 'done' | 'failed' | 'skipped';

/** `file` of a step: the file a Create File step wrote. */
export type WorkflowStepFile = {
	spaceId: string;
	path: string;
	name: string;
	size: number;
	type: 'html' | 'pdf' | 'md';
};

export type WorkflowSubagent = {
	id: string;
	name: string;
	task: string;
	model: string | null;
	status: 'running' | 'waiting' | 'done' | 'failed' | 'cancelled';
	activity: string | null;
};

export type WorkflowStep = {
	nodeId: string;
	status: WorkflowStepStatus;
	/** The agent of an agent step; null for any other step. */
	agentId: string | null;
	/** The agent run of an agent step; null for any other step. */
	agentRunId: string | null;
	chatId: string | null;
	inputText: string | null;
	/**
	 * An agent step's final answer, but also an input's answer, what a decided approval or a finish
	 * did, and `true`/`false` for an "If; then" step. Only an agent step's counts as a result.
	 */
	resultText: string | null;
	error: string | null;
	file: WorkflowStepFile | null;
	message: string | null;
	kind: 'approval' | 'input' | null;
	expiresAt: string | null;
	questions: string[];
	createdAt: string;
	finishedAt: string | null;
	subagents: WorkflowSubagent[];
	costMicro: number | null;
	stopReason: 'spend_limit' | null;
};

/** `GET /api/workflows/{workflowId}/runs/{runId}` */
export type WorkflowRun = {
	id: string;
	status: WorkflowRunStatus;
	origin: 'manual' | 'scheduled' | 'event';
	triggerNodeId: string | null;
	input: string | null;
	inputRestriction?: {
		inputOrigin: 'public_form' | 'external_mail' | 'external_webhook' | 'external_connector';
		withheld: string[];
		contentTrustOptIn: boolean;
	};
	cancelRequestedAt: string | null;
	createdAt: string;
	finishedAt: string | null;
	costMicro: number;
	steps: WorkflowStep[];
	/** The canvas as the run started: the spec does not spell out its fields. */
	graph?: IDataObject;
};

/** A row of `GET /api/workflows/{workflowId}/runs`: the run without its steps. */
export type WorkflowRunSummary = {
	id: string;
	status: WorkflowRunStatus;
	origin: 'manual' | 'scheduled' | 'event';
	createdAt: string;
	finishedAt: string | null;
	costMicro: number;
};

export type WorkflowTag = {
	id: string;
	name: string;
	color: string;
};

/** A row of `GET /api/workflows`. */
export type Workflow = {
	id: string;
	name: string;
	description: string;
	/** The canvas: the spec does not spell out its fields. */
	graph?: IDataObject;
	nextRunAt: string | null;
	active: boolean;
	archivedAt: string | null;
	createdAt: string;
	updatedAt: string;
	versionId: string | null;
	tags: WorkflowTag[];
};

/** A row of `GET /api/workflows/approvals`: a step waiting for a person. */
export type WorkflowApproval = {
	workflowId: string;
	workflowName: string;
	runId: string;
	runStartedAt: string;
	nodeId: string;
	stepName: string;
	message: string;
	prompt: string;
	review: IDataObject | null;
	then: IDataObject | null;
	kind: 'approval' | 'input';
	expiresAt: string | null;
	questions: string[];
	waitingSince: string;
};

/** The paged envelope all three list endpoints share. */
export type Paged<Key extends string, Row> = { [K in Key]: Row[] } & {
	totalCount: number;
	hasNextPage: boolean;
};
