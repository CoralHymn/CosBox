import { addMinutes, formatWorldTime, minutesSinceMidnight } from '../core/state';
import type { CharacterState, ChatMessageView, MessageSegment, WorldTime } from '../core/types';
import { LlmError } from '../core/errors';
import { buildContext, type ContextBundle, type ContextPipelineInput } from '../context/pipeline';
import {
	extendContextBreakdown,
	resolveContextBreakdown,
	type ContextBreakdown
} from '../context/breakdown';
import { excludeFromContext } from '../context/history';
import type { StateSummaryOptions } from '../context/state-summary';
import {
	buildCompactedHistory,
	buildSummaryRequest,
	fallbackSummary,
	findBoundaryIndex,
	messagesAfterBoundary,
	shouldCompact,
	DEFAULT_KEEP_RECENT,
	type CompactionState
} from './compaction';
import { estimateMessagesTokens, resolveContextWindow, sumUsage } from './model-info';
import {
	GenerationTracker,
	isCancellationError,
	type GenerationMetricsClock,
	type GenerationRequestBinding,
	type GenerationSnapshot,
	type LlmGenerationEventSink
} from './generation-metrics';
import { isDeepSeekModel } from './providers';
import {
	executeStateTool,
	isToolErrorOutput,
	type ExecutedToolCall,
	type StateToolContext,
	type StateToolDefinition
} from './state-tools';
import { runStateConfirmation, runStateDecision, type DecisionDebugView } from './state-decision';
import { completedToolTurns } from './tool-history';
import { formatWorldTimeLabel, sanitizeAssistantText } from './message-time';
import { extractTextToolCalls, stripTextToolCalls, TEXT_TOOL_FALLBACK_HINT } from './text-tools';
import { buildRequestBody } from './openai-client';
import { effectiveModelMaxTokens } from './types';
import type {
	ChatMessage,
	LlmChatResult,
	LlmClient,
	LlmConfig,
	StateToolSchema,
	ToolCall,
	TokenUsage
} from './types';

/** 开发者模式下展示的请求参数：用于排查 max_tokens / stream 等是否真正生效。 */
export interface DebugRequestInfo {
	model: string;
	maxTokens: number;
	stream: boolean;
	/** 是否启用了状态工具（agent 循环）。 */
	toolsEnabled: boolean;
	/** 实际序列化后发送给端点的请求体（含 reasoning_content 等字段，排查思考模式回传用）。 */
	body?: Record<string, unknown>;
	/** 请求体中 assistant 消息的 reasoning_content 覆盖摘要（思考模式诊断用）。 */
	reasoningSummary?: string;
}

/** 最近一次端点响应的摘要（空正文诊断用）。 */
export interface DebugLastResponse {
	finishReason?: string;
	hasContent: boolean;
	hasToolCalls: boolean;
	thinkingChars: number;
}

/** 开发者模式下展示的最近一次请求：完整系统消息 + 实际发送的消息数组 + 请求参数。 */
export interface DebugPromptView {
	systemMessage: string;
	messages: ChatMessage[];
	/** 本次请求的分类上下文统计（预览与实际发送共用同一套估算）。 */
	breakdown?: ContextBreakdown;
	request?: DebugRequestInfo;
	lastResponse?: DebugLastResponse;
}

/** 开发者输入预览结果：完整提示词，或提示性说明（斜杠命令/空输入）。 */
export type PromptPreviewResult =
	{ kind: 'prompt'; debug: DebugPromptView; note?: string } | { kind: 'notice'; text: string };

/** agent 循环中一轮工具调用的反馈（供持久化展示）。 */
export interface RoundToolFeedback {
	name: string;
	output: string;
	/** 调用参数摘要（如「minutes=30」），展示用。 */
	args?: string;
}

/** agent 循环中的一轮：叙事文本（可空）+ 该轮执行的工具反馈。 */
export interface ReplyRound {
	content: string | null;
	thinking?: string;
	tools: RoundToolFeedback[];
}

/** generateReply 的完整返回值（回复文本、上下文包、用量与调试视图）。 */
export interface GenerateReplyResult {
	reply: string;
	/** 协议回放用的原始最终正文，不做展示清洗。 */
	protocolContent: string;
	bundle: ContextBundle;
	executedTools: ExecutedToolCall[];
	debug: DebugPromptView;
	usage: TokenUsage | undefined;
	compaction: CompactionState | null;
	thinking: string | undefined;
	/** 最终回复的提供商思考元数据（签名/加密内容）。 */
	reasoningDetails?: unknown[];
	/** 最终回复之前已完成且按序配对的工具消息。 */
	toolTurns: ChatMessage[];
	/** 端点的 finish_reason（stop / length 等）；正文为空时为「输出预算耗尽」排查提供依据。 */
	finishReason: string | undefined;
	/** 决策模型判断的调试视图（未启用或未触发时为 null）。 */
	decisionDebug: DecisionDebugView | null;
	/** 工具调用轮次（按顺序；每轮含叙事文本与工具反馈，最终回复在 reply）。 */
	rounds: ReplyRound[];
	/** 最终回复的思考/正文交替顺序（interleaved thinking），供气泡按序分段展示。 */
	replySegments?: MessageSegment[];
}

/** 自动上下文压缩参数（生成回复时按需触发）。 */
export interface CompactionOptions {
	/** 模型上下文窗口；null 表示未知（此时不自动压缩）。 */
	contextWindow: number | null;
	/** 触发阈值：估计用量（含输出预算）占上下文窗口的比例。 */
	threshold: number;
	/** 摘要之外原样保留的最近消息条数。 */
	keepRecent: number;
	/** 上次请求产生的压缩状态；跨请求延续摘要边界。 */
	state: CompactionState | null;
}

/** agent 循环的可选参数。 */
export interface GenerateReplyOptions {
	/** 要暴露给模型的状态工具；为空则退化为纯文本对话。 */
	tools?: readonly StateToolDefinition[];
	/** 工具执行上下文（由角色会话提供）。 */
	toolContext?: StateToolContext;
	/** 单轮对话内最多允许的工具调用轮数，防止死循环。 */
	maxToolTurns?: number;
	/** 自动上下文压缩配置；缺省 = 不压缩、完整发送历史。 */
	compaction?: CompactionOptions;
	/** 流式输出回调：真实端点按块回调增量文本，供 UI 边生成边显示。 */
	onDelta?: (delta: string) => void;
	/** 流式思考增量回调（reasoning_content）：供 UI 实时展示 AI 思考过程。 */
	onThinkingDelta?: (delta: string) => void;
	/** 工具开始执行事件：供 UI 流式展示「工具调用中」。 */
	onToolStart?: (call: ToolCall) => void;
	/** 工具执行结果事件（含失败文本），与 onToolStart 成对。 */
	onToolResult?: (result: ExecutedToolCall) => void;
	/**
	 * 流式思考命中重复循环、当前请求被中断重启：首次请求已流式输出的内容将被丢弃，
	 * UI 应清空流式草稿，避免「流式看到、完成后被吞」。
	 */
	onRestart?: () => void;
	/**
	 * 阶段状态回调：补调重试 / 状态判断 / 状态确认等后处理进入新阶段时发出文案，
	 * 正常结束时发 null，供 UI 在正文已输出后继续展示「AI 还在做什么」。
	 */
	onPhase?: (label: string | null) => void;
	/** 指标事件回调（计数器）：关键路径命中时发出稳定事件名，供监控面板统计。 */
	onMetric?: (name: string) => void;
	/**
	 * 文本形式工具调用双通道（缺省开启）：结构化 tool_calls 缺失时允许解析文本形式
	 * 调用兜底；关闭后主循环/补调/状态确认一律只认结构化 tool_calls。
	 */
	textToolFallback?: boolean;
	/** 决策模型补执行：主回复未调用工具时，由专业决策模型判断是否需要调用并补执行。 */
	enableDecisionConfirm?: boolean;
	/** 状态摘要的版本化选项（Web 版过滤私密穿着）。 */
	stateSummaryOptions?: StateSummaryOptions;
	/** 状态确认提示是否包含私密穿着示例（Web 版关闭）。 */
	includeSensitiveOutfitHints?: boolean;
	/** 生成指标快照回调：阶段、流式块、工具回合、完成/失败/取消时都会触发。 */
	onGeneration?: (snapshot: GenerationSnapshot) => void;
	/** 注入时钟（测试用确定性计时，避免真实等待造成 flaky）。 */
	clock?: GenerationMetricsClock;
}

/** 默认最大工具轮数：超过后停止并以提示文本收尾。 */
const DEFAULT_MAX_TOOL_TURNS = 4;
/** 思考型模型偶发「只思考不输出正文」时的重试提示：正文必填，必要时先调用工具。 */
const THINKING_ONLY_NUDGE =
	'【系统提示】你上一轮只输出了思考过程，没有输出正文。请直接输出正文回复，' +
	'正文必不可少；如果剧情需要调用状态工具，请先正常调用工具，再输出正文。';
/** 思考陷入重复循环（同一句/同一段反复出现）时的重试提示：停止重复并尽快输出正文。 */
const REPETITION_NUDGE =
	'【系统提示】你上一轮的思考过程陷入了重复循环：同一句话或同一段话反复出现多遍。' +
	'请立即停止重复，思考完成后直接输出正文；如果剧情需要调用状态工具，先发出 tool_calls 再输出正文，正文同样不得重复。';
