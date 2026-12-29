import { ImportError } from '../core/errors';
import type { CharacterAttributes, ChatMessageView, WorldInfoEntry } from '../core/types';
import { crc32 } from '../utils/zip';
import { newId } from '../utils/id';

/** SillyTavern V3 角色卡规范版本。 */
export const CHARA_CARD_SPEC = 'chara_card_v3';

export type CharaCardSourceFormat = 'json' | 'png-chara' | 'png-ccv3';

/** V3 角色卡根结构。未知字段由 JSON 对象原样保留。 */
export interface CharaCardV3 {
	spec: string;
	spec_version: string;
	data: CharaCardV3Data;
	[key: string]: unknown;
}

/** V3 角色卡 data 字段。 */
export interface CharaCardV3Data {
	name: string;
	description?: string;
	personality?: string;
	scenario?: string;
	first_mes?: string;
	mes_example?: string;
	creator_notes?: string;
	system_prompt?: string;
	post_history_instructions?: string;
	alternate_greetings?: string[];
	character_book?: CharaCardV3Book;
	tags?: string[];
	creator?: string;
	character_version?: string;
	extensions?: Record<string, unknown>;
	[key: string]: unknown;
}

export interface CharaCardV3Book {
	name?: string;
	description?: string;
	entries: CharaCardV3BookEntry[];
	[key: string]: unknown;
}

export interface CharaCardV3BookEntry {
	keys: string[];
	content: string;
	comment?: string;
	constant?: boolean;
	selective?: boolean;
	secondary_keys?: string[];
	insertion_order?: number;
	enabled?: boolean;
	case_sensitive?: boolean;
	match_whole_words?: boolean;
	use_probability?: boolean;
	probability?: number;
	position?: number | string;
	insertion_position?: number | string;
	insertion_depth?: number;
	recursive?: boolean;
	exclude_recursion?: boolean;
	extensions?: Record<string, unknown>;
	[key: string]: unknown;
}

/** 随工作区保存的原始角色卡元数据，用于导出时恢复未执行字段。 */
export interface CharaCardMetadata {
	sourceFormat: CharaCardSourceFormat;
	sourceCard: CharaCardV3;
}

export interface ImportImpactItem {
	path: string;
	reason?: string;
}

/** 导入影响报告。preserved 表示已保存但当前运行时不会执行。 */
export interface ImportImpactReport {
	sourceFormat: CharaCardSourceFormat;
	converted: ImportImpactItem[];
	preserved: ImportImpactItem[];
	ignored: ImportImpactItem[];
	greeting: {
		selectedFrom: 'first_mes' | 'alternate_greetings' | null;
		alternateGreetingIndex: number | null;
		alternateGreetingCount: number;
	};
}

/** V3 文本字段映射到应用角色档案的运行时配置。 */
export type CharaCardProfilePosition = 0 | 1 | 'before' | 'after';

export interface CharaCardProfilePatch {
	creatorNotes?: string | null;
	creatorNotesEnabled?: boolean;
	creatorNotesDepth?: number;
	creatorNotesPosition?: CharaCardProfilePosition;
	creatorNotesOrder?: number;
	postHistoryInstructions?: string | null;
	postHistoryInstructionsEnabled?: boolean;
	postHistoryInstructionsDepth?: number;
	postHistoryInstructionsPosition?: CharaCardProfilePosition;
	postHistoryInstructionsOrder?: number;
	mesExample?: string | null;
	mesExampleEnabled?: boolean;
	mesExampleDepth?: number;
	mesExampleOrder?: number;
}

export interface ImportedCharacter {
	statePatch: { attributes: CharacterAttributes };
	profilePatch: CharaCardProfilePatch;
	worldInfo: WorldInfoEntry[];
	greeting: string | null;
	systemPrompt: string | null;
	metadata: CharaCardMetadata;
	report: ImportImpactReport;
}

export interface ExportCharacterInput {
	name: string;
	systemPrompt: string | null;
	worldInfo: WorldInfoEntry[];
	conversation: ChatMessageView[];
	creator?: string;
	characterVersion?: string;
	tags?: string[];
	/** 当前角色档案中的兼容字段配置。 */
	profile?: CharaCardProfilePatch;
	/** 工作区中保存的导入元数据；结构非法时拒绝导出而不是丢字段。 */
	metadata?: Record<string, unknown>;
}

