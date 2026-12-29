import type { MessageRole, MessageSegment, WorldTime } from '../core/types';
import { DEFAULT_WEB_SEARCH_CONFIG, type WebSearchConfig } from '../search/types';
import { DEFAULT_COMPACT_THRESHOLD } from './compaction';
import type { LlmGenerationEventSink } from './generation-metrics';

/** 模型输出预算缺省值：空值、0 与非法值都按 32k 处理。 */
export const DEFAULT_MODEL_MAX_TOKENS = 32_768;

/** 未设置上下文时的默认窗口；旧存档中的显式自定义值仍按原值保留。 */
export const DEFAULT_MODEL_CONTEXT_WINDOW = 262_144;

/** 有效的上下文窗口；缺省或非法值回退 256k。 */
export function effectiveModelContextWindow(value: number | null | undefined): number {
	return typeof value === 'number' && Number.isFinite(value) && value > 0
		? Math.floor(value)
		: DEFAULT_MODEL_CONTEXT_WINDOW;
}

/** 模型上下文下拉选项；旧存档中的自定义值仍按原值保留。 */
export const MODEL_CONTEXT_OPTIONS = [
	{ value: 131_072, label: '128k' },
	{ value: 262_144, label: '256k' },
	{ value: 524_288, label: '512k' },
	{ value: 1_048_576, label: '1M' }
] as const;

/** 有效的输出 token 数；缺省或非正数回退 32k。 */
export function effectiveModelMaxTokens(value: number | null | undefined): number {
	return typeof value === 'number' && Number.isFinite(value) && value > 0
		? Math.floor(value)
		: DEFAULT_MODEL_MAX_TOKENS;
}

/** 当前支持的模型请求协议。 */
export type LlmProtocol =
	'openai-chat' | 'anthropic-messages' | 'openai-responses' | 'gemini-native';

/** 一个服务商连接下的单个模型条目（可多选多个）。 */
export interface ModelEntry {
	id: string;
	model: string;
	/** 模型上下文窗口（token）；未知时不填。 */
	contextWindow?: number;
	/** 单次回复输出预算（max_tokens）；缺省为 32k。 */
	maxTokens?: number;
	/** 是否在模型选择器中隐藏。 */
	hidden?: boolean;
}

/**
 * 决策模型配置：状态同步判断交给专业决策模型（TypeSafe Jev / System One），
 * 不再消耗 LLM token。只返回校准概率，不生成文本。
 */
export interface DecisionModelConfig {
	provider: 'jev';
	/** System One 端点基址，如 https://api.typesafe.ai。 */
	baseUrl: string;
	apiKey: string;
	/** 决策模型 id，如 jev-latest。 */
	model: string;
	/** 「需要同步状态」的判定阈值（0-1）；概率达到阈值即补执行。 */
	threshold: number;
}

export const DEFAULT_DECISION_MODEL_CONFIG: DecisionModelConfig = {
	provider: 'jev',
	baseUrl: 'https://api.typesafe.ai',
	apiKey: '',
	model: 'jev-latest',
	threshold: 0.5
};

/**
 * 一个可复用、已保存的模型服务（一套 provider + key 连接，下面挂多个可选模型）。
 * 仅本地持久化：不随工作区导出、不同步到远程服务器（与 apiKey 同等安全要求）。
 */
export interface ModelService {
	id: string;
	/** 用户可见名称，如「DeepSeek 主模型」。 */
	label: string;
	provider: 'demo' | 'openai-compatible';
	/** 服务商预设 id（见 providers.ts）；'custom' 表示自定义端点。 */
	providerId: string;
	baseUrl: string;
	apiKey: string;
	/** 该服务商连接下已保存的模型条目（多选）。 */
	models: ModelEntry[];
	notes?: string;
	createdAt: number;
	/** 是否启用该账号；停用后不出现在模型选择器中。 */
	enabled?: boolean;
	/** 自定义请求头（与 API Key 一样仅本地保存）。 */
	headers?: Record<string, string>;
	/** 提供商图标标识（设置页展示）。 */
	icon?: string;
	/** 自定义提供商显示名；预设提供商可留空。 */
	providerName?: string;
	/** 请求协议；缺省为 OpenAI Chat Completions。 */
	protocol?: LlmProtocol;
}

