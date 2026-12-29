import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceError } from '../core/errors';
import type { SnapshotNode } from '../core/types';
import { KvRepository } from '../db/kv-repo';
import { createScopeKv, createWorkspaceKv } from '../db/scoped-kv';
import { CosBoxDatabase } from '../db/schema';
import { SnapshotRepository } from '../db/snapshot-repo';
import { MemoryRepository } from '../db/memory-repo';
import { WorldInfoRepository } from '../db/world-info-repo';
import { WorkspaceScope } from '../db/workspace-scope';
import type { WorkspaceData } from '../import-export/workspace';
import { parseWorkspace } from '../import-export/workspace';
import { unzipEntries } from '../utils/zip';
import { CharacterManager } from '../manager/character-manager';
import {
	DEFAULT_THEME_CONFIG,
	DEFAULT_WORKSPACE_BACKGROUND,
	type ThemeConfig
} from '../theme/theme';
import { WorkspaceService } from './workspace-service';
import { WorkspaceRegistry } from './workspace-registry';

function makeWorkspaceData(): WorkspaceData {
	const root: SnapshotNode = {
		id: 'root',
		timestamp: 1,
		parentId: null,
		metadata: { type: 'root', desc: '初始状态' },
		delta: null
	};
	const msg: SnapshotNode = {
		id: 'msg',
		timestamp: 2,
		parentId: 'root',
		metadata: { type: 'message', desc: '用户消息' },
		delta: { kind: 'message', role: 'user', content: '你好' }
	};
	return {
		profile: { name: '绫音', systemPrompt: null },
		developerMode: true,
		worldInfo: [{ id: 'w1', keys: ['x'], content: 'c', enabled: true, priority: 1 }],
		memories: [
			{
				id: 'm1',
				content: '事实',
				category: '其他',
				keywords: [],
				importance: 3,
				pinned: false,
				source: 'manual',
				createdAt: 1,
				updatedAt: 1,
				lastUsedAt: 0,
				useCount: 0
			}
		],
		config: {},
		background: {
			backgroundImage: 'data:image/png;base64,imported',
			officialBackgroundId: '',
			backgroundOpacity: 0.4,
			backgroundBlur: 5
		},
		headId: 'msg',
		snapshots: [root, msg],
		workspaceName: '导入的故事'
	};
}