const OPTIONAL_STRING_FIELDS = [
	'description',
	'personality',
	'scenario',
	'first_mes',
	'mes_example',
	'creator_notes',
	'system_prompt',
	'post_history_instructions',
	'creator',
	'character_version'
] as const;

const PRESERVED_DATA_FIELDS = ['extensions'] as const;

function isObject(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cloneCard(card: CharaCardV3): CharaCardV3 {
	return JSON.parse(JSON.stringify(card)) as CharaCardV3;
}

/** 轻量稳定指纹，仅用于关联工作区条目与原始角色卡。 */
function cardFingerprint(card: CharaCardV3): string {
	let hash = 0x811c9dc5;
	const text = JSON.stringify(card);
	for (let index = 0; index < text.length; index += 1) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16).padStart(8, '0');
}

function requireObject(value: unknown, path: string): Record<string, unknown> {
	if (!isObject(value)) throw new ImportError(`${path} 必须是对象`);
	return value;
}

function optionalString(data: Record<string, unknown>, key: string, path: string): void {
	if (data[key] !== undefined && typeof data[key] !== 'string') {
		throw new ImportError(`${path}.${key} 必须是字符串`);
	}
}

function stringArray(value: unknown, path: string): asserts value is string[] {
	if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
		throw new ImportError(`${path} 必须是字符串数组`);
	}
}

/** 校验公开 V3 结构，错误信息带完整字段路径。未知字段不拒绝。 */
export function validateCharaCard(card: CharaCardV3): void {
	const root = requireObject(card, '$');
	if (root.spec !== CHARA_CARD_SPEC) {
		throw new ImportError(`仅支持 spec=chara_card_v3 的角色卡，收到：${String(root.spec)}`);
	}
	if (typeof root.spec_version !== 'string' || !/^3(?:\.|$)/.test(root.spec_version)) {
		throw new ImportError(`$.spec_version 必须是 V3 版本，收到：${String(root.spec_version)}`);
	}
	const data = requireObject(root.data, '$.data');
	if (typeof data.name !== 'string') throw new ImportError('$.data.name 必须是字符串');
	for (const key of OPTIONAL_STRING_FIELDS) optionalString(data, key, '$.data');
	if (data.alternate_greetings !== undefined) {
		stringArray(data.alternate_greetings, '$.data.alternate_greetings');
	}
	if (data.tags !== undefined) stringArray(data.tags, '$.data.tags');
	if (data.extensions !== undefined) requireObject(data.extensions, '$.data.extensions');
	if (data.character_book !== undefined) {
		const book = requireObject(data.character_book, '$.data.character_book');
		optionalString(book, 'name', '$.data.character_book');
		optionalString(book, 'description', '$.data.character_book');
		if (!Array.isArray(book.entries)) {
			throw new ImportError('$.data.character_book.entries 必须是数组');
		}
		book.entries.forEach((value, index) => {
			const path = `$.data.character_book.entries[${index}]`;
			const entry = requireObject(value, path);
			stringArray(entry.keys, `${path}.keys`);
			if (typeof entry.content !== 'string') throw new ImportError(`${path}.content 必须是字符串`);
			for (const key of ['comment'] as const) optionalString(entry, key, path);
			for (const key of ['constant', 'selective', 'enabled'] as const) {
				if (entry[key] !== undefined && typeof entry[key] !== 'boolean') {
					throw new ImportError(`${path}.${key} 必须是布尔值`);
				}
			}
			if (entry.insertion_order !== undefined && typeof entry.insertion_order !== 'number') {
				throw new ImportError(`${path}.insertion_order 必须是数字`);
			}
		});
	}
}

/** 解析并校验 V3 角色卡 JSON 文本，非法输入抛 ImportError。 */
export function parseCharaCard(jsonText: string): CharaCardV3 {
	let parsed: unknown;
	try {
		parsed = JSON.parse(jsonText);
	} catch (err) {
		throw new ImportError(
			`角色卡 JSON 解析失败：${err instanceof Error ? err.message : '格式错误'}`
		);
	}
	const card = requireObject(parsed, '$') as CharaCardV3;
	validateCharaCard(card);
	return card;
}

