import { describe, expect, it, vi } from 'vitest';
import { LlmError } from '../core/errors';
import { addMinutes, applyStateDelta, createInitialState } from '../core/state';
import type { StatePatch } from '../core/types';
import { DEFAULT_WEB_SEARCH_CONFIG } from '../search/types';
import { ChatService } from './chat-service';
import type { GenerationSnapshot } from './generation-metrics';
import { STATE_TOOLS, type StateToolContext } from './state-tools';
import {
	DEFAULT_DECISION_MODEL_CONFIG,
	type ChatMessage,
	type LlmChatResult,
	type LlmClient,
	type LlmConfig,
	type LlmToolRequestOptions
} from './types';

function manualClock(initial = 0) {
	let current = initial;
	return {
		now: () => current,
		set(value: number) {
			current = value;
		}
	};
}

function makeConfig(overrides: Partial<LlmConfig> = {}): LlmConfig {
	return {
		provider: 'openai-compatible',
		providerId: 'custom',
		protocol: 'openai-chat',
		baseUrl: 'http://localhost:4000/v1',
		apiKey: '',
		model: 'test-model',
		temperature: 1,
		maxTokens: 100,
		stream: true,
		decisionModel: { ...DEFAULT_DECISION_MODEL_CONFIG },
		webSearch: { ...DEFAULT_WEB_SEARCH_CONFIG },
		...overrides
	};
}

function makeToolContext(): StateToolContext {
	let state = createInitialState();
	return {
		getState: () => state,
		update: async (patch: StatePatch) => {
			state = applyStateDelta(state, patch);
		},
		advanceTime: async (minutes) => {
			state = {
				...state,
				schedule: { ...state.schedule, time: addMinutes(state.schedule.time, minutes) }
			};
		}
	};
}

function input() {
	return {
		state: createInitialState(),
		conversation: [{ id: 'u1', role: 'user' as const, content: '你好', timestamp: 1 }],
		worldInfo: []
	};
}