/** LLM 服务配置（demo = 内置离线演示，openai-compatible = 任意兼容端点）。 */
export interface LlmConfig {
	provider: 'demo' | 'openai-compatible';
	/** 服务商预设 id（见 providers.ts）；'custom' 表示自定义端点。 */
	providerId: string;
	/** API 基址，如 http://localhost:4000/v1。 */
	baseUrl: string;
	apiKey: string;
	model: string;
	temperature: number;
	maxTokens: number;
	/** 模型上下文窗口（token）；来自「获取模型列表」或手动填写，未知时不填。 */
	modelContextWindow?: number;
	/** 自动上下文压缩：接近上下文上限时把早期对话总结成摘要（缺省视为开启）。 */
	autoCompact?: boolean;
	/** 压缩触发阈值：估计用量（含输出预算）占上下文窗口的比例（缺省 0.8）。 */
	compactThreshold?: number;
	/** 流式输出：边生成边显示（真实端点按 SSE 解析；demo 保持一次性返回）。缺省视为开启。 */
	stream?: boolean;
	/** 是否允许 AI 在对话中调用状态工具（改地点/时间/穿着/属性）。缺省视为开启。 */
	allowAiStateTools?: boolean;
	/**
	 * 决策模型补执行：主回复未调用工具时，由专业决策模型（Jev）判断是否需要补执行；
	 * 决策模型只做判断，真正执行仍由智能体调用状态工具完成。
	 */
	decisionConfirm?: boolean;
	/** 决策模型连接配置（不随工作区导出或远程同步）。 */
	decisionModel?: DecisionModelConfig;
	/**
	 * 文本形式工具调用双通道：结构化 tool_calls 缺失时，允许解析文本形式调用兜底
	 * （仅限补调重试/状态确认路径提示模型，主流程保持严格 JSON）。缺失视为开启；
	 * 关闭后强制只认结构化 tool_calls，供排查「模型主流程偷懒」问题。
	 */
	textToolFallback?: boolean;
	/** 世界书扫描深度、递归与总 token 预算。 */
	worldInfo?: import('../context/world-info').WorldInfoOptions;
	/** 长期记忆：启用召回注入（缺失视为开启）。 */
	memoryEnabled?: boolean;
	/** 长期记忆：单次请求最多注入的条数（默认 5）。 */
	memoryInjectLimit?: number;
	/** 长期记忆：每次回复后自动提取新记忆（默认关闭，避免频繁消耗 token）。 */
	memoryAutoExtract?: boolean;
	/** 已保存的模型服务列表（含 API Key，仅本地）。 */
	modelServices?: ModelService[];
	/** 智能体使用的模型服务 id；缺省回退主配置。对话与生成共用。 */
	agentModelId?: string;
	/** 智能体在该服务下使用的模型条目 id；缺省用第一条。 */
	agentModelEntryId?: string;
	/** 网页搜索配置（发送消息时可带搜索注入结果）。 */
	webSearch: WebSearchConfig;
	/** 当前生效的自定义请求头（由绑定服务覆盖）。 */
	headers?: Record<string, string>;
	/** 请求协议；缺省为 OpenAI Chat Completions。 */
	protocol?: LlmProtocol;
}

/** 工具调用角色（出现在 LLM 循环与协议历史中，不单独形成用户可见气泡）。 */
export type LlmMessageRole = MessageRole | 'tool';

/** 模型发起的一次工具调用。 */
export interface ToolCall {
	id: string;
	name: string;
	/** 解析后的参数对象；非法 JSON 时为空对象。 */
	arguments: Record<string, unknown>;
	/** 提供商附加在调用上的原始元数据（如 Gemini thoughtSignature），后续请求原样回放。 */
	providerMetadata?: Record<string, unknown>;
}

/** 协议无关的内部消息结构，由各客户端序列化为真实 API 格式。 */
export interface ChatMessage {
	role: LlmMessageRole;
	content: string;
	/** 消息产生时的世界时间：仅在序列化给模型时注入为元数据标注，正文保持纯净。 */
	worldTime?: WorldTime;
	/** assistant 消息携带的模型工具调用（回传给 API 时必须原样保留）。 */
	toolCalls?: ToolCall[];
	/**
	 * 思考型模型（DeepSeek 等）工具调用轮次产出的思维链。
	 * DeepSeek 官方要求带 tool_calls 的 assistant 消息在后续请求中原样回传
	 * reasoning_content，否则返回 400 或续答异常（只思考无正文）。
	 */
	reasoning?: string;
	/** 提供商返回的结构化思考元数据（签名、加密内容等）；仅按提供商的协议要求回放。 */
	reasoningDetails?: unknown[];
	/** tool 消息指向的 tool_call id。 */
	toolCallId?: string;
	/** tool 消息对应的工具名。 */
	name?: string;
}

/** 一次请求的 token 用量（来自 API usage 或本地估算）。 */
export interface TokenUsage {
	promptTokens: number;
	completionTokens: number;
	cachedTokens: number;
}

/** 上下文压缩（摘要）的结果。 */
export interface LlmSummaryResult {
	/** 生成的延续摘要文本。 */
	summary: string;
	/** 摘要请求的 token 用量（端点提供时）。 */
	usage?: TokenUsage;
}