export interface ParsedCharacterCardFile {
	card: CharaCardV3;
	format: CharaCardSourceFormat;
	ignored: ImportImpactItem[];
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

interface PngChunk {
	type: string;
	start: number;
	dataStart: number;
	dataEnd: number;
	end: number;
	data: Uint8Array;
}

function pngError(message: string, offset?: number): ImportError {
	return new ImportError(
		offset === undefined
			? `PNG 角色卡解析失败：${message}`
			: `PNG 角色卡解析失败（偏移 ${offset}）：${message}`
	);
}

function readPngChunks(bytes: Uint8Array): PngChunk[] {
	if (bytes.length < 8 || PNG_SIGNATURE.some((byte, index) => bytes[index] !== byte)) {
		throw pngError('不是有效的 PNG 文件');
	}
	const chunks: PngChunk[] = [];
	let offset = 8;
	while (offset < bytes.length) {
		const start = offset;
		if (offset + 12 > bytes.length) throw pngError('块头被截断', offset);
		const view = new DataView(bytes.buffer, bytes.byteOffset + offset, bytes.length - offset);
		const length = view.getUint32(0, false);
		const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
		if (!/^[A-Za-z]{4}$/.test(type)) throw pngError('块类型非法', offset + 4);
		const dataStart = offset + 8;
		const dataEnd = dataStart + length;
		const end = dataEnd + 4;
		if (end > bytes.length) throw pngError(`块 ${type} 被截断`, start);
		const expectedCrc = view.getUint32(length + 8, false);
		const actualCrc = crc32(bytes.subarray(offset + 4, dataEnd));
		if (expectedCrc !== actualCrc) throw pngError(`块 ${type} CRC 校验失败`, start);
		chunks.push({
			type,
			start,
			dataStart,
			dataEnd,
			end,
			data: bytes.subarray(dataStart, dataEnd)
		});
		offset = end;
		if (type === 'IEND') {
			if (offset !== bytes.length) throw pngError('IEND 后存在多余数据', offset);
			break;
		}
	}
	if (chunks[0]?.type !== 'IHDR') throw pngError('第一个块必须是 IHDR', chunks[0]?.start ?? 8);
	if (!chunks.some((chunk) => chunk.type === 'IEND')) throw pngError('缺少 IEND 块');
	const iend = chunks.find((chunk) => chunk.type === 'IEND');
	if (iend === undefined) throw pngError('缺少 IEND 块');
	if (iend.data.length !== 0) throw pngError('IEND 块长度必须为 0', iend.start);
	return chunks;
}

function decodeBase64Utf8(text: string, path: string): string {
	let binary: string;
	try {
		binary = atob(text);
	} catch {
		throw new ImportError(`${path} 不是合法的 Base64`);
	}
	const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		throw new ImportError(`${path} 解码后不是合法 UTF-8`);
	}
}

/** 从 PNG 的 chara（Base64）或 ccv3（UTF-8 JSON）tEXt 块读取角色卡。 */
export function parseCharaCardPng(bytes: Uint8Array): ParsedCharacterCardFile {
	const chunks = readPngChunks(bytes);
	const blocks: Array<{ keyword: string; payload: Uint8Array; offset: number }> = [];
	for (const chunk of chunks) {
		if (chunk.type !== 'tEXt') continue;
		const separator = chunk.data.indexOf(0);
		if (separator < 1 || separator > 79) throw pngError('tEXt 关键字非法', chunk.start);
		const keyword = new TextDecoder('latin1').decode(chunk.data.subarray(0, separator));
		if (keyword !== 'chara' && keyword !== 'ccv3') continue;
		blocks.push({
			keyword,
			payload: chunk.data.subarray(separator + 1),
			offset: chunk.start
		});
	}
	const selected = blocks.find((block) => block.keyword === 'ccv3') ?? blocks[0];
	if (selected === undefined) throw pngError('缺少 chara 或 ccv3 数据块');
	const json = decodeBase64Utf8(
		new TextDecoder('latin1').decode(selected.payload),
		`PNG 偏移 ${selected.offset} 的 ${selected.keyword} 块`
	);
	let parsed: unknown;
	try {
		parsed = JSON.parse(json);
	} catch (err) {
		throw new ImportError(
			`PNG ${selected.keyword} 数据块 JSON 解析失败（偏移 ${selected.offset}）：${err instanceof Error ? err.message : '格式错误'}`
		);
	}
	const card = requireObject(parsed, '$') as CharaCardV3;
	validateCharaCard(card);
	return {
		card,
		format: selected.keyword === 'ccv3' ? 'png-ccv3' : 'png-chara',
		ignored: blocks
			.filter((block) => block !== selected)
			.map((block) => ({
				path: `PNG ${block.keyword}@${block.offset}`,
				reason:
					selected.keyword === 'ccv3'
						? '同时存在多个数据块，使用 ccv3 优先'
						: '存在多个 chara 数据块，使用第一条'
			}))
	};
}

