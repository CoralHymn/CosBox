import { describe, expect, it } from 'vitest';
import { createInitialState } from '../core/state';
import type { ChatMessageView } from '../core/types';
import { buildContext } from './pipeline';
import type { ChatMessage } from '../llm/types';

const toolTurns: ChatMessage[] = [
	{
		role: 'assistant',
		content: '',
		reasoning: '先推进时间',
		reasoningDetails: [{ type: 'thinking', thinking: '先推进时间', signature: 'sig' }],
		toolCalls: [{ id: 'call-1', name: 'advance_time', arguments: { minutes: 10 } }]
	},
	{ role: 'tool', content: '已推进 10 分钟', toolCallId: 'call-1', name: 'advance_time' }
];

function build(assistant: ChatMessageView) {
	return buildContext({
		state: createInitialState(),
		conversation: [
			{ id: 'u1', role: 'user', content: '继续', timestamp: 1 },
			assistant,
			{ id: 'u2', role: 'user', content: '后来呢', timestamp: 3 }
		],
		worldInfo: []
	});
}

describe('协议历史重放', () => {
	it('结构化工具回合优先于展示段，保留 id、参数、结果与签名', () => {
		const bundle = build({
			id: 'a1',
			role: 'assistant',
			content: '后来到了学校',
			protocolContent: '后来到了学校',
			timestamp: 2,
			reasoningDetails: [{ type: 'thinking', thinking: '最终思考', signature: 'final-sig' }],
			toolTurns,
			segments: [
				{ kind: 'thinking', content: '先推进时间' },
				{ kind: 'tool', toolName: 'advance_time', content: '已推进 10 分钟' },
				{ kind: 'text', content: '后来到了学校' }
			]
		});
		expect(bundle.messages.slice(1, 4)).toEqual([
			...toolTurns,
			{
				role: 'assistant',
				content: '后来到了学校',
				reasoning: '先推进时间',
				reasoningDetails: [{ type: 'thinking', thinking: '最终思考', signature: 'final-sig' }]
			}
		]);
	});

	it('旧会话无协议元数据时仍回退系统工具反馈', () => {
		const bundle = build({
			id: 'old',
			role: 'assistant',
			content: '好的',
			timestamp: 2,
			segments: [{ kind: 'tool', toolName: 'advance_time', content: '已推进' }]
		});
		expect(bundle.messages[1]).toEqual({
			role: 'system',
			content: '【工具调用】advance_time：已推进'
		});
	});

	it('未完成工具调用不会作为已完成结果注入', () => {
		const bundle = build({
			id: 'partial',
			role: 'assistant',
			content: '好的',
			timestamp: 2,
			toolTurns: [toolTurns[0]!],
			segments: [{ kind: 'tool', toolName: 'advance_time', content: '执行中' }]
		});
		expect(bundle.messages.some((message) => message.role === 'tool')).toBe(false);
	});
});