/** 正文描述了时间流逝/推进但未调用 advance_time 时的补调提示。 */
const TIME_CLAIM_NUDGE =
	'【系统提示】你的回复描述了时间流逝或推进到具体时刻，但没有调用 advance_time 同步世界时间。' +
	'请先调用 advance_time（minutes 为具体分钟数），然后再输出正文。';
/** 流中出现 tool_calls delta 但格式无效（函数名为空等）时的补发提示。 */
const MALFORMED_TOOL_NUDGE =
	'【系统提示】你上一轮试图发出 tool_calls，但函数名为空或参数格式无效，宿主没有收到任何合法调用。' +
	'如果剧情需要调用工具，请重新发出结构化的 tool_calls：函数名必须是非空字符串（advance_time / goto_location / set_outfit / set_attribute），' +
	'参数必须是合法 JSON 对象；不要只把调用写在思考或正文里。';
/** 补调第二档强提示：针对「重试后仍只写正文不发调用」的模型，与第一档拉开差异（DeepSeek 拒绝 tool_choice 时二档不至于空转）。 */
const FORCE_TOOL_NUDGE =
	'【系统提示】宿主现在必须收到一次真实的工具调用：请立即发出结构化 tool_calls，' +
	'函数名与参数必须完整有效；只描述状态变化而不发出 tool_calls 不算完成。';

/**
 * 对话服务：把「状态 + 历史 + 世界信息」组装为上下文，再调用 LLM。
 * 上下文压缩遵循 opencode / Chatbox 的现代做法——阈值触发 + LLM 生成延续摘要，
 * 最近消息原样保留；本地会话与快照始终完整，压缩只影响发送给模型的内容。
 */
export class ChatService {
	constructor(private readonly client: LlmClient) {}

	/** 生成助手回复。返回回复文本与上下文包（供 UI 调试/测试）。 */
	async generateReply(
		input: ContextPipelineInput,
		config: LlmConfig,
		options: GenerateReplyOptions = {},
		signal?: AbortSignal
	): Promise<GenerateReplyResult> {
		const tracker = new GenerationTracker({
			model: config.model,
			protocol: config.protocol ?? 'openai-chat',
			providerId: config.providerId,
			stream: config.stream === true,
			...(options.clock !== undefined ? { clock: options.clock } : {}),
			...(options.onGeneration !== undefined ? { onChange: options.onGeneration } : {})
		});
		try {
			const result = await this.generateReplyInternal(input, config, options, signal, tracker);
			tracker.syncToolCalls(result.executedTools.length);
			tracker.complete({ finishReason: result.finishReason });
			return result;
		} catch (err) {
			tracker.fail(err, { cancelled: signal?.aborted === true || isCancellationError(err) });
			throw err;
		}
	}

