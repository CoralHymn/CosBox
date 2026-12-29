import { describe, expect, it } from 'vitest';
import { findMemoryConflicts, memoriesConflict } from './conflicts';
import type { MemoryEntry } from './types';

function entry(overrides: Partial<MemoryEntry>): MemoryEntry {
	return {
		id: 'm1',
		content: '绫音喜欢咖啡',
		category: '角色偏好',
		keywords: ['咖啡'],
		importance: 3,
		pinned: false,
		source: 'manual',
		createdAt: 1,
		updatedAt: 1,
		lastUsedAt: 0,
		useCount: 0,
		...overrides
	};
}

describe('memory conflicts', () => {
	it('同分类共享关键词的相反偏好会冲突', () => {
		const left = entry({});
		const right = entry({ id: 'm2', content: '绫音讨厌咖啡', updatedAt: 2 });
		expect(memoriesConflict(left, right)).toBe(true);
		expect(findMemoryConflicts(left, [left, right])).toEqual([right]);
	});

	it('明确冲突关系跨分类也生效', () => {
		const left = entry({ conflictsWith: ['m2'] });
		const right = entry({ id: 'm2', category: '约定承诺', content: '绫音戒了咖啡' });
		expect(memoriesConflict(left, right)).toBe(true);
	});

	it('不同关键词或非相反内容不误判', () => {
		const left = entry({});
		expect(
			memoriesConflict(left, entry({ id: 'm2', content: '绫音讨厌咖啡', keywords: ['茶'] }))
		).toBe(false);
		expect(memoriesConflict(left, entry({ id: 'm2', content: '绫音喜欢咖啡店工作' }))).toBe(false);
	});
});
