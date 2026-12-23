import type { IDataObject } from 'n8n-workflow';

/**
 * The shapes of a headless chat turn, written out of the spec (`POST /api/chats/{chatId}/http`,
 * `GET …/turns/{messageId}`, `POST …/confirm`). `type` aliases, not interfaces, so that they stay
 * assignable to n8n's `IDataObject` - see CLAUDE.md, "Types come from oneAI's OpenAPI spec".
 */

export type ChatTurnStatus =
	| 'completed'
	| 'waiting_confirmation'
	| 'resuming'
	| 'expired'
	| 'canceled'
	| 'failed';

/** One tool call a parked turn waits on. */
export type PendingConfirmation = {
	callId: string;
	name: string;
	/** The call's arguments as the model wrote them, a JSON text. */
	arguments: string;
	riskTier?: string;
	windowCapable?: boolean;
	editableFields?: string[];
	expiresAt?: string;
	methodRisk?: 'write' | 'destructive';
	revokesPublicAccess?: IDataObject;
};

export type ChatTurn = {
	status: ChatTurnStatus;
	response: string;
	messageId: string;
	sources: Array<{ spaceId: string; path: string; summary: string; score?: number }>;
	chatId: string;
	pendingConfirmations?: PendingConfirmation[];
	error?: { code: string; message: string };
};

/** The answer of `POST /api/chats/{chatId}/confirm`. */
export type ChatConfirmResult = {
	approved: boolean;
	resumeAfter: string;
	turn?: ChatTurn;
};
