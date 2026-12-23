import type { INodeProperties } from 'n8n-workflow';

export interface ResourceDefinition {
	name: string;
	value: string;
	description: string;
	gateway: boolean;
}

export interface OperationDefinition {
	name: string;
	value: string;
	description: string;
	action: string;
	gateway: boolean;
}

export const RESOURCES: ResourceDefinition[] = [
	{ name: 'AI', value: 'ai', description: 'Inference: chat, images, speech, embeddings, transcription', gateway: true },
	{ name: 'App', value: 'app', description: 'Canvas apps: run their named queries and writes against oneData', gateway: false },
	{ name: 'Artifact', value: 'artifact', description: 'Hub artifacts (markdown, PDFs, distilled documents)', gateway: false },
	{ name: 'Audit Log', value: 'auditLog', description: 'Hub audit logs (EU AI Act compliance records)', gateway: false },
	{ name: 'Chat', value: 'chat', description: 'Hub chat management', gateway: false },
	{ name: 'Compliance Pattern', value: 'compliancePattern', description: 'Hub compliance patterns (EU AI Act content policies)', gateway: false },
	{ name: 'Dataset', value: 'dataset', description: 'Tables in a oneData space: schema, CSV import and export', gateway: false },
	{ name: 'Dataset Row', value: 'datasetRow', description: 'Rows in a oneData table: append, read, update, delete', gateway: false },
	{ name: 'Miscellaneous', value: 'miscellaneous', description: 'Authentication checks and helpers', gateway: true },
	{ name: 'Project', value: 'project', description: 'Hub projects', gateway: false },
	{ name: 'Reference', value: 'reference', description: 'Browse hub spaces and files as chat references', gateway: false },
	{ name: 'Space', value: 'space', description: 'Hub spaces and files', gateway: false },
	{ name: 'Usage', value: 'usage', description: 'What the AI cost over a period, by day, model and member', gateway: false },
	{ name: 'Workflow', value: 'workflow', description: 'Start, follow and read the result of oneAI workflow runs', gateway: false },
	{ name: 'Workflow Approval', value: 'workflowApproval', description: 'Approvals and questions that oneAI workflows are waiting on', gateway: false },
];