	/** generateReply 的内部实现：使用生成跟踪器记录阶段/流式块/用量。 */
	private async generateReplyInternal(
		input: ContextPipelineInput,
		config: LlmConfig,
		options: GenerateReplyOptions,
		signal: AbortSignal | undefined,
		tracker: GenerationTracker
	): Promise<GenerateReplyResult> {
		let usage: TokenUsage | undefined;
		let compaction: CompactionState | null = options.compaction?.state ?? null;
		let decisionDebug: DecisionDebugView | null = null;
		const contextWindow = resolveContextWindow(config.modelContextWindow, config.model);
		// 与页面预览一致：启用状态工具且提供工具执行上下文时，工具声明随请求发送。
		const toolDefinitions =
			options.tools !== undefined && options.tools.length > 0 && options.toolContext !== undefined
				? options.tools
				: [];
		// 只有需要产出指标快照时才向客户端附加生成事件回调，避免影响未启用指标的调用参数。
		const callTracker = options.onGeneration !== undefined ? tracker : undefined;

		// 1) 按当前压缩状态组装「本次发送的历史」；无状态 = 完整历史。
		let sendHistory = this.buildSendHistory(input.conversation, compaction);

		// 2) 用探测上下文估算用量，判断是否触发自动压缩。
		const compactCfg = options.compaction;
		if (compactCfg !== undefined && compactCfg.contextWindow !== null) {
			const bundle = buildContext({
				...input,
				conversation: sendHistory,
				historyOptions: { maxMessages: Math.max(1, sendHistory.length) },
				toolDefinitions,
				contextWindow
			});
			const estimated = estimateMessagesTokens([
				{ role: 'system', content: bundle.systemMessage },
				...bundle.messages
			]);
			if (
				shouldCompact(estimated, config.maxTokens, compactCfg.contextWindow, compactCfg.threshold)
			) {
				options.onMetric?.('compaction.triggered');
				tracker.setPhase('compacting');
				const result = await this.compactConversation(
					input.conversation,
					config,
					{ state: compaction, keepRecent: compactCfg.keepRecent },
					signal,
					callTracker
				);
				compaction = result.state;
				usage = mergeUsage(usage, result.usage);
				sendHistory = this.buildSendHistory(input.conversation, compaction);
				tracker.setPhase('preparing');
			}
		}

		// 3) 用最终发送历史组装上下文包（系统消息 + 历史）。
		let bundle = buildContext({
			...input,
			conversation: sendHistory,
			historyOptions: { maxMessages: Math.max(1, sendHistory.length) },
			toolDefinitions,
			contextWindow
		});
		let messages: ChatMessage[] = [
			{ role: 'system', content: bundle.systemMessage },
			...bundle.messages
		];
		let debug: DebugPromptView = buildDebugView(bundle.systemMessage, messages, config, options);
		const executedTools: ExecutedToolCall[] = [];
		const rounds: ReplyRound[] = [];
		const toolTurns: ChatMessage[] = [];

		if (options.tools !== undefined && options.tools.length > 0 && options.toolContext) {
			if (this.client.chatWithTools) {
				const maxTurns = options.maxToolTurns ?? DEFAULT_MAX_TOOL_TURNS;
				for (let turn = 0; turn < maxTurns; turn += 1) {
					debug = buildDebugView(messages[0]!.content, messages, config, options);
					tracker.setPhase('streaming');
					let result = await this.callWithLoopIntercept(
						messages,
						config,
						options,
						signal,
						'tools',
						callTracker
					);
					usage = mergeUsage(usage, result.usage);
					// 记录本轮模型第一次响应携带的思考：后续补调/重试可能替换 result，
					// 若替换后的结果没有思考（如非流式兜底），落库时仍保留原始思考，
					// 避免「流式时看到思考、完成后消息里消失」。
					const firstResultThinking = result.thinking;
					// 记录本轮模型最先说出的叙事文本与思考：补调重试可能覆盖 result，
					// 角色原本的消息不能因此丢失（否则会出现「工具调用前的话被吞掉」）。
					const roundNarrative =
						result.content !== null && result.content.trim() !== '' ? result.content : '';
					const roundThinking = result.thinking;
					// 流中出现了 tool_calls delta 但格式无效（函数名为空等）：模型确实试图调用，
					// 但静默丢弃会让它误以为调用已生效。回写失败提示重试一次，让它重新发出。
					if (result.malformedToolCall === true && result.toolCalls.length === 0) {
						options.onMetric?.('malformed.tool_call.detected');
						options.onPhase?.('正在重新发出工具调用…');
						const retried = await this.retryMalformedToolCall(
							messages,
							config,
							options,
							signal,
							callTracker
						);
						usage = mergeUsage(usage, retried?.usage);
						if (retried !== null) {
							result = retried;
						}
					}
					// 结构化 tool_calls 缺失时，尝试从正文/思考中解析文本形式的工具调用
					// （DeepSeek 等思考模型有时把调用写进 reasoning 而不发 tool_calls）。
					// 双通道开关关闭时跳过：强制只认结构化调用（排查模型偷懒用）。
					if (result.toolCalls.length === 0 && options.textToolFallback !== false) {
						const textCalls = extractTextToolCalls(
							`${result.thinking ?? ''}\n${result.content ?? ''}`
						);
						if (textCalls.length > 0) {
							options.onMetric?.('tool_call.text_fallback.main');
							result = {
								...result,
								toolCalls: textCalls,
								// 正文里的调用语法已转为真实调用，剔除后落库/展示，
								// 避免「goto_location(...)」混入角色台词。
								...(result.content !== null ? { content: stripTextToolCalls(result.content) } : {})
							};
						}
					}
					// 思考里明确提到工具名却没发出 tool_calls（DeepSeek V4 常见漏调用）：
					// 追加「补发调用」提示重试一次，避免「正文都写了、工具却没调用」。
					if (result.toolCalls.length === 0) {
						const planned = detectToolIntent(result.thinking);
						if (planned !== null) {
							options.onPhase?.(`正在补调 ${planned}…`);
							const retried = await this.retryPlannedTool(
								messages,
								planned,
								config,
								options,
								signal,
								callTracker
							);
							usage = mergeUsage(usage, retried?.usage);
							if (retried !== null) {
								result = retried;
							}
						}
					}
					// 正文直接描述时间流逝/推进（「已经傍晚了」「过了两个小时」）却没调用
					// advance_time：先提示补调，再尝试 tool_choice=required 强制补调。
					// 已执行过工具后不再触发，避免把「推进后的状态描述」再次误判为漏调用。
					if (
						result.toolCalls.length === 0 &&
						executedTools.length === 0 &&
						detectTimeClaim(`${result.thinking ?? ''}\n${result.content ?? ''}`)
					) {
						options.onPhase?.('正在补调 advance_time…');
						const retried = await this.retryTimeClaim(
							messages,
							config,
							options,
							signal,
							callTracker
						);
						usage = mergeUsage(usage, retried?.usage);
						if (retried !== null) {
							result = retried;
						}
					}
					// 思考型模型偶发「只思考、不输出正文」（finish_reason=stop）：
					// 追加正文必填提示重试一次，重试成功则采用重试结果（可能继续走工具轮）。
					if (isThinkingOnlyReply(result)) {
						const loopDetected = detectThinkingLoop(result.thinking);
						options.onPhase?.('正在重新请求正文…');
						options.onMetric?.(
							loopDetected ? 'retry.thinking_loop.triggered' : 'retry.thinking_only.triggered'
						);
						const retried = loopDetected
							? await this.retryThinkingLoop(messages, config, options, signal, callTracker)
							: await this.retryThinkingOnly(messages, config, options, signal, callTracker);
						usage = mergeUsage(usage, retried?.usage);
						if (retried !== null) {
							options.onMetric?.(
								loopDetected ? 'retry.thinking_loop.adopted' : 'retry.thinking_only.adopted'
							);
							result = retried;
						} else {
							// 带工具的重试仍失败：去掉工具声明、改非流式再试，
							// 规避 DeepSeek V4 思考模式在工具声明下的「只思考不产出」问题。
							options.onMetric?.('retry.plain_text.triggered');
							const plain = await this.retryPlainText(messages, config, signal, callTracker);
							usage = mergeUsage(usage, plain?.usage);
							if (plain !== null) {
								options.onMetric?.('retry.plain_text.adopted');
								result = plain;
							}
						}
					}
					// 终极兜底：补调全部失败且端点始终不发 tool_calls 时，从模型文本中
					// 解析出可确定的时间推进值（「过了两小时」「推进到傍晚」等），
					// 由宿主直接执行 advance_time，并回写工具反馈让模型感知状态已同步。
					if (
						result.toolCalls.length === 0 &&
						executedTools.length === 0 &&
						options.toolContext !== undefined
					) {
						const claimSource = `${result.thinking ?? ''}\n${result.content ?? ''}`;
						if (
							detectTimeClaim(claimSource) ||
							/\badvance_time\b|推进时间|时间推进/.test(claimSource)
						) {
							// 时段推断（傍晚→18:00 等）只在有明确推进意图时启用，
							// 避免「随口提到傍晚」被误判成必须拨时间。
							const hasAdvanceIntent =
								/\badvance_time\b|推进时间|时间推进|推进到|需要推进|该推进/.test(claimSource);
							const minutes = resolveTimeAdvance(
								claimSource,
								options.toolContext.getState().schedule.time,
								hasAdvanceIntent
							);
							if (minutes !== null) {
								const now = options.toolContext.getState().schedule.time;
								const hostCall: ToolCall = {
									id: 'host_infer',
									name: 'advance_time',
									arguments: { minutes }
								};
								options.onToolStart?.(hostCall);
								const toolStartedAt = tracker.now();
								await options.toolContext.advanceTime(minutes);
								tracker.recordToolExecution(tracker.now() - toolStartedAt);
								const next = addMinutes(now, minutes);
								const output = `时间推进到 ${formatWorldTime(next)}`;
								options.onToolResult?.({ id: 'host_infer', name: 'advance_time', output });
								options.onMetric?.('tool_call.host_infer');
								executedTools.push({ id: 'host_infer', name: 'advance_time', output });
								rounds.push({
									content: null,
									tools: [{ name: 'advance_time', output, args: `minutes=${minutes}` }]
								});
							}
						}
					}
					if (result.toolCalls.length === 0) {
						if (options.enableDecisionConfirm === true && executedTools.length === 0) {
							options.onPhase?.('正在检查状态是否需要同步…');
							options.onMetric?.('decision.triggered');
							tracker.setPhase('tools');
							const decision = await this.maybeRunDecisionConfirm(
								input,
								config,
								options,
								signal,
								result,
								executedTools.length > 0,
								{ onPhase: options.onPhase, onMetric: options.onMetric }
							);
							executedTools.push(...decision.executed);
							rounds.push(...decision.rounds);
							decisionDebug = decision.debug;
							tracker.setPhase('preparing');
						}
						const finalReply = sanitizeAssistantText(result.content ?? '');
						if (result.finishReason === 'length') {
							options.onMetric?.('reply.finish_length');
						}
						if (finalReply.trim() === '') {
							options.onMetric?.('reply.empty');
						}
						options.onPhase?.(null);
						debug = {
							...debug,
							breakdown: bundle.breakdown,
							lastResponse: buildLastResponse(result)
						};
						return {
							reply: finalReply,
							protocolContent: result.content ?? '',
							bundle,
							executedTools,
							debug,
							usage,
							compaction,
							thinking: preferThinking(result.thinking, firstResultThinking),
							reasoningDetails: result.reasoningDetails,
							toolTurns,
							finishReason: result.finishReason,
							decisionDebug,
							rounds,
							replySegments: ensureFirstThinkingInSegments(result.segments, firstResultThinking)
						};
					}
					tracker.setPhase('tools');
					const toolMessages: ChatMessage[] = [];
					const roundTools: RoundToolFeedback[] = [];
					const feedbackLines: string[] = [];
					for (const call of result.toolCalls) {
						const argsText = formatToolArguments(call.arguments);
						options.onToolStart?.(call);
						const toolStartedAt = tracker.now();
						const outcome = await executeStateTool(options.tools, call, options.toolContext);
						tracker.recordToolExecution(tracker.now() - toolStartedAt);
						options.onToolResult?.(outcome);
						if (isToolErrorOutput(outcome.output)) {
							options.onMetric?.('tool.execution_error');
						}
						if (call.id.startsWith('text_call_')) {
							options.onMetric?.('tool_call.structured_text');
						} else {
							options.onMetric?.('tool_call.structured');
						}
						executedTools.push(outcome);
						roundTools.push({
							name: call.name,
							output: outcome.output,
							...(argsText !== '' ? { args: argsText } : {})
						});
						feedbackLines.push(`- ${call.name}(${argsText}) → ${outcome.output}`);
						toolMessages.push({
							role: 'tool',
							content: outcome.output,
							toolCallId: call.id,
							name: call.name
						});
					}
					rounds.push({
						content:
							sanitizeAssistantText(
								roundNarrative !== '' ? roundNarrative : (result.content ?? '')
							) || null,
						thinking: roundThinking ?? result.thinking,
						tools: roundTools
					});
					messages = [
						...messages,
						{
							role: 'assistant',
							content: result.content ?? '',
							toolCalls: result.toolCalls,
							// DeepSeek 思考模式要求工具轮次的 reasoning_content 原样回传，
							// 否则续答时模型可能只思考、不输出正文（或端点直接 400）。
							reasoning: result.thinking,
							reasoningDetails: result.reasoningDetails
						},
						...toolMessages
					];
					toolTurns.push(
						{
							role: 'assistant',
							content: result.content ?? '',
							toolCalls: result.toolCalls,
							reasoning: result.thinking,
							reasoningDetails: result.reasoningDetails
						},
						...toolMessages
					);
					// 状态工具已产生新快照，重新生成状态摘要，让模型感知最新状态。
					bundle = buildContext({
						...input,
						state: options.toolContext.getState(),
						conversation: sendHistory,
						toolFeedback: `【工具执行反馈】以下工具已成功调用并立即生效，当前状态已同步更新：\n${feedbackLines.join('\n')}`,
						historyOptions: { maxMessages: Math.max(1, sendHistory.length) },
						toolDefinitions,
						contextWindow
					});
					// 实际请求还包含工具轮次追加的 assistant/tool 消息；在基础统计上追加，
					// 避免重复计算基础系统消息与历史。
					const baseBreakdown =
						bundle.breakdown ??
						resolveContextBreakdown(bundle, { contextWindow, toolDefinitions });
					bundle = {
						...bundle,
						breakdown: extendContextBreakdown(baseBreakdown, {
							messages: toolTurns,
							contextWindow
						})
					};
					messages = [{ role: 'system', content: bundle.systemMessage }, ...messages.slice(1)];
					tracker.setPhase('preparing');
				}
				options.onPhase?.(null);
				return {
					reply: '（AI 已连续执行多次状态变更，先暂停。请发送新消息继续。）',
					protocolContent: '',
					bundle,
					executedTools,
					debug: { ...debug, breakdown: bundle.breakdown },
					usage,
					compaction,
					thinking: undefined,
					toolTurns,
					finishReason: undefined,
					decisionDebug: null,
					rounds,
					replySegments: undefined
				};
			}
		}

		tracker.setPhase('streaming');
		let result = await this.callWithLoopIntercept(
			messages,
			config,
			options,
			signal,
			'plain',
			callTracker
		);
		// 与工具路径一致：重试可能替换 result，兜底保留第一次响应携带的思考，
		// 防止「只思考无正文」重试成功但替换结果丢失思考、落库后不再展示。
		const firstResultThinking = result.thinking;
		// 纯文本路径同样兜底一次「只思考不输出正文」。
		if (isThinkingOnlyReply(result)) {
			const loopDetected = detectThinkingLoop(result.thinking);
			options.onPhase?.('正在重新请求正文…');
			const retried = loopDetected
				? await this.retryThinkingLoop(messages, config, options, signal, callTracker)
				: await this.retryThinkingOnly(messages, config, options, signal, callTracker);
			usage = mergeUsage(usage, retried?.usage);
			if (retried !== null) {
				result = retried;
			} else {
				const plain = await this.retryPlainText(messages, config, signal, callTracker);
				usage = mergeUsage(usage, plain?.usage);
				if (plain !== null) {
					result = plain;
				}
			}
		}
		debug = {
			...debug,
			breakdown: bundle.breakdown,
			lastResponse: buildLastResponse(result)
		};
		if (options.enableDecisionConfirm === true && executedTools.length === 0) {
			options.onPhase?.('正在检查状态是否需要同步…');
			options.onMetric?.('decision.triggered');
			tracker.setPhase('tools');
			const decision = await this.maybeRunDecisionConfirm(
				input,
				config,
				options,
				signal,
				result,
				executedTools.length > 0,
				{ onPhase: options.onPhase, onMetric: options.onMetric }
			);
			executedTools.push(...decision.executed);
			rounds.push(...decision.rounds);
			decisionDebug = decision.debug;
			toolTurns.push(...decision.toolTurns);
		}
		const plainReply = sanitizeAssistantText(result.content ?? '');
		if (result.finishReason === 'length') {
			options.onMetric?.('reply.finish_length');
		}
		if (plainReply.trim() === '') {
			options.onMetric?.('reply.empty');
		}
		options.onPhase?.(null);
		return {
			reply: plainReply,
			protocolContent: result.content ?? '',
			bundle,
			executedTools,
			debug,
			usage: mergeUsage(usage, result.usage),
			compaction,
			thinking: preferThinking(result.thinking, firstResultThinking),
			reasoningDetails: result.reasoningDetails,
			toolTurns,
			finishReason: result.finishReason,
			decisionDebug,
			rounds,
			replySegments: ensureFirstThinkingInSegments(result.segments, firstResultThinking)
		};
	}

