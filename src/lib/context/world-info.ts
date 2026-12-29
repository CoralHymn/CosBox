import type { WorldInfoEntry, WorldInfoPosition } from '../core/types';

/** 世界信息命中结果（扁平化，方便管道直接拼装）。 */
export interface WorldInfoHit {
	entryId: string;
	/** 命中的原始关键词（未归一化，便于展示）。 */
	matchedKey: string;
	content: string;
	priority: number;
	position: WorldInfoPosition;
	/** V3 原始位置：0=历史前，1=历史后，缺省/system=系统块。 */
	insertionPosition?: WorldInfoEntry['insertionPosition'];
	/** V3 原始深度：距最终请求末端消息数。 */
	insertionDepth?: number;
	/** V3 原始注入顺序：同一插入点升序。 */
	insertionOrder?: number;
	/** 常驻或概率触发的说明，关键词命中为空。 */
	reason: string;
	matchedKeys: string[];
	sourceTexts: string[];
	/** 是否经过总预算截断。 */
	truncated: boolean;
	injectedContent: string;
	estimatedTokens: number;
}

export interface WorldInfoSkip {
	entryId: string;
	reason: 'disabled' | 'probability' | 'no_primary' | 'missing_secondary';
}

export interface WorldInfoOptions {
	/** 递归扫描轮数，0 表示只扫描原始对话。 */
	scanDepth?: number;
	/** 本次注入内容的总 token 估算上限，0 表示不注入。 */
	tokenBudget?: number;
	/** 缺省 true；关闭后命中内容不继续触发其他条目。 */
	recursive?: boolean;
}

export interface WorldInfoEvaluation {
	hits: WorldInfoHit[];
	skipped: WorldInfoSkip[];
	/** 预算内实际注入的条目，保持优先级顺序。 */
	injected: WorldInfoHit[];
	estimatedTokens: number;
	tokenBudget: number;
}

export const DEFAULT_WORLD_INFO_OPTIONS = {
	scanDepth: 0,
	tokenBudget: 2048,
	recursive: true
} as const;

/** 归一化触发文本：去首尾空白 + 小写。 */
export function normalizeTrigger(text: string): string {
	return text.trim().toLocaleLowerCase();
}

function nonNegativeInteger(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0
		? Math.floor(value)
		: fallback;
}

export function resolveWorldInfoOptions(
	options: WorldInfoOptions = {}
): Required<WorldInfoOptions> {
	return {
		scanDepth: nonNegativeInteger(options.scanDepth, DEFAULT_WORLD_INFO_OPTIONS.scanDepth),
		tokenBudget: nonNegativeInteger(options.tokenBudget, DEFAULT_WORLD_INFO_OPTIONS.tokenBudget),
		recursive: options.recursive !== false
	};
}

function normalizeContent(text: string, caseSensitive: boolean): string {
	return caseSensitive ? text : normalizeTrigger(text);
}

/** 世界书 V3 与旧版字段共用的注入位置解析。 */
export function resolveWorldInfoPosition(entry: WorldInfoEntry): WorldInfoPosition {
	const value = entry.insertionPosition ?? entry.position;
	if (value === 0 || value === 'before' || value === 'before_history') return 'before_history';
	if (value === 1 || value === 'after' || value === 'after_history') return 'after_history';
	return 'system';
}

function entryPosition(entry: WorldInfoEntry): WorldInfoPosition {
	return resolveWorldInfoPosition(entry);
}

function entryOrder(entry: WorldInfoEntry): number {
	return entry.insertionOrder ?? entry.order ?? entry.priority;
}

/** 英文按词边界匹配；中文等无空格文字保持字面子串匹配。 */
function containsKey(
	haystack: string,
	rawKey: string,
	caseSensitive: boolean,
	matchWholeWords: boolean
): boolean {
	const key = normalizeContent(rawKey, caseSensitive);
	if (key === '') return false;
	if (!matchWholeWords) return haystack.includes(key);
	let offset = haystack.indexOf(key);
	while (offset !== -1) {
		const before = haystack[offset - 1] ?? '';
		const after = haystack[offset + key.length] ?? '';
		const latinWord = /[A-Za-z0-9_]/;
		const latinFirst = latinWord.test(key[0] ?? '');
		const latinLast = latinWord.test(key[key.length - 1] ?? '');
		const boundary =
			(!latinFirst || !latinWord.test(before)) && (!latinLast || !latinWord.test(after));
		if (boundary) return true;
		offset = haystack.indexOf(key, offset + 1);
	}
	return false;
}

