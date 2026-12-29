import type { MemoryEntry } from './types';

/** 记忆冲突诊断：两条内容不应同时作为事实注入。 */
export interface MemoryConflict {
	selectedId: string;
	suppressedId: string;
}

const OPPOSITE_PAIRS: ReadonlyArray<readonly [RegExp, RegExp]> = [
	[/喜欢|喜爱|爱/, /讨厌|不喜欢|厌恶|恨/],
	[/害怕|怕|恐惧/, /不怕|不害怕|无畏/],
	[/想去|希望去|计划去/, /不想去|不希望去|取消.*去/],
	[/仍然|还是|依旧/, /不再|已经不是|不再是/],
	[/没有|未曾|从未/, /已经|曾经|有过/],
	[/单身|未婚/, /已婚|结婚/],
	[/活着|在世/, /去世|逝世|离世/]
];

function normalizedKeywords(entry: MemoryEntry): string[] {
	return entry.keywords.map((keyword) => keyword.trim().toLowerCase()).filter(Boolean);
}

function sharesKeywords(left: MemoryEntry, right: MemoryEntry): boolean {
	const rightKeywords = new Set(normalizedKeywords(right));
	return normalizedKeywords(left).some((keyword) => rightKeywords.has(keyword));
}

/** 判断两条记忆是否明确矛盾；仅对同分类且共享关键词的内容做启发式判断。 */
export function memoriesConflict(left: MemoryEntry, right: MemoryEntry): boolean {
	if (left.id === right.id || left.enabled === false || right.enabled === false) {
		return false;
	}
	if (
		left.conflictsWith?.includes(right.id) === true ||
		right.conflictsWith?.includes(left.id) === true
	) {
		return true;
	}
	if (left.category !== right.category || !sharesKeywords(left, right)) {
		return false;
	}
	return OPPOSITE_PAIRS.some(
		([positive, negative]) =>
			(positive.test(left.content) && negative.test(right.content)) ||
			(negative.test(left.content) && positive.test(right.content))
	);
}

/** 列出与指定记忆冲突的全部条目。 */
export function findMemoryConflicts(
	entry: MemoryEntry,
	entries: ReadonlyArray<MemoryEntry>
): MemoryEntry[] {
	return entries.filter((candidate) => memoriesConflict(entry, candidate));
}