function createEntry(
	keys: string[],
	content: string,
	comment: string,
	priority: number,
	sourceId: string,
	enabled = true
): WorldInfoEntry {
	return { id: newId(), keys, content, comment, priority, enabled, cardSourceId: sourceId };
}

function cardEntryPosition(entry: CharaCardV3BookEntry): WorldInfoEntry['insertionPosition'] {
	const extensions = entry.extensions;
	const extensionPosition =
		typeof extensions?.position === 'number' || typeof extensions?.position === 'string'
			? extensions.position
			: undefined;
	const rawValue = entry.insertion_position ?? entry.position ?? extensionPosition;
	const value = typeof rawValue === 'string' ? rawValue.toLowerCase() : rawValue;
	if (
		value === 0 ||
		value === 2 ||
		value === 4 ||
		value === '0' ||
		value === '2' ||
		value === '4' ||
		value === 'before' ||
		value === 'before_history' ||
		value === 'before_char' ||
		value === 'before_an' ||
		value === 'before_em'
	) {
		return 0;
	}
	if (
		value === 1 ||
		value === 3 ||
		value === 5 ||
		value === 6 ||
		value === '1' ||
		value === '3' ||
		value === '5' ||
		value === '6' ||
		value === 'after' ||
		value === 'after_history' ||
		value === 'after_char' ||
		value === 'after_an' ||
		value === 'after_em' ||
		value === 'in_chat'
	) {
		return 1;
	}
	return 'system';
}

function cardEntryDepth(entry: CharaCardV3BookEntry): number | undefined {
	const value = entry.insertion_depth ?? entry.extensions?.depth;
	return typeof value === 'number' && Number.isFinite(value) && value >= 0
		? Math.floor(value)
		: undefined;
}

function cardEntryBoolean(
	entry: CharaCardV3BookEntry,
	key: 'case_sensitive' | 'match_whole_words' | 'use_probability' | 'recursive' | 'exclude_recursion'
): boolean | undefined {
	const value = entry[key];
	return typeof value === 'boolean' ? value : undefined;
}

function reportItem(path: string, reason?: string): ImportImpactItem {
	return reason === undefined ? { path } : { path, reason };
}

