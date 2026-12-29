import { describe, expect, it } from 'vitest';
import { completedToolTurns } from './tool-history';
import type { ChatMessage } from './types';

const assistant = (id = 'call-1'): ChatMessage => ({
	role: 'assistant',
	content: '',
	toolCalls: [{ id, name: 'advance_time', arguments: { minutes: 10 } }],
	reasoning: '先推进时间',
	reasoningDetails: [{ type: 'reasoning', encrypted_content: 'opaque' }]
});
const result = (id = 'call-1'): ChatMessage => ({
	role: 'tool',
	content: '已推进 10 分钟',
	toolCallId: id,
	name: 'advance_time'
});

describe('completedToolTurns', () => {
	it('按原顺序保留完整调用、结果和思考元数据', () => {
		const messages = [assistant(), result()];
		expect(completedToolTurns(messages)).toEqual(messages);
	});

	it('缺失工具结果时不回放未完成调用', () => {
		expect(completedToolTurns([assistant()])).toEqual([]);
		expect(completedToolTurns([assistant(), { role: 'user', content: '继续' }])).toEqual([]);
	});

	it('id 或顺序不匹配时不注入残缺历史', () => {
		expect(completedToolTurns([assistant(), result('other')])).toEqual([]);
		const messages = [assistant('a'), result('b')];
		expect(completedToolTurns(messages)).toEqual([]);
	});

	it('多调用必须同序全部完成，孤立 tool 消息被忽略', () => {
		const multi: ChatMessage = {
			...assistant(),
			toolCalls: [
				{ id: 'a', name: 'advance_time', arguments: { minutes: 10 } },
				{ id: 'b', name: 'goto_location', arguments: { name: '学校' } }
			]
		};
		expect(completedToolTurns([multi, result('a')])).toEqual([]);
		expect(
			completedToolTurns([
				multi,
				result('a'),
				{ role: 'tool', content: '已到校', toolCallId: 'b', name: 'goto_location' }
			])
		).toHaveLength(3);
		expect(completedToolTurns([result('orphan')])).toEqual([]);
	});

	it('旧会话缺少元数据仍可完整回放', () => {
		const messages: ChatMessage[] = [
			{ role: 'assistant', content: '', toolCalls: [{ id: 'a', name: 'x', arguments: {} }] },
			{ role: 'tool', content: 'ok', toolCallId: 'a' }
		];
		expect(completedToolTurns(messages)).toEqual(messages);
	});
});
