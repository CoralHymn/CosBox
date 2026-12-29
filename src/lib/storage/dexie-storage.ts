import { KvRepository } from '../db/kv-repo';
import { MemoryRepository } from '../db/memory-repo';
import { SnapshotRepository } from '../db/snapshot-repo';
import { WorldInfoRepository } from '../db/world-info-repo';
import { getDb } from '../db/schema';
import { DATA_BANK_DOCUMENTS_KEY } from '../db/data-bank-repo';
import { createWorkspaceKv } from '../db/scoped-kv';
import { WorkspaceScope } from '../db/workspace-scope';
import type { WorkspaceData } from '../import-export/workspace';
import { WORKSPACE_BACKGROUND_KEY } from '../stores/settings.svelte';
import { DEFAULT_WORKSPACE_BACKGROUND, normalizeWorkspaceBackground } from '../theme/theme';
import type { AppStorage } from './storage-provider';

/** Web 后端：保持现有 Dexie schema 与事务语义。 */
export async function openDexieStorage(scope: WorkspaceScope): Promise<AppStorage> {
	const db = getDb();
	await db.open();
	const kv = new KvRepository(db);
	const snapshots = new SnapshotRepository(db, scope);
	const worldInfo = new WorldInfoRepository(db, scope);
	const memories = new MemoryRepository(db, scope);
	return {
		kind: 'dexie',
		kv,
		snapshots,
		worldInfo,
		memories,
		async init() {},
		async restoreWorkspaceData(data: WorkspaceData, workspaceId: string) {
			await db.transaction('rw', [db.snapshots, db.worldInfo, db.memories, db.kv], async () => {
				await snapshots.clearAll(workspaceId);
				await snapshots.bulkAdd(data.snapshots, workspaceId);
				await worldInfo.clear(workspaceId);
				await worldInfo.bulkPut(data.worldInfo, workspaceId);
				await memories.clear(workspaceId);
				await memories.bulkPut(data.memories ?? [], workspaceId);
				const scoped = createWorkspaceKv(kv, workspaceId);
				await scoped.set('settings.profile', data.profile);
				await scoped.set('settings.developer', data.developerMode);
				await scoped.set('config.overrides', data.config);
				if (data.dataBank === undefined) {
					await scoped.remove(DATA_BANK_DOCUMENTS_KEY);
				} else {
					await scoped.set(DATA_BANK_DOCUMENTS_KEY, data.dataBank);
				}
				await scoped.set(
					WORKSPACE_BACKGROUND_KEY,
					normalizeWorkspaceBackground(data.background ?? DEFAULT_WORKSPACE_BACKGROUND)
				);
				await scoped.remove('context.usage');
				if (data.headId === null) {
					await scoped.remove('lastHeadId');
				} else {
					await scoped.set('lastHeadId', data.headId);
				}
			});
		}
	};
}
