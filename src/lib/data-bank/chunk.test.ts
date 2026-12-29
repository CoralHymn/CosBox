import { describe, expect, it } from 'vitest';
import { chunkText } from './chunk';

describe('chunkText', () => {
	it('空文本返回空数组', () => {
		expect(chunkText('')).toEqual([]);
		expect(chunkText(' \n\t ')).toEqual([]);
	});

	it('确定性保留顺序并优先段落边界', () => {
		const text = '第一段。\n\n第二段。\n\n第三段。';
		expect(chunkText(text, { maxChars: 8, overlap: 2 })).toEqual([
			'第一段。',
			'第二段。',
			'第三段。'
		]);
		expect(chunkText(text, { maxChars: 8, overlap: 2 })).toEqual(
			chunkText(text, { maxChars: 8, overlap: 2 })
		);
	});

	it('没有边界时按字符切分并保留重叠', () => {
		const chunks = chunkText('abcdefghij', { maxChars: 6, overlap: 2 });
		expect(chunks).toEqual(['abcdef', 'efghij']);
	});

	it('单段超长文本最终覆盖全部非空内容', () => {
		const text = '甲'.repeat(2500);
		const chunks = chunkText(text);
		expect(chunks.length).toBeGreaterThan(1);
		expect(chunks.every((chunk) => chunk.length <= 1000)).toBe(true);
		expect(chunks[0]).toBe(text.slice(0, 1000));
		expect(chunks.at(-1)?.endsWith(text.slice(-100))).toBe(true);
	});
});