	/**
	 * 手动压缩：把边界后的早期消息总结为延续摘要（无论是否达到阈值）。
	 * 返回新的压缩状态供页面保存；无新增可压缩消息时返回原状态。
	 */
	async compactConversation(
		conversation: ReadonlyArray<ChatMessageView>,
		config: LlmConfig,
		options: { state?: CompactionState | null; keepRecent?: number } = {},
		signal?: AbortSignal,
		tracker?: GenerationTracker
	): Promise<{ state: CompactionState | null; usage: TokenUsage | undefined }> {
		const keep = Math.max(1, Math.floor(options.keepRecent ?? DEFAULT_KEEP_RECENT));
		const state = options.state ?? null;
		const boundaryIndex = state === null ? -1 : findBoundaryIndex(conversation, state.boundaryId);
		const base = boundaryIndex === -1 ? [...conversation] : conversation.slice(boundaryIndex);
		const toCompact = base.slice(0, Math.max(0, base.length - keep));
		if (toCompact.length === 0) {
			return { state, usage: undefined };
		}
		const request = buildSummaryRequest(state, toCompact, boundaryIndex !== -1);
		const summaryResult = await this.runSummary(request, config, toCompact, signal, tracker);
		const keptStart = base[base.length - keep];
		const nextState: CompactionState = {
			summary: summaryResult.summary,
			boundaryId: keptStart?.id ?? state?.boundaryId ?? ''
		};
		return { state: nextState, usage: summaryResult.usage };
	}

	/** 按压缩状态组装发送历史：摘要系统消息 + 边界后消息。 */
	private buildSendHistory(
		conversation: ReadonlyArray<ChatMessageView>,
		state: CompactionState | null
	): ChatMessageView[] {
		const contextMessages = excludeFromContext(conversation);
		if (state === null) {
			return contextMessages;
		}
		return buildCompactedHistory(
			state.summary,
			messagesAfterBoundary(contextMessages, state.boundaryId)
		);
	}

	/** 执行摘要请求；失败（非取消）时回退到确定性兜底摘要，保证对话不中断。 */
	private async runSummary(
		request: ChatMessage[],
		config: LlmConfig,
		fallbackMessages: ReadonlyArray<ChatMessageView>,
		signal?: AbortSignal,
		tracker?: GenerationTracker
	): Promise<{ summary: string; usage: TokenUsage | undefined }> {
		try {
			if (this.client.summarize) {
				const result = await this.observeGenerationCall(
					tracker,
					'compaction',
					request,
					undefined,
					undefined,
					async () => {
						const summary = await this.client.summarize!(request, config, signal);
						return { content: summary.summary, toolCalls: [], usage: summary.usage };
					}
				);
				return { summary: sanitizeAssistantText((result.content ?? '').trim()), usage: result.usage };
			}
			const result = await this.observeGenerationCall(
				tracker,
				'compaction',
				request,
				undefined,
				undefined,
				async (hooks) =>
					this.client.chat(
						request,
						config,
						signal,
						hooks.onDelta,
						optionalClientOptions({
							...(hooks.onThinkingDelta !== undefined
								? { onThinkingDelta: hooks.onThinkingDelta }
								: {}),
							...(hooks.onGenerationEvent !== undefined
								? { onGenerationEvent: hooks.onGenerationEvent }
								: {})
						})
					)
			);
			return {
				summary: sanitizeAssistantText((result.content ?? '').trim()),
				usage: result.usage
			};
		} catch (err) {
			if (signal?.aborted) {
				throw err;
			}
			return { summary: fallbackSummary(fallbackMessages), usage: undefined };
		}
	}

	/**
	 * 思考型模型只输出思考、无正文时重试一次：追加「正文必填」系统提示后重新请求。
	 * 重试仍为思考型空回复（或请求失败）时返回 null，由调用方保留原结果。
	 * 重试不走流式回调：其结果可能被丢弃，流式展示会造成「看到却被吞」。
	 */
	private async retryThinkingOnly(
		messages: ReadonlyArray<ChatMessage>,
		config: LlmConfig,
		options: GenerateReplyOptions,
		signal?: AbortSignal,
		tracker?: GenerationTracker
	): Promise<LlmChatResult | null> {
		const retryMessages: ChatMessage[] = [
			...messages,
			{ role: 'system', content: THINKING_ONLY_NUDGE }
		];
		try {
			const result =
				options.tools !== undefined &&
				options.tools.length > 0 &&
				options.toolContext !== undefined &&
				this.client.chatWithTools !== undefined
					? await this.observeGenerationCall(
							tracker,
							'main',
							retryMessages,
							undefined,
							undefined,
							async (hooks) =>
								this.client.chatWithTools!(
									retryMessages,
									options.tools!,
									{ ...config, stream: false },
									signal,
									hooks.onDelta,
									optionalClientOptions({
										...(hooks.onThinkingDelta !== undefined
											? { onThinkingDelta: hooks.onThinkingDelta }
											: {}),
										...(hooks.onGenerationEvent !== undefined
											? { onGenerationEvent: hooks.onGenerationEvent }
											: {})
									})
								)
						)
					: await this.observeGenerationCall(
							tracker,
							'main',
							retryMessages,
							undefined,
							undefined,
							async (hooks) =>
								this.client.chat(
									retryMessages,
									{ ...config, stream: false },
									signal,
									hooks.onDelta,
									optionalClientOptions({
										...(hooks.onThinkingDelta !== undefined
											? { onThinkingDelta: hooks.onThinkingDelta }
											: {}),
										...(hooks.onGenerationEvent !== undefined
											? { onGenerationEvent: hooks.onGenerationEvent }
											: {})
									})
								)
						);
			return result.toolCalls.length > 0 ||
				(result.content !== null && result.content.trim() !== '')
				? result
				: null;
		} catch {
			return null;
		}
	}

	/**
	 * 思考陷入重复循环（同一句/同一段反复出现）时重试一次：追加「停止重复、
	 * 尽快输出正文」的提示后重新请求。重试产出正文或工具调用即采用，否则返回 null。
	 */
	private async retryThinkingLoop(
		messages: ReadonlyArray<ChatMessage>,
		config: LlmConfig,
		options: GenerateReplyOptions,
		signal?: AbortSignal,
		tracker?: GenerationTracker
	): Promise<LlmChatResult | null> {
		const retryMessages: ChatMessage[] = [
			...messages,
			{ role: 'system', content: REPETITION_NUDGE }
		];
		try {
			const result =
				options.tools !== undefined &&
				options.tools.length > 0 &&
				options.toolContext !== undefined &&
				this.client.chatWithTools !== undefined
					? await this.observeGenerationCall(
							tracker,
							'main',
							retryMessages,
							undefined,
							undefined,
							async (hooks) =>
								this.client.chatWithTools!(
									retryMessages,
									options.tools!,
									{ ...config, stream: false },
									signal,
									hooks.onDelta,
									optionalClientOptions({
										...(hooks.onThinkingDelta !== undefined
											? { onThinkingDelta: hooks.onThinkingDelta }
											: {}),
										...(hooks.onGenerationEvent !== undefined
											? { onGenerationEvent: hooks.onGenerationEvent }
											: {})
									})
								)
						)
					: await this.observeGenerationCall(
							tracker,
							'main',
							retryMessages,
							undefined,
							undefined,
							async (hooks) =>
								this.client.chat(
									retryMessages,
									{ ...config, stream: false },
									signal,
									hooks.onDelta,
									optionalClientOptions({
										...(hooks.onThinkingDelta !== undefined
											? { onThinkingDelta: hooks.onThinkingDelta }
											: {}),
										...(hooks.onGenerationEvent !== undefined
											? { onGenerationEvent: hooks.onGenerationEvent }
											: {})
									})
								)
						);
			return result.toolCalls.length > 0 ||
				(result.content !== null && result.content.trim() !== '')
				? result
				: null;
		} catch {
			return null;
		}
	}