describe('WorkspaceService', () => {
	let db: CosBoxDatabase;
	let kv: KvRepository;
	let scope: WorkspaceScope;
	let snapshots: SnapshotRepository;
	let worldInfo: WorldInfoRepository;
	let memories: MemoryRepository;
	let manager: CharacterManager;
	let registry: WorkspaceRegistry;
	let service: WorkspaceService;
	let switchedCount: number;

	beforeEach(async () => {
		db = new CosBoxDatabase(`test-ws-svc-${Math.random().toString(36).slice(2)}`);
		kv = new KvRepository(db);
		scope = new WorkspaceScope();
		snapshots = new SnapshotRepository(db, scope);
		worldInfo = new WorldInfoRepository(db, scope);
		memories = new MemoryRepository(db, scope);
		manager = new CharacterManager({ snapshots, kv: createScopeKv(kv, scope) });
		registry = new WorkspaceRegistry(kv);
		await registry.migrateLegacy();
		switchedCount = 0;
		service = new WorkspaceService({
			registry,
			scope,
			snapshots,
			worldInfo,
			memories,
			kv,
			restoreWorkspaceData: async (data, workspaceId) => {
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
					await scoped.set('settings.background', data.background);
					await scoped.remove('context.usage');
					if (data.headId === null) {
						await scoped.remove('lastHeadId');
					} else {
						await scoped.set('lastHeadId', data.headId);
					}
				});
			},
			manager,
			onSwitched: async () => {
				switchedCount += 1;
			}
		});
	});

	afterEach(async () => {
		vi.restoreAllMocks();
		await db.close();
	});

	it('migrateWorkspaceBackgrounds：旧全局背景迁移到所有工作区且不覆盖已有背景', async () => {
		await kv.set<ThemeConfig>('settings.theme', {
			...DEFAULT_THEME_CONFIG,
			backgroundImage: 'data:image/png;base64,legacy',
			officialBackgroundId: 'hourglass',
			backgroundOpacity: 0.3,
			backgroundBlur: 4
		});
		const second = await registry.create('第二');
		const existing = {
			backgroundImage: '',
			officialBackgroundId: 'dark-grid',
			backgroundOpacity: 0.8,
			backgroundBlur: 0
		};
		await kv.set('ws:default:settings.background', existing);

		await service.migrateWorkspaceBackgrounds();

		expect(await kv.get('ws:default:settings.background')).toEqual(existing);
		expect(await kv.get(`ws:${second.id}:settings.background`)).toEqual({
			backgroundImage: 'data:image/png;base64,legacy',
			officialBackgroundId: 'hourglass',
			backgroundOpacity: 0.3,
			backgroundBlur: 4
		});
		await service.migrateWorkspaceBackgrounds();
		expect(await kv.get(`ws:${second.id}:settings.background`)).toMatchObject({
			officialBackgroundId: 'hourglass'
		});
	});

	it('switchTo：切换工作区、重置 manager、空工作区自动建根、触发宿主重载', async () => {
		const second = await registry.create('第二');
		await service.switchTo(second.id);
		expect(scope.get()).toBe(second.id);
		expect(registry.getCurrentId()).toBe(second.id);
		expect(manager.getHeadId()).not.toBeNull();
		expect(switchedCount).toBe(1);
		// 首次进入不初始化旧工作区：默认工作区未被误建根，只有新工作区有根。
		expect(await snapshots.count('default')).toBe(0);
		expect(await snapshots.count(second.id)).toBe(1);
		// 默认工作区不受影响（切回来数据仍在）。
		await service.switchTo('default');
		expect(scope.get()).toBe('default');
		expect(switchedCount).toBe(2);
		expect(await snapshots.count('default')).toBe(1);
	});

	it('switchTo 不存在的工作区抛 WorkspaceError', async () => {
		await expect(service.switchTo('ghost')).rejects.toThrow(WorkspaceError);
	});

	it('createWorkspace：新建并切换，两个工作区数据隔离', async () => {
		// 默认工作区先留一条消息。
		await service.switchTo('default');
		await manager.addMessage('user', '默认的对话');

		const meta = await service.createWorkspace('新故事');
		expect(meta.name).toBe('新故事');
		expect(scope.get()).toBe(meta.id);
		// 新工作区只有自动建的根；默认工作区的对话不受影响。
		expect(await snapshots.count(meta.id)).toBe(1);
		expect(manager.getConversation()).toEqual([]);
		expect(await snapshots.count('default')).toBe(2);
		expect(await kv.get(`ws:${meta.id}:settings.background`)).toEqual(DEFAULT_WORKSPACE_BACKGROUND);
		expect(switchedCount).toBe(2);
	});

	it('duplicateWorkspace：全量复制且 id 全部 remap（跨工作区不冲突）', async () => {
		await service.switchTo('default');
		await manager.addMessage('user', '你好');
		const sourceMessageId = (await snapshots.getAll('default')).find(
			(node) => node.metadata.type === 'message'
		)!.id;
		await worldInfo.upsert({ id: 'w1', keys: ['x'], content: 'c', enabled: true, priority: 1 });
		await memories.upsert({
			id: 'm1',
			content: '事实',
			category: '其他',
			keywords: [],
			importance: 3,
			pinned: false,
			source: 'manual',
			createdAt: 1,
			updatedAt: 1,
			lastUsedAt: 0,
			useCount: 0,
			conflictsWith: ['m2'],
			sourceMessageIds: [sourceMessageId]
		});
		await memories.upsert({
			id: 'm2',
			content: '另一条事实',
			category: '其他',
			keywords: [],
			importance: 3,
			pinned: false,
			source: 'manual',
			createdAt: 1,
			updatedAt: 1,
			lastUsedAt: 0,
			useCount: 0
		});
		await kv.set('ws:default:settings.profile', { name: '原角色', systemPrompt: null });
		const background = {
			backgroundImage: 'data:image/png;base64,source',
			officialBackgroundId: '',
			backgroundOpacity: 0.5,
			backgroundBlur: 3
		};
		await kv.set('ws:default:settings.background', background);

		const copy = await service.duplicateWorkspace('default', '副本');
		expect(scope.get()).toBe(copy.id);
		const copiedNodes = await snapshots.getAll(copy.id);
		expect(copiedNodes).toHaveLength(2);
		// 原 id 不复用；parentId 引用重写为副本内新 id。
		const originalIds = new Set((await snapshots.getAll('default')).map((n) => n.id));
		for (const node of copiedNodes) {
			expect(originalIds.has(node.id)).toBe(false);
		}
		const child = copiedNodes.find((n) => n.metadata.type === 'message')!;
		const root = copiedNodes.find((n) => n.metadata.type === 'root')!;
		expect(child.parentId).toBe(root.id);
		// head 经映射指向副本内节点。
		const headId = await kv.get<string>(`ws:${copy.id}:lastHeadId`);
		expect(headId).toBe(child.id);
		// 世界书/记忆/档案复制，记忆内部引用同步 remap。
		expect((await worldInfo.getAll(copy.id)).map((e) => e.id)).not.toContain('w1');
		const copiedMemories = await memories.getAll(copy.id);
		expect(copiedMemories).toHaveLength(2);
		const copiedMemory = copiedMemories.find((entry) => entry.content === '事实')!;
		const copiedConflict = copiedMemories.find((entry) => entry.content === '另一条事实')!;
		expect(copiedMemory.id).not.toBe('m1');
		expect(copiedMemory.conflictsWith).toEqual([copiedConflict.id]);
		expect(copiedMemory.sourceMessageIds).toEqual([child.id]);
		expect(await kv.get(`ws:${copy.id}:settings.profile`)).toEqual({
			name: '原角色',
			systemPrompt: null
		});
		expect(await kv.get(`ws:${copy.id}:settings.background`)).toEqual(background);
	});

	it('duplicateWorkspace：名称冲突自动追加编号；源不存在时无副作用', async () => {
		await service.switchTo('default');
		await manager.addMessage('user', '你好');
		await registry.create('默认工作区 副本'); // 预占副本名
		const copy = await service.duplicateWorkspace('default', '默认工作区 副本');
		expect(copy.name).toBe('默认工作区 副本 2');
		expect(scope.get()).toBe(copy.id);
		expect(await snapshots.count(copy.id)).toBe(2);

		const before = registry.getWorkspaces().length;
		await expect(service.duplicateWorkspace('ghost', 'x')).rejects.toThrow(WorkspaceError);
		expect(registry.getWorkspaces()).toHaveLength(before);
	});

	it('removeWorkspace：删除数据与作用域键；删除当前工作区自动切走', async () => {
		await service.switchTo('default');
		await manager.addMessage('user', '你好');
		await kv.set('ws:default:settings.profile', { name: 'x', systemPrompt: null });
		const second = await service.createWorkspace('第二');

		await service.removeWorkspace('default');
		expect(scope.get()).toBe(second.id);
		expect(await snapshots.count('default')).toBe(0);
		expect(await kv.get('ws:default:settings.profile')).toBeUndefined();
		expect(registry.getById('default')).toBeUndefined();

		await expect(service.removeWorkspace(second.id)).rejects.toThrow(WorkspaceError);
	});

	it('importAsNewWorkspace：.cbox 数据落新工作区并切换，head 经 remap 指向新节点', async () => {
		const meta = await service.importAsNewWorkspace(makeWorkspaceData());
		expect(meta.name).toBe('导入的故事');
		expect(scope.get()).toBe(meta.id);
		const nodes = await snapshots.getAll(meta.id);
		expect(nodes).toHaveLength(2);
		const root = nodes.find((n) => n.metadata.type === 'root')!;
		const msg = nodes.find((n) => n.metadata.type === 'message')!;
		expect(msg.parentId).toBe(root.id);
		const headId = await kv.get<string>(`ws:${meta.id}:lastHeadId`);
		expect(headId).toBe(msg.id);
		expect(await worldInfo.getAll(meta.id)).toHaveLength(1);
		expect(await memories.getAll(meta.id)).toHaveLength(1);
		expect(await kv.get(`ws:${meta.id}:settings.profile`)).toEqual({
			name: '绫音',
			systemPrompt: null
		});
		expect(await kv.get(`ws:${meta.id}:settings.developer`)).toBe(true);
		expect(await kv.get(`ws:${meta.id}:settings.background`)).toEqual(
			makeWorkspaceData().background
		);
		expect(manager.getConversation()).toHaveLength(1);
		expect(switchedCount).toBe(1);
	});

	it('importAsNewWorkspace：记忆冲突与来源消息引用随 id remap', async () => {
		const data = makeWorkspaceData();
		data.memories[0] = {
			...data.memories[0]!,
			conflictsWith: ['m2'],
			sourceMessageIds: ['msg']
		};
		data.memories.push({
			...data.memories[0]!,
			id: 'm2',
			content: '另一条事实',
			conflictsWith: ['m1']
		});

		const meta = await service.importAsNewWorkspace(data);
		const nodes = await snapshots.getAll(meta.id);
		const copiedMessage = nodes.find((node) => node.metadata.type === 'message')!;
		const copiedMemories = await memories.getAll(meta.id);
		const copiedMemory = copiedMemories.find((entry) => entry.content === '事实')!;
		const copiedConflict = copiedMemories.find((entry) => entry.content === '另一条事实')!;

		expect(copiedMemory.id).not.toBe('m1');
		expect(copiedConflict.id).not.toBe('m2');
		expect(copiedMemory.conflictsWith).toEqual([copiedConflict.id]);
		expect(copiedConflict.conflictsWith).toEqual([copiedMemory.id]);
		expect(copiedMemory.sourceMessageIds).toEqual([copiedMessage.id]);
	});

	it('importAsNewWorkspace：旧文件缺少背景时使用默认背景', async () => {
		const data = makeWorkspaceData();
		delete data.background;
		const meta = await service.importAsNewWorkspace(data);
		expect(await kv.get(`ws:${meta.id}:settings.background`)).toEqual(DEFAULT_WORKSPACE_BACKGROUND);
	});

	it('importAsNewWorkspace 显式名称优先于 manifest 名称', async () => {
		const meta = await service.importAsNewWorkspace(makeWorkspaceData(), ' 我的导入 ');
		expect(meta.name).toBe('我的导入');
	});

	it('restoreCurrentWorkspace：原子替换当前工作区并重建管理器', async () => {
		await service.switchTo('default');
		await manager.addMessage('user', '旧对话');
		await worldInfo.upsert({
			id: 'old-w',
			keys: ['old'],
			content: '旧世界',
			enabled: true,
			priority: 1
		});
		await memories.upsert({
			...makeWorkspaceData().memories[0]!,
			id: 'old-m',
			content: '旧记忆'
		});
		await kv.set('ws:default:settings.profile', { name: '旧角色', systemPrompt: null });

		await service.restoreCurrentWorkspace(makeWorkspaceData());

		expect(manager.getConversation().map((message) => message.content)).toEqual(['你好']);
		expect((await worldInfo.getAll()).map((entry) => entry.id)).toEqual(['w1']);
		expect((await memories.getAll()).map((entry) => entry.id)).toEqual(['m1']);
		expect(await kv.get('ws:default:settings.profile')).toEqual({
			name: '绫音',
			systemPrompt: null
		});
		expect(await kv.get('ws:default:settings.developer')).toBe(true);
		expect(await kv.get('ws:default:settings.background')).toEqual(makeWorkspaceData().background);
	});

	it('restoreCurrentWorkspace：任一步失败时回滚全部数据并保留原管理器状态', async () => {
		await service.switchTo('default');
		await manager.addMessage('user', '不能丢的对话');
		await worldInfo.upsert({
			id: 'old-w',
			keys: ['old'],
			content: '旧世界',
			enabled: true,
			priority: 1
		});
		await memories.upsert({
			...makeWorkspaceData().memories[0]!,
			id: 'old-m',
			content: '不能丢的记忆'
		});
		await kv.set('ws:default:settings.profile', { name: '原角色', systemPrompt: null });
		const before = await service.collectWorkspaceData('default');
		vi.spyOn(worldInfo, 'bulkPut').mockRejectedValueOnce(new Error('模拟写入失败'));

		await expect(service.restoreCurrentWorkspace(makeWorkspaceData())).rejects.toThrow();

		expect(await service.collectWorkspaceData('default')).toEqual(before);
		expect(manager.getConversation().map((message) => message.content)).toEqual(['不能丢的对话']);
	});

	it('restoreCurrentWorkspace：非法 head 在写入前拒绝且不破坏现有数据', async () => {
		await service.switchTo('default');
		await manager.addMessage('user', '原对话');
		const before = await service.collectWorkspaceData('default');
		const invalid = { ...makeWorkspaceData(), headId: 'missing' };

		await expect(service.restoreCurrentWorkspace(invalid)).rejects.toThrow();
		expect(await service.collectWorkspaceData('default')).toEqual(before);
	});

	it('导出压缩包的所有文件均不包含模型与嵌入密钥', async () => {
		const meta = await service.createWorkspace('密钥隔离');
		const scoped = createWorkspaceKv(kv, meta.id);
		await scoped.set('settings.llm', { apiKey: 'llm-secret' });
		await scoped.set('settings.dataBank', { apiKey: 'embedding-secret' });
		const bytes = await service.exportWorkspace(meta.id);
		for (const [name, file] of unzipEntries(bytes)) {
			const text = new TextDecoder().decode(file).toLowerCase();
			expect(text, name).not.toContain('llm-secret');
			expect(text, name).not.toContain('embedding-secret');
			expect(text, name).not.toContain('apikey');
		}
	});

	it('collectWorkspaceData 与 exportWorkspace 往返完整数据', async () => {
		await service.importAsNewWorkspace(makeWorkspaceData());
		const current = scope.get();
		const data = await service.collectWorkspaceData(current);
		expect(data.profile.name).toBe('绫音');
		expect(data.memories).toHaveLength(1);
		expect(data.workspaceName).toBe('导入的故事');
		expect(data.background).toEqual(makeWorkspaceData().background);
		expect(data.headId).not.toBeNull();

		const parsed = parseWorkspace(await service.exportWorkspace(current));
		expect(parsed.memories).toHaveLength(1);
		expect(parsed.workspaceName).toBe('导入的故事');
		expect(parsed.background).toEqual(makeWorkspaceData().background);
		expect(parsed.snapshots).toHaveLength(2);
	});
});