/** 把 V3 角色卡映射为 CosBox 可导入的数据，并记录实际执行与保留范围。 */
export function mapCardToCosBox(
	card: CharaCardV3,
	format: CharaCardSourceFormat = 'json',
	ignored: ImportImpactItem[] = []
): ImportedCharacter {
	validateCharaCard(card);
	ignored = [...ignored];
	const { data } = card;
	const attributes: CharacterAttributes = { name: data.name };
	const converted: ImportImpactItem[] = [reportItem('data.name')];
	if (data.tags && data.tags.length > 0) {
		attributes.tags = data.tags.join(',');
		converted.push(reportItem('data.tags'));
	}
	if (data.creator) {
		attributes.creator = data.creator;
		converted.push(reportItem('data.creator'));
	} else if (data.creator !== undefined) {
		ignored.push(reportItem('data.creator', '空值不写入属性'));
	}
	if (data.character_version) {
		attributes.character_version = data.character_version;
		converted.push(reportItem('data.character_version'));
	} else if (data.character_version !== undefined) {
		ignored.push(reportItem('data.character_version', '空值不写入属性'));
	}
	if (data.tags?.length === 0) ignored.push(reportItem('data.tags', '空数组不写入属性'));

	const worldInfo: WorldInfoEntry[] = [];
	const sourceId = cardFingerprint(card);
	const textFields = [
		['description', '角色背景', 100],
		['personality', '性格', 90],
		['scenario', '场景设定', 80]
	] as const;
	for (const [field, comment, priority] of textFields) {
		const value = data[field];
		if (value?.trim()) {
			worldInfo.push(createEntry([data.name], value, comment, priority, sourceId));
			converted.push(reportItem(`data.${field}`));
		} else if (value !== undefined) {
			ignored.push(reportItem(`data.${field}`, '空白内容不注入运行时'));
		}
	}
	for (const [index, entry] of (data.character_book?.entries ?? []).entries()) {
		const position = cardEntryPosition(entry);
		const insertionDepth = cardEntryDepth(entry);
		worldInfo.push({
			id: newId(),
			cardSourceId: sourceId,
			cardEntryIndex: index,
			keys: [...entry.keys],
			content: entry.content,
			comment: entry.comment,
			priority: entry.insertion_order ?? 50,
			enabled: entry.enabled ?? true,
			constant: entry.constant,
			secondaryKeys: entry.secondary_keys ? [...entry.secondary_keys] : undefined,
			selective: entry.selective,
			insertionPosition: position,
			insertionDepth,
			insertionOrder: entry.insertion_order,
			probability: entry.probability,
			useProbability: cardEntryBoolean(entry, 'use_probability'),
			caseSensitive: cardEntryBoolean(entry, 'case_sensitive'),
			matchWholeWords: cardEntryBoolean(entry, 'match_whole_words'),
			recursive: cardEntryBoolean(entry, 'recursive'),
			excludeRecursion: cardEntryBoolean(entry, 'exclude_recursion'),
			extensions: entry.extensions
		});
		converted.push(reportItem(`data.character_book.entries[${index}]`));
	}

	const firstMes = data.first_mes?.trim() ? data.first_mes : undefined;
	const firstAlternateIndex =
		data.alternate_greetings?.findIndex((greeting) => greeting.trim() !== '') ?? -1;
	const firstAlternate =
		firstAlternateIndex >= 0 ? data.alternate_greetings?.[firstAlternateIndex] : undefined;
	const selected = firstMes ?? firstAlternate;
	const greeting = selected?.trim() || null;
	if (firstMes !== undefined) converted.push(reportItem('data.first_mes'));
	else if (data.first_mes !== undefined) {
		ignored.push(reportItem('data.first_mes', '空白内容不作为问候'));
	}
	if (firstAlternate !== undefined) {
		converted.push(
			reportItem(
				`data.alternate_greetings[${firstAlternateIndex}]`,
				'first_mes 缺失或空白时选择第一条非空备用问候'
			)
		);
	}

	const preserved: ImportImpactItem[] = [];
	if ((data.alternate_greetings?.length ?? 0) > 0) {
		preserved.push(
			reportItem('data.alternate_greetings', '全部备用问候原样保存，当前仅执行首条选择规则')
		);
		data.alternate_greetings?.forEach((value, index) => {
			if (value.trim() === '')
				ignored.push(reportItem(`data.alternate_greetings[${index}]`, '空白问候不参与选择'));
		});
	}
	for (const key of PRESERVED_DATA_FIELDS) {
		if (data[key] !== undefined)
			preserved.push(reportItem(`data.${key}`, '原样保存，当前运行时不执行'));
	}
	const knownData = new Set<string>([
		'name',
		'description',
		'personality',
		'scenario',
		'first_mes',
		'alternate_greetings',
		'character_book',
		'tags',
		'creator',
		'character_version',
		'system_prompt',
		'extensions',
		...OPTIONAL_STRING_FIELDS
	]);
	for (const key of Object.keys(data)) {
		if (!knownData.has(key)) preserved.push(reportItem(`data.${key}`, '未知字段原样保存'));
	}
	for (const key of Object.keys(card)) {
		if (key !== 'spec' && key !== 'spec_version' && key !== 'data') {
			preserved.push(reportItem(`$.${key}`, '未知根字段原样保存'));
		}
	}
	const sourceBook = data.character_book;
	if (sourceBook !== undefined) {
		for (const key of Object.keys(sourceBook)) {
			if (key !== 'entries')
				preserved.push(reportItem(`data.character_book.${key}`, '当前运行时不执行'));
		}
		for (const [index, entry] of sourceBook.entries.entries()) {
			for (const key of Object.keys(entry)) {
				if (
					![
						'keys',
						'content',
						'comment',
						'insertion_order',
						'enabled',
						'constant',
						'selective',
						'secondary_keys',
						'case_sensitive',
						'match_whole_words',
						'use_probability',
						'probability',
						'position',
						'insertion_position',
						'insertion_depth',
						'recursive',
						'exclude_recursion'
					].includes(key)
				) {
					preserved.push(
						reportItem(`data.character_book.entries[${index}].${key}`, '原样保存，当前运行时不执行')
					);
				}
			}
		}
	}
	if (data.system_prompt?.trim()) converted.push(reportItem('data.system_prompt'));
	else if (data.system_prompt !== undefined) {
		ignored.push(reportItem('data.system_prompt', '空白内容不写入系统提示'));
	}
	const profilePatch: CharaCardProfilePatch = {
		creatorNotes: null,
		creatorNotesEnabled: false,
		postHistoryInstructions: null,
		postHistoryInstructionsEnabled: false,
		mesExample: null,
		mesExampleEnabled: false
	};
	const runtimeTextFields = [
		['creator_notes', 'creatorNotes', 'creatorNotesDepth', 4],
		['post_history_instructions', 'postHistoryInstructions', 'postHistoryInstructionsDepth', 4],
		['mes_example', 'mesExample', 'mesExampleDepth', 2]
	] as const;
	for (const [source, target, depthKey, depth] of runtimeTextFields) {
		const value = data[source];
		if (value === undefined) continue;
		if (value.trim() === '') {
			profilePatch[target] = null;
			profilePatch[`${target}Enabled`] = false;
			ignored.push(reportItem(`data.${source}`, '空白内容不写入运行时配置'));
			continue;
		}
		profilePatch[target] = value;
		profilePatch[`${target}Enabled`] = true;
		profilePatch[depthKey] = depth;
		if (target !== 'mesExample') {
			profilePatch[`${target}Position`] = 1;
			profilePatch[`${target}Order`] = 0;
		}
		converted.push(reportItem(`data.${source}`, '写入角色档案兼容配置'));
	}
	return {
		statePatch: { attributes },
		profilePatch,
		worldInfo,
		greeting,
		systemPrompt: data.system_prompt?.trim() || null,
		metadata: { sourceFormat: format, sourceCard: cloneCard(card) },
		report: {
			sourceFormat: format,
			converted,
			preserved,
			ignored: [...ignored],
			greeting: {
				selectedFrom:
					firstMes !== undefined
						? 'first_mes'
						: firstAlternate !== undefined
							? 'alternate_greetings'
							: null,
				alternateGreetingIndex: firstAlternateIndex >= 0 ? firstAlternateIndex : null,
				alternateGreetingCount: data.alternate_greetings?.length ?? 0
			}
		}
	};
}

