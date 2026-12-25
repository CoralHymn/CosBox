import { expect, it } from 'vitest';
import { performance } from 'node:perf_hooks';
import { createInitialState } from '../core/state';
import { getBranchTips } from '../core/snapshot';
import type { SnapshotNode } from '../core/types';
import type { KvStore, SnapshotStore } from '../db/repository';
import { CharacterManager } from './character-manager';

it('benchmark append messages against a large snapshot graph', async () => {
	const nodes: SnapshotNode[] = [];
	let seq = 0;
	const add = (parentId: string | null, content: string, timestamp: number) => {
		const node: SnapshotNode = {
			id: `n${seq++}`,
			workspaceId: 'default',
			parentId,
			timestamp,
			metadata: { type: parentId === null ? 'root' : 'message', desc: content },
			delta: parentId === null ? null : { kind: 'message', role: 'user', content }
		};
		nodes.push(node);
		return node;
	};
	const root = add(null, 'root', 1);
	let head = root;
	for (let i = 0; i < 2000; i += 1) head = add(head.id, `seed-${i}`, i + 2);
	const kvData = new Map<string, unknown>([['lastHeadId', head.id]]);
	let getAllCalls = 0;
	const snapshots = {
		addSnapshot: async (input: {
			parentId: string | null;
			metadata: SnapshotNode['metadata'];
			delta: SnapshotNode['delta'];
			timestamp?: number;
		}) =>
			add(
				input.parentId,
				input.delta && 'content' in input.delta ? input.delta.content : input.metadata.desc,
				input.timestamp ?? seq + 1
			),
		getNode: async (id: string) => nodes.find((node) => node.id === id),
		getAll: async () => {
			getAllCalls += 1;
			return nodes.slice();
		},
		getBranches: async () => [],
		rebuildState: async () => ({ state: createInitialState(), messages: [], appliedDeltas: 0 }),
		checkout: async () => ({ state: createInitialState(), messages: [], appliedDeltas: 0 }),
		count: async () => nodes.length,
		updateNode: async () => {},
		removeMany: async () => {},
		clearAll: async () => {},
		bulkAdd: async () => {},
		getChildren: async () => [],
		chainOf: async () => []
	} as SnapshotStore;
	const kv = {
		get: async <T>(key: string) => kvData.get(key) as T | undefined,
		set: async <T>(key: string, value: T) => {
			kvData.set(key, value);
		},
		remove: async (key: string) => {
			kvData.delete(key);
		},
		getAll: async () => [],
		getAllWithPrefix: async () => [],
		removeByPrefix: async () => {}
	} as KvStore;
	const manager = new CharacterManager({ snapshots, kv });
	await manager.init();
	getAllCalls = 0;
	const start = performance.now();
	for (let i = 0; i < 200; i += 1) await manager.addMessage('user', `message-${i}`);
	const elapsed = performance.now() - start;
	console.log(
		JSON.stringify({
			seeded: 2000,
			appended: 200,
			elapsedMs: +elapsed.toFixed(1),
			msPerAppend: +(elapsed / 200).toFixed(3),
			getAllCalls,
			rssMiB: +(process.memoryUsage().rss / 1048576).toFixed(1),
			heapUsedMiB: +(process.memoryUsage().heapUsed / 1048576).toFixed(1)
		})
	);
	expect(manager.getConversation()).toHaveLength(2200);
});

it('benchmark branch tips on a wide graph', () => {
	const nodes: SnapshotNode[] = [
		{
			id: 'root',
			parentId: null,
			timestamp: 0,
			metadata: { type: 'root', desc: 'root' },
			delta: null
		}
	];
	let timestamp = 1;
	for (let branch = 0; branch < 2500; branch += 1) {
		let parentId: string | null = 'root';
		for (let depth = 0; depth < 4; depth += 1) {
			const id = `b${branch}-d${depth}`;
			nodes.push({
				id,
				parentId,
				timestamp: timestamp++,
				metadata: { type: 'message', desc: id },
				delta: { kind: 'message', role: 'user', content: id }
			});
			parentId = id;
		}
	}
	const start = performance.now();
	const tips = getBranchTips(nodes);
	const elapsed = performance.now() - start;
	console.log(
		JSON.stringify({
			branchNodes: nodes.length,
			branchTips: tips.length,
			branchTipsMs: +elapsed.toFixed(1),
			rssMiB: +(process.memoryUsage().rss / 1048576).toFixed(1),
			heapUsedMiB: +(process.memoryUsage().heapUsed / 1048576).toFixed(1)
		})
	);
	expect(tips).toHaveLength(2500);
});
