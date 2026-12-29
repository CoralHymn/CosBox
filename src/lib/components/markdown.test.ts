import { describe, expect, test } from 'vitest';
import { parseInlineMarkdown, parseMarkdown } from './markdown';

describe('parseMarkdown', () => {
	test('parses paragraphs, headings, lists, quotes and rules', () => {
		expect(
			parseMarkdown('# 标题\n\n第一段\n继续\n\n- 甲\n- 乙\n\n1. 一\n2. 二\n\n> 引用\n\n---')
		).toEqual([
			{ kind: 'heading', level: 1, text: '标题' },
			{ kind: 'paragraph', text: '第一段\n继续' },
			{ kind: 'list', ordered: false, items: ['甲', '乙'] },
			{ kind: 'list', ordered: true, items: ['一', '二'] },
			{ kind: 'quote', text: '引用' },
			{ kind: 'rule' }
		]);
	});

	test('keeps an unclosed code fence while streaming', () => {
		expect(parseMarkdown('```ts\nconst answer = 42;')).toEqual([
			{ kind: 'code', language: 'ts', code: 'const answer = 42;' }
		]);
	});

	test('closes fenced code and preserves blank lines', () => {
		expect(parseMarkdown('```json\n{\n  "ok": true\n}\n```')).toEqual([
			{ kind: 'code', language: 'json', code: '{\n  "ok": true\n}' }
		]);
	});

	test('treats HTML as text instead of producing raw markup', () => {
		expect(parseMarkdown('<img src=x onerror=alert(1)>')).toEqual([
			{ kind: 'paragraph', text: '<img src=x onerror=alert(1)>' }
		]);
	});
});

describe('parseInlineMarkdown', () => {
	test('parses strong, emphasis, inline code and safe links', () => {
		expect(parseInlineMarkdown('**粗体** *斜体* `code` [链接](https://example.com)')).toEqual([
			{ kind: 'strong', children: [{ kind: 'text', text: '粗体' }] },
			{ kind: 'text', text: ' ' },
			{ kind: 'emphasis', children: [{ kind: 'text', text: '斜体' }] },
			{ kind: 'text', text: ' ' },
			{ kind: 'code', text: 'code' },
			{ kind: 'text', text: ' ' },
			{
				kind: 'link',
				href: 'https://example.com',
				children: [{ kind: 'text', text: '链接' }]
			}
		]);
	});

	test('rejects executable link schemes', () => {
		expect(parseInlineMarkdown('[危险](javascript:alert(1))')).toEqual([
			{ kind: 'text', text: '[危险](javascript:alert(1))' }
		]);
	});
});
