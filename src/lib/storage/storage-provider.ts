import type { WorkspaceData } from '../import-export/workspace';
import type { KvStore, MemoryStore, SnapshotStore, WorldInfoStore } from '../db/repository';
import type { WorkspaceScope } from '../db/workspace-scope';
import { isTauri } from '../platform/updater';

export type StorageKind = 'dexie' | 'sqlite';

export interface AppStorage {
	readonly kind: StorageKind;
	readonly kv: KvStore;
	readonly snapshots: SnapshotStore;
	readonly worldInfo: WorldInfoStore;
	readonly memories: MemoryStore;
	init(): Promise<void>;
	restoreWorkspaceData(data: WorkspaceData, workspaceId: string): Promise<void>;
}

interface StorageBackend extends AppStorage {
	readonly kind: StorageKind;
}

class LazyStore<T extends object> {
	private backend: T | undefined;
	private resolveReady!: () => void;
	private rejectReady!: (error: unknown) => void;
	private readonly ready: Promise<void> = new Promise((resolve, reject) => {
		this.resolveReady = resolve;
		this.rejectReady = reject;
	});

	constructor() {
		void this.ready.catch(() => undefined);
	}

	readonly value: T = new Proxy({} as T, {
		get: (_target, property) => {
			if (property === 'then') return undefined;
			return async (...args: unknown[]) => {
				await this.ready;
				const backend = this.backend;
				if (backend === undefined) throw new Error('存储后端尚未初始化');
				const method = Reflect.get(backend, property);
				if (typeof method !== 'function') throw new Error(`存储方法不存在：${String(property)}`);
				return Reflect.apply(method, backend, args);
			};
		}
	});

	attach(backend: T): void {
		this.backend = backend;
		this.resolveReady();
	}

	fail(error: unknown): void {
		this.rejectReady(error);
	}
}

/**
 * 稳定存储门面：页面和管理器同步构造后，init() 再选择 Web Dexie 或 Tauri SQLite。
 * 这样无需把整个页面改成异步 bootstrap，也不会让 Svelte 派生状态持有未初始化对象。
 */
export class StorageProvider implements AppStorage {
	constructor(private readonly scope: WorkspaceScope) {}

	private readonly kvLayer = new LazyStore<KvStore>();
	private readonly snapshotsLayer = new LazyStore<SnapshotStore>();
	private readonly worldInfoLayer = new LazyStore<WorldInfoStore>();
	private readonly memoriesLayer = new LazyStore<MemoryStore>();
	private backend: StorageBackend | undefined;
	private initPromise: Promise<void> | null = null;

	readonly kv = this.kvLayer.value;
	readonly snapshots = this.snapshotsLayer.value;
	readonly worldInfo = this.worldInfoLayer.value;
	readonly memories = this.memoriesLayer.value;

	get kind(): StorageKind {
		return this.backend?.kind ?? 'dexie';
	}

	init(): Promise<void> {
		this.initPromise ??= this.initialize().catch((error) => {
			this.kvLayer.fail(error);
			this.snapshotsLayer.fail(error);
			this.worldInfoLayer.fail(error);
			this.memoriesLayer.fail(error);
			throw error;
		});
		return this.initPromise;
	}

	private async initialize(): Promise<void> {
		const internals = (window as Window & { __TAURI_INTERNALS__?: { invoke?: unknown } })
			.__TAURI_INTERNALS__;
		const useSqlite = isTauri() && typeof internals?.invoke === 'function';
		const backend = useSqlite
			? await import('./sqlite-storage').then((module) => module.openSqliteStorage(this.scope))
			: await import('./dexie-storage').then((module) => module.openDexieStorage(this.scope));
		await backend.init();
		this.backend = backend;
		this.kvLayer.attach(backend.kv);
		this.snapshotsLayer.attach(backend.snapshots);
		this.worldInfoLayer.attach(backend.worldInfo);
		this.memoriesLayer.attach(backend.memories);
	}

	async restoreWorkspaceData(data: WorkspaceData, workspaceId: string): Promise<void> {
		await this.init();
		if (this.backend === undefined) throw new Error('存储后端尚未初始化');
		await this.backend.restoreWorkspaceData(data, workspaceId);
	}
}