function readMetadata(
	metadata: Record<string, unknown> | undefined
): CharaCardMetadata | undefined {
	if (metadata === undefined) return undefined;
	if (
		!isObject(metadata) ||
		!['json', 'png-chara', 'png-ccv3'].includes(String(metadata.sourceFormat)) ||
		!isObject(metadata.sourceCard)
	) {
		throw new ImportError('角色卡元数据损坏，拒绝导出以避免丢失字段');
	}
	const sourceCard = metadata.sourceCard as CharaCardV3;
	validateCharaCard(sourceCard);
	return { sourceFormat: metadata.sourceFormat as CharaCardSourceFormat, sourceCard };
}

function setOptional(target: Record<string, unknown>, key: string, value: unknown): void {
	if (value === undefined || value === null) delete target[key];
	else target[key] = value;
}

function preserveBlank(value: unknown): unknown {
	return typeof value === 'string' && value.trim() === '' ? value : undefined;
}

function preserveEmptyArray(value: unknown): unknown {
	return Array.isArray(value) && value.length === 0 ? [] : undefined;
}

function entrySignature(entry: WorldInfoEntry): string {
	return JSON.stringify([
		entry.keys,
		entry.content,
		entry.comment ?? null,
		entry.priority,
		entry.enabled,
		entry.constant ?? false,
		entry.secondaryKeys ?? [],
		entry.selective ?? false,
		entry.caseSensitive ?? false,
		entry.matchWholeWords ?? false,
		entry.useProbability ?? false,
		entry.probability ?? 1,
		entry.insertionPosition ?? 'system',
		entry.insertionDepth ?? null,
		entry.insertionOrder ?? null,
		entry.recursive ?? false,
		entry.excludeRecursion ?? false
	]);
}