export const OPERATIONS: Record<string, OperationDefinition[]> = {
	ai: [
		{
			name: 'Create Embedding',
			value: 'createEmbedding',
			description: 'Generate vector embeddings for text',
			action: 'Create an embedding',
			gateway: true,
		},
		{
			name: 'Create Response',
			value: 'createResponse',
			description: 'Send a message to an AI model and get a response',
			action: 'Create a response',
			gateway: true,
		},
		{
			name: 'Edit Image',
			value: 'editImage',
			description: 'Edit an existing image from a text prompt',
			action: 'Edit an image',
			gateway: true,
		},
		{
			name: 'Generate Image',
			value: 'generateImage',
			description: 'Generate an image from a text prompt',
			action: 'Generate an image',
			gateway: true,
		},
		{
			name: 'Generate Speech',
			value: 'generateSpeech',
			description: 'Synthesize speech audio from text',
			action: 'Generate speech',
			gateway: true,
		},
		{
			name: 'List Available AI Models',
			value: 'listModels',
			description: 'List all available AI models',
			action: 'List available AI models',
			gateway: true,
		},
		{
			name: 'List Available Image Models',
			value: 'listImageModels',
			description: 'List all available image generation models',
			action: 'List available image models',
			gateway: true,
		},
		{
			name: 'Transcribe Audio',
			value: 'transcribeAudio',
			description: 'Transcribe an audio file to text',
			action: 'Transcribe audio',
			gateway: true,
		},
	],
	app: [
		{ name: 'Get Bindings', value: 'getBindings', description: 'List the named queries and writes of an app, with the SQL they run', action: 'List the queries and writes of an app', gateway: false },
		{ name: 'Run Query', value: 'runQuery', description: 'Run a named read-only query of an app against its dataset. Returns at most 200 rows unless the app raised its limit, and reports truncated.', action: 'Run a bound query of an app (read only)', gateway: false },
		{ name: 'Run Write', value: 'runWrite', description: "Run a named write of an app: executes the SQL statements the app's author stored under that name, as one transaction, and changes data in its dataset", action: 'Run a bound write of an app (changes dataset data)', gateway: false },
	],
	artifact: [
		{ name: 'Create', value: 'create', description: 'Create an artifact in a space, optionally from a chat message', action: 'Create an artifact', gateway: false },
		{ name: 'Delete', value: 'delete', description: 'Delete an artifact from a space', action: 'Delete an artifact (destructive)', gateway: false },
		{ name: 'Export PDF', value: 'exportPdf', description: 'Export an artifact as a PDF', action: 'Export artifact as PDF', gateway: false },
		{ name: 'Export PPTX', value: 'exportPptx', description: 'Export a presentation artifact as a PPTX file', action: 'Export artifact as PPTX', gateway: false },
		{ name: 'Get Markdown', value: 'getMarkdown', description: 'Get the markdown content of an artifact', action: 'Get artifact markdown', gateway: false },
		{ name: 'List All', value: 'listAll', description: 'List all artifacts with optional filtering', action: 'List all artifacts', gateway: false },
		{ name: 'List by Space', value: 'listBySpace', description: 'List artifacts in a specific space', action: 'List artifacts in space', gateway: false },
	],
	auditLog: [
		{ name: 'Export', value: 'export', description: 'Export audit logs as a ZIP archive holding one CSV or JSON file. The columns are chosen per export, and all of them are included by default.', action: 'Export audit logs', gateway: false },
		{ name: 'Get', value: 'get', description: 'Get an audit log by ID', action: 'Get an audit log', gateway: false },
		{ name: 'List', value: 'list', description: 'List audit logs with optional filtering', action: 'List audit logs', gateway: false },
		{ name: 'Review', value: 'review', description: 'Record an admin verdict on a log the compliance layer flagged, blocking or unblocking the request it held', action: 'Submit a review verdict on an audit log', gateway: false },
	],
	chat: [
		{ name: 'Create', value: 'create', description: 'Create a new chat', action: 'Create a chat', gateway: false },
		{ name: 'Decide Tool Call', value: 'decideToolCall', description: 'Approve or decline a tool call a chat turn is waiting on. Approving lets the AI carry out what the tool does, on your account.', action: 'Approve or decline an AI tool call (approving lets the AI act)', gateway: false },
		{ name: 'Delete', value: 'delete', description: 'Delete a chat', action: 'Delete a chat', gateway: false },
		{ name: 'Export', value: 'export', description: 'Export a chat as a Markdown document', action: 'Export a chat as Markdown', gateway: false },
		{ name: 'Get', value: 'get', description: 'Get chat history', action: 'Get a chat', gateway: false },
		{ name: 'Get Blob', value: 'getBlob', description: 'Download an image or file that a chat produced, as binary data. Get returns the blob IDs, on the parts of its assistant messages.', action: 'Get a chat blob', gateway: false },
		{ name: 'Get Blob URL', value: 'getBlobUrl', description: 'Generate a pre-authenticated URL for a chat blob. The link is signed and time-limited, needs no oneAI credential, and is stored in the execution data.', action: 'Get a chat blob URL', gateway: false },
		{ name: 'Get Turn', value: 'getTurn', description: 'Read where a chat turn stands: waiting for a tool call to be decided, or done with its answer', action: 'Get the state of a chat turn', gateway: false },
		{ name: 'List', value: 'list', description: 'List chats with optional filtering', action: 'List all chats', gateway: false },
		{ name: 'Rate Message', value: 'rateMessage', description: 'Rate an assistant message thumbs up or down. Removing a rating is not part of this node, although the API supports it.', action: 'Rate a chat message', gateway: false },
		{ name: 'Save Blob to Space', value: 'saveBlobToSpace', description: 'Save a chat blob into a space as a file, without moving the bytes through n8n', action: 'Save a chat blob to a space', gateway: false },
		{ name: 'Update', value: 'update', description: 'Update chat details (rename, switch branch, or set persona/agent)', action: 'Update a chat', gateway: false },
	],
	compliancePattern: [
		{ name: 'Create', value: 'create', description: 'Create a custom compliance pattern', action: 'Create a compliance pattern', gateway: false },
		{ name: 'Delete', value: 'delete', description: 'Delete a custom compliance pattern', action: 'Delete a compliance pattern', gateway: false },
		{ name: 'Edit', value: 'edit', description: 'Edit a custom compliance pattern', action: 'Edit a compliance pattern', gateway: false },
		{ name: 'List', value: 'list', description: 'List default and custom compliance patterns', action: 'List compliance patterns', gateway: false },
		{ name: 'Set Enabled', value: 'setEnabled', description: 'Enable or disable a compliance pattern for the whole organization', action: 'Enable or disable a compliance pattern (affects the whole organization)', gateway: false },
	],
	dataset: [
		{ name: 'Create', value: 'create', description: 'Create an empty dataset with a typed schema', action: 'Create a dataset', gateway: false },
		{ name: 'Delete', value: 'delete', description: 'Permanently delete a dataset and all its rows. The table name must be typed a second time to confirm.', action: 'Delete a dataset and all its rows (irreversible)', gateway: false },
		{ name: 'Export CSV', value: 'exportCsv', description: 'Export a whole dataset as a CSV file', action: 'Export a dataset as CSV', gateway: false },
		{ name: 'Import CSV', value: 'importCsv', description: 'Bulk-append the rows of a CSV file to a dataset', action: 'Import a CSV into a dataset', gateway: false },
		{ name: 'List', value: 'list', description: 'List the datasets in a space with their columns and row counts', action: 'List datasets in space', gateway: false },
		{ name: 'List Spaces', value: 'listSpaces', description: 'List the spaces that hold datasets, to get a space ID for the other dataset operations', action: 'List dataset spaces', gateway: false },
		{ name: 'Update Schema', value: 'updateSchema', description: 'Removed by oneAI: running this returns an error', action: 'Update a dataset schema (removed)', gateway: false },
	],
	datasetRow: [
		{ name: 'Append', value: 'append', description: 'Append one row per input item', action: 'Append a dataset row', gateway: false },
		{ name: 'Append Many', value: 'appendMany', description: 'Append every input item in a single CSV request, without row IDs', action: 'Append many dataset rows', gateway: false },
		{ name: 'Delete', value: 'delete', description: 'Delete rows from a dataset by their IDs', action: 'Delete dataset rows (destructive)', gateway: false },
		{ name: 'List', value: 'list', description: "List a dataset's rows, each with its row ID", action: 'List dataset rows', gateway: false },
		{ name: 'Update', value: 'update', description: 'Update named columns of one row by its ID', action: 'Update a dataset row', gateway: false },
	],
	miscellaneous: [
		{ name: 'Check Authentication', value: 'checkAuth', description: 'Check the authenticated user and return their details', action: 'Check authenticated user', gateway: true },
	],
	// `Create` and `Delete` were removed: oneAI no longer serves `POST /api/projects` or
	// `DELETE /api/projects/{projectId}`. The capability is back under the names of the endpoints
	// that do exist - `Instantiate Template` creates a project from a template, `Archive` retires
	// one - and deliberately not under the old names, because neither is a drop-in replacement:
	// instantiating takes a template ID rather than a name, and archiving is reversible.
	project: [
		{ name: 'Archive', value: 'archive', description: 'Archive a project', action: 'Archive a project', gateway: false },
		{ name: 'Get', value: 'get', description: 'Get a project by ID', action: 'Get a project', gateway: false },
		{ name: 'Instantiate Template', value: 'instantiateTemplate', description: 'Create a new project from a project template', action: 'Create a project from a template', gateway: false },
		{ name: 'List', value: 'list', description: 'List all projects', action: 'List all projects', gateway: false },
		{ name: 'Unarchive', value: 'unarchive', description: 'Restore a project from the archive', action: 'Unarchive a project', gateway: false },
		{ name: 'Update', value: 'update', description: 'Update a project', action: 'Update a project (changes its settings)', gateway: false },
	],
	reference: [
		{ name: 'List Files', value: 'listFiles', description: 'List files accessible for attaching as references', action: 'List reference files', gateway: false },
		{ name: 'List Spaces', value: 'listSpaces', description: 'List spaces accessible for attaching as references', action: 'List reference spaces', gateway: false },
	],
	space: [
		{ name: 'Add Team', value: 'addTeam', description: 'Add a team to a space, giving every member access to its data', action: 'Give a team access to a space (changes who can see its data)', gateway: false },
		{ name: 'Add User', value: 'addUser', description: 'Add a user to a space, giving them access to its data', action: 'Give a user access to a space (changes who can see its data)', gateway: false },
		{ name: 'Create', value: 'create', description: 'Create a new space', action: 'Create a space', gateway: false },
		{ name: 'Delete', value: 'delete', description: 'Delete a space', action: 'Delete a space (destructive)', gateway: false },
		{ name: 'Delete File', value: 'deleteFile', description: 'Delete a file from a space', action: 'Delete file from space', gateway: false },
		{ name: 'Download File', value: 'downloadFile', description: 'Download a file from a space', action: 'Download file from space', gateway: false },
		{ name: 'Embed Files', value: 'embedFiles', description: 'Queue files/folders for embedding', action: 'Embed files in space', gateway: false },
		{ name: 'Get', value: 'get', description: 'Get a space by ID', action: 'Get a space', gateway: false },
		{ name: 'Get Extracted Text', value: 'getExtractedText', description: 'Get the extracted Markdown text of a file in a space, without downloading its bytes', action: 'Get extracted text of a file in space', gateway: false },
		{ name: 'Get File Stats', value: 'getFileStats', description: 'Get embedding progress counts for every file in a space. Embedding is asynchronous, so this is how a workflow learns that Upload File and Embed Files have finished: poll until pending reaches zero.', action: 'Get file stats in space', gateway: false },
		{ name: 'List', value: 'list', description: 'List all spaces', action: 'List all spaces', gateway: false },
		{ name: 'List Files', value: 'listFiles', description: 'List files in a space', action: 'List files in space', gateway: false },
		{ name: 'List Folder', value: 'listFolder', description: 'List the direct children of one folder in a space, files and subfolders', action: 'List folder contents in space', gateway: false },
		{ name: 'List Teams', value: 'listTeams', description: 'List teams assigned to a space', action: 'List teams in space', gateway: false },
		{ name: 'List Users', value: 'listUsers', description: 'List users assigned to a space', action: 'List users in space', gateway: false },
		{ name: 'Remove Team', value: 'removeTeam', description: 'Remove a team from a space', action: 'Remove team from space', gateway: false },
		{ name: 'Remove User', value: 'removeUser', description: 'Remove a user from a space', action: 'Remove user from space', gateway: false },
		{ name: 'Rename File', value: 'renameFile', description: 'Rename a file in place, keeping its embeddings and its upload metadata', action: 'Rename file in space', gateway: false },
		{ name: 'Sync', value: 'sync', description: 'Synchronize a linked space', action: 'Sync a space', gateway: false },
		{ name: 'Transfer File', value: 'transferFile', description: 'Move or copy a file between spaces. To rename a file inside its own space use Rename File, which keeps the embeddings a transfer does not promise to preserve.', action: 'Transfer file between spaces', gateway: false },
		{ name: 'Upload File', value: 'uploadFile', description: 'Upload a file to a space', action: 'Upload file to space', gateway: false },
	],
	usage: [
		{ name: 'Get', value: 'get', description: 'Get what the AI cost over a period, by day, model and member, as one answer or one item per row', action: 'Get AI usage and cost', gateway: false },
	],
	workflow: [
		{ name: 'Cancel Run', value: 'cancelRun', description: 'Stop a running workflow run', action: 'Cancel a workflow run', gateway: false },
		{ name: 'Get', value: 'get', description: 'Get one workflow: whether it is on, its tags and when it runs next', action: 'Get a workflow', gateway: false },
		{ name: 'Get Result', value: 'getResult', description: 'Get the text and file a finished run produced', action: 'Get the result of a workflow run', gateway: false },
		{ name: 'Get Spending', value: 'getSpending', description: 'Get the most one run of a workflow may cost, and what recent runs really cost', action: 'Get the spending limit of a workflow', gateway: false },
		{ name: 'Get Run', value: 'getRun', description: 'Get the status and steps of a workflow run', action: 'Get a workflow run', gateway: false },
		{ name: 'List', value: 'list', description: 'List your own workflows', action: 'List workflows', gateway: false },
		{ name: 'List Runs', value: 'listRuns', description: 'List the recent runs of a workflow', action: 'List runs of a workflow', gateway: false },
		{ name: 'Run', value: 'run', description: 'Start a run of a workflow. It costs money and its input counts as trusted: never pass unchecked third-party text.', action: 'Run a workflow (costs money, input is trusted)', gateway: false },
		{ name: 'Set Active', value: 'setActive', description: 'Switch a workflow on or off. On lets its triggers (a schedule, an app event) start runs by themselves, and every run costs money.', action: 'Switch a workflow on or off (on starts runs that cost money)', gateway: false },
		{ name: 'Set Spending', value: 'setSpending', description: 'Set the most one run of a workflow may cost, or remove that limit. Removing it lets a run cost any amount.', action: 'Set or remove the spending limit of a workflow', gateway: false },
	],
	workflowApproval: [
		{ name: 'Answer Input', value: 'answerInput', description: 'Answer the questions of a workflow step that waits for input', action: 'Answer an input step of a workflow run', gateway: false },
		{ name: 'Decide', value: 'decide', description: 'Approve or reject a workflow step that waits for approval, letting the workflow carry out what it guards', action: 'Approve or reject a parked workflow step', gateway: false },
		{ name: 'List', value: 'list', description: 'List the workflow steps that wait for a person right now', action: 'List workflow steps waiting for a person', gateway: false },
	],
};

