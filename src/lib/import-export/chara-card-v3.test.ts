import { describe, expect, it } from 'vitest';
import { ImportError } from '../core/errors';
import type { WorldInfoEntry } from '../core/types';
import { createInitialState } from '../core/state';
import { buildContext } from '../context/pipeline';
import { evaluateWorldInfo } from '../context/world-info';
import {
	buildCharaCardPng,
	buildCharaCardV3,
	mapCardToCosBox,
	parseCharaCard,
	parseCharaCardPng,
	serializeCharaCard,
	type CharaCardV3,
	type CharaCardMetadata
} from './chara-card-v3';
import { crc32 } from '../utils/zip';
import { parseWorkspace, serializeWorkspace, type WorkspaceData } from './workspace';

const rawFixtures = import.meta.glob('./fixtures/character-cards/*.json', {
	eager: true,
	import: 'default'
}) as Record<string, unknown>;
const fixtures = Object.fromEntries(
	Object.entries(rawFixtures).map(([path, value]) => [
		path,
		typeof value === 'string' ? value : JSON.stringify(value)
	])
) as Record<string, string>;

function sampleCard(): CharaCardV3 {
	return {
		spec: 'chara_card_v3',
		spec_version: '3.0',
		data: {
			name: '绫音',
			description: '安静温柔的学园少女',
			personality: '内向、细心',
			scenario: '场景发生在樱花学园',
			system_prompt: '始终以绫音身份回应',
			first_mes: '初次见面，我是绫音。',
			alternate_greetings: ['备用问候'],
			tags: ['学园', '日常'],
			creator: '作者A',
			character_version: '1.0',
			character_book: {
				entries: [
					{ keys: ['图书馆'], content: '图书馆三楼是禁地', insertion_order: 42, enabled: true }
				]
			}
		}
	};
}

describe('parseCharaCard', () => {
	it('解析合法卡片', () => {
		const card = parseCharaCard(JSON.stringify(sampleCard()));
		expect(card.data.name).toBe('绫音');
	});

	it('非法 JSON 抛 ImportError', () => {
		expect(() => parseCharaCard('{oops')).toThrow(ImportError);
	});

	it('非对象输入抛 ImportError', () => {
		expect(() => parseCharaCard('"字符串"')).toThrow(ImportError);
		expect(() => parseCharaCard('null')).toThrow(ImportError);
	});

	it('错误 spec 抛 ImportError', () => {
		const card = { ...sampleCard(), spec: 'chara_card_v2' };
		expect(() => parseCharaCard(JSON.stringify(card))).toThrow(ImportError);
	});

	it('缺少 data.name 抛 ImportError', () => {
		const card = { spec: 'chara_card_v3', spec_version: '3.0', data: {} };
		expect(() => parseCharaCard(JSON.stringify(card))).toThrow(ImportError);
	});
});

