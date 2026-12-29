import { findMemoryConflicts } from './conflicts';
import type { MemoryEntry } from './types';

/** 删除前影响预览：内容、来源、使用情况与冲突关系。 */
export function describeMemoryDeletionImpact(
	entry: MemoryEntry,
	entries: ReadonlyArray<MemoryEntry>
): string {
	const lines = [`「${entry.content}」`];
	if (entry.sourceMessageIds !== undefined && entry.sourceMessageIds.length > 0) {
		lines.push(`来源消息：${entry.sourceMessageIds.join('、')}`);
	}
	if (entry.extractionId !== undefined) {
		lines.push(`提取批次：${entry.extractionId}`);
	}
	lines.push(`已被召回 ${entry.useCount} 次`);
	const conflicts = findMemoryConflicts(entry, entries);
	if (conflicts.length > 0) {
		lines.push(`冲突记忆：${conflicts.map((conflict) => `「${conflict.content}」`).join('；')}`);
	}
	lines.push('删除后该事实将不再注入，且无法恢复。');
	return lines.join('\n');
}

/** 记忆当前状态标签；过期优先于停用。 */
export function memoryStatus(entry: MemoryEntry, now = Date.now()): string {
	if (entry.expiresAt !== undefined && entry.expiresAt <= now) {
		return '已过期';
	}
	if (entry.enabled === false) {
		return '已停用';
	}
	return '';
}