export const DEFAULT_RESOURCE = 'ai';
export const DEFAULT_OPERATION_PER_RESOURCE: Record<string, string> = {
	ai: 'createResponse',
	app: 'getBindings',
	artifact: 'listAll',
	auditLog: 'list',
	chat: 'list',
	compliancePattern: 'list',
	dataset: 'list',
	datasetRow: 'list',
	miscellaneous: 'checkAuth',
	project: 'list',
	reference: 'listSpaces',
	space: 'list',
	usage: 'get',
	workflow: 'list',
	workflowApproval: 'list',
};

/**
 * 🔴 `resource` and `operation` as STATIC option arrays, and why that matters more than the
 * credential-aware filtering it replaces.
 *
 * n8n's node creator is **action-first**: it builds a node's entries in the nodes panel from the
 * static `options` of `resource` and `operation`, and from the `action` string on each operation.
 * Version 0.1.9 moved both parameters to `loadOptions`, which is evaluated only after a node is
 * already on the canvas. The node therefore produced **zero actions**, and searching the panel for
 * "oneai" found nothing at all - not the operations, not the node. Measured on a real instance:
 * this node 0 options / 0 actions, Slack 7 and 17 options / 7 actions, and even the minimal shipped
 * Perplexity node 1 and 1 / 4. `0.1.8` had static options and no `loadOptionsMethod` anywhere.
 *
 * The values are generated from the same `RESOURCES` / `OPERATIONS` the router validates against,
 * so they cannot drift apart, and they are byte-identical to what `loadOptions` returned - nothing
 * is renamed and no saved workflow changes meaning.
 *
 * What this costs, deliberately: a static list cannot be filtered by the credential, so a
 * Gateway-only credential now shows hub operations in the dropdown. `isOperationAllowed` still
 * refuses them at runtime with a message naming the reason. A worse dropdown for Gateway users beats
 * an invisible node for everyone.
 */
