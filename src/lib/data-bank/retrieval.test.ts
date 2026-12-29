import { describe, expect, it } from 'vitest';
import {
	cosineSimilarity,
	estimateTokens,
	formatDataBankContext,
	selectDataBankHits
} from './retrieval';
import type { DataBankVectorHit } from './types';

function hit(sourceName: string, score: number, chunkIndex = 0): DataBankVectorHit {
	return {
		documentId: sourceName,
		sourceName,
		chunkIndex,
		score,
		excerpt: 'aaaa',
		tokens: 1,
		vector: [1, 0]
	};
}

describe('data bank retrieval', () => {
	it('余弦相似度按降序排列并处理零向量', () => {
		expect(cosineSimilarity([1, 0], [1, 0])).toBe(1);
		expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
		expect(cosineSimilarity([1, 0], [-1, 0])).toBe(-1);
		expect(cosineSimilarity([0, 0], [1, 0])).toBe(0);
		expect(() => cosineSimilarity([1], [1, 2])).toThrow('维度不一致');
	});

	it('token 估算保守且至少为 1', () => {
		expect(estimateTokens('')).toBe(1);
		expect(estimateTokens('abcd')).toBe(1);
		expect(estimateTokens('abcde')).toBe(2);
		expect(estimateTokens('中'.repeat(9))).toBe(3);
	});

	it('按阈值、top-k 和完整条目预算筛选', () => {
		const hits = [hit('低', 0.2), hit('高', 0.9), hit('中', 0.6)];
		const options = { topK: 2, threshold: 0.5, tokenBudget: 100 };
		expect(selectDataBankHits(hits, options).map((item) => item.sourceName)).toEqual(['高', '中']);
		expect(selectDataBankHits(hits, { ...options, topK: 1 })).toHaveLength(1);
		expect(selectDataBankHits(hits, { ...options, threshold: 0.95 })).toEqual([]);
		expect(selectDataBankHits(hits, { ...options, tokenBudget: 0 })).toEqual([]);
		expect(selectDataBankHits(hits, { ...options, tokenBudget: 6 })).toHaveLength(1);
	});

	it('上下文包含来源、序号和分数', () => {
		const selected = selectDataBankHits([hit('笔记', 0.876)], {
			topK: 1,
			threshold: 0,
			tokenBudget: 100
		});
		expect(formatDataBankContext(selected)).toBe('[笔记 1 · 分数 0.876]\naaaa');
		expect(formatDataBankContext([])).toBe('');
	});
});