	/**
	 * 带思考循环看门狗的 LLM 请求：流式思考中一旦检测到重复循环（同一句/同一段
	 * 连续重复 ≥3 次或短句序列循环），立即中断当前请求，注入「停止重复、尽快输出
	 * 正文」提示后重试一次；外部取消仍按原样传播。非循环场景行为与直接调用一致。
	 */
	private async callWithLoopIntercept(
		messages: ReadonlyArray<ChatMessage>,
		config: LlmConfig,
		options: GenerateReplyOptions,
		signal: AbortSignal | undefined,
		kind: 'tools' | 'plain',
		tracker?: GenerationTracker
	): Promise<LlmChatResult> {
		const attempt = async (retryNudge: string | null): Promise<LlmChatResult> => {
			const attemptController = new AbortController();
			let thinkingAccum = '';
			let loopAborted = false;
			const isRetry = retryNudge !== null;
			const onExternalAbort = (): void => attemptController.abort();
			if (signal !== undefined) {
				if (signal.aborted) {
					throw new LlmError('请求已取消');
				}
				signal.addEventListener('abort', onExternalAbort, { once: true });
			}
			const wrappedThinkingDelta = (delta: string): void => {
				thinkingAccum += delta;
				// 仅首次请求实时拦截；重试不再二次中断，避免无限重启。
				if (retryNudge === null && detectThinkingLoop(thinkingAccum)) {
					loopAborted = true;
					attemptController.abort();
				}
				options.onThinkingDelta?.(delta);
			};
			try {
				const requestMessages: ChatMessage[] =
					retryNudge === null
						? [...messages]
						: [...messages, { role: 'system', content: retryNudge }];
				// 重启请求不接入流式回调：首次请求的输出已随中断丢弃，重启结果若再流式
				// 展示，被丢弃部分与重启部分会混在同一段草稿里（「完成后被吞」的源头之一）。
				const deltaForClient = isRetry ? undefined : options.onDelta;
				const thinkingForClient = isRetry ? undefined : wrappedThinkingDelta;
				const attemptConfig = isRetry ? { ...config, stream: false } : config;
				if (kind === 'tools') {
					if (
						this.client.chatWithTools === undefined ||
						options.tools === undefined ||
						options.toolContext === undefined
					) {
						throw new LlmError('工具请求未就绪');
					}
					return await this.observeGenerationCall(
						tracker,
						'main',
						requestMessages,
						deltaForClient,
						thinkingForClient,
						async (hooks) =>
							this.client.chatWithTools!(
								requestMessages,
								options.tools!,
								attemptConfig,
								attemptController.signal,
								hooks.onDelta,
								{
									onThinkingDelta: hooks.onThinkingDelta,
									...(hooks.onGenerationEvent !== undefined
										? { onGenerationEvent: hooks.onGenerationEvent }
										: {})
								}
							)
					);
				}
				return await this.observeGenerationCall(
					tracker,
					'main',
					requestMessages,
					deltaForClient,
					thinkingForClient,
					async (hooks) =>
						this.client.chat(
							requestMessages,
							attemptConfig,
							attemptController.signal,
							hooks.onDelta,
							{
								onThinkingDelta: hooks.onThinkingDelta,
								...(hooks.onGenerationEvent !== undefined
									? { onGenerationEvent: hooks.onGenerationEvent }
									: {})
							}
						)
				);
			} catch (err) {
				if (signal?.aborted) {
					throw err;
				}
				// 流式思考命中循环导致中断：通知 UI 清空已展示的草稿（这部分内容不会落库），
				// 再注入「停止重复」提示重试一次。
				if (loopAborted) {
					options.onMetric?.('loop.thinking_aborted');
					options.onRestart?.();
					return await attempt(REPETITION_NUDGE);
				}
				throw err;
			} finally {
				signal?.removeEventListener('abort', onExternalAbort);
			}
		};
		return attempt(null);
	}

	/**
	 * 思考型空回复的最后一档兜底：去掉工具声明并以非流式重新请求，
	 * 让模型只输出正文（DeepSeek V4 思考模式在工具声明下偶发「思考完就收工」）。
	 */
	private async retryPlainText(
		messages: ReadonlyArray<ChatMessage>,
		config: LlmConfig,
		signal?: AbortSignal,
		tracker?: GenerationTracker
	): Promise<LlmChatResult | null> {
		const retryMessages: ChatMessage[] = [
			...messages,
			{ role: 'system', content: THINKING_ONLY_NUDGE }
		];
		try {
			const result = await this.observeGenerationCall(
				tracker,
				'main',
				retryMessages,
				undefined,
				undefined,
				async (hooks) =>
					this.client.chat(
						retryMessages,
						{ ...config, stream: false },
						signal,
						hooks.onDelta,
						optionalClientOptions({
							...(hooks.onThinkingDelta !== undefined
								? { onThinkingDelta: hooks.onThinkingDelta }
								: {}),
							...(hooks.onGenerationEvent !== undefined
								? { onGenerationEvent: hooks.onGenerationEvent }
								: {})
						})
					)
			);
			return result.content !== null && result.content.trim() !== '' ? result : null;
		} catch {
			return null;
		}
	}

	/**
	 * 思考里提到工具名却漏发 tool_calls 时，追加「补发调用」提示重试一次
	 * （对齐 opencode 等 agent 的「调用失败会重新调用」行为）。
	 * 重试产出工具调用或正文即采用，否则返回 null 由调用方兜底。
	 */
	private async retryPlannedTool(
		messages: ReadonlyArray<ChatMessage>,
		tool: string,
		config: LlmConfig,
		options: GenerateReplyOptions,
		signal?: AbortSignal,
		tracker?: GenerationTracker
	): Promise<LlmChatResult | null> {
		options.onMetric?.('retry.planned.triggered');
		// 文本兜底提示只出现在补调路径，主流程提示词保持严格 tool_calls 约束。
		const fallbackHint = options.textToolFallback !== false ? `\n${TEXT_TOOL_FALLBACK_HINT}` : '';
		const retryMessages: ChatMessage[] = [
			...messages,
			{
				role: 'system',
				content:
					`【系统提示】你上一轮思考中提到了要调用 ${tool}，但回复里没有对应的 tool_calls。` +
					`如果你确实需要调用，请立即发出 ${tool} 的 tool_calls（带完整参数）；` +
					`如果不需要调用，请直接输出正文。${fallbackHint}`
			}
		];
		const attempt = async (
			forceToolCall: boolean,
			overrideMessages?: ChatMessage[]
		): Promise<LlmChatResult | null> => {
			if (
				this.client.chatWithTools === undefined ||
				options.tools === undefined ||
				options.tools.length === 0 ||
				options.toolContext === undefined
			) {
				return null;
			}
			try {
				// 补调重试不接入流式回调且统一非流式：结果可能被丢弃，流式展示会「看到却被吞」；
				// 且部分代理只在非流式转发 tool_calls，非流式补调更可靠。
				const targetMessages = overrideMessages ?? retryMessages;
				return await this.observeGenerationCall(
					tracker,
					'main',
					targetMessages,
					undefined,
					undefined,
					async (hooks) =>
						this.client.chatWithTools!(
							targetMessages,
							options.tools!,
							{ ...config, stream: false },
							signal,
							hooks.onDelta,
							{
								forceToolCall,
								...(hooks.onThinkingDelta !== undefined
									? { onThinkingDelta: hooks.onThinkingDelta }
									: {}),
								...(hooks.onGenerationEvent !== undefined
									? { onGenerationEvent: hooks.onGenerationEvent }
									: {})
							}
						)
				);
			} catch {
				return null;
			}
		};
		// 第一档：提示 + 常规请求；第二档：tool_choice=required 强制 + 强提示。
		// DeepSeek V4 思考模式不接受 tool_choice（400），第二档退化为「强提示 + 非流式」，
		// 仍保留非流式绕过代理丢调用的价值；只采纳真正发出 tool_calls 的结果。
		const first = await attempt(false);
		if (first != null) {
			// 双通道：结构化调用优先，仅当完全没有 tool_calls 时才解析文本形式调用。
			const adopted = this.adoptTextToolCalls(first, options, 'retry');
			if (adopted.toolCalls.length > 0) {
				options.onMetric?.('retry.planned.adopted');
				return adopted;
			}
		}
		const forcedMessages: ChatMessage[] = [
			...retryMessages,
			{ role: 'system', content: FORCE_TOOL_NUDGE }
		];
		const forced = await attempt(!isDeepSeekModel(config), forcedMessages);
		if (forced != null) {
			const adopted = this.adoptTextToolCalls(forced, options, 'retry');
			if (adopted.toolCalls.length > 0) {
				options.onMetric?.('retry.planned.adopted');
				return adopted;
			}
		}
		return null;
	}

