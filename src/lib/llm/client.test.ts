import { describe, expect, it } from 'vitest';
import { createLlmClient } from './client';
import { AnthropicMessagesClient } from './anthropic-client';
import { GeminiNativeClient } from './gemini-client';
import { OpenAiCompatibleClient } from './openai-client';
import { OpenAiResponsesClient } from './responses-client';
import type { LlmClient, LlmProtocol } from './types';

describe('createLlmClient', () => {
	it.each<[LlmProtocol | undefined, abstract new (...args: never[]) => LlmClient]>([
		['openai-chat', OpenAiCompatibleClient],
		[undefined, OpenAiCompatibleClient],
		['anthropic-messages', AnthropicMessagesClient],
		['openai-responses', OpenAiResponsesClient],
		['gemini-native', GeminiNativeClient]
	])('%s 选择对应原生协议客户端', (protocol, expected) => {
		expect(createLlmClient({ protocol })).toBeInstanceOf(expected);
	});

	it('未知旧协议安全回退 OpenAI Chat Completions', () => {
		expect(createLlmClient({ protocol: 'future-protocol' as LlmProtocol })).toBeInstanceOf(
			OpenAiCompatibleClient
		);
	});
});
