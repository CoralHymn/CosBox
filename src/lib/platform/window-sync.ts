import type { MessageSegment } from '../core/types';
import { newId } from '../utils/id';

export type WindowRole = 'main' | 'mini';

export type WindowSyncMessage =
	| { type: 'hello'; sender: string; role: WindowRole }
	| { type: 'workspace'; sender: string; workspaceId: string }
	| { type: 'snapshot'; sender: string; workspaceId: string }
	| { type: 'stream-start'; sender: string; workspaceId: string }
	| {
			type: 'stream-state';
			sender: string;
			workspaceId: string;
			segments: MessageSegment[];
			phase: string | null;
			error: string | null;
	  }
	| { type: 'stream-end'; sender: string; workspaceId: string }
	| { type: 'stop-request'; sender: string; ownerId: string };

export type WindowSyncPayload = WindowSyncMessage extends infer Message
	? Message extends WindowSyncMessage
		? Omit<Message, 'sender'>
		: never
	: never;

export interface WindowSync {
	readonly id: string;
	publish: (payload: WindowSyncPayload) => void;
	dispose: () => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

export function parseWindowSyncMessage(value: unknown): WindowSyncMessage | null {
	if (!isRecord(value) || typeof value.sender !== 'string' || typeof value.type !== 'string') {
		return null;
	}
	if (value.type === 'hello') {
		return value.role === 'main' || value.role === 'mini'
			? { type: 'hello', sender: value.sender, role: value.role }
			: null;
	}
	if (value.type === 'stop-request') {
		return typeof value.ownerId === 'string'
			? { type: 'stop-request', sender: value.sender, ownerId: value.ownerId }
			: null;
	}
	if (typeof value.workspaceId !== 'string') return null;
	if (value.type === 'workspace' || value.type === 'snapshot' || value.type === 'stream-end') {
		return { type: value.type, sender: value.sender, workspaceId: value.workspaceId };
	}
	if (value.type === 'stream-start') {
		return { type: 'stream-start', sender: value.sender, workspaceId: value.workspaceId };
	}
	if (value.type === 'stream-state') {
		if (!Array.isArray(value.segments)) return null;
		if (value.phase !== null && typeof value.phase !== 'string') return null;
		if (value.error !== null && typeof value.error !== 'string') return null;
		return {
			type: 'stream-state',
			sender: value.sender,
			workspaceId: value.workspaceId,
			segments: value.segments as MessageSegment[],
			phase: value.phase as string | null,
			error: value.error as string | null
		};
	}
	return null;
}

export function createWindowSync(
	role: WindowRole,
	onMessage: (message: WindowSyncMessage) => void
): WindowSync | null {
	if (typeof BroadcastChannel === 'undefined') return null;
	const id = newId();
	const channel = new BroadcastChannel('cosbox:window-sync');
	const handleMessage = (event: MessageEvent<unknown>): void => {
		const message = parseWindowSyncMessage(event.data);
		if (message !== null && message.sender !== id) onMessage(message);
	};
	channel.addEventListener('message', handleMessage);
	channel.postMessage({ type: 'hello', sender: id, role } satisfies WindowSyncMessage);
	return {
		id,
		publish: (payload) =>
			channel.postMessage({ ...payload, sender: id } satisfies WindowSyncMessage),
		dispose: () => {
			channel.removeEventListener('message', handleMessage);
			channel.close();
		}
	};
}