function sourceEntrySignature(entry: CharaCardV3BookEntry): string {
	const position = cardEntryPosition(entry);
	return JSON.stringify([
		entry.keys,
		entry.content,
		entry.comment ?? null,
		entry.insertion_order ?? 50,
		entry.enabled ?? true,
		entry.constant ?? false,
		entry.secondary_keys ?? [],
		entry.selective ?? false,
		entry.case_sensitive ?? false,
		entry.match_whole_words ?? false,
		entry.use_probability ?? false,
		entry.probability ?? 1,
		position,
		cardEntryDepth(entry) ?? null,
		entry.insertion_order ?? null,
		entry.recursive ?? false,
		entry.exclude_recursion ?? false
	]);
}

function writeCardEntry(target: CharaCardV3BookEntry, entry: WorldInfoEntry): void {
	target.keys = [...entry.keys];
	target.content = entry.content;
	setOptional(target, 'comment', entry.comment);
	target.enabled = entry.enabled;
	target.insertion_order = entry.insertionOrder ?? entry.priority;
	setOptional(target, 'constant', entry.constant);
	setOptional(target, 'secondary_keys', entry.secondaryKeys);
	setOptional(target, 'selective', entry.selective);
	setOptional(target, 'case_sensitive', entry.caseSensitive);
	setOptional(target, 'match_whole_words', entry.matchWholeWords);
	setOptional(target, 'use_probability', entry.useProbability);
	setOptional(target, 'probability', entry.probability);
	setOptional(target, 'recursive', entry.recursive);
	setOptional(target, 'exclude_recursion', entry.excludeRecursion);
	setOptional(target, 'insertion_depth', entry.insertionDepth);
	const position = entry.insertionPosition;
	if (position === undefined || position === 'system') {
		delete target.position;
		delete target.insertion_position;
	} else {
		const value = position === 0 || position === 'before' || position === 'before_history' ? 0 : 1;
		if ('position' in target) target.position = value;
		if ('insertion_position' in target) target.insertion_position = value;
	}
	const extensions = { ...(target.extensions ?? {}), ...(entry.extensions ?? {}) };
	if (position === 0 || position === 'before' || position === 'before_history') {
		extensions.position = 'before_char';
	} else if (position === 1 || position === 'after' || position === 'after_history') {
		extensions.position = 'after_char';
	} else {
		delete extensions.position;
	}
	if (entry.insertionDepth !== undefined) extensions.depth = entry.insertionDepth;
	else delete extensions.depth;
	setOptional(target, 'extensions', Object.keys(extensions).length > 0 ? extensions : undefined);
}