	/**
	 * 流中出现 tool_calls delta 但格式无效（函数名为空等）时补发重试：
	 * 追加「宿主没收到合法调用」的系统提示，让模型重新发出结构化 tool_calls。
	 * 第一档常规 + 第二档 tool_choice 强制（DeepSeek 思考模式跳过 tool_choice），
	 * 只采纳真正发出 tool_calls 的结果，避免把普通正文当调用。
	 */
	private async retryMalformedToolCall(
		messages: ReadonlyArray<ChatMessage>,
		config: LlmConfig,
		options: GenerateReplyOptions,
		signal?: AbortSignal,
		tracker?: GenerationTracker
	): Promise<LlmChatResult | null> {
		options.onMetric?.('retry.malformed.triggered');
		const fallbackHint = options.textToolFallback !== false ? `\n${TEXT_TOOL_FALLBACK_HINT}` : '';
		const retryMessages: ChatMessage[] = [
			...messages,
			{ role: 'system', content: `${MALFORMED_TOOL_NUDGE}${fallbackHint}` }
		];
		const attempt = async (
			forceToolCall: boolean,
			overrideMessages?: ChatMessage[]
		): Promise<LlmChatResult | null> => {
			if (
				this.client.chatWithTools === undefined ||
				options.tools === undefined ||
				options.tools.length === 0 ||
				options.toolContext === undefined
			) {
				return null;
			}
			try {
				const targetMessages = overrideMessages ?? retryMessages;
				return await this.observeGenerationCall(
					tracker,
					'main',
					targetMessages,
					undefined,
					undefined,
					async (hooks) =>
						this.client.chatWithTools!(
							targetMessages,
							options.tools!,
							{ ...config, stream: false },
							signal,
							hooks.onDelta,
							{
								forceToolCall,
								...(hooks.onThinkingDelta !== undefined
									? { onThinkingDelta: hooks.onThinkingDelta }
									: {}),
								...(hooks.onGenerationEvent !== undefined
									? { onGenerationEvent: hooks.onGenerationEvent }
									: {})
							}
						)
				);
			} catch {
				return null;
			}
		};
		const first = await attempt(false);
		if (first != null) {
			const adopted = this.adoptTextToolCalls(first, options, 'retry');
			if (adopted.toolCalls.length > 0) {
				options.onMetric?.('retry.malformed.adopted');
				return adopted;
			}
		}
		const forcedMessages: ChatMessage[] = [
			...retryMessages,
			{ role: 'system', content: FORCE_TOOL_NUDGE }
		];
		const forced = await attempt(!isDeepSeekModel(config), forcedMessages);
		if (forced != null) {
			const adopted = this.adoptTextToolCalls(forced, options, 'retry');
			if (adopted.toolCalls.length > 0) {
				options.onMetric?.('retry.malformed.adopted');
				return adopted;
			}
		}
		return null;
	}

	/**
	 * 正文描述了时间流逝但未调用 advance_time 时的补调重试：
	 * 第一档追加「必须调用 advance_time」提示；仍不调用则第二档用
	 * tool_choice=required 强制模型至少发一个工具调用；DeepSeek V4 思考模式
	 * 不接受 tool_choice（400），第二档自动退化为「强提示 + 非流式」。
	 * 只有重试真正发出 tool_calls 才采用，避免采纳“只说不做”的正文。
	 */
	private async retryTimeClaim(
		messages: ReadonlyArray<ChatMessage>,
		config: LlmConfig,
		options: GenerateReplyOptions,
		signal?: AbortSignal,
		tracker?: GenerationTracker
	): Promise<LlmChatResult | null> {
		options.onMetric?.('retry.time_claim.triggered');
		const fallbackHint = options.textToolFallback !== false ? `\n${TEXT_TOOL_FALLBACK_HINT}` : '';
		const retryMessages: ChatMessage[] = [
			...messages,
			{ role: 'system', content: `${TIME_CLAIM_NUDGE}${fallbackHint}` }
		];
		const attempt = async (
			forceToolCall: boolean,
			overrideMessages?: ChatMessage[]
		): Promise<LlmChatResult | null> => {
			if (
				this.client.chatWithTools === undefined ||
				options.tools === undefined ||
				options.tools.length === 0 ||
				options.toolContext === undefined
			) {
				return null;
			}
			try {
				const targetMessages = overrideMessages ?? retryMessages;
				return await this.observeGenerationCall(
					tracker,
					'main',
					targetMessages,
					undefined,
					undefined,
					async (hooks) =>
						this.client.chatWithTools!(
							targetMessages,
							options.tools!,
							{ ...config, stream: false },
							signal,
							hooks.onDelta,
							{
								forceToolCall,
								...(hooks.onThinkingDelta !== undefined
									? { onThinkingDelta: hooks.onThinkingDelta }
									: {}),
								...(hooks.onGenerationEvent !== undefined
									? { onGenerationEvent: hooks.onGenerationEvent }
									: {})
							}
						)
				);
			} catch {
				return null;
			}
		};
		const first = await attempt(false);
		if (first != null) {
			const adopted = this.adoptTextToolCalls(first, options, 'retry');
			if (adopted.toolCalls.length > 0) {
				options.onMetric?.('retry.time_claim.adopted');
				return adopted;
			}
		}
		const forcedMessages: ChatMessage[] = [
			...retryMessages,
			{ role: 'system', content: FORCE_TOOL_NUDGE }
		];
		const forced = await attempt(!isDeepSeekModel(config), forcedMessages);
		if (forced != null) {
			const adopted = this.adoptTextToolCalls(forced, options, 'retry');
			if (adopted.toolCalls.length > 0) {
				options.onMetric?.('retry.time_claim.adopted');
				return adopted;
			}
		}
		return null;
	}

	/**
	 * 文本双通道采纳：结构化 tool_calls 永远优先（护栏），仅当结果完全没有
	 * tool_calls 且开关开启时，才降级解析文本形式调用；采纳后剔除正文里的调用语法。
	 */
	private adoptTextToolCalls(
		result: LlmChatResult,
		options: GenerateReplyOptions,
		stage: 'retry' | 'confirmation'
	): LlmChatResult {
		if (result.toolCalls.length > 0 || options.textToolFallback === false) {
			return result;
		}
		const textCalls = extractTextToolCalls(`${result.thinking ?? ''}\n${result.content ?? ''}`);
		if (textCalls.length === 0) {
			return result;
		}
		options.onMetric?.(
			stage === 'retry' ? 'tool_call.text_fallback.retry' : 'tool_call.text_fallback.confirmation'
		);
		return {
			...result,
			toolCalls: textCalls,
			...(result.content !== null ? { content: stripTextToolCalls(result.content) } : {})
		};
	}

	/**
	 * 包装一次协议客户端调用：开始请求、转发流式增量并记录本次请求的用量与结束原因。
	 * 客户端主动发出 onGenerationEvent 时优先采用；未实现该回调的客户端由 onDelta 兜底。
	 */
	private async observeGenerationCall(
		tracker: GenerationTracker | undefined,
		role: 'main' | 'compaction',
		messages: ReadonlyArray<ChatMessage>,
		onDelta: ((delta: string) => void) | undefined,
		onThinkingDelta: ((delta: string) => void) | undefined,
		invoke: (hooks: {
			onDelta?: (delta: string) => void;
			onThinkingDelta?: (delta: string) => void;
			onGenerationEvent?: LlmGenerationEventSink;
		}) => Promise<LlmChatResult>
	): Promise<LlmChatResult> {
		if (tracker === undefined) {
			return invoke({
				...(onDelta !== undefined ? { onDelta } : {}),
				...(onThinkingDelta !== undefined ? { onThinkingDelta } : {})
			});
		}
		const binding: GenerationRequestBinding = tracker.beginRequest({
			role,
			inputTokensEstimate: estimateMessagesTokens(messages)
		});
		const hooks: {
			onDelta?: (delta: string) => void;
			onThinkingDelta?: (delta: string) => void;
			onGenerationEvent?: LlmGenerationEventSink;
		} = {
			onGenerationEvent: binding.sink,
			...(onDelta !== undefined
				? {
						onDelta: (delta: string) => {
							binding.observeDelta(delta);
							onDelta(delta);
						}
					}
				: {}),
			...(onThinkingDelta !== undefined
				? {
						onThinkingDelta: (delta: string) => {
							binding.observeDelta(delta);
							onThinkingDelta(delta);
						}
					}
				: {})
		};
		try {
			const result = await invoke(hooks);
			binding.complete(result);
			return result;
		} catch (err) {
			binding.fail();
			throw err;
		}
	}

	/**
	 * 决策模型补执行：主回复未调用工具时，由专业决策模型（Jev）判断剧情是否需要更新状态；
	 * 需要则运行确认工具循环补执行，并把工具反馈作为轮次返回（由上层持久化）。
	 */
	private async maybeRunDecisionConfirm(
		input: ContextPipelineInput,
		config: LlmConfig,
		options: GenerateReplyOptions,
		signal?: AbortSignal,
		currentResult?: LlmChatResult,
		nativeToolsExecuted = false,
		forward?: { onPhase?: (label: string | null) => void; onMetric?: (name: string) => void }
	): Promise<{
		executed: ExecutedToolCall[];
		rounds: ReplyRound[];
		toolTurns: ChatMessage[];
		debug: DecisionDebugView | null;
	}> {
		if (
			options.enableDecisionConfirm !== true ||
			// 原生 AI 在本请求中已执行过工具（哪怕只是第一段调用了工具）：
			// 后续任何输出都绝不再让决策模型介入，避免二次执行/吞句。
			nativeToolsExecuted ||
			options.toolContext === undefined ||
			options.tools === undefined ||
			options.tools.length === 0 ||
			this.client.chatWithTools === undefined
		) {
			return { executed: [], rounds: [], toolTurns: [], debug: null };
		}
		const conversation = input.conversation;
		const lastUser = [...conversation].reverse().find((message) => message.role === 'user');
		// 判断/确认必须基于「本次刚生成的回复」，而不是会话里上一条历史回复
		// （否则会出现【角色最近回复】是上一轮内容、导致误判/重复执行）。
		const currentAssistant: ChatMessageView | undefined =
			currentResult === undefined
				? undefined
				: {
						id: 'current-reply',
						role: 'assistant',
						content: currentResult.content ?? '',
						timestamp: Date.now(),
						...(currentResult.thinking !== undefined && currentResult.thinking.trim() !== ''
							? { thinking: currentResult.thinking }
							: {})
					};
		const result = await this.confirmStateForTurn({
			state: input.state,
			lastUser,
			lastAssistant: currentAssistant,
			config,
			tools: options.tools,
			toolContext: options.toolContext,
			signal,
			onPhase: forward?.onPhase,
			onMetric: forward?.onMetric,
			onToolStart: options.onToolStart,
			onToolResult: options.onToolResult,
			textToolFallback: options.textToolFallback !== false,
			stateSummaryOptions: options.stateSummaryOptions,
			includeSensitiveOutfitHints: options.includeSensitiveOutfitHints
		});
		return {
			executed: result.executed,
			rounds: result.rounds,
			toolTurns: result.toolTurns,
			debug: result.debug
		};
	}

