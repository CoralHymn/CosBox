import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../core/state';
import { DEFAULT_WEB_SEARCH_CONFIG } from '../search/types';
import { ChatService } from './chat-service';
import { createLlmClient } from './client';
import type { LlmConfig, LlmProtocol } from './types';

const baseConfig: LlmConfig = {
	provider: 'openai-compatible',
	providerId: 'custom',
	baseUrl: 'https://native.test/v1',
	apiKey: 'test-key',
	model: 'model',
	temperature: 0.7,
	maxTokens: 2048,
	stream: false,
	webSearch: { ...DEFAULT_WEB_SEARCH_CONFIG }
};

const tool = {
	name: 'advance_time',
	description: '推进时间',
	parameters: {
		type: 'object' as const,
		properties: { minutes: { type: 'number' as const, description: '分钟' } },
		required: ['minutes']
	},
	execute: async () => '已推进 10 分钟'
};

function jsonResponse(body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status: 200,
		headers: { 'Content-Type': 'application/json' }
	});
}

const fixtures: Record<
	Exclude<LlmProtocol, 'openai-chat'>,
	{ first: unknown; second: unknown; endpoint: string; signature: string; toolResult: string }
> = {
	'anthropic-messages': {
		endpoint: 'https://native.test/v1/messages',
		first: {
			content: [
				{ type: 'thinking', thinking: '先推进时间', signature: 'anthropic-sig' },
				{ type: 'tool_use', id: 'toolu-1', name: 'advance_time', input: { minutes: 10 } }
			],
			usage: { input_tokens: 5, output_tokens: 3 }
		},
		second: {
			content: [{ type: 'text', text: '已经到学校了' }],
			usage: { input_tokens: 8, output_tokens: 2 }
		},
		signature: 'anthropic-sig',
		toolResult: '已推进 10 分钟'
	},
	'openai-responses': {
		endpoint: 'https://native.test/v1/responses',
		first: {
			output: [
				{ type: 'reasoning', id: 'rs-1', summary: [], encrypted_content: 'responses-cipher' },
				{
					type: 'function_call',
					call_id: 'call-1',
					name: 'advance_time',
					arguments: '{"minutes":10}'
				}
			],
			usage: { input_tokens: 5, output_tokens: 3 }
		},
		second: {
			output: [{ type: 'message', content: [{ type: 'output_text', text: '已经到学校了' }] }],
			usage: { input_tokens: 8, output_tokens: 2 }
		},
		signature: 'responses-cipher',
		toolResult: '已推进 10 分钟'
	},
	'gemini-native': {
		endpoint: 'https://native.test/v1/models/model:generateContent',
		first: {
			candidates: [
				{
					content: {
						role: 'model',
						parts: [
							{ thought: true, text: '先推进时间', thoughtSignature: 'gemini-sig' },
							{
								functionCall: { id: 'call-1', name: 'advance_time', args: { minutes: 10 } },
								thoughtSignature: 'tool-sig'
							}
						]
					}
				}
			],
			usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 3 }
		},
		second: {
			candidates: [{ content: { role: 'model', parts: [{ text: '已经到学校了' }] } }],
			usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 2 }
		},
		signature: 'gemini-sig',
		toolResult: '已推进 10 分钟'
	}
};

describe('原生协议工具循环集成', () => {
	afterEach(() => vi.unstubAllGlobals());

	for (const protocol of Object.keys(fixtures) as Array<keyof typeof fixtures>) {
		it(`${protocol} 在下一请求回放签名与工具结果`, async () => {
			const fixture = fixtures[protocol];
			const fetchMock = vi
				.fn()
				.mockResolvedValueOnce(jsonResponse(fixture.first))
				.mockResolvedValueOnce(jsonResponse(fixture.second));
			vi.stubGlobal('fetch', fetchMock);
			const config = { ...baseConfig, protocol };
			const result = await new ChatService(createLlmClient(config)).generateReply(
				{
					state: createInitialState(),
					conversation: [{ id: 'u1', role: 'user', content: '去学校', timestamp: 1 }],
					worldInfo: []
				},
				config,
				{
					tools: [tool],
					toolContext: {
						getState: () => createInitialState(),
						update: async () => {},
						advanceTime: async () => {}
					}
				}
			);
			expect(result.reply).toBe('已经到学校了');
			expect(result.toolTurns).toHaveLength(2);
			expect(fetchMock).toHaveBeenCalledTimes(2);
			expect(decodeURIComponent(String(fetchMock.mock.calls[0]![0]))).toContain(fixture.endpoint);
			const replayBody = JSON.parse(fetchMock.mock.calls[1]![1]!.body as string);
			expect(JSON.stringify(replayBody)).toContain(fixture.signature);
			expect(JSON.stringify(replayBody)).toContain(fixture.toolResult);
		});
	}
});