/** 概率触发使用无符号确定性散列，保证预览与重试一致。 */
function probabilityHash(text: string): number {
	let hash = 2166136261;
	for (let index = 0; index < text.length; index += 1) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 16777619);
	}
	return (hash >>> 0) / 4294967296;
}

export function estimateWorldInfoTokens(content: string): number {
	return content.length === 0 ? 0 : Math.ceil(content.length / 4);
}

function truncateContent(content: string, tokenLimit: number): string {
	const points = Array.from(content);
	return points.slice(0, Math.max(0, Math.floor(tokenLimit * 4))).join('');
}

interface Candidate {
	entry: WorldInfoEntry;
	index: number;
	matchedKeys: string[];
	matchedKey: string;
	sourceTexts: string[];
	reason: string;
}

function evaluateCandidate(
	entry: WorldInfoEntry,
	index: number,
	texts: ReadonlyArray<string>
): Candidate | WorldInfoSkip {
	if (!entry.enabled) return { entryId: entry.id, reason: 'disabled' };
	const primary = Array.isArray(entry.keys) ? entry.keys : [];
	const secondary = entry.secondaryKeys ?? [];
	const caseSensitive = entry.caseSensitive === true;
	const excluded = [...primary, ...secondary].some((rawKey) => {
		if (!rawKey.trimStart().startsWith('!')) return false;
		const key = normalizeContent(rawKey.trimStart().slice(1), caseSensitive);
		return (
			key !== '' &&
			texts.some((text) =>
				containsKey(
					normalizeContent(text, caseSensitive),
					key,
					caseSensitive,
					entry.matchWholeWords === true
				)
			)
		);
	});
	if (excluded) return { entryId: entry.id, reason: 'no_primary' };
	const matchedKeys: string[] = [];
	const sourceTexts: string[] = [];
	for (const rawKey of primary) {
		if (rawKey.trimStart().startsWith('!')) continue;
		const normalized = normalizeContent(rawKey, entry.caseSensitive === true);
		if (normalized === '') continue;
		const sources = texts.filter((text) =>
			containsKey(
				normalizeContent(text, entry.caseSensitive === true),
				normalized,
				entry.caseSensitive === true,
				entry.matchWholeWords === true
			)
		);
		if (sources.length > 0) {
			matchedKeys.push(rawKey);
			sourceTexts.push(...sources);
		}
	}
	if (entry.constant !== true && matchedKeys.length === 0) {
		return { entryId: entry.id, reason: 'no_primary' };
	}
	if (
		entry.constant !== true &&
		entry.selective === true &&
		(entry.secondaryKeys?.length ?? 0) > 0
	) {
		for (const rawKey of entry.secondaryKeys ?? []) {
			if (rawKey.trimStart().startsWith('!')) continue;
			const normalized = normalizeContent(rawKey, entry.caseSensitive === true);
			if (normalized === '') continue;
			const sources = texts.filter((text) =>
				containsKey(
					normalizeContent(text, entry.caseSensitive === true),
					normalized,
					entry.caseSensitive === true,
					entry.matchWholeWords === true
				)
			);
			if (sources.length === 0) return { entryId: entry.id, reason: 'missing_secondary' };
			matchedKeys.push(rawKey);
			sourceTexts.push(...sources);
		}
	}
	return {
		entry,
		index,
		matchedKeys,
		matchedKey: matchedKeys[0] ?? '',
		sourceTexts: [...new Set(sourceTexts)],
		reason:
			entry.constant === true
				? '常驻条目'
				: matchedKeys.length > 1
					? '主关键词与次级关键词命中'
					: '关键词命中'
	};
}

