import type { INodePropertyOptions } from 'n8n-workflow';

/**
 * The storage providers a space can have, as oneAI's API spells them.
 *
 * This list is shared by `space:create` (which sends `provider` in the body) and `space:list`
 * (which sends it as a query filter). Both used to offer `local`, `google`, `onedrive` and
 * `sharepoint`, none of which are in the enum the API accepts - four of the five values in the
 * filter were dead, and `create` could not succeed with any provider but GitHub.
 *
 * Neither drift tier catches this: tier 1 sees a path that still resolves, and tier 3 only
 * checks enum membership for string literals in the source. These values arrive from a node
 * parameter at runtime, so nothing mechanical was ever going to look at them.
 */
export const PROVIDER_OPTIONS: INodePropertyOptions[] = [
	{ name: 'ClickUp', value: 'clickUp' },
	{ name: 'Dynamics Sales', value: 'dynamicsSales' },
	{ name: 'Fireflies', value: 'fireflies' },
	{ name: 'Forgejo', value: 'forgejo' },
	{ name: 'GitHub', value: 'github' },
	{ name: 'Google Drive', value: 'googleDrive' },
	{ name: 'HTTP API', value: 'httpApi' },
	{ name: 'HubSpot', value: 'hubspot' },
	{ name: 'Lexoffice', value: 'lexoffice' },
	{ name: 'MCP', value: 'mcp' },
	{ name: 'N8N', value: 'n8n' },
	{ name: 'oneAI Storage', value: 'seaweed' },
	{ name: 'oneData (Data Tables)', value: 'oneData' },
	{ name: 'OneDrive or SharePoint', value: 'oneDrive' },
	{ name: 'OneGlue', value: 'oneglue' },
	{ name: 'Outlook', value: 'outlook' },
	{ name: 'Plytix', value: 'plytix' },
	{ name: 'Project', value: 'project' },
	{ name: 'SMB Share', value: 'smb' },
	{ name: 'Weclapp', value: 'weclapp' },
];

/**
 * The values this node used to offer, mapped onto the ones the API accepts.
 *
 * A workflow saved before this fix stores one of these strings, and n8n never validates that a
 * stored value is still one of the options - so without this map it would keep sending a dead
 * value silently. `sharepoint` maps to `oneDrive` because SharePoint drives are addressed
 * through that provider: its `driveId` is documented as "the ID of the OneDrive/SharePoint
 * drive".
 */
const LEGACY_PROVIDERS: Record<string, string> = {
	local: 'seaweed',
	google: 'googleDrive',
	onedrive: 'oneDrive',
	sharepoint: 'oneDrive',
};

/** `pattern` of a provider in `GET /api/spaces/providers`. */
export const PROVIDER_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,63}$/;

/**
 * The `space:list` provider filter's picker, from `GET /api/spaces/providers` (the providers the
 * caller actually holds spaces for). Known providers keep their display name from
 * `PROVIDER_OPTIONS`; a provider this node does not know yet is offered under its raw value, so a
 * provider oneAI adds later is selectable without a node release. "All" stays first.
 */
export function providerFilterOptions(providers: string[]): INodePropertyOptions[] {
	const known = new Map(PROVIDER_OPTIONS.map((o) => [o.value as string, o.name]));
	const options = providers
		.filter((p) => PROVIDER_PATTERN.test(p))
		.map((p) => ({ name: known.get(p) ?? p, value: p }))
		.sort((a, b) => a.name.localeCompare(b.name));
	return [{ name: 'All', value: '' }, ...options];
}

/**
 * The provider a `space:list` call filters on. A value typed into "Provider (Typed)" wins over the
 * picker, and must look like a provider name; the picker value passes through `resolveProvider`.
 */
export function chooseProviderFilter(picked?: string, typed?: string): string | undefined {
	const t = typed?.trim();
	if (t) {
		if (!PROVIDER_PATTERN.test(t)) {
			throw new Error(
				`Provider (Typed) "${t}" is not a provider name: it starts with a letter and holds only letters and digits (at most 64).`,
			);
		}
		return t;
	}
	return picked ? resolveProvider(picked) : undefined;
}

/** Translate a stored provider value into one the API accepts. */
export function resolveProvider(provider: string): string {
	return LEGACY_PROVIDERS[provider] ?? provider;
}
