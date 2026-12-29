import { AnthropicMessagesClient } from './anthropic-client';
import { GeminiNativeClient } from './gemini-client';
import { OpenAiCompatibleClient } from './openai-client';
import { OpenAiResponsesClient } from './responses-client';
import type { LlmClient, LlmConfig } from './types';

/** 按服务配置创建协议客户端；未知旧协议值安全回退 Chat Completions。 */
export function createLlmClient(config: Pick<LlmConfig, 'protocol'>): LlmClient {
	switch (config.protocol) {
		case 'anthropic-messages':
			return new AnthropicMessagesClient();
		case 'openai-responses':
			return new OpenAiResponsesClient();
		case 'gemini-native':
			return new GeminiNativeClient();
		case 'openai-chat':
		case undefined:
			return new OpenAiCompatibleClient();
		default:
			return new OpenAiCompatibleClient();
	}
}
