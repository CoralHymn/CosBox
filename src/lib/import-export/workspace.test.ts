import { describe, expect, it } from 'vitest';
import type { SnapshotNode } from '../core/types';
import { unzipEntries, zipEntries } from '../utils/zip';
import { parseWorkspace, serializeWorkspace, type WorkspaceData } from './workspace';

function makeWorkspace(): WorkspaceData {
	const root: SnapshotNode = {
		id: 'root',
		timestamp: 1,
		parentId: null,
		metadata: { type: 'root', desc: '初始状态' },
		delta: null
	};
	return {
		profile: {
			name: '绫音',
			systemPrompt: '你是绫音',
			characterPrompt: '16 岁高中生',
			userPrompt: '用户是同学',
			worldPrompt: '现代虚拟学园',
			stylePrompt: '余华式白描',
			creatorNotes: '作者注释',
			creatorNotesEnabled: true,
			creatorNotesDepth: 4,
			creatorNotesPosition: 1,
			creatorNotesOrder: 0,
			postHistoryInstructions: '历史后指令',
			postHistoryInstructionsEnabled: true,
			postHistoryInstructionsDepth: 3,
			postHistoryInstructionsPosition: 0,
			postHistoryInstructionsOrder: 2,
			mesExample: '{{char}}: 示例',
			mesExampleEnabled: true,
			mesExampleDepth: 2,
			mesExampleOrder: 1,
			cardMetadata: {
				sourceFormat: 'png-ccv3',
				sourceCard: {
					spec: 'chara_card_v3',
					spec_version: '3.0',
					data: { name: '绫音', x_future: { keep: [1, true, null] } }
				}
			}
		},
		developerMode: true,
		worldInfo: [
			{
				id: 'w1',
				keys: ['图书馆'],
				content: '校园传说',
				enabled: true,
				priority: 10,
				cardEntryIndex: 0,
				cardSourceId: 'card-1',
				constant: true,
				secondaryKeys: ['禁地'],
				selective: true,
				insertionPosition: 1,
				insertionDepth: 2,
				insertionOrder: 4,
				caseSensitive: true,
				matchWholeWords: true,
				useProbability: true,
				probability: 0.5,
				extensions: { x_keep: true }
			}
		],
		memories: [
			{
				id: 'm1',
				content: '记得带伞',
				category: '其他',
				keywords: ['下雨'],
				importance: 3,
				pinned: false,
				source: 'manual',
				createdAt: 1,
				updatedAt: 1,
				lastUsedAt: 0,
				useCount: 0,
				enabled: true,
				expiresAt: 9999999999999,
				sourceMessageIds: ['root'],
				sourceMessageAt: 1,
				sourceExcerpt: '记得带伞',
				extractionId: 'extract-1',
				conflictsWith: []
			}
		],
		config: {
			places: [{ id: 'p1', category: '学校', name: '食堂', description: 'x' }],
			wardrobe: [{ id: 'c1', category: '常服', kind: 'top', name: '衬衫', description: 'x' }],
			scheduleEntries: [{ id: 's1', day: 0, start: 480, end: 540, title: '晨会' }]
		},
		background: {
			backgroundImage: 'data:image/png;base64,abc',
			officialBackgroundId: '',
			backgroundOpacity: 0.45,
			backgroundBlur: 8
		},
		headId: 'root',
		snapshots: [root],
		workspaceName: '我的故事'
	};
}

function zipWith(files: Record<string, string>): Uint8Array {
	return zipEntries(
		Object.entries(files).map(([name, content]) => ({
			name,
			data: new TextEncoder().encode(content)
		}))
	);
}

const MANIFEST = JSON.stringify({ app: 'cosbox', version: 1, exportedAt: 'x' });

function goodFiles(): Record<string, string> {
	return {
		'manifest.json': MANIFEST,
		'profile.json': JSON.stringify({ name: '绫音', systemPrompt: '你是绫音' }),
		'developer.json': 'true',
		'world-info.json': '[]',
		'config.json': '{}',
		'snapshots.json': JSON.stringify({ headId: null, nodes: [] })
	};
}

