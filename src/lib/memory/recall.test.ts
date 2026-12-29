import { describe, expect, it } from 'vitest';
import { recallMemories, recallMemoriesDetailed } from './recall';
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

describe('recallMemoriesDetailed', () => {
	it('冲突只注入较新的一条并返回抑制诊断', () => {
		const older = entry({});
		const newer = entry({ id: 'm2', content: '绫音讨厌咖啡', updatedAt: 2 });
		const result = recallMemoriesDetailed([older, newer], ['来点咖啡'], 5, 10);
		expect(result.entries.map((item) => item.id)).toEqual(['m2']);
		expect(result.diagnostics.conflicts).toEqual([{ selectedId: 'm2', suppressedId: 'm1' }]);
		expect(recallMemories([older, newer], ['咖啡'], 5)).toHaveLength(1);
	});

	it('过期与停用条目不注入', () => {
		const expired = entry({ id: 'expired', expiresAt: 9 });
		const disabled = entry({ id: 'disabled', enabled: false });
		const active = entry({ id: 'active' });
		const result = recallMemoriesDetailed([expired, disabled, active], ['咖啡'], 5, 10);
		expect(result.entries.map((item) => item.id)).toEqual(['active']);
		expect(result.diagnostics.expiredIds).toEqual(['expired']);
	});

	it('长对话中早期关键事实仍可召回且不重复', () => {
		const conversation = Array.from({ length: 200 }, (_, index) =>
			index === 2 ? '我怕打雷' : `普通消息 ${index}`
		);
		const fact = entry({
			id: 'fear',
			content: '绫音怕打雷',
			category: '角色偏好',
			keywords: ['打雷']
		});
		const result = recallMemoriesDetailed([fact, { ...fact, id: 'duplicate' }], conversation, 5);
		expect(result.entries.map((item) => item.id)).toEqual(['fear']);
	});
});
