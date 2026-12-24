# n8n-nodes-oneai

A community node for [n8n](https://n8n.io/) that integrates with the [oneAI](https://oneai.eu) platform — an AI hub providing access to multiple AI models and collaboration features.

The point of the node is composition: it is the junction where the output of any of n8n's hundreds of other nodes becomes oneAI data — a dataset row, a file in a space, an artifact — and where an AI answer becomes the input of the next node in a workflow. It is not a mirror of the oneAI API, and it does not try to be.

## Installation

On any n8n instance with community nodes enabled, the oneAI node is offered in the nodes panel: search for **oneAI** and install it from there.

You can also install it explicitly under **Settings → Community nodes → Install**, using the package name `@oneai-eu/n8n-nodes-oneai`.

## Authentication

This node uses **Bearer Token** authentication via an API key.

To configure credentials in n8n:

| Field            | Description                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------- |
| **oneAI URL**    | Base URL of your oneAI instance (e.g. `https://hub.oneai.eu`)                                 |
| **API Key**      | Your API key, generated from your oneAI hub settings                                          |
| **Gateway Only** | Show only the oneAI Gateway (inference) features and hide the hub resources. Off by default.  |

Two classes of key exist and the credential test picks its endpoint from the prefix: keys starting with `oai-gk_` are Gateway-plan keys and are validated against the oneAI Gateway (`/api/openai/v1/models`); every other key (`oai_`) is validated against the hub (`/api/auth/check`).

Turning **Gateway Only** on hides the hub-only resources. A workflow built against the hub and then switched to a gateway credential may need its resource re-selected.

## Supported Resources & Operations

**94 working operations across 15 resources.** The dropdown lists one more, Update Schema, which oneAI removed and which only returns an error. The tables below are derived from `nodes/OneAi/modes.ts`, the same file the node's **Resource** and **Operation** dropdowns are built from, and they follow the order the dropdown shows. Names and descriptions are the ones the dropdown shows, verbatim. Operations that exist as source files but are not dispatched are not listed here, because they ship to nobody.

### AI (8 operations)

Inference through the oneAI Gateway: chat, images, speech, embeddings, transcription. Available with both key classes.

| Operation                   | Description                                      |
| --------------------------- | ------------------------------------------------ |
| Create Embedding            | Generate vector embeddings for text              |
| Create Response             | Send a message to an AI model and get a response |
| Edit Image                  | Edit an existing image from a text prompt        |
| Generate Image              | Generate an image from a text prompt             |
| Generate Speech             | Synthesize speech audio from text                |
| List Available AI Models    | List all available AI models                     |
| List Available Image Models | List all available image generation models       |
| Transcribe Audio            | Transcribe an audio file to text                 |

**Create Response input modes:**
- **Messages** — user-friendly role/content fields
- **JSON** — full control for complex conversations, images, etc.

**Create Response options:** Reasoning Effort (Low, Medium, High, Extra High, Max; oneAI ignores it for models that do not reason), a time zone for timestamp formatting, and **Chat Association** — route the message through an existing oneAI chat so it carries that chat's context and history. With association off, oneAI creates a chat in your personal project for the call.

**Create Response and chats it creates.** Without **Associate with Chat**, Create Response makes a new chat in your personal project for each item and leaves it there. **Delete Chat After the Answer** (under Chat Options) deletes it once the answer is back, and also when the request fails, so retries do not pile up chats; the item then carries `chatDeleted: true`, because its `chatId` points at a chat that is gone. It never deletes a chat you gave, and a failed delete is reported as a hint, not an error. Who you are is asked once per run, not once per item. **Tool Calls That Need Approval** is described under Chat.

**Create Embedding** takes either a single text or a JSON array of texts, and offers an encoding format.

### App (3 operations)

Canvas apps are oneAI artifacts with named, owner-written SQL attached to them: **reads** (a `SELECT`) and **writes** (one or more statements run as a single transaction), both against the app's oneData dataset space. This is the only way to run a join, an aggregate or an upsert against oneData from n8n. The node never sends SQL: it sends the *name* and a JSON object of *parameters*, and oneAI runs what the app stored. Both fields take the app's space ID and the app's ID (**Artifact > List by Space** returns it).

| Operation    | What it does                                                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Get Bindings | The dataset space, every read (name, SQL, `maxRows`) and every write (name, statements, `public`). The app's HTML is not returned                  |
| Run Query    | Runs one named read. Returns one item `{ rows, rowCount, truncated }`                                                                             |
| Run Write    | Runs one named write. Returns `{ ok, changes, results, version }`                                                                                 |

🔴 **Run Write executes the SQL the app's author stored under that name and changes data.** Nothing in this node can tell you what a name does: run **Get Bindings** first and read the statements. It runs as the key's user, so it can do no more than that user may. It is also reachable by an AI Agent that uses this node as a tool, in one hop, and no confirmation in this node stops a model that was fed hostile text.

`truncated` is never hidden: a read returns at most 200 rows unless the app raised its `maxRows` (up to 10000), and says so in `truncated`. Values are not coerced: booleans come back as `0`/`1` and JSON as text. Parameter names starting with `oneai_` are filled in by oneAI; the node refuses to send them.

### Artifact (7 operations)

Hub artifacts — markdown, PDFs, presentations, distilled documents — inside spaces.

| Operation     | Description                                                   |
| ------------- | ------------------------------------------------------------- |
| Create        | Create an artifact in a space, optionally from a chat message |
| Delete        | Delete an artifact from a space                               |
| Export PDF    | Export an artifact as a PDF                                   |
| Export PPTX   | Export a presentation artifact as a PPTX file                 |
| Get Markdown  | Get the markdown content of an artifact                       |
| List All      | List all artifacts with optional filtering                    |
| List by Space | List artifacts in a specific space                            |

**Export PDF** and **Export PPTX** are siblings: both fetch the rendered file from oneAI and write the bytes into a binary property, so the result can go straight into an email, a file-storage node or a Convert node. PPTX only produces a file for an artifact oneAI can render as a presentation.

### Audit Log (4 operations)

The compliance record oneAI keeps for EU AI Act purposes: which pattern matched a request, what the compliance layer did about it, and — where it held the request — an admin's verdict on it.

| Operation | Description                                                                                                                                        |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Export    | Export audit logs as a ZIP archive holding one CSV or JSON file. The columns are chosen per export, and all of them are included by default.        |
| Get       | Get an audit log by ID                                                                                                                             |
| List      | List audit logs with optional filtering                                                                                                            |
| Review    | Record an admin verdict on a log the compliance layer flagged, blocking or unblocking the request it held                                           |

**List** filters on **Origin** (nine values), **Risk Level**, **Since** and **User ID**. Two things about it were measured against a live instance rather than read from the spec:

- **`Since` is exclusive.** A log whose `createdAt` is exactly the value passed is *not* returned. That is the behaviour a scheduled poll wants: store the newest `createdAt` you saw, pass it back on the next tick, and nothing is read twice or skipped.
- 🔴 **The API caps a page at 30 rows and clamps silently** — it does not reject a larger request, it just returns 30. The node therefore keeps reading pages until **Limit** is satisfied. Releases up to and including `0.2.0` sent the limit straight through, so a workflow asking for 50 received 30 and was told nothing.

**Review** submits `block` or `unblock` on a log the compliance layer held, with an optional review note. It is an approval, it is admin-only on the oneAI side, and its outcome defaults to `block` — a half-configured node declines a held request rather than approving it. See [What an AI agent can do with this node](#what-an-ai-agent-can-do-with-this-node) before you connect this node to an AI Agent.

**Export** writes the archive into a binary property, so n8n's own **Compression** and **Extract from File** nodes open it without a second tool. All ten columns are on by default, because an audit export is opened to answer who did what; three of them — **User ID**, **Matched Text** and **Reasoning** — carry personal data or reproduce the content that triggered a pattern, and deselecting them is one click.

**`Export` and the oneAI defect it used to hit.** On the oneAI build tested on 2026-09-04, `POST /api/audit/logs/export` answered **HTTP 500** for every request (`column reference "org_id" is ambiguous`, a database defect on the oneAI side). oneAI fixed it on 2026-10-04, and the fix is part of the production release `v2026.12.13`. This node's `Export` was written against the published API contract and its archive was proven to open in the Compression node against a local stub; **it has not been re-run against a real oneAI since the fix**, so treat the first real archive as unproven and check that it opens.

### Chat (12 operations)

Create and manage AI chat conversations in the hub, and get the files and images a chat produced back out of it.

| Operation           | Description                                                                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Create              | Create a new chat                                                                                                                                                              |
| Decide Tool Call    | Approve or decline a tool call a chat turn is waiting on. Approving lets the AI carry out what the tool does, on your account.                                                |
| Delete              | Delete a chat                                                                                                                                                                  |
| Export              | Export a chat as a Markdown document                                                                                                                                           |
| Get                 | Get chat history                                                                                                                                                               |
| Get Blob            | Download an image or file that a chat produced, as binary data. Get returns the blob IDs, on the parts of its assistant messages.                                               |
| Get Blob URL        | Generate a pre-authenticated URL for a chat blob. The link is signed and time-limited, needs no oneAI credential, and is stored in the execution data.                          |
| Get Turn            | Read where a chat turn stands: waiting for a tool call to be decided, or done with its answer                                                                                  |
| List                | List chats with optional filtering                                                                                                                                             |
| Rate Message        | Rate an assistant message thumbs up or down. Removing a rating is not part of this node, although the API supports it.                                                          |
| Save Blob to Space  | Save a chat blob into a space as a file, without moving the bytes through n8n                                                                                                  |
| Update              | Update chat details (rename, switch branch, or set persona/agent)                                                                                                              |

**Tool calls that need a person's yes.** When the AI in a chat wants to use a tool that needs confirmation, oneAI **refuses the call and answers without it** unless told otherwise, and it says nothing about it to the workflow. In **AI > Create Response**, the option **Tool Calls That Need Approval: Wait for Approval** changes that: the turn stops at the call, and the output carries `status: "waiting_confirmation"`, the `messageId` and `pendingConfirmations` (each with `callId`, `name`, `arguments`, and for some a `methodRisk`). Show that to a person, then answer it with **Chat > Decide Tool Call** (`callId`, **Approve** on or off). With **Wait for the Answer** on, the decision returns the finished turn, waiting 90 seconds at most; otherwise read it later with **Chat > Get Turn**. A parked call waits 24 hours, and a new message to the chat skips it. Parked turns keep their chat, so **Delete Chat After the Answer** does not delete them. 🔴 **Approving runs the call on your account.** Decide Tool Call is reachable by a model that has this node as a tool, so an agent could approve its own calls: keep it out of an agent's reach (see below).

🔴 **A chat lives in a space, and only in a space whose provider is `Project`.** Passing any other space ID — an oneAI Storage space, a oneData space — is rejected with `Chats can only be created in projects.` **List** filters by space ID for the same reason.

**Where a blob ID comes from.** `Chat > Get` returns the whole chat as **one item**, with the blob parts on its assistant messages, so reaching a blob ID takes a Split Out node (or a `flatMap` expression) between `Get` and the blob operations. `Chat > List` is not a discovery path: its `blobId` sits under `lastUserMessage.parts`. The chat that produced an image is the one `AI > Create Response` returns a `chatId` for.

The three blob operations differ in where the bytes end up, not in what they fetch:

- **Get Blob** brings the bytes into n8n as binary data. Pass the blob's **MIME Type** from `Get`; the default is `application/octet-stream`, which is honest about unknown bytes but gives n8n no preview and no file extension.
- **Get Blob URL** returns a signed link instead. Measured live: the signature is enforced, the link expires **one hour** after it is minted, and it needs no oneAI credential at all — so anyone who can read the execution can fetch the blob until it expires. The API answers with a *relative* path; the node emits it verbatim as `url` and adds `absoluteUrl`, resolved against the credential's base URL, which is the one a Slack message or an HTTP Request node can use.
- **Save Blob to Space** keeps the bytes inside oneAI: they move server-side, so a large file never passes through n8n at all, and the next embedding run picks it up.

**Export** produces the chat as Markdown. Its **Include Redacted Values** switch is off by default and the flag is sent only when it is on; turning it on returns the original values oneAI's compliance redaction removed, into the workflow output and therefore into the execution record.

### Compliance Pattern (5 operations)

Content policies for the EU AI Act: the default patterns oneAI ships, plus your organization's own.

| Operation   | Description                                 |
| ----------- | ------------------------------------------- |
| Create      | Create a custom compliance pattern          |
| Delete      | Delete a custom compliance pattern          |
| Edit        | Edit a custom compliance pattern            |
| List        | List default and custom compliance patterns |
| Set Enabled | Enable or disable a compliance pattern for the whole organization |

**List** keeps a Limit above 100 by paging (oneAI allows 100 per page).

### Dataset (7 operations)

oneData tables inside a space: schema, CSV import and export. A dataset lives in a space whose provider is **oneData (Data Tables)**, which `Space > Create` can create.

| Operation     | Description                                                                            |
| ------------- | -------------------------------------------------------------------------------------- |
| Create        | Create an empty dataset with a typed schema                                            |
| Delete        | Permanently delete a dataset and all its rows. The table name is typed a second time   |
| Export CSV    | Export a whole dataset as a CSV file                                                   |
| Import CSV    | Bulk-append the rows of a CSV file to a dataset                                        |
| List          | List the datasets in a space with their columns and row counts                         |
| List Spaces   | List the spaces that hold datasets, to get a space ID for the other dataset operations |
| Update Schema | Removed by oneAI: running this returns an error                                        |

**List Spaces** exists so a workflow can discover its datasets instead of carrying a space ID pasted in by hand. It lists only the spaces whose provider is oneData — the provider is pinned by the operation, not offered as a parameter, because an author who wants the other providers wants `Space > List` — and every item carries a top-level `spaceId`. That is exactly the input `Dataset > List` takes, so `List Spaces → List → Dataset Row > Append` composes with no glue node between the steps: n8n's own item loop fans the middle step out over every space.

🔴 **Delete is irreversible and removes every row.** **Table Name (Confirm)** is required and must equal **Table Name** exactly: otherwise the operation fails before any request is sent, so an expression that resolved to the wrong table deletes nothing. The output carries `rowCount`, the rows the table held. It is reachable by an AI Agent that uses this node as a tool.

Column types are DuckDB types: `BIGINT`, `BOOLEAN`, `DATE`, `DOUBLE`, `JSON`, `TIME`, `TIMESTAMP`, `TIMESTAMPTZ`, `UUID`, `VARCHAR`.

### Dataset Row (5 operations)

Rows in a oneData table. See [Working with datasets](#working-with-datasets) below for the one choice that matters.

| Operation   | Description                                                      |
| ----------- | ---------------------------------------------------------------- |
| Append      | Append one row per input item                                    |
| Append Many | Append every input item in a single CSV request, without row IDs |
| Delete      | Delete rows from a dataset by their IDs                          |
| List        | List a dataset's rows, each with its row ID                      |
| Update      | Update named columns of one row by its ID                        |

### Miscellaneous (1 operation)

| Operation            | Description                                           |
| -------------------- | ----------------------------------------------------- |
| Check Authentication | Check the authenticated user and return their details |

### Project (6 operations)

| Operation            | Description                                  |
| -------------------- | -------------------------------------------- |
| Archive              | Archive a project                            |
| Get                  | Get a project by ID                          |
| Instantiate Template | Create a new project from a project template |
| List                 | List all projects                            |
| Unarchive            | Restore a project from the archive           |
| Update               | Update a project                             |

`Create` and `Delete` were removed when the oneAI endpoints behind them stopped existing. **Instantiate Template** and **Archive** are the honest equivalents, and deliberately not renames of what was removed:

- **Instantiate Template** creates a project from a project template. It takes a template ID, not a name and a description, and its optional **Name** defaults to the template's own name — the node omits the field rather than sending an empty string. Templates are made in oneAI; the node does not list or create them, and there is no endpoint that creates an empty project.
- **Archive** is how a project is retired. It deletes nothing, and it is reversible — that is what **Unarchive** is for. It is also **per user**: the API describes a project's `archived` flag as whether the *calling user* has archived it from their own view, so archiving through this node retires the project from the view of the identity the API key belongs to, not for the whole organization.

🔴 **Archive and Unarchive report a refusal with HTTP 200.** The endpoint behind them authorizes each project on its own and answers `200` with the refused project named in the response body, so the status code says nothing about whether anything happened. The node therefore never reads success from the status. It emits `{ projectId, action, success, error }`, and sets `success: false` with oneAI's own message in `error` whenever the project is absent from the response's `succeeded` list — including the case where oneAI names it in neither list. **Check `success`.** The node not throwing is not evidence that the project was archived; branch on the field with an If node if anything downstream depends on it.

Both take one project per input item and send it as a one-element request, so archiving many projects is n8n's item loop rather than an Aggregate node in front.

### Reference (2 operations)

Browse hub spaces and files as references to attach to conversations and artifacts.

| Operation   | Description                                        |
| ----------- | -------------------------------------------------- |
| List Files  | List files accessible for attaching as references  |
| List Spaces | List spaces accessible for attaching as references |

Both take **Limit** (1 to 100, which oneAI enforces) and **Offset** to page through the answer, which carries `totalCount`; without them oneAI's own page size applies. **List Spaces** also takes **Kind** (space, dataset or workspace) and lists every kind together without it.

### Space (21 operations)

Hub spaces and the files in them. A space is backed by a storage provider, and the provider decides what the space can hold.

| Operation           | Description                                                                                                                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Add Team            | Add a team to a space, giving every member access to its data                                                                                                                                                                                                          |
| Add User            | Add a user to a space, giving them access to its data                                                                                                                                                                                                          |
| Create              | Create a new space                                                                                                                                                                                                             |
| Delete              | Delete a space                                                                                                                                                                                                                 |
| Delete File         | Delete a file from a space                                                                                                                                                                                                     |
| Download File       | Download a file from a space                                                                                                                                                                                                   |
| Embed Files         | Queue files/folders for embedding                                                                                                                                                                                              |
| Get                 | Get a space by ID                                                                                                                                                                                                              |
| Get Extracted Text  | Get the extracted Markdown text of a file in a space, without downloading its bytes                                                                                                                                            |
| Get File Stats      | Get embedding progress counts for every file in a space. Embedding is asynchronous, so this is how a workflow learns that Upload File and Embed Files have finished: poll until pending reaches zero.                           |
| List                | List all spaces                                                                                                                                                                                                                |
| List Files          | List files in a space                                                                                                                                                                                                          |
| List Folder         | List the direct children of one folder in a space, files and subfolders                                                                                                                                                        |
| List Teams          | List teams assigned to a space                                                                                                                                                                                                 |
| List Users          | List users assigned to a space                                                                                                                                                                                                 |
| Remove Team         | Remove a team from a space                                                                                                                                                                                                     |
| Remove User         | Remove a user from a space                                                                                                                                                                                                     |
| Rename File         | Rename a file in place, keeping its embeddings and its upload metadata                                                                                                                                                         |
| Sync                | Synchronize a linked space                                                                                                                                                                                                     |
| Transfer File       | Move or copy a file between spaces. To rename a file inside its own space use Rename File, which keeps the embeddings a transfer does not promise to preserve.                                                                  |
| Upload File         | Upload a file to a space                                                                                                                                                                                                       |

**Uploading a file is not the same as being able to ask about it.** oneAI extracts and embeds a file asynchronously, and until that finishes the file is invisible to retrieval and `Get Extracted Text` answers **404**. `Get File Stats` is the completion signal — it returns `totalFiles`, `embedded`, `pending`, `error`, `notEmbedded`, `unsupported`, `tooLarge` and `patternExcluded` for the whole space — so the shape that works is **Upload File → Wait → Get File Stats → IF `pending` is 0**, looping back to the Wait, with `error` and `tooLarge` as the failure branch.

🔴 **Rename File and Transfer File are not interchangeable, and the difference is measured, not assumed.** A `Transfer File` into the *same* space with mode `move` — the obvious way to rename a file before this operation existed — set the file's `embeddingStatus` back to `notEmbedded` and made its extracted text 404 again. `Rename File` left both intact. Use `Rename File` inside a space; use `Transfer File` to move or copy between spaces.

**List Folder** lists one folder's direct children — files and subfolders — rather than every path in the space, which is what makes a tree walk with a Loop Over Items node possible. Folder rows carry `hasSubfolders` and `fileCount`, so a walk knows where to descend without fetching the level first, and every row carries the space's `orgPagesExhausted` flag: when it is true the organization is out of its monthly page allowance and files awaiting vision extraction are queued rather than processed.

**List's Provider filter** is loaded from `GET /api/spaces/providers`, so it offers the providers you actually hold spaces for (a provider this node does not know yet appears under its raw name). **Provider (Typed)** accepts any other provider name and wins over the list; values saved by earlier versions still work.

**Providers** — the twenty values `Create` offers: oneAI Storage, oneData (Data Tables), Project, ClickUp, Dynamics Sales, Fireflies, Forgejo, GitHub, Google Drive, HTTP API, HubSpot, Lexoffice, MCP, N8N, OneDrive or SharePoint, OneGlue, Outlook, Plytix, SMB Share, Weclapp.

Providers that authenticate through OAuth additionally need an authorization code and a signed state, both issued by oneAI outside n8n. Providers this node does not model as individual fields can be configured through the **Provider Options (JSON)** field.

### Usage (1 operation)

What the AI cost, for FinOps: **Get** takes a **Start Date** and **End Date** and returns the usage and cost by day, model and, for an organization admin, member, plus storage. By default it is one item with everything oneAI returned; **Split Into Items** turns it into one item per day and model, per model, or per member and model, which a spreadsheet or database node can take as it is. The day of a per-day item is an ISO date (`2026-12-21`). A date alone (`2026-12-21`) is read as midnight UTC, a date and time without a time zone in the time zone of the n8n server. A period with no usage gives no items, not an error; the member split, though, fails for anyone who is not an organization admin, because oneAI leaves the members out for them.

### Workflow (10 operations)

Runs oneAI's multi-step agent workflows as one step of an n8n workflow. The **Workflow** field is a list of *your own* workflows (oneAI shows a workflow only to the person who created it; the ID of somebody else's is answered with "not found"), or any ID through an expression. oneAI allows 3 open runs per workflow and 10 across all of your workflows; a start beyond that is refused with a 409 and its reason.

| Operation | What it does |
|---|---|
| Run | Starts a run (`input` up to 4000 characters, longer text is refused before any request). Returns `{ runId, workflowId }`, or with **Wait For Completion** the finished run |
| Get Run | Status, steps and cost of one run. The canvas (`graph`) is dropped unless **Include Canvas** is on |
| Get Result | `result` (the answer of the last finished agent step; `null` if no agent step answered), `file` (the file of a Create File step, which feeds `Space > Download File`), `status`, `finishedAt`, `costMicro` |
| List | Your own workflows, filterable by status, search and tag IDs. `graph` is dropped by default |
| List Runs | The recent runs of one workflow |
| Cancel Run | Stops a running run |
| Get | One workflow: whether it is on, its tags, when it runs next. The canvas is dropped unless **Include Canvas** is on |
| Set Active | Switches a workflow on or off. 🔴 **On** lets its triggers (a schedule, an app event) start runs by themselves, and every run costs money; off stops them, a run by hand still works. It is refused with a reason when the workflow is archived, has no trigger of its own or could not run now |
| Get Spending | The most one run may cost, for the workflow and each of its agents, and the median of what recent runs cost. Amounts are micro-cents: 100,000,000 is one euro |
| Set Spending | Sets that limit in euro, with an optional **Overspend Percent**, or **Remove Limit**. Only the workflow's own limit is set, never an agent's. It applies from the next step a run starts. 🔴 Removing the limit lets a run cost any amount |

**Wait For Completion** polls until the run is finished **or is waiting for a person** (an approval or input step would otherwise hang until the timeout), with a **Timeout** (default 300 s) and a **Poll Interval** (default 5 s). A timeout is not an error: the run goes on in oneAI and the output carries its current status and `timedOut: true`.

Things to plan for: every run costs money (`costMicro`); a workflow allows **three runs at once** and a fourth is answered with an error, so use Batching or a Wait node when looping over many items; oneAI keeps only the **20 newest finished runs** per workflow, so read the result while waiting rather than storing the run ID for later. `Get Result` is derived by this node, not stated by the API: it is the answer of the last finished **agent** step. The text of an If, approval, input or finish step is not an answer and is ignored. For a workflow whose last agent step only reports what it did (for example "email sent"), read `steps` with `Get Run` instead. On timeout the output has `timedOut: true`; if the n8n execution was stopped while waiting it has `executionCancelled: true` instead. That field is about the n8n execution only: a run cancelled in oneAI (for example with Cancel Run) shows `status: "cancelled"` and `executionCancelled: false`.

🔴 **Trust warning — the `input` is trusted input.** A run started with an API key is treated as input from the key's owner, exactly as if they had typed it. oneAI withholds nothing and every tool the workflow has (web, browser, MCP, API, workspace, memory) stays available. If you pipe a webhook body, an email or a form field into **Input**, a stranger can steer that workflow. This node cannot detect where the text came from. For third-party data, use the workflow's inbound webhook through n8n's HTTP Request node. **Run** and **Cancel Run** are also reachable by an AI Agent that uses this node as a tool.

### Workflow Approval (3 operations)

Workflow steps that wait for a person, so that the question can be routed to Slack, email or a form and the answer sent back.

| Operation | What it does |
|---|---|
| List | The steps waiting right now (`workflowId`, `runId`, `nodeId`, `kind` of `approval` or `input`, `message`, `questions`, `waitingSince`) |
| Decide | Approves or rejects an approval step. **Decision defaults to Reject** |
| Answer Input | Answers an input step: one answer per question (1 to 5, each up to 4000 characters), in order |

🔴 **Decide lets the workflow carry out what it guards** (sending an email, writing a file), and it is reachable by an AI Agent tool. Never let a model that has read `message`, `review` or `then` decide on its own: those can contain text taken from third-party content. The same trust warning as for **Run** applies to **Answer Input**.

**Building an approval flow.** There is no trigger, because oneAI cannot call n8n; the queue is polled instead:

1. **Schedule Trigger** (for example every minute).
2. **oneAI > Workflow Approval > List**, Return All.
3. **Remove Duplicates** with the operation **Remove Items Processed in Previous Executions** and the value `{{ $json.runId }}-{{ $json.nodeId }}`, so each waiting step is handled once. The default operation of that node only removes duplicates *within one execution*, and the queue is not an event stream: a step stays in it until it is decided, so every tick of the schedule would ask about it again.
4. Send the question to a person (Slack, Email, Form) and wait for the answer.
5. **oneAI > Workflow Approval > Decide** or **Answer Input**, with `workflowId`, `runId` and `nodeId` from step 2. An error that the step is no longer waiting means somebody else decided first.

🔴 **Two things about `Space > Create` are worth knowing before you automate it.** Its **Authorization Code**, **State** and **Provider Options (JSON)** fields are *node parameters*, not credentials: n8n masks the first two in the editor but stores all three in the workflow definition in clear text, and snapshots them into every execution record. A single-use OAuth code is a fair thing to put there; a long-lived provider key is not. And the operation's response carries `webhookUrl`, which embeds a routing token that oneAI's own wizard shows only once — it is a secret that will otherwise sit in the execution log for as long as the log is kept. Route it into a store rather than leaving it in the output.

## Working with datasets

This is the feature the node exists for: hundreds of n8n nodes can pull rows out of another application, and this is what lands them in oneAI.

### Append or Append Many

Two operations write rows, and they are separate operations rather than one operation with a batching toggle, because the difference is visible in the output.

| | **Append** | **Append Many** |
| --- | --- | --- |
| requests | one per input item | **one for the whole input**, as a CSV import |
| output | one item per input item | **a single item** for the whole batch |
| row IDs | ❌ none on current oneAI (`rowId` is `null`) — read them with `List` | ❌ none |
| types | taken from the JSON value | converted from CSV text by the column's type |
| failure | per item, so the node's **On Error → Continue** setting is meaningful | one atomic transaction — one bad row rejects the whole batch |
| volume | 1 000 items cost 1 000 HTTP calls | 1 000 items cost 1 call |

**Use `Append`** when the column types have to survive, or when you want errors per row. To `Update` or `Delete` afterwards, get the `rowId` from `Dataset Row > List`.

**Use `Append Many`** for volume, when the rows are write-and-forget.

A `BIGINT` column reads back as a number whichever operation wrote it. `BOOLEAN` values read back as `1` / `0`, and `JSON` values as a text string.

Because `Append Many` makes one request for the whole input, expressions in its **Space ID** and **Table Name** are evaluated against the **first item only**.

### Where the schema comes from

`Dataset > Create` takes an explicit typed schema and is the way to get typed columns. Both bulk paths — `Dataset > Import CSV` and `Dataset Row > Append Many` — offer **Create Table if Missing**, which lets the import create the dataset. A CSV is untyped, so a dataset created that way gets **all-`VARCHAR` columns**.

With that switch off the node lists the space's datasets first and fails with a named error if the name does not exist. That check is not decoration: the API answers `200` to an import into a mistyped table name, and the rows land in a new empty shadow table with nothing reported anywhere.

Unknown columns are rejected by oneAI rather than added silently. oneAI no longer offers schema changes through its API, so add, drop or rename columns in oneAI itself.

### Supplying values

`Append`, `Append Many` and `Update` share a **Data Mode**:

- **Auto-Map Input Data to Columns** — the incoming item *is* the row; its field names are matched to column names. Use **Fields to Ignore** to drop the ones that are not columns.
- **Map Each Column Below** — set each column by hand. Every value is handed over as a string.
- **Raw JSON** — the only mode that preserves numbers, booleans and native `JSON` column values exactly.

`Dataset Row > List` returns each row flattened with its `rowId` at the top level, which is what `Update` and `Delete` expect. Turning **Simplify** off returns the raw `{ id, data }` shape instead — worth doing if the table has a column literally named `rowId`.

## Models

`AI > Generate Image` and `AI > Edit Image` use `gpt-image-2` when no model is chosen; a saved `gpt-image-1`, `gpt-image-1-mini` or `gpt-image-1.5`, which OpenAI has retired, is replaced by it. `AI > Create Embedding` defaults to `oneai-embed` (2560 dimensions), so check the dimension of an existing vector store before writing into it.

## Binary data

Operations that **write** a file into a binary property: `AI > Generate Image`, `AI > Edit Image`, `AI > Generate Speech`, `Artifact > Export PDF`, `Artifact > Export PPTX`, `Audit Log > Export`, `Chat > Get Blob`, `Dataset > Export CSV`, `Space > Download File`.

Operations that **read** one: `AI > Edit Image`, `AI > Transcribe Audio`, `Dataset > Import CSV`, `Space > Upload File`.

`Chat > Save Blob to Space` moves bytes **without** a binary property at either end: oneAI copies the blob into the space itself, so a large file never travels through n8n.

`AI > Generate Speech` speaks with oneAI's own models: pick the **Language** (German by default, English, French, Spanish or Italian), each with one fixed voice. **Voice** only applies if you set a custom **Model**. Workflows that used the former default `gpt-4o-mini-tts`, which OpenAI shuts down on 2027-01-06, now speak German unless Language is set.

It returns raw PCM — 24 kHz, 16-bit signed little-endian, mono, with no WAV or MP3 header. Downstream nodes that expect a playable file have to wrap or convert it.

## Features

- **Multi-model AI access** — query multiple AI models through a single node, with the model list loaded live from your instance
- **oneData datasets** — create typed tables and land rows from any other n8n node in them, one at a time with row IDs or in bulk
- **Automatic pagination** — list operations transparently handle paginated API responses
- **Rides out short outages**: a request oneAI never received (a refused or unresolvable connection, `503`, `429`) is sent again up to four times over about 15 seconds; see [Retries](#retries)
- **Storage integration** — spaces backed by OneDrive/SharePoint, Google Drive, GitHub, SMB, and a range of business applications
- **File management** — upload, download, rename, transfer and embed files across spaces, with an embedding-progress signal so a workflow knows when a file is ready to be asked about
- **Compliance** — read the EU AI Act audit trail, export it as a ZIP for a spreadsheet or a warehouse, and record a `block` / `unblock` verdict on a request the compliance layer held
- **Chat artefacts** — the images and files a chat produced can leave oneAI as binary data, as a signed link, or straight into a space
- **Item linking** — every output row names the input item it actually came from, so `$('Node Name').item` and the editor's item-linking view resolve correctly
- **Percent-encoded request paths** — every ID the node interpolates into a request path is percent-encoded, in every operation, so a value arriving from an upstream node cannot steer the request to a different endpoint than the one the operation names
- **Usable as an AI tool** — the node is exposed to n8n's AI Agent nodes; read [what that means](#what-an-ai-agent-can-do-with-this-node) before you wire it to one

## What you can build

Three workflows that were not possible before, written as the node's own reason to exist: it is a junction in a graph, not a mirror of an API.

**The file-ingestion loop finally has an ending.** *Google Drive (Download File) → oneAI (`Space > Upload File`) → Wait → oneAI (`Space > Get File Stats`) → IF `pending` is 0 → oneAI (`AI > Create Response`) → Slack.* A workflow could always upload a contract into a space and ask oneAI to embed it, and then it was blind: embedding is asynchronous and nothing said when it had finished, so the workflow either raced the embedder and answered from an index that did not contain the document yet, or hard-coded a sleep long enough to be safe and slow. `Get File Stats` is the completion signal, so the question is asked exactly once, as soon as it can be answered correctly — and `error` and `tooLarge` give the loop a failure branch it never had.

**oneAI's own document extraction, available to the rest of n8n.** *Gmail Trigger (with attachment) → oneAI (`Space > Upload File`) → oneAI (`Space > Get Extracted Text`) → Notion, Google Docs or any AI node.* oneAI already runs extraction and OCR over every file it ingests, and that work used to be locked inside oneAI: an author who wanted the text of a scanned PDF ran a second extraction with a second tool, paid for the same page twice, and got a different answer from the one oneAI's own search works against. `Get Extracted Text` returns the verbatim Markdown oneAI derived, so a scanned invoice that arrives by email becomes structured text with no second OCR vendor anywhere in the workflow.

**The compliance review loop closes outside oneAI's UI.** *Schedule Trigger → oneAI (`Audit Log > List`, filtered by `Since`) → Filter on `summary.reviewRequired` → Slack (send and wait for approval) → oneAI (`Audit Log > Review`).* When oneAI's compliance layer blocked a request and flagged it for review, the verdict could only be given by an admin signing in to oneAI. The blocked request now raises a message in the compliance channel, the reviewer answers in Slack, and the answer goes back as `unblock` or `block` with the reviewer's note. `Audit Log > List` emits one item per log with its `id` and `summary.reviewRequired`, so the Filter needs no Split Out, and `Since` is what stops the channel repeating itself on every tick.

## What an AI agent can do with this node

The node sets `usableAsTool: true`, so an n8n AI Agent can call it directly. n8n exposes a node to agents as a whole or not at all — `usableAsTool` takes no operation filter — so **every operation listed above is reachable by a model in one step**, including the ones that change state and the ones that move sensitive content. Grant it the way you would grant an API key, not the way you would grant a search box.

An operation's **action** string is literally the description the model reads, which is why they are worded as they are. The operations worth knowing about before you wire this node to an agent:

- **`Audit Log > Review`** records an organization admin's `block` or `unblock` decision on a compliance record that oneAI flagged. It is an approval, and a model can cast it. If a human is meant to decide, keep this node out of the agent's toolset and drive `Review` from a separate, non-agent branch of the workflow — the human gate belongs in the workflow, because the node cannot put one there for you.
- **`Chat > Export` with Include Redacted Values switched on** returns the original values that compliance redaction removed. The switch is off by default and the node sends the flag only when it is on, but an agent that sets parameters can set this one.
- **`Audit Log > Export`** produces a ZIP of audit records. All ten columns are included by default, among them **User ID** (personal data), **Matched Text** (the content that triggered the pattern) and **Reasoning** (which can quote the content it judged). Deselect what an audience does not need.
- **`Chat > Get Blob URL`** returns a signed link that needs **no oneAI credential** and lives for an hour. Anyone holding it — anyone who can open the execution, or read n8n's database — can fetch the blob until it expires, without an account and without membership of the space. Prefer `Chat > Get Blob`, which returns the bytes as binary data, when the link does not need to leave n8n.
- **`Chat > Decide Tool Call`** approves a tool call that oneAI parked for a person. A model that has this node as a tool can approve its own calls. Keep it out of an agent's toolset and drive it from a branch a person controls.
- **`Workflow Approval > Decide`** does the same for a workflow's approval steps, with the same caveat.
- **`Compliance Pattern > Set Enabled`** switches a pattern on or off **for the whole organization**, not for the workflow that calls it.
- **`Space > Add User` and `Space > Add Team`** give people access to a space's data. **`Project > Update`** changes a project's settings.
- **`Workflow > Set Active`** lets a workflow's triggers start runs by themselves, and **`Workflow > Set Spending`** can remove a workflow's cost limit.
- **Destructive operations** — `Chat > Delete`, `Space > Delete`, `Space > Delete File`, `Space > Remove User`, `Space > Remove Team`, `Artifact > Delete`, `Dataset Row > Delete`, and `Chat > Save Blob to Space` with **Replace** on — do what they say, with no confirmation step. (`Dataset > Delete` asks for the table name twice; that guards against a typo, not against an agent.)

The credential is the real boundary here, not the node: an agent can do what the API key can do. If that is too much, give the agent a credential for a oneAI user who is not an organization admin — `Audit Log > Review` is admin-only server-side.

### What n8n stores

Everything a node outputs is written to the execution record and is readable by anyone who can open that execution or read n8n's database. For this node that can include chat transcripts, the full extracted text of space documents, audit-log archives and the signed blob URL above. That content then lives under **n8n's** execution-pruning settings rather than under oneAI's retention policy — worth checking `EXECUTIONS_DATA_MAX_AGE` and `EXECUTIONS_DATA_PRUNE` on your instance before running these operations at volume.

## What this node does not do

Honesty is more useful here than a coverage percentage. oneAI's API is far larger than this node, and that is deliberate: the measure is what a workflow author can build, not how much of the API is mirrored.

- **No sign-in, sign-up or OAuth flows.** The node authenticates with an API key, and that is the whole authentication story. Spaces backed by an OAuth provider still need their authorization code and signed state issued by oneAI outside n8n.
- **No administration.** Teams, members, organization settings, API keys, webhooks, agent builder and integrations are not exposed. They are administrative surfaces rather than workflow junctions.
- **No way to remove a message rating** once `Chat > Rate Message` has set one. oneAI supports it (a `DELETE` on the same path) and the node deliberately does not, so that nobody assumes a rating placed by a workflow is permanent.
- **No trigger.** The node is an action node; it cannot start a workflow when something changes in oneAI. Poll with a Schedule Trigger in front of a list operation.
- **No streaming.** `AI > Create Response` returns the completed answer, not a token stream.
- **No tool/function-calling definitions** on `AI > Create Response`.
- **No empty-project creation, and no project deletion.** oneAI has no endpoint for either any more, so the node offers what oneAI actually does instead: `Project > Instantiate Template` creates a project from a template, and `Project > Archive` retires one reversibly, per user. Neither is a drop-in replacement for the `Create` and `Delete` operations they succeed, and the differences are set out under [Project](#project-6-operations).

## Retries

A short interruption at oneAI's edge (a deploy, a restart) used to end a long-running execution at the next request. The node now sends a request again, up to **four times** with a backoff of roughly 1, 2, 4 and 8 seconds, when the failure means oneAI did nothing with it:

- the connection was refused or the host could not be resolved (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `ENETUNREACH`, `EHOSTUNREACH`);
- oneAI answered `503` or `429`. Where the host still passes the `Retry-After` header through (n8n older than 1.102.0), it is honoured up to 30 seconds.

A failure **after** the request may have arrived (a reset or timed-out connection, `502`, `504`) is retried only for reads and for operations that are safe to repeat: `Space > Upload File` with **Replace** on, and the embedding request **Auto Embed** sends. Everything else surfaces at once, because sending it twice could create a second chat, a second row or a second file. Every answer that would be the same next time (`400`, `401`, `403`, `404`, `500`, …) surfaces at once, too.

Retries happen per request, inside the node, and log a warning in n8n's log. They are independent of n8n's own **Retry On Fail** setting, which still runs the whole node again for every item if you switch it on. A cancelled execution stops retrying.

## Compatibility

The node declares `typeVersion: 1`, which is what every workflow that uses it stores. Upgrading the package replaces the code behind that version rather than adding a new one, so an upgrade reaches every existing workflow.

Operations added in a release are additive and safe. Where a release has had to remove or change an operation — because the oneAI endpoint behind it no longer exists — it is named in that release's notes.

**Failed requests and your credential.** When an HTTP request fails, the node strips the credential out of the underlying error before turning it into an n8n error, so a failed execution of this node does not carry your API key in its saved record. n8n 1.102.0 and later (which ship `n8n-workflow` 1.99.0 and later) also suppress it themselves. On n8n 1.101.0 and earlier the node's scrub is the only protection, and it has not been verified on a running instance that old, so upgrade if you can. This covers *this* node only: on an n8n older than 1.102.0, treat a failed execution of any other credentialed node as containing that node's credential.

**Error messages.** When oneAI refuses a request, the error's message is oneAI's own reason (for example "This workflow already has 3 runs in progress. Wait for one to finish, or cancel one.") instead of n8n's generic wording for the status code. With **On Error → Continue**, the same text is what the node emits as `error`.

## Development

```bash
# Install dependencies
npm install

# Build
npm run build

# Boot a local n8n with this node loaded
npm run dev

# Lint (n8n's own rule set)
npm run lint
npm run lint:fix

# Type check
npx tsc --noEmit

# Check the shipped surface against oneAI's OpenAPI spec — method, path and request shape
node scripts/drift-check.mjs

# Check that every `pairedItem` names the input item it claims to
node scripts/paired-item-check.mjs

# Check the node is still discoverable in n8n's nodes panel
node scripts/panel-check.mjs
```

The three `scripts/*.mjs` checks exit `0` when clean, `1` on a finding and `2` when their own
extractor stops matching the source — a `2` means every number they printed is meaningless, not that
the node is fine.

## License

[MIT](LICENSE.md)