/**
 * 在世界书中执行确定性激活与预算截断。
 * 主关键词 OR，selective 下次级关键词 AND；NOT 使用以 ! 开头的排除关键词。
 * 递归使用完整命中内容，预算只影响注入，不改变激活集合。
 */
export function evaluateWorldInfo(
	texts: ReadonlyArray<string>,
	entries: ReadonlyArray<WorldInfoEntry>,
	options: WorldInfoOptions = {}
): WorldInfoEvaluation {
	const resolved = resolveWorldInfoOptions(options);
	const normalizedTexts = texts.map((text) => normalizeTrigger(text));
	const recursiveTexts = [...texts];
	const activated = new Map<string, Candidate>();
	const skipped: WorldInfoSkip[] = [];
	const rounds = resolved.recursive ? resolved.scanDepth : 0;

	for (let round = 0; round <= rounds; round += 1) {
		for (let index = 0; index < entries.length; index += 1) {
			const entry = entries[index]!;
			if (activated.has(entry.id)) continue;
			const result = evaluateCandidate(entry, index, round === 0 ? texts : recursiveTexts);
			if ('reason' in result && !('entry' in result)) {
				if (round === 0 || result.reason !== 'no_primary') skipped.push(result);
				continue;
			}
			const candidate = result as Candidate;
			if (
				entry.useProbability === true &&
				(entry.probability ?? 1) < 1 &&
				probabilityHash(`${entry.id}\0${normalizedTexts.join('\n')}`) >=
					Math.max(0, Math.min(1, entry.probability ?? 1))
			) {
				if (round === 0) skipped.push({ entryId: entry.id, reason: 'probability' });
				continue;
			}
			activated.set(entry.id, candidate);
			if (round < rounds && entry.recursive !== false && entry.excludeRecursion !== true) {
				recursiveTexts.push(entry.content);
			}
		}
	}

	const candidates = [...activated.values()].sort((a, b) => {
		const aExplicit = a.entry.insertionOrder !== undefined;
		const bExplicit = b.entry.insertionOrder !== undefined;
		if (aExplicit && bExplicit)
			return a.entry.insertionOrder! - b.entry.insertionOrder! || a.index - b.index;
		if (aExplicit !== bExplicit) return aExplicit ? -1 : 1;
		return b.entry.priority - a.entry.priority || a.index - b.index;
	});
	let remaining = resolved.tokenBudget;
	const hits: WorldInfoHit[] = candidates.map((candidate) => {
		const estimatedTokens = estimateWorldInfoTokens(candidate.entry.content);
		const allowed = Math.min(estimatedTokens, remaining);
		const injectedContent =
			allowed === estimatedTokens
				? candidate.entry.content
				: truncateContent(candidate.entry.content, allowed);
		if (allowed === estimatedTokens) remaining -= estimatedTokens;
		else remaining = 0;
		return {
			entryId: candidate.entry.id,
			matchedKey: candidate.matchedKey,
			content: candidate.entry.content,
			priority: entryOrder(candidate.entry),
			position: entryPosition(candidate.entry),
			insertionPosition: candidate.entry.insertionPosition,
			insertionDepth: candidate.entry.insertionDepth,
			insertionOrder: candidate.entry.insertionOrder,
			reason: candidate.reason,
			matchedKeys: candidate.matchedKeys,
			sourceTexts: candidate.sourceTexts,
			truncated: allowed < estimatedTokens,
			injectedContent,
			estimatedTokens
		};
	});
	return {
		hits,
		skipped,
		injected: hits.filter((hit) => hit.injectedContent !== ''),
		estimatedTokens: resolved.tokenBudget - remaining,
		tokenBudget: resolved.tokenBudget
	};
}

/** 旧调用兼容：只返回激活条目（含被预算截断的条目）。 */
export function findWorldInfoHits(
	texts: ReadonlyArray<string>,
	entries: ReadonlyArray<WorldInfoEntry>,
	options?: WorldInfoOptions
): WorldInfoHit[] {
	return evaluateWorldInfo(texts, entries, options).hits;
}