describe('mapCardToCosBox', () => {
	it('映射属性、世界信息、问候语与系统提示', () => {
		const mapped = mapCardToCosBox(sampleCard());
		expect(mapped.statePatch.attributes.name).toBe('绫音');
		expect(mapped.statePatch.attributes.tags).toBe('学园,日常');
		expect(mapped.statePatch.attributes.creator).toBe('作者A');
		expect(mapped.statePatch.attributes.character_version).toBe('1.0');
		expect(mapped.greeting).toBe('初次见面，我是绫音。');
		expect(mapped.systemPrompt).toBe('始终以绫音身份回应');
		const comments = mapped.worldInfo.map((w) => w.comment);
		expect(comments).toContain('角色背景');
		expect(comments).toContain('性格');
		expect(comments).toContain('场景设定');
		const book = mapped.worldInfo.find((w) => w.comment === undefined)!;
		expect(book.keys).toEqual(['图书馆']);
		expect(book.priority).toBe(42);
		expect(book.enabled).toBe(true);
	});

	it('first_mes 缺失时回退 alternate_greetings', () => {
		const card = sampleCard();
		delete card.data.first_mes;
		const mapped = mapCardToCosBox(card);
		expect(mapped.greeting).toBe('备用问候');
	});

	it('空白字段被跳过', () => {
		const card = sampleCard();
		card.data.description = '  ';
		delete card.data.first_mes;
		card.data.alternate_greetings = [];
		const mapped = mapCardToCosBox(card);
		expect(mapped.worldInfo.find((w) => w.comment === '角色背景')).toBeUndefined();
		expect(mapped.greeting).toBeNull();
	});

	it('constant 条目缺省 enabled 时默认启用', () => {
		const card = sampleCard();
		card.data.character_book = { entries: [{ keys: ['k'], content: 'c', constant: true }] };
		const mapped = mapCardToCosBox(card);
		expect(mapped.worldInfo.find((w) => w.keys[0] === 'k')!.enabled).toBe(true);
	});

	it('角色卡世界书语义端到端映射到运行时与作者注释', () => {
		const card = sampleCard();
		card.spec_version = '3.1';
		card.data.creator_notes = '作者注记';
		card.data.character_book = {
			entries: [
				{
					keys: ['图书馆'],
					content: '图书馆三楼是禁地',
					secondary_keys: ['禁地'],
					selective: true,
					constant: false,
					case_sensitive: true,
					match_whole_words: true,
					use_probability: true,
					probability: 1,
					insertion_order: 2,
					extensions: { position: 'after_char', depth: 1, x_keep: 42 }
				},
				{
					keys: ['图书馆'],
					constant: true,
					insertion_order: 1,
					content: '常驻世界书'
				}
			]
		};
		const mapped = mapCardToCosBox(card);
		const book = mapped.worldInfo.filter((entry) => entry.cardEntryIndex !== undefined);
		expect(book[0]).toMatchObject({
			enabled: true,
			secondaryKeys: ['禁地'],
			selective: true,
			caseSensitive: true,
			matchWholeWords: true,
			useProbability: true,
			probability: 1,
			insertionPosition: 1,
			insertionDepth: 1,
			insertionOrder: 2
		});
		const hits = evaluateWorldInfo(['图书馆 禁地'], book).injected;
		expect(hits.map((hit) => hit.entryId)).toEqual([book[1]!.id, book[0]!.id]);
		const bundle = buildContext({
			state: createInitialState(),
			conversation: [
				{ id: 'u', role: 'user', content: '图书馆 禁地', timestamp: 1 },
				{ id: 'a', role: 'assistant', content: '好的', timestamp: 2 }
			],
			worldInfo: mapped.worldInfo,
			...mapped.profilePatch
		});
		expect(bundle.systemMessage).toContain('常驻世界书');
		expect(bundle.messages.some((message) => message.content.includes('作者注记'))).toBe(true);
		expect(bundle.messages.some((message) => message.content.includes('图书馆三楼是禁地'))).toBe(true);
	});

	it('V3 数字注入位置按历史前或历史后兼容映射', () => {
		const card = sampleCard();
		card.data.character_book = {
			entries: [0, 1, 2, 3, 4, 5, 6].map((position) => ({
				keys: [`k${position}`],
				content: `c${position}`,
				position,
				extensions: { depth: 2 }
			}))
		};
		const mapped = mapCardToCosBox(card);
		const entries = mapped.worldInfo.filter((entry) => entry.cardEntryIndex !== undefined);
		expect(entries.map((entry) => entry.insertionPosition)).toEqual([0, 1, 0, 1, 0, 1, 1]);
		expect(entries.every((entry) => entry.insertionDepth === 2)).toBe(true);
	});

	it('编辑后的世界书语义与作者注释可导出且未知字段保真', () => {
		const card = sampleCard();
		card.spec_version = '3.1';
		card.data.character_book = {
			entries: [
				{
					keys: ['图书馆'],
					content: '旧内容',
					insertion_order: 9,
					secondary_keys: ['旧次级'],
					extensions: { position: 'before_char', depth: 2, x_keep: { ok: true } },
					x_future: ['保留']
				}
			]
		};
		const mapped = mapCardToCosBox(card);
		const entry = mapped.worldInfo.find((item) => item.cardEntryIndex === 0)!;
		entry.content = '新内容';
		entry.constant = true;
		entry.secondaryKeys = ['新次级'];
		entry.selective = true;
		entry.insertionPosition = 1;
		entry.insertionDepth = 3;
		entry.insertionOrder = 4;
		entry.caseSensitive = true;
		entry.matchWholeWords = true;
		entry.useProbability = true;
		entry.probability = 0.5;
		const exported = buildCharaCardV3({
			name: card.data.name,
			systemPrompt: null,
			worldInfo: mapped.worldInfo,
			conversation: [],
			metadata: mapped.metadata as unknown as Record<string, unknown>,
			profile: { ...mapped.profilePatch, creatorNotes: '新作者注释' }
		});
		expect(exported.data.creator_notes).toBe('新作者注释');
		expect(exported.data.character_book?.entries[0]).toMatchObject({
			content: '新内容',
			constant: true,
			secondary_keys: ['新次级'],
			selective: true,
			case_sensitive: true,
			match_whole_words: true,
			use_probability: true,
			probability: 0.5,
			insertion_order: 4,
			x_future: ['保留'],
			extensions: { position: 'after_char', depth: 3, x_keep: { ok: true } }
		});
	});

	it('新卡缺省作者字段时清除旧卡配置', () => {
		const first = sampleCard();
		first.data.creator_notes = '旧注释';
		first.data.post_history_instructions = '旧后指令';
		first.data.mes_example = '旧示例';
		const second = sampleCard();
		delete second.data.creator_notes;
		delete second.data.post_history_instructions;
		delete second.data.mes_example;
		const profile = { ...mapCardToCosBox(first).profilePatch, ...mapCardToCosBox(second).profilePatch };
		expect(profile).toMatchObject({
			creatorNotes: null,
			creatorNotesEnabled: false,
			postHistoryInstructions: null,
			postHistoryInstructionsEnabled: false,
			mesExample: null,
			mesExampleEnabled: false
		});
	});
});

