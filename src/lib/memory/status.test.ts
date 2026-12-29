import { describe, expect, it } from 'vitest';
import { describeMemoryDeletionImpact, memoryStatus } from './status';
import type { MemoryEntry } from './types';

const entry: MemoryEntry = {
	id: 'm1',
	content: '绫音喜欢咖啡',
	category: '角色偏好',
	keywords: ['咖啡'],
	importance: 3,
	pinned: false,
	source: 'extract',
	createdAt: 1,
	updatedAt: 1,
	lastUsedAt: 0,
	useCount: 2,
	sourceMessageIds: ['u1', 'a1'],
	extractionId: 'batch-1'
};

describe('memory status', () => {
	it('删除预览包含内容、来源、使用次数与不可恢复提示', () => {
		const text = describeMemoryDeletionImpact(entry, [entry]);
		expect(text).toContain('绫音喜欢咖啡');
		expect(text).toContain('u1、a1');
		expect(text).toContain('batch-1');
		expect(text).toContain('已被召回 2 次');
		expect(text).toContain('无法恢复');
	});

	it('到期与停用状态可诊断', () => {
		expect(memoryStatus({ ...entry, expiresAt: 10 }, 10)).toBe('已过期');
		expect(memoryStatus({ ...entry, enabled: false }, 11)).toBe('已停用');
		expect(memoryStatus(entry, 11)).toBe('');
	});
});
