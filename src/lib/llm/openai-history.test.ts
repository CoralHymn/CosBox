import { describe, expect, it } from 'vitest';
import { buildRequestBody } from './openai-client';
import type { ChatMessage, LlmConfig } from './types';
import { DEFAULT_WEB_SEARCH_CONFIG } from '../search/types';

const config: LlmConfig = {
	provider: 'openai-compatible',
	providerId: 'custom',
	baseUrl: 'https://example.test/v1',
	apiKey: '',
	model: 'model',
	temperature: 0.7,
	maxTokens: 1024,
	webSearch: { ...DEFAULT_WEB_SEARCH_CONFIG }
};
const history: ChatMessage[] = [
	{
		role: 'assistant',
		content: '',
		reasoning: '先思考',
		reasoningDetails: [{ type: 'reasoning', encrypted_content: 'cipher', id: 'rs_1' }],
		toolCalls: [
			{
				id: 'call-1',
				name: 'advance_time',
				arguments: { minutes: 10 },
				providerMetadata: { extra_content: { google: { thought_signature: 'sig' } } }
			}
		]
	},
	{ role: 'tool', content: '已推进', toolCallId: 'call-1', name: 'advance_time' }
];

function request(messages: ChatMessage[], patch: Partial<LlmConfig> = {}) {
	return buildRequestBody(messages, [], { ...config, ...patch }) as {
		messages: Record<string, unknown>[];
	};
}

describe('OpenAI 兼容历史回放', () => {
	it('普通 OpenAI 默认不回传无签名 reasoning', () => {
		const body = request([{ role: 'assistant', content: '回答', reasoning: '内部思考' }]);
		expect(body.messages[0]).not.toHaveProperty('reasoning');
		expect(body.messages[0]).not.toHaveProperty('reasoning_content');
	});

	it('普通 OpenAI 不回传无签名的结构化思考', () => {
		const body = request([
			{
				role: 'assistant',
				content: '回答',
				reasoningDetails: [{ type: 'reasoning', text: '内部思考', summary: [] }]
			}
		]);
		expect(body.messages[0]).not.toHaveProperty('reasoning_details');
	});

	it('DeepSeek 使用 reasoning_content', () => {
		const body = request(history, { providerId: 'deepseek', model: 'deepseek-chat' });
		expect(body.messages[0]!.reasoning_content).toBe('先思考');
		expect(body.messages[0]).not.toHaveProperty('reasoning');
	});

	it('Ollama 使用 reasoning', () => {
		const body = request(history, { providerId: 'ollama', model: 'qwen3' });
		expect(body.messages[0]!.reasoning).toBe('先思考');
		expect(body.messages[0]).not.toHaveProperty('reasoning_content');
	});

	it('结构化 reasoning_details 与工具签名原样回放', () => {
		const body = request(history);
		expect(body.messages[0]!.reasoning_details).toEqual(history[0]!.reasoningDetails);
		expect(body.messages[0]!.tool_calls).toEqual([
			expect.objectContaining({
				id: 'call-1',
				extra_content: { google: { thought_signature: 'sig' } }
			})
		]);
		expect(body.messages[1]).toMatchObject({
			role: 'tool',
			tool_call_id: 'call-1',
			name: 'advance_time',
			content: '已推进'
		});
	});

	it('旧工具消息缺少 id/name 时不注入空字段', () => {
		const body = request([{ role: 'tool', content: '旧结果' }]);
		expect(body.messages[0]).toEqual({ role: 'tool', content: '旧结果' });
	});
});