describe('buildCharaCardV3 / serializeCharaCard', () => {
	function worldInfo(): WorldInfoEntry[] {
		return [
			{
				id: 'a',
				keys: ['绫音'],
				content: '安静温柔的学园少女',
				comment: '角色背景',
				enabled: true,
				priority: 100
			},
			{
				id: 'b',
				keys: ['绫音', '性格'],
				content: '内向',
				comment: '性格',
				enabled: true,
				priority: 90
			},
			{ id: 'c', keys: ['图书馆'], content: '三楼禁地', enabled: true, priority: 42 }
		];
	}

	it('反向映射回 V3 结构', () => {
		const card = buildCharaCardV3({
			name: '绫音',
			systemPrompt: '规则',
			worldInfo: worldInfo(),
			conversation: [
				{ id: '1', role: 'assistant', content: '初次见面。', timestamp: 1 },
				{ id: '2', role: 'user', content: '你好', timestamp: 2 }
			],
			creator: '作者A',
			characterVersion: '1.0',
			tags: ['日常']
		});
		expect(card.spec).toBe('chara_card_v3');
		expect(card.data.description).toBe('安静温柔的学园少女');
		expect(card.data.personality).toBe('内向');
		expect(card.data.system_prompt).toBe('规则');
		expect(card.data.first_mes).toBe('初次见面。');
		expect(card.data.creator).toBe('作者A');
		expect(card.data.tags).toEqual(['日常']);
		expect(card.data.character_book?.entries).toHaveLength(1);
		expect(card.data.character_book?.entries[0]!.keys).toEqual(['图书馆']);
		expect(card.data.character_book?.entries[0]!.insertion_order).toBe(42);
	});

	it('无标签与空世界书时省略字段', () => {
		const card = buildCharaCardV3({
			name: '绫音',
			systemPrompt: null,
			worldInfo: [],
			conversation: []
		});
		expect(card.data.tags).toBeUndefined();
		expect(card.data.character_book).toBeUndefined();
		expect(card.data.first_mes).toBeUndefined();
	});

	it('serializeCharaCard 输出可解析 JSON', () => {
		const text = serializeCharaCard(sampleCard());
		expect(JSON.parse(text)).toEqual(sampleCard());
	});

	it('导入再导出保持名字与描述', () => {
		const mapped = mapCardToCosBox(sampleCard());
		const exported = buildCharaCardV3({
			name: mapped.statePatch.attributes.name as string,
			systemPrompt: mapped.systemPrompt,
			worldInfo: mapped.worldInfo,
			conversation: [{ id: 'x', role: 'assistant', content: mapped.greeting!, timestamp: 1 }]
		});
		expect(exported.data.name).toBe('绫音');
		expect(exported.data.description).toBe('安静温柔的学园少女');
	});
});

