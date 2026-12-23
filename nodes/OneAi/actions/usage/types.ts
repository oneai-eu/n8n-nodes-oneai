import type { IDataObject } from 'n8n-workflow';

/** What `GET /api/stats/usage` answers, written out of the spec. `type` aliases, see CLAUDE.md. */

/** The coarse figures of one model on one day, or of one member's model. */
export type UsageDayModel = { requests: number; tokens: number; cost: number };

/** The fine figures of one model over the whole period. */
export type UsageModel = {
	requests: number;
	inputTokens: number;
	cachedTokens: number;
	outputTokens: number;
	inputCost: number;
	cachedCost: number;
	outputCost: number;
	cost: number;
	audioSeconds?: number;
};

export type UsageResponse = {
	ai: {
		byDay: Record<string, { byModel: Record<string, UsageDayModel> }>;
		byModel: Record<string, UsageModel>;
		/** Present for an admin only. */
		byMember?: Record<
			string,
			{ email: string; kind: 'user' | 'system' | 'deleted'; byModel: Record<string, UsageDayModel> }
		>;
	};
	/** Per storage space: the spec says only "object". */
	storage: IDataObject;
	storageOrgLimit: string;
	storageOrgUsedBytes: number;
	storageKeptVersionsBytes?: number;
};