	/**
	 * 手动决策补执行：对指定一轮对话交给决策模型判断（不重新生成回复）。
	 * 需要时由确认阶段执行状态工具，并返回执行反馈与完整调试视图；
	 * 未开启工具 / 客户端不支持工具时直接返回空结果。
	 */
	async confirmStateForTurn(input: {
		state: CharacterState;
		lastUser: ChatMessageView | undefined;
		lastAssistant: ChatMessageView | undefined;
		config: LlmConfig;
		tools: readonly StateToolDefinition[];
		toolContext: StateToolContext;
		signal?: AbortSignal;
		/** 阶段/指标回调（自动确认路径由 generateReply 透传；手动确认同样可接）。 */
		onPhase?: (label: string | null) => void;
		onMetric?: (name: string) => void;
		/** 确认阶段执行工具时的实时事件（供流式气泡展示工具段）。 */
		onToolStart?: (call: ToolCall) => void;
		onToolResult?: (result: ExecutedToolCall) => void;
		/** 文本形式工具调用双通道（缺省开启）。 */
		textToolFallback?: boolean;
		/** 状态摘要的版本化选项（Web 版过滤私密穿着）。 */
		stateSummaryOptions?: StateSummaryOptions;
		/** 状态确认提示是否包含私密穿着示例（Web 版关闭）。 */
		includeSensitiveOutfitHints?: boolean;
	}): Promise<{
		executed: ExecutedToolCall[];
		rounds: ReplyRound[];
		toolTurns: ChatMessage[];
		debug: DecisionDebugView | null;
	}> {
		if (input.tools.length === 0) {
			return { executed: [], rounds: [], toolTurns: [], debug: null };
		}
		const decision = await runStateDecision({
			state: input.state,
			lastUser: input.lastUser,
			lastAssistant: input.lastAssistant,
			config: input.config.decisionModel,
			signal: input.signal,
			summaryOptions: input.stateSummaryOptions
		});
		if (!decision.needsTool) {
			input.onMetric?.('decision.no_change');
			return { executed: [], rounds: [], toolTurns: [], debug: decision.debug };
		}
		input.onMetric?.('decision.needs_tool');
		input.onPhase?.('正在同步状态…');
		const confirmation = await runStateConfirmation({
			state: input.state,
			lastUser: input.lastUser,
			lastAssistant: input.lastAssistant,
			client: this.client,
			config: input.config,
			tools: input.tools,
			toolContext: input.toolContext,
			signal: input.signal,
			onToolStart: input.onToolStart,
			onToolResult: input.onToolResult,
			onMetric: input.onMetric,
			textToolFallback: input.textToolFallback !== false,
			summaryOptions: input.stateSummaryOptions,
			includeSensitiveOutfitHints: input.includeSensitiveOutfitHints
		});
		if (confirmation.status === 'error') {
			input.onMetric?.('decision.confirmation_error');
		} else if (confirmation.status === 'unsupported') {
			input.onMetric?.('decision.confirmation_unsupported');
		} else if (confirmation.status === 'no_tools') {
			input.onMetric?.('decision.no_tool');
		} else if (confirmation.status === 'partial_error') {
			input.onMetric?.('decision.partial_error');
		}
		const debug: DecisionDebugView = {
			...decision.debug,
			confirmation: {
				status: confirmation.status,
				error: confirmation.error,
				messages: confirmation.messages,
				toolCalls: confirmation.toolCalls,
				executed: confirmation.executed
			}
		};
		const rounds: ReplyRound[] =
			confirmation.executed.length > 0
				? [
						{
							content: null,
							tools: confirmation.executed.map((tool) => ({
								name: tool.name,
								output: tool.output
							}))
						}
					]
				: [];
		return {
			executed: confirmation.executed,
			rounds,
			toolTurns: completedToolTurns(confirmation.messages),
			debug
		};
	}
}

/**
 * 优先采用非空思考；当前结果没有思考时回退到该轮更早的响应（重试替换场景）。
 * 思考只用于展示与落库，回退不会影响发送给 API 的内容。
 */
function preferThinking(
	current: string | undefined,
	fallback: string | undefined
): string | undefined {
	if (current !== undefined && current.trim() !== '') {
		return current;
	}
	return fallback;
}

/**
 * 把「本回合首次响应携带的思考」并入最终分段：流式首轮思考在重试/兜底替换
 * result 后可能被新结果的 segments 顶掉（新结果通常只有正文或新的思考），
 * 这里保证首轮思考仍出现在气泡分段里，避免「流式时看到、完成后消失」。
 * 分段已包含相同思考时不重复插入。
 */
export function ensureFirstThinkingInSegments(
	segments: MessageSegment[] | undefined,
	firstThinking: string | undefined
): MessageSegment[] | undefined {
	if (firstThinking === undefined || firstThinking.trim() === '') {
		return segments;
	}
	const trimmed = firstThinking.trim();
	if (segments !== undefined && segments.length > 0) {
		const alreadyIncluded = segments.some(
			(segment) => segment.kind === 'thinking' && segment.content.includes(trimmed)
		);
		if (alreadyIncluded) {
			return segments;
		}
		return [{ kind: 'thinking', content: trimmed }, ...segments];
	}
	return [{ kind: 'thinking', content: trimmed }];
}

/** 把最近一次请求序列化为纯文本（供调试复制）。 */
export function serializeDebugPrompt(view: DebugPromptView): string {
	const parts: string[] = [`[system] ${view.systemMessage}`];
	for (const message of view.messages) {
		// 世界时间标注贴在角色标签同一行（如 [user]（周一 09:00）），正文另起一段，
		// 与发送给模型的结构化角色分隔一致，便于阅读且不与正文混淆。
		const label = message.worldTime !== undefined ? formatWorldTimeLabel(message.worldTime) : '';
		parts.push(`[${message.role}]${label} ${message.content}`);
		if (message.toolCalls !== undefined && message.toolCalls.length > 0) {
			parts.push(`[tool_calls] ${JSON.stringify(message.toolCalls, null, 2)}`);
		}
	}
	if (view.request?.body !== undefined) {
		// 实际序列化后的请求体：包含 reasoning_content 等字段，
		// 用于核对思考模式回传是否完整（每轮 assistant 都必须带该字段）。
		parts.push(`[请求体（实际发送）] ${JSON.stringify(view.request.body, null, 2)}`);
	}
	return parts.join('\n\n');
}

/** 组装开发者视图：系统消息 + 消息数组 + 本次实际请求参数。 */
function buildDebugView(
	systemMessage: string,
	messages: ChatMessage[],
	config: LlmConfig,
	options: GenerateReplyOptions
): DebugPromptView {
	const body = buildRequestBody(
		messages,
		(options.tools ?? []) as readonly StateToolSchema[],
		config
	);
	const bodyMessages = Array.isArray(body.messages)
		? (body.messages as ReadonlyArray<Record<string, unknown>>)
		: [];
	let assistantCount = 0;
	let withReasoning = 0;
	let withEmptyReasoning = 0;
	for (const message of bodyMessages) {
		if (message.role !== 'assistant') {
			continue;
		}
		assistantCount += 1;
		if (typeof message.reasoning_content === 'string' && message.reasoning_content !== '') {
			withReasoning += 1;
		} else if (typeof message.reasoning_content === 'string') {
			withEmptyReasoning += 1;
		}
	}
	const reasoningSummary = isDeepSeekModel(config)
		? `DeepSeek 思考模式：assistant 消息 ${assistantCount} 条，携带思考 ${withReasoning} 条、空串 ${withEmptyReasoning} 条、缺失 ${assistantCount - withReasoning - withEmptyReasoning} 条`
		: `非 DeepSeek 目标（${config.providerId}/${config.model}）：不发送 reasoning_content`;
	return {
		systemMessage,
		messages,
		request: {
			model: config.model,
			maxTokens: effectiveModelMaxTokens(config.maxTokens),
			stream: config.stream === true,
			toolsEnabled: (options.tools?.length ?? 0) > 0,
			body,
			reasoningSummary
		}
	};
}

/** 判断是否为「只输出思考、没有正文与工具调用」的空回复。 */
function isThinkingOnlyReply(result: LlmChatResult): boolean {
	return (
		result.toolCalls.length === 0 &&
		(result.content === null || result.content.trim() === '') &&
		result.thinking !== undefined &&
		result.thinking.trim() !== ''
	);
}

/** 把思考文本切分为句段（中英文句末标点 + 换行），用于重复检测。 */
function splitThinkingUnits(text: string): string[] {
	return text
		.split(/[。！？!?；;\n]+/)
		.map((unit) => unit.trim())
		.filter((unit) => unit !== '');
}

