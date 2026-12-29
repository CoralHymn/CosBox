import { describe, expect, it } from 'vitest';
import type { WorldInfoEntry } from '../core/types';
import {
	DEFAULT_WORLD_INFO_OPTIONS,
	evaluateWorldInfo,
	findWorldInfoHits,
	normalizeTrigger,
	resolveWorldInfoOptions
} from './world-info';

function entry(id: string, keys: string[], priority = 50, enabled = true): WorldInfoEntry {
	return { id, keys, content: `${id}-内容`, enabled, priority };
}

describe('normalizeTrigger', () => {
	it('去空白并转小写', () => {
		expect(normalizeTrigger('  Hello World ')).toBe('hello world');
	});
});

describe('findWorldInfoHits', () => {
	it('命中并返回内容', () => {
		const hits = findWorldInfoHits(['今天要去图书馆'], [entry('e1', ['图书馆'])]);
		expect(hits).toHaveLength(1);
		expect(hits[0]).toMatchObject({ entryId: 'e1', matchedKey: '图书馆', content: 'e1-内容' });
	});

	it('大小写不敏感', () => {
		expect(findWorldInfoHits(['Go to the LIBRARY'], [entry('e1', ['library'])])).toHaveLength(1);
	});

	it('多关键词只记首个命中', () => {
		const hits = findWorldInfoHits(['图书馆开门了'], [entry('e1', ['图书馆', '书库'])]);
		expect(hits[0]!.matchedKey).toBe('图书馆');
	});

	it('禁用条目与空关键词被跳过', () => {
		expect(
			findWorldInfoHits(['图书馆  '], [entry('off', ['图书馆'], 10, false), entry('empty', ['  '])])
		).toEqual([]);
	});

	it('keys 为空数组时跳过', () => {
		expect(findWorldInfoHits(['x'], [entry('e', [])])).toEqual([]);
	});

	it('按 priority 降序，同优先级保持输入顺序', () => {
		const hits = findWorldInfoHits(
			['猫在图书馆'],
			[entry('low', ['猫'], 10), entry('high', ['图书馆'], 100), entry('mid', ['猫'], 10)]
		);
		expect(hits.map((h) => h.entryId)).toEqual(['high', 'low', 'mid']);
	});

	it('无命中返回空数组', () => {
		expect(findWorldInfoHits(['你好'], [entry('e', ['猫'])])).toEqual([]);
	});

	it('同一文本中的同一条目不重复计数', () => {
		expect(findWorldInfoHits(['猫猫猫猫'], [entry('e', ['猫'])])).toHaveLength(1);
	});

	it('跨多条文本合并搜索', () => {
		expect(findWorldInfoHits(['第一条', '去图书馆'], [entry('e', ['图书馆'])])).toHaveLength(1);
	});
});

