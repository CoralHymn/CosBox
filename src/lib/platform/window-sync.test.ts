import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWindowSync, parseWindowSyncMessage, type WindowSyncMessage } from './window-sync';

class MockBroadcastChannel {
	static instances: MockBroadcastChannel[] = [];
	readonly name: string;
	readonly sent: unknown[] = [];
	private listener: ((event: MessageEvent<unknown>) => void) | null = null;
	closed = false;

	constructor(name: string) {
		this.name = name;
		MockBroadcastChannel.instances.push(this);
	}

	addEventListener(_type: string, listener: (event: MessageEvent<unknown>) => void): void {
		this.listener = listener;
	}

	removeEventListener(): void {
		this.listener = null;
	}

	postMessage(data: unknown): void {
		this.sent.push(data);
	}

	receive(data: unknown): void {
		this.listener?.({ data } as MessageEvent<unknown>);
	}

	close(): void {
		this.closed = true;
	}
}

afterEach(() => {
	vi.unstubAllGlobals();
	MockBroadcastChannel.instances = [];
});

describe('window sync protocol', () => {
	it('accepts workspace, stream and stop messages', () => {
		expect(parseWindowSyncMessage({ type: 'workspace', sender: 'a', workspaceId: 'ws' })).toEqual({
			type: 'workspace',
			sender: 'a',
			workspaceId: 'ws'
		});
		expect(
			parseWindowSyncMessage({
				type: 'stream-state',
				sender: 'a',
				workspaceId: 'ws',
				segments: [{ kind: 'text', content: '你好' }],
				phase: null,
				error: null
			})
		).toMatchObject({ type: 'stream-state', phase: null, error: null });
		expect(parseWindowSyncMessage({ type: 'stop-request', sender: 'a', ownerId: 'b' })).toEqual({
			type: 'stop-request',
			sender: 'a',
			ownerId: 'b'
		});
	});

	it.each([
		null,
		{},
		{ type: 'workspace', sender: 'a' },
		{
			type: 'stream-state',
			sender: 'a',
			workspaceId: 'ws',
			segments: null,
			phase: null,
			error: null
		},
		{ type: 'unknown', sender: 'a', workspaceId: 'ws' }
	])('rejects malformed payload %j', (payload) => {
		expect(parseWindowSyncMessage(payload)).toBeNull();
	});

	it('publishes with a stable sender id and ignores its own messages', () => {
		vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
		const received: WindowSyncMessage[] = [];
		const sync = createWindowSync('main', (message) => received.push(message));
		const channel = MockBroadcastChannel.instances[0]!;
		expect(channel.name).toBe('cosbox:window-sync');
		expect(channel.sent[0]).toMatchObject({ type: 'hello', role: 'main' });
		sync!.publish({ type: 'workspace', workspaceId: 'ws' });
		expect(channel.sent[1]).toMatchObject({
			type: 'workspace',
			workspaceId: 'ws',
			sender: sync!.id
		});
		channel.receive(channel.sent[1]);
		expect(received).toHaveLength(0);
		channel.receive({ type: 'stream-end', sender: 'other', workspaceId: 'ws' });
		expect(received).toHaveLength(1);
		sync!.dispose();
		expect(channel.closed).toBe(true);
	});

	it('degrades safely when BroadcastChannel is unavailable', () => {
		vi.stubGlobal('BroadcastChannel', undefined);
		expect(createWindowSync('mini', vi.fn())).toBeNull();
	});
});