function exportMapped(card: CharaCardV3) {
	const mapped = mapCardToCosBox(card);
	return buildCharaCardV3({
		name: mapped.statePatch.attributes.name as string,
		systemPrompt: mapped.systemPrompt,
		worldInfo: mapped.worldInfo,
		conversation:
			mapped.greeting === null
				? []
				: [{ id: 'greeting', role: 'assistant', content: mapped.greeting, timestamp: 1 }],
		creator: mapped.statePatch.attributes.creator as string | undefined,
		characterVersion: mapped.statePatch.attributes.character_version as string | undefined,
		tags:
			typeof mapped.statePatch.attributes.tags === 'string'
				? mapped.statePatch.attributes.tags.split(',').filter(Boolean)
				: undefined,
		profile: mapped.profilePatch,
		metadata: mapped.metadata as unknown as Record<string, unknown>
	});
}

describe('真实结构 fixtures', () => {
	it('至少覆盖 12 类 fixture', () => {
		expect(Object.keys(fixtures).length).toBeGreaterThanOrEqual(12);
	});

	for (const [path, text] of Object.entries(fixtures)) {
		it(`${path} 可导入、导出并被本应用再次导入`, () => {
			const original = parseCharaCard(text);
			const mapped = mapCardToCosBox(original);
			const exported = exportMapped(original);
			const expected = JSON.parse(JSON.stringify(original)) as CharaCardV3;
			if (
				mapped.greeting !== null &&
				mapped.report.greeting.selectedFrom === 'alternate_greetings'
			) {
				expected.data.first_mes = mapped.greeting;
			}
			expect(exported).toMatchObject(expected);
			const reparsed = parseCharaCard(serializeCharaCard(exported));
			expect(reparsed.data.name).toBe(original.data.name);
			expect(mapCardToCosBox(reparsed).metadata.sourceCard).toEqual(exported);
		});
	}

	it('未知根字段、data 字段、世界书与条目字段逐键保真', () => {
		const original = parseCharaCard(fixtures['./fixtures/character-cards/04-unknown-fields.json']!);
		const exported = exportMapped(original);
		expect(exported.x_root).toEqual(original.x_root);
		expect(exported.data.x_future_option).toEqual(original.data.x_future_option);
		expect(exported.data.x_null).toBeNull();
		expect(exported.data.x_array).toEqual(original.data.x_array);

		const book = parseCharaCard(fixtures['./fixtures/character-cards/05-character-book.json']!);
		const bookExport = exportMapped(book);
		expect(bookExport.data.character_book).toMatchObject(book.data.character_book!);

		const mapped = mapCardToCosBox(book);
		mapped.worldInfo[0]!.content = '编辑后的世界书内容';
		const edited = buildCharaCardV3({
			name: book.data.name,
			systemPrompt: mapped.systemPrompt,
			worldInfo: mapped.worldInfo,
			conversation: [],
			metadata: mapped.metadata as unknown as Record<string, unknown>
		});
		expect(edited.data.character_book?.entries[0]?.content).toBe('编辑后的世界书内容');
		expect(edited.data.character_book?.entries[0]?.x_entry_future).toEqual(['保留']);

		mapped.worldInfo[0]!.cardSourceId = 'another-card';
		const unrelated = buildCharaCardV3({
			name: book.data.name,
			systemPrompt: null,
			worldInfo: mapped.worldInfo,
			conversation: [],
			metadata: mapped.metadata as unknown as Record<string, unknown>
		});
		expect(unrelated.data.character_book?.entries[0]?.x_entry_future).toBeUndefined();
	});

	it('extensions 深层对象保真', () => {
		const original = parseCharaCard(fixtures['./fixtures/character-cards/06-extensions.json']!);
		expect(exportMapped(original).data.extensions).toEqual(original.data.extensions);
	});

	it('多条备用问候保持顺序并选择第一条非空问候', () => {
		const card = parseCharaCard(
			fixtures['./fixtures/character-cards/03-alternate-greetings.json']!
		);
		const mapped = mapCardToCosBox(card);
		expect(mapped.greeting).toBe('第一条非空备用问候');
		expect(mapped.report.greeting).toEqual({
			selectedFrom: 'alternate_greetings',
			alternateGreetingIndex: 1,
			alternateGreetingCount: 4
		});
		expect(exportMapped(card).data.alternate_greetings).toEqual(card.data.alternate_greetings);
	});
});