describe('常用 V3 语义', () => {
	it('常见 character_book fixture 的常驻、次级关键词、禁用与顺序激活集合正确', () => {
		const fixture: WorldInfoEntry[] = [
			{
				id: 'constant',
				keys: [],
				content: '常驻',
				constant: true,
				secondaryKeys: ['不存在'],
				selective: true,
				enabled: true,
				priority: 1,
				insertionOrder: 30
			},
			{
				id: 'selective-hit',
				keys: ['图书馆'],
				secondaryKeys: ['安静', '开放'],
				selective: true,
				enabled: true,
				priority: 1,
				content: '次级命中',
				insertionOrder: 20
			},
			{
				id: 'selective-miss',
				keys: ['图书馆'],
				secondaryKeys: ['禁入'],
				selective: true,
				enabled: true,
				priority: 99,
				content: '次级未命中'
			},
			{ id: 'disabled', keys: ['图书馆'], enabled: false, priority: 100, content: '停用' },
			{
				id: 'secondary-ignored',
				keys: ['图书馆'],
				secondaryKeys: ['不存在'],
				selective: false,
				enabled: true,
				priority: 5,
				content: '忽略次级'
			}
		];
		const result = evaluateWorldInfo(['图书馆很安静，今天开放'], fixture);
		expect(result.hits.map((hit) => hit.entryId)).toEqual([
			'selective-hit',
			'constant',
			'secondary-ignored'
		]);
		expect(result.skipped).toEqual(
			expect.arrayContaining([
				{ entryId: 'selective-miss', reason: 'missing_secondary' },
				{ entryId: 'disabled', reason: 'disabled' }
			])
		);
		expect(result.hits.find((hit) => hit.entryId === 'constant')).toMatchObject({
			position: 'system',
			insertionOrder: 30,
			reason: '常驻条目',
			matchedKeys: []
		});
	});

	it('V3 注入位置和顺序字段优先于兼容别名', () => {
		const result = evaluateWorldInfo(
			['触发'],
			[
				{ ...entry('late', ['触发'], 100), insertionPosition: 'after', insertionOrder: 1 },
				{
					...entry('before', ['触发'], 1),
					insertionPosition: 0,
					insertionDepth: 2,
					insertionOrder: 10
				},
				{ ...entry('system', ['触发'], 1), insertionPosition: 'system', insertionOrder: 5 }
			]
		);
		expect(result.hits.map((hit) => [hit.entryId, hit.position])).toEqual([
			['late', 'after_history'],
			['system', 'system'],
			['before', 'before_history']
		]);
		expect(result.hits[0]).toMatchObject({ insertionPosition: 'after', insertionOrder: 1 });
		expect(result.hits[1]).toMatchObject({ insertionPosition: 'system', insertionOrder: 5 });
		expect(result.hits[2]).toMatchObject({
			insertionPosition: 0,
			insertionDepth: 2,
			insertionOrder: 10
		});
	});

	it('递归内容触发后续条目且深度受控', () => {
		const entries = [{ ...entry('a', ['起点']), content: '指向终点' }, entry('b', ['终点'])];
		expect(
			evaluateWorldInfo(['起点'], entries, { scanDepth: 1 }).hits.map((h) => h.entryId)
		).toEqual(['a', 'b']);
		expect(
			evaluateWorldInfo(['起点'], entries, { scanDepth: 0 }).hits.map((h) => h.entryId)
		).toEqual(['a']);
		expect(
			evaluateWorldInfo(['起点'], entries, { scanDepth: 3, recursive: false }).hits.map(
				(h) => h.entryId
			)
		).toEqual(['a']);
	});

	it('recursive 与 excludeRecursion 阻止内容继续触发', () => {
		const origin = { ...entry('origin', ['起点']), content: '隐藏词' };
		const target = entry('target', ['隐藏词']);
		for (const patch of [{ recursive: false }, { excludeRecursion: true }]) {
			expect(
				evaluateWorldInfo(['起点'], [{ ...origin, ...patch }, target], { scanDepth: 2 }).hits.map(
					(h) => h.entryId
				)
			).toEqual(['origin']);
		}
	});

	it('NOT 关键词排除整条条目', () => {
		const items = [entry('e', ['图书馆', '!禁地'])];
		expect(evaluateWorldInfo(['图书馆开放'], items).hits).toHaveLength(1);
		expect(evaluateWorldInfo(['图书馆是禁地'], items).hits).toEqual([]);
	});

	it('英文默认子串匹配，可切换全词与大小写', () => {
		const items = [entry('e', ['cat'])];
		expect(evaluateWorldInfo(['education'], items).hits).toHaveLength(1);
		expect(
			evaluateWorldInfo(['education'], [{ ...items[0]!, matchWholeWords: true }]).hits
		).toEqual([]);
		expect(
			evaluateWorldInfo(['a cat.'], [{ ...items[0]!, matchWholeWords: true }]).hits
		).toHaveLength(1);
		expect(evaluateWorldInfo(['CAT'], [{ ...items[0]!, caseSensitive: true }]).hits).toEqual([]);
		expect(
			evaluateWorldInfo(
				['图书馆的 CAT'],
				[{ ...entry('cn', ['图书馆', 'CAT']), caseSensitive: true }]
			).hits
		).toHaveLength(1);
	});

	it('中文全词选项不会把连续中文误判为英文边界', () => {
		const items = [{ ...entry('e', ['图书']), matchWholeWords: true }];
		expect(evaluateWorldInfo(['图书馆'], items).hits).toHaveLength(1);
		expect(evaluateWorldInfo(['图书'], items).hits).toHaveLength(1);
	});

	it('概率触发在相同输入下结果确定', () => {
		const items = [{ ...entry('e', ['x']), useProbability: true, probability: 0.5 }];
		const first = evaluateWorldInfo(['x'], items);
		expect(evaluateWorldInfo(['x'], items)).toEqual(first);
		expect(evaluateWorldInfo(['x'], [{ ...items[0]!, probability: 0 }]).skipped).toContainEqual({
			entryId: 'e',
			reason: 'probability'
		});
	});
});

describe('预算与调试', () => {
	it('预算截断确定且激活集合不因预算改变', () => {
		const items = [
			{ ...entry('high', ['x'], 100), content: '12345678' },
			{ ...entry('low', ['x'], 1), content: 'abcdefgh' }
		];
		const full = evaluateWorldInfo(['x'], items);
		const limited = evaluateWorldInfo(['x'], items, { tokenBudget: 3 });
		expect(full.hits.map((h) => h.entryId)).toEqual(['high', 'low']);
		expect(limited.hits.map((h) => h.entryId)).toEqual(['high', 'low']);
		expect(limited.hits[0]).toMatchObject({
			injectedContent: '12345678',
			truncated: false,
			estimatedTokens: 2
		});
		expect(limited.hits[1]).toMatchObject({
			injectedContent: 'abcd',
			truncated: true,
			estimatedTokens: 2
		});
		expect(limited.estimatedTokens).toBe(3);
		expect(limited.injected.map((h) => h.entryId)).toEqual(['high', 'low']);
		expect(evaluateWorldInfo(['x'], items, { tokenBudget: 0 }).injected).toEqual([]);
	});

	it('截断按 Unicode 码点进行，不产生孤立代理项', () => {
		const result = evaluateWorldInfo(['x'], [{ ...entry('e', ['x']), content: '😀😀😀' }], {
			tokenBudget: 1
		});
		expect(result.hits[0]!.injectedContent).toBe('😀😀😀');
		expect(result.hits[0]!.injectedContent).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
	});

	it('调试包含命中原因与跳过原因', () => {
		const result = evaluateWorldInfo(
			['猫'],
			[entry('hit', ['猫']), entry('miss', ['狗']), entry('off', ['猫'], 50, false)]
		);
		expect(result.hits[0]).toMatchObject({
			reason: '关键词命中',
			matchedKeys: ['猫'],
			sourceTexts: ['猫'],
			truncated: false
		});
		expect(result.skipped).toEqual(
			expect.arrayContaining([
				{ entryId: 'miss', reason: 'no_primary' },
				{ entryId: 'off', reason: 'disabled' }
			])
		);
	});

	it('选项默认兼容旧数据并拒绝非法数字', () => {
		expect(DEFAULT_WORLD_INFO_OPTIONS).toEqual({
			scanDepth: 0,
			tokenBudget: 2048,
			recursive: true
		});
		expect(resolveWorldInfoOptions({ scanDepth: -1, tokenBudget: Number.NaN })).toEqual(
			DEFAULT_WORLD_INFO_OPTIONS
		);
	});
});