describe('ChatService 生成指标', () => {
	it('工具回合聚合 token 不重复计数，阶段覆盖流式与工具', async () => {
		const clock = manualClock(0);
		const snapshots: GenerationSnapshot[] = [];
		const chatWithTools = vi
			.fn()
			.mockImplementationOnce(
				async (
					_messages: ChatMessage[],
					_tools: unknown,
					_config: LlmConfig,
					_signal?: AbortSignal,
					onDelta?: (delta: string) => void,
					options?: LlmToolRequestOptions
				): Promise<LlmChatResult> => {
					clock.set(100);
					// 同时走客户端事件与 onDelta 兜底：同块只应计一次。
					options?.onGenerationEvent?.({ type: 'first-token' });
					options?.onGenerationEvent?.({ type: 'chunk', text: '先' });
					onDelta?.('先');
					clock.set(300);
					return {
						content: null,
						toolCalls: [{ id: 'c1', name: 'goto_location', arguments: { name: '食堂' } }],
						usage: { promptTokens: 100, completionTokens: 10, cachedTokens: 0 }
					};
				}
			)
			.mockImplementationOnce(
				async (
					_messages: ChatMessage[],
					_tools: unknown,
					_config: LlmConfig,
					_signal?: AbortSignal,
					_onDelta?: (delta: string) => void,
					options?: LlmToolRequestOptions
				): Promise<LlmChatResult> => {
					clock.set(350);
					options?.onGenerationEvent?.({ type: 'chunk', text: '到了' });
					clock.set(500);
					return {
						content: '到了',
						toolCalls: [],
						usage: { promptTokens: 120, completionTokens: 20, cachedTokens: 0 },
						finishReason: 'stop'
					};
				}
			);
		const client: LlmClient = {
			chat: vi.fn(async () => ({ content: 'x', toolCalls: [] })),
			chatWithTools
		};
		const service = new ChatService(client);
		const result = await service.generateReply(input(), makeConfig(), {
			tools: [...STATE_TOOLS],
			toolContext: makeToolContext(),
			clock,
			onDelta: () => {},
			onGeneration: (snapshot) => snapshots.push(snapshot)
		});
		expect(result.reply).toBe('到了');

		expect(snapshots.some((snapshot) => snapshot.phase === 'preparing')).toBe(true);
		expect(snapshots.some((snapshot) => snapshot.phase === 'streaming')).toBe(true);
		expect(snapshots.some((snapshot) => snapshot.phase === 'tools')).toBe(true);
		expect(snapshots.at(-1)).toMatchObject({
			phase: 'completed',
			model: 'test-model',
			protocol: 'openai-chat',
			stream: true,
			startedAt: 0,
			completedAt: 500,
			durationMs: 500,
			ttftMs: 100,
			inputTokens: 220,
			outputTokens: 30,
			totalTokens: 250,
			cachedTokens: 0,
			outputTps: 60,
			requestCount: 2,
			toolCalls: 1,
			finishReason: 'stop',
			error: null,
			chunks: 2,
			usageEstimated: false
		});
	});

	it('未实现协议事件的客户端通过 onDelta 兜底统计流式首 token', async () => {
		const clock = manualClock(0);
		const snapshots: GenerationSnapshot[] = [];
		const client: LlmClient = {
			chat: vi.fn(
				async (
					_messages: ChatMessage[],
					_config: LlmConfig,
					_signal?: AbortSignal,
					onDelta?: (delta: string) => void,
					options?: { onThinkingDelta?: (delta: string) => void }
				): Promise<LlmChatResult> => {
					clock.set(50);
					options?.onThinkingDelta?.('想');
					clock.set(100);
					onDelta?.('你好');
					clock.set(500);
					return {
						content: '你好',
						toolCalls: [],
						usage: { promptTokens: 40, completionTokens: 8, cachedTokens: 1 },
						finishReason: 'stop'
					};
				}
			)
		};
		const service = new ChatService(client);
		await service.generateReply(input(), makeConfig(), {
			clock,
			onDelta: () => {},
			onGeneration: (snapshot) => snapshots.push(snapshot)
		});
		expect(snapshots.at(-1)).toMatchObject({
			phase: 'completed',
			ttftMs: 50,
			inputTokens: 40,
			outputTokens: 8,
			totalTokens: 48,
			cachedTokens: 1,
			outputTps: 16,
			chunks: 2,
			requestCount: 1,
			finishReason: 'stop',
			usageEstimated: false
		});
	});

	it('重试请求的用量各计一次，不重复累加', async () => {
		const clock = manualClock(0);
		const snapshots: GenerationSnapshot[] = [];
		const chat = vi
			.fn()
			.mockImplementationOnce(async (): Promise<LlmChatResult> => {
				clock.set(100);
				return {
					content: null,
					toolCalls: [],
					thinking: '只思考',
					usage: { promptTokens: 50, completionTokens: 5, cachedTokens: 0 }
				};
			})
			.mockImplementationOnce(async (): Promise<LlmChatResult> => {
				clock.set(300);
				return {
					content: '正文',
					toolCalls: [],
					usage: { promptTokens: 60, completionTokens: 6, cachedTokens: 0 },
					finishReason: 'stop'
				};
			});
		const service = new ChatService({ chat });
		const result = await service.generateReply(input(), makeConfig({ stream: false }), {
			clock,
			onGeneration: (snapshot) => snapshots.push(snapshot)
		});
		expect(result.reply).toBe('正文');
		expect(chat).toHaveBeenCalledTimes(2);
		expect(snapshots.at(-1)).toMatchObject({
			phase: 'completed',
			stream: false,
			inputTokens: 110,
			outputTokens: 11,
			totalTokens: 121,
			requestCount: 2,
			finishReason: 'stop',
			usageEstimated: false
		});
	});

	it('压缩阶段进入快照且摘要用量只计一次', async () => {
		const clock = manualClock(0);
		const snapshots: GenerationSnapshot[] = [];
		const summarize = vi.fn(async () => {
			clock.set(100);
			return {
				summary: '早期对话摘要',
				usage: { promptTokens: 70, completionTokens: 7, cachedTokens: 0 }
			};
		});
		const chat = vi.fn(async (): Promise<LlmChatResult> => {
			clock.set(400);
			return {
				content: '回复',
				toolCalls: [],
				usage: { promptTokens: 30, completionTokens: 3, cachedTokens: 0 },
				finishReason: 'stop'
			};
		});
		const service = new ChatService({ chat, summarize });
		const conversation = [
			{ id: 'u1', role: 'user' as const, content: '第一句话', timestamp: 1 },
			{ id: 'a1', role: 'assistant' as const, content: '第一句回复', timestamp: 2 },
			{ id: 'u2', role: 'user' as const, content: '第二句话', timestamp: 3 }
		];
		await service.generateReply(
			{ state: createInitialState(), conversation, worldInfo: [] },
			makeConfig(),
			{
				clock,
				onGeneration: (snapshot) => snapshots.push(snapshot),
				compaction: {
					contextWindow: 1000,
					threshold: 0.0001,
					keepRecent: 1,
					state: null
				}
			}
		);
		expect(summarize).toHaveBeenCalledTimes(1);
		expect(snapshots.some((snapshot) => snapshot.phase === 'compacting')).toBe(true);
		expect(snapshots.at(-1)).toMatchObject({
			phase: 'completed',
			inputTokens: 100,
			outputTokens: 10,
			totalTokens: 110,
			requestCount: 2,
			finishReason: 'stop',
			usageEstimated: false
		});
	});

	it('取消有明确 cancelled 终态', async () => {
		const clock = manualClock(0);
		const snapshots: GenerationSnapshot[] = [];
		const client: LlmClient = {
			chat: vi.fn(async () => {
				clock.set(100);
				throw new LlmError('请求已取消');
			})
		};
		const service = new ChatService(client);
		await expect(
			service.generateReply(input(), makeConfig(), {
				clock,
				onGeneration: (snapshot) => snapshots.push(snapshot)
			})
		).rejects.toThrow('请求已取消');
		expect(snapshots.at(-1)).toMatchObject({
			phase: 'cancelled',
			error: '请求已取消',
			completedAt: 100
		});
	});

	it('失败有明确 failed 终态与错误信息', async () => {
		const clock = manualClock(0);
		const snapshots: GenerationSnapshot[] = [];
		const client: LlmClient = {
			chat: vi.fn(async () => {
				clock.set(120);
				throw new Error('模型挂了');
			})
		};
		const service = new ChatService(client);
		await expect(
			service.generateReply(input(), makeConfig(), {
				clock,
				onGeneration: (snapshot) => snapshots.push(snapshot)
			})
		).rejects.toThrow('模型挂了');
		expect(snapshots.at(-1)).toMatchObject({
			phase: 'failed',
			error: '模型挂了',
			completedAt: 120,
			finishReason: null
		});
	});
});