describe('导入影响报告与兼容配置', () => {
	it('区分已转换、保留但不执行与已忽略', () => {
		const card = parseCharaCard(fixtures['./fixtures/character-cards/05-character-book.json']!);
		card.data.first_mes = '  ';
		const mapped = mapCardToCosBox(card);
		expect(mapped.report.converted.map((item) => item.path)).toContain('data.name');
		expect(mapped.report.preserved.map((item) => item.path)).toContain(
			'data.character_book.scan_depth'
		);
		expect(mapped.report.converted.map((item) => item.path)).toContain(
			'data.character_book.entries[0]'
		);
		expect(mapped.report.ignored.map((item) => item.path)).toContain('data.first_mes');
	});

	it('作者注释、历史后指令与示例写入约定字段及默认位置', () => {
		const mapped = mapCardToCosBox(
			parseCharaCard(fixtures['./fixtures/character-cards/11-system-and-examples.json']!)
		);
		expect(mapped.profilePatch).toEqual({
			creatorNotes: '作者提醒：角色不会主动离开房间',
			creatorNotesEnabled: true,
			creatorNotesDepth: 4,
			creatorNotesPosition: 1,
			creatorNotesOrder: 0,
			postHistoryInstructions: '每段结尾提出一个选择',
			postHistoryInstructionsEnabled: true,
			postHistoryInstructionsDepth: 4,
			postHistoryInstructionsPosition: 1,
			postHistoryInstructionsOrder: 0,
			mesExample: '{{char}}: 你决定去哪里？',
			mesExampleEnabled: true,
			mesExampleDepth: 2
		});
		expect(mapped.report.converted.map((item) => item.path)).toContain(
			'data.post_history_instructions'
		);
	});

	it('当前配置优先于原始元数据，null 可清除文本字段', () => {
		const original = parseCharaCard(
			fixtures['./fixtures/character-cards/11-system-and-examples.json']!
		);
		const mapped = mapCardToCosBox(original);
		const input = {
			name: original.data.name,
			systemPrompt: null,
			worldInfo: mapped.worldInfo,
			conversation: [],
			metadata: mapped.metadata as unknown as Record<string, unknown>,
			profile: { ...mapped.profilePatch, creatorNotes: '新作者备注', postHistoryInstructions: null }
		};
		const exported = buildCharaCardV3(input);
		expect(exported.data.creator_notes).toBe('新作者备注');
		expect(exported.data.post_history_instructions).toBeUndefined();
		expect(exported.data.mes_example).toBe(original.data.mes_example);
	});

	it('元数据损坏时拒绝导出，避免静默丢字段', () => {
		expect(() =>
			buildCharaCardV3({
				name: 'x',
				systemPrompt: null,
				worldInfo: [],
				conversation: [],
				metadata: { sourceCard: {} }
			})
		).toThrow(ImportError);
	});
});

function textChunk(keyword: string, text: string): Uint8Array {
	const key = new TextEncoder().encode(`${keyword}\0`);
	const body = new TextEncoder().encode(text);
	const data = new Uint8Array(key.length + body.length);
	data.set(key);
	data.set(body, key.length);
	const chunk = new Uint8Array(data.length + 12);
	const view = new DataView(chunk.buffer);
	view.setUint32(0, data.length, false);
	chunk.set(new TextEncoder().encode('tEXt'), 4);
	chunk.set(data, 8);
	view.setUint32(data.length + 8, crc32(chunk.subarray(4, data.length + 8)), false);
	return chunk;
}

const TEST_PNG = Uint8Array.from(
	atob(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII'
	),
	(char) => char.charCodeAt(0)
);

