import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenAiCompatibleClient } from './openai-client';
import type { LlmConfig } from './types';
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

function response(chunks: string[]): Response {
	const encoder = new TextEncoder();
	let index = 0;
	return {
		ok: true,
		status: 200,
		body: {
			getReader: () => ({
				releaseLock: () => {},
				read: async () =>
					index < chunks.length
						? { done: false, value: encoder.encode(chunks[index++]!) }
						: { done: true, value: undefined }
			})
		}
	} as unknown as Response;
}

describe('OpenAI 兼容 reasoning 元数据解析', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('非流式保存 reasoning_details 与工具 thoughtSignature', async () => {
		const details = [{ type: 'reasoning', encrypted_content: 'cipher' }];
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue({
				ok: true,
				json: async () => ({
					choices: [
						{
							message: {
								content: null,
								reasoning_details: details,
								tool_calls: [
									{
										id: 'c1',
										function: { name: 'advance_time', arguments: '{"minutes":10}' },
										extra_content: { google: { thought_signature: 'sig' } }
									}
								]
							}
						}
					]
				})
			})
		);
		const result = await new OpenAiCompatibleClient().chatWithTools([], [], config);
		expect(result.reasoningDetails).toEqual(details);
		expect(result.toolCalls[0]!.providerMetadata).toEqual({
			extra_content: { google: { thought_signature: 'sig' } }
		});
	});

	it('流式累积 reasoning_details 与工具签名', async () => {
		vi.stubGlobal(
			'fetch',
			vi
				.fn()
				.mockResolvedValue(
					response([
						'data: {"choices":[{"delta":{"reasoning_details":[{"type":"reasoning","encrypted_content":"cipher"}]}}]}\n\n',
						'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"advance_time","arguments":"{\\"minutes\\":"},"extra_content":{"google":{"thought_signature":"sig"}}}]}}]}\n\n',
						'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"10}"}}]},"finish_reason":"tool_calls"}]}\n\n',
						'data: [DONE]\n\n'
					])
				)
		);
		const result = await new OpenAiCompatibleClient().chatWithTools([], [], {
			...config,
			stream: true
		});
		expect(result.reasoningDetails).toEqual([{ type: 'reasoning', encrypted_content: 'cipher' }]);
		expect(result.toolCalls).toEqual([
			{
				id: 'c1',
				name: 'advance_time',
				arguments: { minutes: 10 },
				providerMetadata: { extra_content: { google: { thought_signature: 'sig' } } }
			}
		]);
	});
});