/**
 * 检测思考是否陷入重复循环：同一句段连续出现 ≥3 次，或长度 1-3 的句段序列
 * 完整重复 ≥3 轮（如「让我详细描写。让我自然地描写。让我自然地回应。」循环）。
 * DeepSeek 思考模式偶发此问题，命中后在重试提示中要求停止重复并尽快输出正文。
 */
export function detectThinkingLoop(thinking: string | undefined): boolean {
	if (thinking === undefined || thinking.trim() === '') {
		return false;
	}
	const units = splitThinkingUnits(thinking);
	if (units.length < 3) {
		return false;
	}
	// 同一句段连续重复 ≥3 次。
	let consecutive = 1;
	for (let index = 1; index < units.length; index += 1) {
		if (units[index] === units[index - 1]) {
			consecutive += 1;
			if (consecutive >= 3) {
				return true;
			}
		} else {
			consecutive = 1;
		}
	}
	// 句段序列循环：模式长度 1-3，完整重复 ≥3 轮。
	for (let length = 1; length <= 3; length += 1) {
		for (let start = 0; start + length * 3 <= units.length; start += 1) {
			const pattern = units.slice(start, start + length);
			let repeats = 1;
			let position = start + length;
			while (position + length <= units.length) {
				const candidate = units.slice(position, position + length);
				if (candidate.every((unit, offset) => unit === pattern[offset])) {
					repeats += 1;
					position += length;
				} else {
					break;
				}
			}
			if (repeats >= 3) {
				return true;
			}
		}
	}
	return false;
}

/** 从思考/正文中识别「明确打算调用」的工具：命中英文工具名或中文意图措辞。 */
const TOOL_INTENT_PATTERNS: ReadonlyArray<{ tool: string; patterns: readonly RegExp[] }> = [
	{
		tool: 'advance_time',
		patterns: [
			/\badvance_time\b/,
			/推进时间|时间推进|推进到|拨快|时间流逝|过了一段时间|天黑了|夜深了|入夜了|该推进/,
			/(?:过|经过|过去)了?(?:一|两|几|\d+)?\s*(?:分钟|小时|钟头|天|夜)/,
			/(?:到了|已是|已经是)(?:第二天|次日|隔天|早上|上午|中午|下午|傍晚|晚上|凌晨|深夜)/
		]
	},
	{
		tool: 'goto_location',
		patterns: [
			/\bgoto_location\b/,
			/(?:去|回|离开|前往|来到|走到|回到|赶往)(?:学校|食堂|宿舍|图书馆|操场|游泳馆|家|商店|超市|公园|医院|车站|咖啡|电影院|天台|走廊|校门|教室)/,
			/回家|回宿舍|离开(?:这里|此地|学校|教室|食堂|宿舍|图书馆|游泳馆|操场)/
		]
	},
	{
		tool: 'set_outfit',
		patterns: [
			/\bset_outfit\b/,
			/(?:换上|穿上|脱下|脱掉|换下|换掉|换装|穿好|披上|系上|戴上|摘下|脱了|换了)(?:衣服|衬衫|裙子|外套|袜子|鞋子|帽子|内衣|内裤|泳衣|校服|制服|睡衣|运动服)?/
		]
	},
	{
		tool: 'set_attribute',
		patterns: [
			/\bset_attribute\b/,
			/(?:好感|信任|心情|money|affection|trust|mood|属性).{0,8}(?:增加|减少|提升|下降|提高|降低|改变|更新|修改|设为|上升|好转|回落|变)/
		]
	}
];

/** 从思考中识别「明确提到要调用」的工具名；未提到返回 null。 */
function detectToolIntent(thinking: string | undefined): string | null {
	if (thinking === undefined || thinking.trim() === '') {
		return null;
	}
	for (const entry of TOOL_INTENT_PATTERNS) {
		if (entry.patterns.some((pattern) => pattern.test(thinking))) {
			return entry.tool;
		}
	}
	return null;
}

/**
 * 从 assistant 正文中识别「描述了时间流逝/推进到具体时刻」的措辞
 * （与 advance_time 强相关）；只匹配具体时间/时长声明，避免把
 * 「时间过得真快」这类闲聊误判为必须推进时间。
 */
function detectTimeClaim(content: string): boolean {
	return TIME_CLAIM_PATTERNS.some((pattern) => pattern.test(content));
}

/** 阿拉伯数字或中文数字（两/半 等）。 */
const CN_NUM = '(?:\\d+|[一二两三四五六七八九十半]+)';

const TIME_CLAIM_PATTERNS: readonly RegExp[] = [
	/过了一段时间|过了一会儿|过了(?:很久|好久|许久|一阵子)/,
	/已经(?:是)?(?:下午|傍晚|晚上|入夜|深夜|凌晨|中午|黄昏|天黑)/,
	/天(?:色)?(?:已经|已)?(?:黑|暗)(?:下来)?了?/,
	new RegExp(`(?:过了|已经过去|过去)${CN_NUM}\\s*个?(?:分钟|小时|钟头)`),
	new RegExp(`${CN_NUM}\\s*个?(?:分钟|小时|钟头)(?:后|过去|前)`),
	/时间(?:已经)?(?:推进|流逝|过去)(?:了|到)/,
	/时间(?:来到|到了)/,
	/已经(?:是)?\s*\d{1,2}\s*点/,
	/已经\s*\d{1,2}[:：]\d{2}/
];

/** 中文数字 -> 数值（用于时长推断）。 */
const CN_DIGITS: Record<string, number> = {
	一: 1,
	二: 2,
	两: 2,
	三: 3,
	四: 4,
	五: 5,
	六: 6,
	七: 7,
	八: 8,
	九: 9,
	十: 10,
	半: 0.5
};

/** 时段 -> 目标小时（用于「推进到傍晚/深夜」的推断）。 */
const TIME_OF_DAY_TARGET: Record<string, number> = {
	傍晚: 18,
	黄昏: 18,
	天黑: 18,
	天暗: 18,
	晚上: 19,
	入夜: 19,
	深夜: 23,
	中午: 12
};

/**
 * 从模型文本中解析可确定的 advance_time 分钟数（宿主侧推断，最后兜底用）：
 * 1) 明确时长（过了两小时 / 半小时 / 90 分钟）；
 * 2) 明确目标时刻（推进到 18:00）；
 * 3) 明确时段目标（推进到傍晚 / 深夜）——仅当 allowTodFallback 为真
 *    （调用方已确认存在明确推进意图）时启用，降低误判风险。
 * 只返回向前推进且可确定的值；无法确定返回 null（不猜测）。
 */
export function resolveTimeAdvance(
	text: string,
	now: WorldTime,
	allowTodFallback = false
): number | null {
	const duration = text.match(
		/(?:过了|已经过去|过去|推进)?\s*(?:(\d+(?:\.\d+)?)|([一二两三四五六七八九十半]+))\s*个?(分钟|小时|钟头)/
	);
	if (duration) {
		const raw = duration[1] !== undefined ? Number(duration[1]) : cnToNumber(duration[2] ?? '');
		if (Number.isFinite(raw) && raw > 0) {
			const unit = duration[3];
			return unit === '分钟' ? Math.round(raw) : Math.round(raw * 60);
		}
	}
	// 遍历所有目标时刻匹配，取第一个「正向推进」的目标：
	// 「推进到17:10」这类陈述当前时间的表述 delta=0 会被跳过，
	// 避免挡住后面的真正目标（「比如18:30」）。
	const clockPattern = /(?:推进到|来到|时间(?:到|来到)|比如|约|大概)\s*(\d{1,2})[:：](\d{2})/g;
	for (const match of text.matchAll(clockPattern)) {
		const target = Number(match[1]) * 60 + Number(match[2]);
		const delta = target - minutesSinceMidnight(now);
		if (delta > 0) {
			return delta;
		}
	}
	if (!allowTodFallback) {
		return null;
	}
	const nowMinutes = minutesSinceMidnight(now);
	for (const [keyword, hour] of Object.entries(TIME_OF_DAY_TARGET)) {
		if (text.includes(keyword)) {
			const delta = hour * 60 - nowMinutes;
			return delta > 0 ? delta : null;
		}
	}
	return null;
}

/** 中文数字串转数值（仅支持个位、十、半的简单组合）。 */
function cnToNumber(value: string): number {
	if (value === '半') {
		return 0.5;
	}
	let total = 0;
	for (const char of value) {
		const digit = CN_DIGITS[char];
		if (digit === undefined) {
			return NaN;
		}
		total += digit;
	}
	return total;
}

/** 生成最近一次响应的诊断摘要（空正文排查用）。 */
function buildLastResponse(result: LlmChatResult): DebugLastResponse {
	return {
		finishReason: result.finishReason,
		hasContent: result.content !== null && result.content.trim() !== '',
		hasToolCalls: result.toolCalls.length > 0,
		thinkingChars: result.thinking?.trim().length ?? 0
	};
}

/** 把工具参数格式化为紧凑文本，如「slot=上衣, item=白色衬衫」。 */
export function formatToolArguments(args: Record<string, unknown>): string {
	return Object.entries(args)
		.map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`)
		.join(', ');
}

/** 空对象返回 undefined，保持与原有调用参数完全一致的形状。 */
function optionalClientOptions<T extends object>(options: T): T | undefined {
	return Object.keys(options).length > 0 ? options : undefined;
}

/** 合并累计用量：任一为空时原样透传。 */
function mergeUsage(
	accumulated: TokenUsage | undefined,
	next: TokenUsage | undefined
): TokenUsage | undefined {
	if (next === undefined) {
		return accumulated;
	}
	if (accumulated === undefined) {
		return next;
	}
	return sumUsage(accumulated, next);
}