function toBase64(text: string): string {
	const bytes = new TextEncoder().encode(text);
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

function pngWithTextChunks(chunks: Uint8Array[]): Uint8Array {
	const iend = TEST_PNG.subarray(TEST_PNG.length - 12);
	const parts = [TEST_PNG.subarray(0, TEST_PNG.length - 12), ...chunks, iend];
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
}

describe('PNG chara / ccv3', () => {
	it('ccv3 PNG 往返保留完整 V3 JSON', () => {
		const original = parseCharaCard(fixtures['./fixtures/character-cards/04-unknown-fields.json']!);
		const png = buildCharaCardPng(original);
		const parsed = parseCharaCardPng(png);
		expect(parsed.format).toBe('png-ccv3');
		expect(parsed.card).toEqual(original);
		expect(parsed.ignored).toEqual([]);
	});

	it('读取传统 chara Base64 数据块', () => {
		const original = sampleCard();
		const bytes = toBase64(JSON.stringify(original));
		const parsed = parseCharaCardPng(pngWithTextChunks([textChunk('chara', bytes)]));
		expect(parsed.format).toBe('png-chara');
		expect(parsed.card).toEqual(original);
	});

	it('同时存在 chara 与 ccv3 时优先 ccv3 并报告忽略', () => {
		const original = sampleCard();
		const chara = toBase64(JSON.stringify(original));
		const parsed = parseCharaCardPng(
			pngWithTextChunks([
				textChunk('chara', chara),
				textChunk('ccv3', toBase64(JSON.stringify(original)))
			])
		);
		expect(parsed.format).toBe('png-ccv3');
		expect(parsed.ignored[0]?.path).toContain('chara@');
	});

	it('重新导出保留原图像与无关 tEXt 块，并替换旧卡数据', () => {
		const source = pngWithTextChunks([
			textChunk('chara', toBase64(JSON.stringify(sampleCard()))),
			textChunk('Comment', 'keep-me')
		]);
		const changed = sampleCard();
		changed.data.name = '更新角色';
		const output = buildCharaCardPng(changed, source);
		expect(new TextDecoder('latin1').decode(output)).toContain('keep-me');
		expect(parseCharaCardPng(output).card.data.name).toBe('更新角色');
		expect(parseCharaCardPng(output).format).toBe('png-ccv3');
	});

	it('PNG 错误包含可定位的块偏移', () => {
		const valid = buildCharaCardPng(sampleCard());
		const damaged = valid.slice();
		damaged[29] = damaged[29]! ^ 1;
		expect(() => parseCharaCardPng(damaged)).toThrow(/偏移 8.*CRC/);
		expect(() => parseCharaCardPng(valid.subarray(0, valid.length - 5))).toThrow(/截断/);
		expect(() => parseCharaCardPng(new Uint8Array([1, 2, 3]))).toThrow(/不是有效的 PNG/);
	});

	it('缺少数据块与非法 Base64 均可定位', () => {
		const empty = pngWithTextChunks([]);
		expect(() => parseCharaCardPng(empty)).toThrow(/缺少 chara 或 ccv3/);
		expect(() => parseCharaCardPng(pngWithTextChunks([textChunk('chara', '!!!')]))).toThrow(
			/Base64/
		);
	});
});

describe('工作区元数据契约', () => {
	it('metadata 是可序列化且再次构建不丢未知字段的对象', () => {
		const mapped = mapCardToCosBox(
			parseCharaCard(fixtures['./fixtures/character-cards/04-unknown-fields.json']!)
		);
		const metadata = JSON.parse(JSON.stringify(mapped.metadata)) as CharaCardMetadata;
		expect(metadata.sourceCard.data.x_future_option).toEqual({ nested: { value: 42 } });
	});

	it('角色卡经 .cbox 往返后未知字段与世界书条目序号保真', () => {
		const original = parseCharaCard(fixtures['./fixtures/character-cards/05-character-book.json']!);
		const mapped = mapCardToCosBox(original);
		mapped.worldInfo[0]!.content = '工作区往返后编辑的内容';
		const workspace: WorkspaceData = {
			profile: {
				name: original.data.name,
				systemPrompt: mapped.systemPrompt,
				cardMetadata: mapped.metadata as unknown as Record<string, unknown>
			},
			developerMode: false,
			worldInfo: mapped.worldInfo,
			memories: [],
			config: {},
			headId: null,
			snapshots: []
		};
		const restored = parseWorkspace(serializeWorkspace(workspace));
		expect(restored.worldInfo[0]?.cardEntryIndex).toBe(0);
		const exported = buildCharaCardV3({
			name: restored.profile.name,
			systemPrompt: restored.profile.systemPrompt,
			worldInfo: restored.worldInfo,
			conversation: [],
			metadata: restored.profile.cardMetadata
		});
		expect(exported.data.character_book?.scan_depth).toBe(7);
		expect(exported.data.character_book?.entries[0]?.x_entry_future).toEqual(['保留']);
		expect(exported.data.character_book?.entries[0]?.content).toBe('工作区往返后编辑的内容');
	});
});
