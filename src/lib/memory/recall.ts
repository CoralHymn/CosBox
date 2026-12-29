import { memoriesConflict, type MemoryConflict } from './conflicts';
import { normalizeMemoryText } from './dedupe';
import type { MemoryEntry } from './types';

/** 一次召回的本地诊断，供调试视图与监控排查误注入。 */
export interface MemoryRecallDiagnostics {
	recalledIds: string[];
	conflicts: MemoryConflict[];
	expiredIds: string[];
}

/** 召回候选的评分：关键词命中（主）+ 重要度 + 最近使用加权。 */
function scoreMemory(entry: MemoryEntry, hitCount: number, now: number): number {
	const keywordScore = hitCount * 10;
	const importanceScore = (entry.importance - 1) * 2;
	// 越久没被召回越优先（避免总是注入同一条）；用 lastUsedAt 距今的天数衰减。
	const daysSinceUse = Math.max(0, (now - entry.lastUsedAt) / 86_400_000);
	const recencyScore = Math.min(3, daysSinceUse * 0.2);
	return keywordScore + importanceScore + recencyScore;
}

/**
 * 从记忆中召回与最近对话相关的内容：
 * - 置顶条目始终参与（按重要度排序）；
 * - 其余条目仅在关键词命中时参与，按命中数量加权评分，命中越多越优先；
 * - 过期、停用与空内容不注入；
 * - 冲突记忆只注入排序较高的一条，并返回被抑制的条目供诊断；
 * - 总条数受 limit 限制；零命中的非置顶条目不注入，避免无关记忆污染上下文。
 */
export function recallMemoriesDetailed(
	entries: ReadonlyArray<MemoryEntry>,
	contexts: ReadonlyArray<string>,
	limit: number,
	now = Date.now()
): { entries: MemoryEntry[]; diagnostics: MemoryRecallDiagnostics } {
	const empty = { entries: [], diagnostics: { recalledIds: [], conflicts: [], expiredIds: [] } };
	if (limit <= 0 || entries.length === 0) {
		return empty;
	}
	const joined = contexts.join('\n');
	const active = entries.filter((entry) => entry.enabled !== false && entry.content.trim() !== '');
	const expiredIds = active
		.filter((entry) => entry.expiresAt !== undefined && entry.expiresAt <= now)
		.map((entry) => entry.id);
	const expired = new Set(expiredIds);
	const scored: { entry: MemoryEntry; hits: number; score: number }[] = [];
	for (const entry of active) {
		if (expired.has(entry.id)) {
			continue;
		}
		let hits = 0;
		for (const keyword of entry.keywords) {
			if (keyword.trim() !== '' && joined.includes(keyword.trim())) {
				hits += 1;
			}
		}
		scored.push({ entry, hits, score: scoreMemory(entry, hits, now) });
	}
	const pinned = scored
		.filter((item) => item.entry.pinned)
		.sort(
			(a, b) => b.entry.importance - a.entry.importance || b.entry.updatedAt - a.entry.updatedAt
		);
	const others = scored
		.filter((item) => !item.entry.pinned && item.hits > 0)
		.sort(
			(a, b) =>
				b.score - a.score ||
				b.entry.importance - a.entry.importance ||
				b.entry.updatedAt - a.entry.updatedAt
		);
	const selected: MemoryEntry[] = [];
	const selectedContent = new Set<string>();
	const conflicts: MemoryConflict[] = [];
	for (const candidate of [...pinned, ...others]) {
		if (selected.length >= Math.floor(limit)) {
			break;
		}
		const normalized = normalizeMemoryText(candidate.entry.content);
		if (normalized !== '' && selectedContent.has(normalized)) {
			continue;
		}
		const conflict = selected.find((entry) => memoriesConflict(entry, candidate.entry));
		if (conflict !== undefined) {
			conflicts.push({ selectedId: conflict.id, suppressedId: candidate.entry.id });
			continue;
		}
		selected.push(candidate.entry);
		selectedContent.add(normalized);
	}
	return {
		entries: selected,
		diagnostics: { recalledIds: selected.map((entry) => entry.id), conflicts, expiredIds }
	};
}

/** 兼容旧调用：仅返回最终注入条目。 */
export function recallMemories(
	entries: ReadonlyArray<MemoryEntry>,
	contexts: ReadonlyArray<string>,
	limit: number
): MemoryEntry[] {
	return recallMemoriesDetailed(entries, contexts, limit).entries;
}
