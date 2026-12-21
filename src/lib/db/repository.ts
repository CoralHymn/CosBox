import type { RebuildResult } from '../core/snapshot';
import type {
	BranchSummary,
	SnapshotDelta,
	SnapshotMetadata,
	SnapshotNode,
	WorldInfoEntry
} from '../core/types';
import type { MemoryEntry } from '../memory/types';
import type { KvRecord } from './schema';

/** 四个仓储的统一契约：Web 与 SQLite 实现必须保持同形。 */
export interface KvStore {
	get<T>(key: string): Promise<T | undefined>;
	set<T>(key: string, value: T): Promise<void>;
	remove(key: string): Promise<void>;
	getAll(): Promise<KvRecord[]>;
	getAllWithPrefix(prefix: string): Promise<KvRecord[]>;
	removeByPrefix(prefix: string): Promise<void>;
}

export interface AddSnapshotInput {
	parentId: string | null;
	metadata: SnapshotMetadata;
	delta: SnapshotDelta;
	timestamp?: number;
}

export interface SnapshotStore {
	addSnapshot(input: AddSnapshotInput): Promise<SnapshotNode>;
	getNode(id: string): Promise<SnapshotNode | undefined>;
	getAll(workspaceId?: string): Promise<SnapshotNode[]>;
	getChildren(parentId: string): Promise<SnapshotNode[]>;
	updateNode(node: SnapshotNode): Promise<void>;
	removeMany(ids: readonly string[]): Promise<void>;
	count(workspaceId?: string): Promise<number>;
	clearAll(workspaceId?: string): Promise<void>;
	bulkAdd(nodes: readonly SnapshotNode[], workspaceId?: string): Promise<void>;
	getBranches(workspaceId?: string): Promise<BranchSummary[]>;
	rebuildState(targetId: string): Promise<RebuildResult>;
	checkout(targetId: string): Promise<RebuildResult>;
	chainOf(targetId: string): Promise<SnapshotNode[]>;
}

export interface WorldInfoStore {
	getAll(workspaceId?: string): Promise<WorldInfoEntry[]>;
	upsert(entry: WorldInfoEntry): Promise<void>;
	bulkPut(entries: readonly WorldInfoEntry[], workspaceId?: string): Promise<void>;
	remove(id: string): Promise<void>;
	clear(workspaceId?: string): Promise<void>;
}

export interface MemoryStore {
	getAll(workspaceId?: string): Promise<MemoryEntry[]>;
	upsert(entry: MemoryEntry): Promise<void>;
	bulkPut(entries: ReadonlyArray<MemoryEntry>, workspaceId?: string): Promise<void>;
	remove(id: string): Promise<void>;
	clear(workspaceId?: string): Promise<void>;
}