export const resourceProperty: INodeProperties = {
	displayName: 'Resource',
	name: 'resource',
	type: 'options',
	noDataExpression: true,
	default: DEFAULT_RESOURCE,
	options: RESOURCES.map((r) => ({
		name: r.name,
		value: r.value,
		description: r.description,
	})),
};

/**
 * One `operation` property per resource, each shown only for its own resource - the shape n8n's
 * own nodes use, and the one the node creator reads to build actions.
 */
export const operationProperties: INodeProperties[] = RESOURCES.map((r) => {
	// 🔴 Bound to a local first, and that is not a style choice. `node-param-default-missing`
	// resolves a `default` written as a literal or as a plain identifier, and gives up on a member
	// expression — which is why `resourceProperty` above passes with `default: DEFAULT_RESOURCE`
	// while the same value read as `DEFAULT_OPERATION_PER_RESOURCE[r.value]` did not.
	//
	// It used to carry an `eslint-disable-next-line` instead. That suppression made `npm run lint`
	// green while `@n8n/scan-community-package` — which does not honour inline disables — failed
	// the whole package, and it did so through `0.2.0` and `0.3.0` with every gate reporting clean.
	// Verified byte-for-byte when this changed: the emitted `operationProperties` are identical.
	const defaultOperation = DEFAULT_OPERATION_PER_RESOURCE[r.value] ?? '';

	return {
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: [r.value],
			},
		},
		default: defaultOperation,
		options: (OPERATIONS[r.value] ?? []).map((o) => ({
			name: o.name,
			value: o.value,
			description: o.description,
			action: o.action,
		})),
	};
});

export const isOperationAllowed = (
	resource: string,
	operation: string,
	gatewayOnly: boolean,
): boolean => {
	if (gatewayOnly) {
		const resourceDef = RESOURCES.find((r) => r.value === resource);
		if (!resourceDef?.gateway) return false;
	}
	const ops = OPERATIONS[resource] ?? [];
	const opDef = ops.find((o) => o.value === operation);
	if (!opDef) return false;
	if (gatewayOnly && !opDef.gateway) return false;
	return true;
};