describe('workspace', () => {
	it('序列化 → 解析往返（含完整数据与 v3 背景）', () => {
		const data = makeWorkspace();
		const parsed = parseWorkspace(serializeWorkspace(data));
		expect(parsed).toEqual(data);
	});

	it('v4 往返 Data Bank 内容与向量，不包含嵌入模型密钥', () => {
		const data = makeWorkspace();
		data.dataBank = [
			{
				id: 'doc-1',
				sourceName: '设定.md',
				content: '本地资料',
				enabled: true,
				status: 'ready',
				modelIdentity: 'https://embedding.test/v1::mock::auto',
				dimensions: 2,
				chunkCount: 1,
				lastIndexedAt: '2026-01-01T00:00:00.000Z',
				error: null,
				chunks: [{ index: 0, text: '本地资料', vector: [1, 0] }]
			}
		];
		const bytes = serializeWorkspace(data);
		for (const [name, file] of unzipEntries(bytes)) {
			const exported = new TextDecoder().decode(file).toLowerCase();
			expect(exported, name).not.toContain('apikey');
			expect(exported, name).not.toContain('secret');
		}
		expect(parseWorkspace(bytes).dataBank).toEqual(data.dataBank);
		expect(parseWorkspace(bytes).profile.creatorNotes).toBe('作者注释');
		expect(parseWorkspace(bytes).worldInfo[0]?.insertionOrder).toBe(4);
		expect(parseWorkspace(bytes).memories[0]?.conflictsWith).toEqual([]);
	});

	it('v1 文件兼容：无 memories.json 时记忆为空、无名称', () => {
		const parsed = parseWorkspace(zipWith(goodFiles()));
		expect(parsed.memories).toEqual([]);
		expect(parsed.workspaceName).toBeUndefined();
		expect(parsed.background).toBeUndefined();
		expect(parsed.headId).toBeNull();
	});

	it('v2 文件兼容：无 background.json 时背景缺省', () => {
		const files = goodFiles();
		files['manifest.json'] = JSON.stringify({ app: 'cosbox', version: 2, exportedAt: 'x' });
		const parsed = parseWorkspace(zipWith(files));
		expect(parsed.background).toBeUndefined();
	});

	it('serializeWorkspace 兼容缺失 memories / workspaceName / background 字段', () => {
		const data = makeWorkspace();
		delete (data as Partial<WorkspaceData>).memories;
		delete (data as Partial<WorkspaceData>).workspaceName;
		delete (data as Partial<WorkspaceData>).background;
		const parsed = parseWorkspace(serializeWorkspace(data));
		expect(parsed.memories).toEqual([]);
		expect(parsed.workspaceName).toBeUndefined();
		expect(parsed.background).toBeUndefined();
	});

	it('headId 为 null 时往返', () => {
		const data = makeWorkspace();
		data.headId = null;
		expect(parseWorkspace(serializeWorkspace(data)).headId).toBeNull();
	});

	it('非 ZIP 抛错', () => {
		expect(() => parseWorkspace(new Uint8Array([1, 2, 3]))).toThrow('不是有效的 ZIP');
	});

	it('缺 manifest / 非 CosBox / 版本不支持', () => {
		const noManifest = { ...goodFiles() };
		delete noManifest['manifest.json'];
		expect(() => parseWorkspace(zipWith(noManifest))).toThrow('缺少 manifest.json');

		expect(() =>
			parseWorkspace(
				zipWith({ ...goodFiles(), 'manifest.json': JSON.stringify({ app: 'other', version: 1 }) })
			)
		).toThrow('不是 CosBox 工作区文件');

		expect(() =>
			parseWorkspace(
				zipWith({ ...goodFiles(), 'manifest.json': JSON.stringify({ app: 'cosbox', version: 5 }) })
			)
		).toThrow('不支持的工作区版本');
	});

	it('profile 缺失或结构非法', () => {
		const missing = { ...goodFiles() };
		delete missing['profile.json'];
		expect(() => parseWorkspace(zipWith(missing))).toThrow('缺少 profile.json');
		expect(() => parseWorkspace(zipWith({ ...goodFiles(), 'profile.json': '[]' }))).toThrow(
			'不是对象'
		);
	});

	it('developer 缺失或非布尔', () => {
		const missing = { ...goodFiles() };
		delete missing['developer.json'];
		expect(() => parseWorkspace(zipWith(missing))).toThrow('缺少 developer.json');
		expect(() => parseWorkspace(zipWith({ ...goodFiles(), 'developer.json': '"yes"' }))).toThrow(
			'不是布尔值'
		);
	});

	it('world-info 缺失或非数组', () => {
		const missing = { ...goodFiles() };
		delete missing['world-info.json'];
		expect(() => parseWorkspace(zipWith(missing))).toThrow('缺少 world-info.json');
		expect(() => parseWorkspace(zipWith({ ...goodFiles(), 'world-info.json': '{}' }))).toThrow(
			'不是数组'
		);
	});

	it('config 缺失', () => {
		const missing = { ...goodFiles() };
		delete missing['config.json'];
		expect(() => parseWorkspace(zipWith(missing))).toThrow('缺少 config.json');
	});

	it('background 存在但结构非法时拒绝解析', () => {
		expect(() => parseWorkspace(zipWith({ ...goodFiles(), 'background.json': '[]' }))).toThrow(
			'background.json 不是对象'
		);
	});

	it('snapshots 缺失 / 缺 nodes / headId 非法', () => {
		const missing = { ...goodFiles() };
		delete missing['snapshots.json'];
		expect(() => parseWorkspace(zipWith(missing))).toThrow('缺少 snapshots.json');

		expect(() =>
			parseWorkspace(
				zipWith({ ...goodFiles(), 'snapshots.json': JSON.stringify({ headId: null }) })
			)
		).toThrow('缺少 nodes');

		expect(() =>
			parseWorkspace(
				zipWith({ ...goodFiles(), 'snapshots.json': JSON.stringify({ headId: 3, nodes: [] }) })
			)
		).toThrow('headId 非法');
	});
});
