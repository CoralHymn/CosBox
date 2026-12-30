import { describe, expect, it } from 'vitest';
import { searchSettings } from './search';

describe('settings search', () => {
	it('matches setting titles, descriptions, keywords and page names', () => {
		expect(searchSettings('角色名').map((item) => item.id)).toContain('profile.name');
		expect(searchSettings('API Key').map((item) => item.id)).toContain('model.services');
		expect(searchSettings('Exa').map((item) => item.id)).toContain('web-search.provider');
		expect(searchSettings('工作区').map((item) => item.id)).toEqual(
			expect.arrayContaining(['data.import', 'data.sync'])
		);
		expect(searchSettings('统计').map((item) => item.id)).toContain('statistics.usage');
	});

	it('requires every query token to match', () => {
		expect(searchSettings('角色 名字').map((item) => item.id)).toContain('profile.name');
		expect(searchSettings('角色 不存在')).toEqual([]);
	});

	it('returns no results for an empty query', () => {
		expect(searchSettings('   ')).toEqual([]);
	});
});