/** 把 CosBox 当前内容序列化为 V3 角色卡，并恢复导入时保存的未执行字段。 */
export function buildCharaCardV3(input: ExportCharacterInput): CharaCardV3 {
	const metadata = readMetadata(input.metadata);
	const card =
		metadata === undefined
			? { spec: CHARA_CARD_SPEC, spec_version: '3.0', data: { name: input.name } }
			: cloneCard(metadata.sourceCard);
	const sourceId = cardFingerprint(card);
	card.spec = CHARA_CARD_SPEC;
	card.spec_version = '3.0';
	const data = card.data;
	const byComment = new Map<string, string>();
	const bookEntries: CharaCardV3BookEntry[] = [];
	const sourceEntries = data.character_book?.entries ?? [];
	const usedSourceEntries = new Set<number>();
	for (const entry of input.worldInfo) {
		const comment = entry.comment ?? '';
		if (comment === '角色背景' || comment === '性格' || comment === '场景设定') {
			byComment.set(comment, entry.content);
			continue;
		}
		const signature = entrySignature(entry);
		const indexedSource =
			entry.cardSourceId === sourceId &&
			entry.cardEntryIndex !== undefined &&
			Number.isInteger(entry.cardEntryIndex) &&
			entry.cardEntryIndex >= 0 &&
			entry.cardEntryIndex < sourceEntries.length &&
			!usedSourceEntries.has(entry.cardEntryIndex)
				? entry.cardEntryIndex
				: -1;
		const sourceIndex =
			indexedSource >= 0
				? indexedSource
				: sourceEntries.findIndex(
						(source, index) =>
							!usedSourceEntries.has(index) && sourceEntrySignature(source) === signature
					);
		const source = sourceIndex >= 0 ? sourceEntries[sourceIndex] : undefined;
		if (sourceIndex >= 0) usedSourceEntries.add(sourceIndex);
		const exported: CharaCardV3BookEntry = {
			...(source ?? {}),
			keys: [...entry.keys],
			content: entry.content,
			enabled: entry.enabled
		};
		setOptional(exported, 'comment', comment || undefined);
		writeCardEntry(exported, entry);
		bookEntries.push(exported);
	}

	setOptional(data, 'name', input.name);
	setOptional(data, 'description', byComment.get('角色背景') ?? preserveBlank(data.description));
	setOptional(data, 'personality', byComment.get('性格') ?? preserveBlank(data.personality));
	setOptional(data, 'scenario', byComment.get('场景设定') ?? preserveBlank(data.scenario));
	setOptional(data, 'system_prompt', input.systemPrompt ?? preserveBlank(data.system_prompt));
	setOptional(
		data,
		'tags',
		input.tags && input.tags.length > 0 ? input.tags : preserveEmptyArray(data.tags)
	);
	setOptional(data, 'creator', input.creator ?? preserveBlank(data.creator));
	setOptional(
		data,
		'character_version',
		input.characterVersion ?? preserveBlank(data.character_version)
	);
	setOptional(
		data,
		'first_mes',
		firstAssistantMessage(input.conversation) ?? preserveBlank(data.first_mes)
	);
	if (input.profile !== undefined) {
		if ('creatorNotes' in input.profile)
			setOptional(data, 'creator_notes', input.profile.creatorNotes);
		if ('postHistoryInstructions' in input.profile) {
			setOptional(data, 'post_history_instructions', input.profile.postHistoryInstructions);
		}
		if ('mesExample' in input.profile) setOptional(data, 'mes_example', input.profile.mesExample);
	}
	if (sourceEntries.length > 0 || bookEntries.length > 0 || data.character_book !== undefined) {
		data.character_book = { ...(data.character_book ?? {}), entries: bookEntries };
	}
	const result = card as CharaCardV3;
	validateCharaCard(result);
	return result;
}

function firstAssistantMessage(conversation: ChatMessageView[]): string | undefined {
	return conversation.find((message) => message.role === 'assistant')?.content;
}

/** 序列化为格式化 JSON 文本。 */
export function serializeCharaCard(card: CharaCardV3): string {
	return JSON.stringify(card, null, 2);
}

function encodeBase64Utf8(text: string): string {
	const bytes = new TextEncoder().encode(text);
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
	const out = new Uint8Array(data.length + 12);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length, false);
	out.set(new TextEncoder().encode(type), 4);
	out.set(data, 8);
	view.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)), false);
	return out;
}

const EMPTY_PNG = Uint8Array.from(
	atob(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII'
	),
	(char) => char.charCodeAt(0)
);

/** 导出可被 SillyTavern 重新导入的 PNG；可选保留原图像及其他 PNG 块。 */
export function buildCharaCardPng(card: CharaCardV3, basePng?: Uint8Array): Uint8Array {
	validateCharaCard(card);
	const source = basePng ?? EMPTY_PNG;
	const chunks = readPngChunks(source);
	const json = serializeCharaCard(card);
	const payload = new TextEncoder().encode(encodeBase64Utf8(json));
	const keyword = new TextEncoder().encode('ccv3\0');
	const block = new Uint8Array(keyword.length + payload.length);
	block.set(keyword);
	block.set(payload, keyword.length);
	const cardChunk = pngChunk('tEXt', block);
	const parts: Uint8Array[] = [source.subarray(0, 8)];
	let inserted = false;
	for (const chunk of chunks) {
		if (chunk.type === 'tEXt') {
			const separator = chunk.data.indexOf(0);
			const name = new TextDecoder('latin1').decode(chunk.data.subarray(0, Math.max(0, separator)));
			if (name === 'chara' || name === 'ccv3') continue;
		}
		if (chunk.type === 'IEND') {
			parts.push(cardChunk);
			inserted = true;
		}
		parts.push(source.subarray(chunk.start, chunk.end));
	}
	if (!inserted) parts.push(cardChunk);
	const length = parts.reduce((sum, part) => sum + part.length, 0);
	const out = new Uint8Array(length);
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
}