/** 一次带工具能力的对话结果。 */
export interface LlmChatResult {
	/** 最终文本；若本轮全部是工具调用则为 null。 */
	content: string | null;
	toolCalls: ToolCall[];
	/** 模型的思考过程（reasoning_content / reasoning）。 */
	thinking?: string;
	/** 与思考对应的提供商元数据（签名、加密内容等），供后续请求回放。 */
	reasoningDetails?: unknown[];
	/** 端点的 finish_reason（stop / length 等）；正文为空且为 length 时用于提示输出预算耗尽。 */
	finishReason?: string;
	/** API 返回或本地估算的 token 用量；部分端点不提供时为 undefined。 */
	usage?: TokenUsage;
	/**
	 * 流式响应中思考/正文的交替顺序（DeepSeek 思考模式的 interleaved thinking：
	 * 思考→正文→思考→正文，通常在工具调用尝试之间出现）。按序分段供气泡展示，
	 * 避免把所有思考拼成一段、所有正文拼成一段而丢失中间停顿的语义。
	 */
	segments?: MessageSegment[];
	/**
	 * 流中出现了 tool_calls delta 但最终未解析出合法调用（函数名为空等）。
	 * 说明模型确实试图调用工具但格式无效，宿主应回写错误提示让模型重新发出，
	 * 而不是静默丢弃后让它误以为调用已生效。
	 */
	malformedToolCall?: boolean;
}

/** 单次模型请求的可选参数（所有协议客户端共享）。 */
export interface LlmRequestOptions {
	/** 强制模型输出 JSON 对象（response_format: json_object）；部分端点不支持。 */
	jsonMode?: boolean;
	/** 流式思考增量回调（reasoning_content / reasoning），用于实时展示思考过程。 */
	onThinkingDelta?: (delta: string) => void;
	/** 生成指标事件回调（首 token / 流式块 / 用量 / 结束）；四个协议一致发出。 */
	onGenerationEvent?: LlmGenerationEventSink;
}

/** 带工具声明的模型请求可选参数。 */
export interface LlmToolRequestOptions extends LlmRequestOptions {
	/** 强制模型至少发出一个工具调用（tool_choice=required）或 JSON 对象输出。 */
	forceToolCall?: boolean;
}

/** 统一的 LLM 客户端接口。chatWithTools 可选：客户端不支持工具时退化为纯文本对话。 */
export interface LlmClient {
	chat(
		messages: ChatMessage[],
		config: LlmConfig,
		signal?: AbortSignal,
		onDelta?: (delta: string) => void,
		/** 强制模型输出 JSON 对象（response_format: json_object）；部分端点不支持。 */
		options?: LlmRequestOptions
	): Promise<LlmChatResult>;
	/** 上下文压缩用的延续摘要；不实现时由 ChatService 用 chat 兜底。 */
	summarize?(
		request: ChatMessage[],
		config: LlmConfig,
		signal?: AbortSignal
	): Promise<LlmSummaryResult>;
	chatWithTools?(
		messages: ChatMessage[],
		tools: readonly StateToolSchema[],
		config: LlmConfig,
		signal?: AbortSignal,
		onDelta?: (delta: string) => void,
		/** 强制模型至少发出一个工具调用（tool_choice=required）或 JSON 对象输出。 */
		options?: LlmToolRequestOptions
	): Promise<LlmChatResult>;
}

/** 默认配置：离线 demo，开箱即用。 */
export const DEFAULT_LLM_CONFIG: LlmConfig = {
	provider: 'demo',
	providerId: 'custom',
	protocol: 'openai-chat',
	baseUrl: 'http://localhost:4000/v1',
	apiKey: '',
	model: 'gpt-4o-mini',
	temperature: 0.8,
	maxTokens: DEFAULT_MODEL_MAX_TOKENS,
	autoCompact: true,
	compactThreshold: DEFAULT_COMPACT_THRESHOLD,
	stream: true,
	allowAiStateTools: true,
	decisionConfirm: false,
	decisionModel: { ...DEFAULT_DECISION_MODEL_CONFIG },
	textToolFallback: true,
	worldInfo: { scanDepth: 0, tokenBudget: 2048, recursive: true },
	memoryEnabled: true,
	memoryInjectLimit: 5,
	memoryAutoExtract: false,
	modelServices: [],
	agentModelId: '',
	agentModelEntryId: '',
	webSearch: { ...DEFAULT_WEB_SEARCH_CONFIG }
};

/** 工具参数 JSON Schema（严格子集，足够描述 CosBox 状态工具）。 */
export interface StateToolSchema {
	name: string;
	description: string;
	parameters: {
		type: 'object';
		properties: Record<
			string,
			{
				type: 'string' | 'number' | 'boolean';
				description: string;
				enum?: readonly string[];
			}
		>;
		required: readonly string[];
	};
}
