import type { ChatMessage } from './types';

/**
 * 只保留完整结束的工具回合：assistant 调用后必须紧跟同序、同 id 的全部结果。
 * 孤立调用、缺失结果、重复 id 或旧存档中的残缺元数据都不会注入后续请求。
 */
export function completedToolTurns(messages: readonly ChatMessage[]): ChatMessage[] {
	const completed: ChatMessage[] = [];
	for (let index = 0; index < messages.length; index += 1) {
		const assistant = messages[index]!;
		if (
			assistant.role !== 'assistant' ||
			!assistant.toolCalls ||
			assistant.toolCalls.length === 0
		) {
			continue;
		}
		const calls = assistant.toolCalls;
		const ids = calls.map((call) => call.id);
		const validCalls =
			ids.every((id) => id !== '') &&
			calls.every((call) => call.name !== '') &&
			new Set(ids).size === ids.length;
		if (!validCalls) {
			continue;
		}
		const results: ChatMessage[] = [];
		let cursor = index + 1;
		while (cursor < messages.length && messages[cursor]!.role === 'tool') {
			results.push(messages[cursor]!);
			cursor += 1;
		}
		const complete =
			results.length === calls.length &&
			results.every((result, resultIndex) => {
				const call = calls[resultIndex]!;
				return (
					result.toolCallId === call.id &&
					(result.name === undefined || result.name === call.name) &&
					typeof result.content === 'string'
				);
			});
		if (!complete) {
			continue;
		}
		completed.push(assistant, ...results);
		index = cursor - 1;
	}
	return completed;
}
