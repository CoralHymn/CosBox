import { describe, expect, it } from 'vitest';
import { formatBytes, parseReleaseNotes } from './release-notes';

describe('release notes', () => {
	it('按新增、改进、修复分组并清理 Markdown', () => {
		expect(
			parseReleaseNotes(
				'## New\n- **Data Bank** 与 [世界书](https://example.com)\n## Improvements\n- 更快\n## Fixes\n- 修复崩溃'
			)
		).toEqual([
			{ title: '新增', items: ['Data Bank 与 世界书'] },
			{ title: '改进', items: ['更快'] },
			{ title: '修复', items: ['修复崩溃'] }
		]);
	});

	it('合并续行并忽略 HTML 元数据', () => {
		expect(parseReleaseNotes('<!--oc-art:x-->\n普通说明\n续行\n\n- 项目')).toEqual([
			{ title: '更新内容', items: ['普通说明 续行', '项目'] }
		]);
	});

	it('格式化下载字节数', () => {
		expect(formatBytes(0)).toBe('0 B');
		expect(formatBytes(1024)).toBe('1.0 KB');
		expect(formatBytes(10 * 1024 * 1024)).toBe('10 MB');
	});
});
