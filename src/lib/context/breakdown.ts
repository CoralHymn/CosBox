import { estimateTokens } from '../llm/model-info';
import type { ChatMessage, StateToolSchema } from '../llm/types';

/** 上下文分类：每个已发送片段只归入一个类别，避免重复计数。 */
export const CONTEXT_BREAKDOWN_CATEGORIES = [
	'systemPrompt',
	'characterWorldbook',
	'authorNotesExamples',
	'longTermMemory',
	'dataBank',
	'conversationHistory',
	'tools',
	'other'
] as const;

export type ContextBreakdownCategory = (typeof CONTEXT_BREAKDOWN_CATEGORIES)[number];

export const CONTEXT_BREAKDOWN_LABELS: Record<ContextBreakdownCategory, string> = {
	systemPrompt: '系统提示',
	characterWorldbook: '角色与世界书',
	authorNotesExamples: '作者注释与示例对话',
	longTermMemory: '长期记忆',
	dataBank: 'Data Bank',
	conversationHistory: '对话历史',
	tools: '工具定义与结果',
	other: '其他开销'
};

/** 每条消息的角色/分隔开销（与 llm/model-info 的启发式估算保持一致）。 */
export const CONTEXT_PER_MESSAGE_OVERHEAD = 4;
/** 每个工具调用的序列化开销（与 llm/model-info 的启发式估算保持一致）。 */
export const CONTEXT_PER_TOOL_CALL_OVERHEAD = 8;

/** 明确对外说明的估算方式；所有统计结果都携带这份说明。 */
export const CONTEXT_TOKEN_ESTIMATION = {
	method: 'heuristic' as const,
	description:
		'按字符启发式估算：CJK 字符 1 字符≈1 token，其余字符 4 字符≈1 token，文本向上取整；' +
		'每条消息另计 4 token 角色/分隔开销，每个工具调用另计 8 token；' +
		'工具定义按实际发送的 JSON schema 估算；assistant reasoning 文本计入对话历史；' +
		'系统消息按各注入块原始字符权重分摊其估算 token，分摊后各类别之和严格等于总 token。',
	cjkCharsPerToken: 1,
	otherCharsPerToken: 4,
	perMessageOverhead: CONTEXT_PER_MESSAGE_OVERHEAD,
	perToolCallOverhead: CONTEXT_PER_TOOL_CALL_OVERHEAD
} as const;

export interface ContextCategoryStat {
	category: ContextBreakdownCategory;
	label: string;
	tokens: number;
	/** 占总量比例（0..1）。 */
	share: number;
}

export interface ContextBreakdown {
	/** 全部类别 token 之和。 */
	totalTokens: number;
	/** 模型上下文窗口；未知为 null。 */
	contextWindow: number | null;
	/** 上下文占用百分比（0..100，可超过 100 表示超出窗口）；窗口未知为 null。 */
	usagePercent: number | null;
	/** 各类别 token 数（含 0）。 */
	tokens: Record<ContextBreakdownCategory, number>;
	/** 各类别占比（0..1，和为 1；空上下文时全 0）。 */
	shares: Record<ContextBreakdownCategory, number>;
	/** 固定顺序的类别列表，便于 UI 直接渲染。 */
	items: ContextCategoryStat[];
	estimation: typeof CONTEXT_TOKEN_ESTIMATION;
}

/** 系统消息或消息内部的文本片段；同一条消息内各片段应能拼回原消息内容。 */
export interface ContextTextSegment {
	category: ContextBreakdownCategory;
	text: string;
}

/** 带类别归属的消息；chunks 用于同一条消息内含多种来源（如用户消息尾部工具提醒）。 */
export interface ContextMessageSegment {
	message: ChatMessage;
	category?: ContextBreakdownCategory;
	chunks?: ReadonlyArray<ContextTextSegment>;
}

export type ContextMessageEntry = ChatMessage | ContextMessageSegment;

export interface ContextBreakdownAssembly {
	/** 系统消息的组成片段，按实际拼接顺序传入。 */
	systemSegments?: ReadonlyArray<ContextTextSegment>;
	messages?: ReadonlyArray<ContextMessageEntry>;
	/** 实际随请求发送的工具声明。 */
	toolDefinitions?: ReadonlyArray<StateToolSchema>;
	/** 模型上下文窗口；未知或省略为 null。 */
	contextWindow?: number | null;
	/** 直接追加的类别 token（如上层额外已知开销）。 */
	extraTokens?: Partial<Record<ContextBreakdownCategory, number>>;
}

export interface ComposeContextBreakdownOptions {
	contextWindow?: number | null;
}

export interface ContextBreakdownSource {
	breakdown?: unknown;
	systemMessage?: string;
	messages?: ReadonlyArray<ChatMessage>;
}

export interface ResolveContextBreakdownOptions {
	contextWindow?: number | null;
	toolDefinitions?: ReadonlyArray<StateToolSchema>;
}

export interface ContextBreakdownAddition {
	messages?: ReadonlyArray<ContextMessageEntry>;
	toolDefinitions?: ReadonlyArray<StateToolSchema>;
	contextWindow?: number | null;
}

/** 与 llm/model-info 相同的 CJK 判定，保证两处估算口径一致。 */
const CJK_RE =
	/[\u2E80-\u2EFF\u3000-\u303F\u3040-\u30FF\u31C0-\u31EF\u3200-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\uAC00-\uD7AF]/;

/** 文本原始 token 权重（不取整），用于把一条消息的整数估算按类别分摊。 */
export function estimateTextTokenWeight(text: string): number {
	if (text === '') {
		return 0;
	}
	let sum = 0;
	for (const char of text) {
		sum += CJK_RE.test(char) ? 1 : 0.25;
	}
	return sum;
}

/** 与 llm/model-info 的 estimateTokens 相同：CJK 1 字符≈1 token，其余 4 字符≈1 token。 */
export function estimateContextTextTokens(text: string): number {
	if (text === '') {
		return 0;
	}
	return Math.max(1, Math.ceil(estimateTextTokenWeight(text)));
}

/** 把非负数值规整为 token 整数；非法值按 0 处理。 */
function toTokenCount(value: unknown): number {
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
		return 0;
	}
	return Math.round(value);
}

/** 规整上下文窗口：仅正有限数有效，其余返回 null。 */
export function normalizeContextWindow(value: unknown): number | null {
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
		return null;
	}
	return Math.floor(value);
}

function emptyTokenRecord(): Record<ContextBreakdownCategory, number> {
	const record = {} as Record<ContextBreakdownCategory, number>;
	for (const category of CONTEXT_BREAKDOWN_CATEGORIES) {
		record[category] = 0;
	}
	return record;
}

/**
 * 纯函数：由各类别 token 数合成完整统计。
 * 总量 = 各类别之和（不重复计数），占比 = 类别 / 总量，占用率 = 总量 / 窗口。
 */
export function composeContextBreakdown(
	counts: Partial<Record<ContextBreakdownCategory, number>> | null | undefined,
	options: ComposeContextBreakdownOptions = {}
): ContextBreakdown {
	const tokens = emptyTokenRecord();
	for (const category of CONTEXT_BREAKDOWN_CATEGORIES) {
		tokens[category] = toTokenCount(counts?.[category]);
	}
	let totalTokens = 0;
	for (const category of CONTEXT_BREAKDOWN_CATEGORIES) {
		totalTokens += tokens[category];
	}
	const shares = emptyTokenRecord();
	for (const category of CONTEXT_BREAKDOWN_CATEGORIES) {
		shares[category] = totalTokens > 0 ? tokens[category] / totalTokens : 0;
	}
	const contextWindow = normalizeContextWindow(options.contextWindow);
	const usagePercent =
		contextWindow === null ? null : (totalTokens / contextWindow) * 100;
	const items: ContextCategoryStat[] = CONTEXT_BREAKDOWN_CATEGORIES.map((category) => ({
		category,
		label: CONTEXT_BREAKDOWN_LABELS[category],
		tokens: tokens[category],
		share: shares[category]
	}));
	return {
		totalTokens,
		contextWindow,
		usagePercent,
		tokens,
		shares,
		items,
		estimation: CONTEXT_TOKEN_ESTIMATION
	};
}

/** 空上下文统计；窗口有效时占用率为 0%。 */
export function emptyContextBreakdown(contextWindow?: number | null): ContextBreakdown {
	return composeContextBreakdown({}, { contextWindow: contextWindow ?? null });
}

/** 按最大余数法把整数 token 按原始权重分摊到类别，保证分摊之和等于 total。 */
function apportionTokens(
	total: number,
	weights: ReadonlyArray<{ category: ContextBreakdownCategory; weight: number }>
): Partial<Record<ContextBreakdownCategory, number>> {
	const result: Partial<Record<ContextBreakdownCategory, number>> = {};
	if (total <= 0) {
		return result;
	}
	const positive = weights.filter((entry) => entry.weight > 0);
	const weightSum = positive.reduce((sum, entry) => sum + entry.weight, 0);
	if (positive.length === 0 || weightSum <= 0) {
		return result;
	}
	const exact = positive.map((entry) => {
		const value = (entry.weight / weightSum) * total;
		return {
			category: entry.category,
			value,
			floor: Math.floor(value),
			fraction: value - Math.floor(value)
		};
	});
	const assigned = exact.reduce((sum, entry) => sum + entry.floor, 0);
	for (const entry of exact) {
		result[entry.category] = (result[entry.category] ?? 0) + entry.floor;
	}
	const remaining = total - assigned;
	if (remaining <= 0) {
		return result;
	}
	const order = exact
		.map((entry, index) => ({ index, fraction: entry.fraction }))
		.sort((a, b) => b.fraction - a.fraction || a.index - b.index);
	for (let index = 0; index < remaining; index += 1) {
		const target = exact[order[index % order.length]!.index]!;
		result[target.category] = (result[target.category] ?? 0) + 1;
	}
	return result;
}

/** 旧版/无归属消息的保守类别推断：不猜测注入来源，仅按角色归类。 */
export function inferMessageCategory(message: ChatMessage): ContextBreakdownCategory {
	if (message.role === 'tool') {
		return 'tools';
	}
	if (message.role === 'system') {
		if (message.content.startsWith('【工具调用】')) {
			return 'tools';
		}
		return 'other';
	}
	return 'conversationHistory';
}

function isMessageSegment(entry: ContextMessageEntry): entry is ContextMessageSegment {
	return typeof entry === 'object' && entry !== null && 'message' in entry;
}

function addMessageCounts(
	counts: Record<ContextBreakdownCategory, number>,
	entry: ContextMessageEntry
): void {
	const segment: ContextMessageSegment = isMessageSegment(entry)
		? entry
		: { message: entry };
	const message = segment.message;
	const content = typeof message.content === 'string' ? message.content : '';
	const contentTokens = estimateTokens(content);
	const fallbackCategory = segment.category ?? inferMessageCategory(message);
	if (contentTokens > 0) {
		if (segment.chunks !== undefined && segment.chunks.length > 0) {
			const apportioned = apportionTokens(
				contentTokens,
				segment.chunks.map((chunk) => ({
					category: chunk.category,
					weight: estimateTextTokenWeight(chunk.text)
				}))
			);
			let distributed = 0;
			for (const category of CONTEXT_BREAKDOWN_CATEGORIES) {
				const value = apportioned[category] ?? 0;
				counts[category] += value;
				distributed += value;
			}
			if (distributed < contentTokens) {
				counts[fallbackCategory] += contentTokens - distributed;
			}
		} else {
			counts[fallbackCategory] += contentTokens;
		}
	}
	// assistant 思考文本会随请求回传（DeepSeek 等），计入对话历史，避免漏算。
	if (typeof message.reasoning === 'string' && message.reasoning !== '') {
		counts.conversationHistory += estimateTokens(message.reasoning);
	}
	counts.other += CONTEXT_PER_MESSAGE_OVERHEAD;
	if (message.toolCalls !== undefined && message.toolCalls.length > 0) {
		counts.tools += message.toolCalls.length * CONTEXT_PER_TOOL_CALL_OVERHEAD;
	}
}

function serializeToolDefinition(tool: StateToolSchema): Record<string, unknown> {
	return {
		type: 'function',
		function: {
			name: tool.name,
			description: tool.description,
			parameters: tool.parameters
		}
	};
}

function addAssemblyCounts(
	counts: Record<ContextBreakdownCategory, number>,
	assembly: ContextBreakdownAssembly
): void {
	if (assembly.systemSegments !== undefined) {
		const segments = assembly.systemSegments;
		const systemText = segments.map((segment) => segment.text).join('');
		const contentTokens = estimateTokens(systemText);
		if (contentTokens > 0) {
			const apportioned = apportionTokens(
				contentTokens,
				segments.map((segment) => ({
					category: segment.category,
					weight: estimateTextTokenWeight(segment.text)
				}))
			);
			let distributed = 0;
			for (const category of CONTEXT_BREAKDOWN_CATEGORIES) {
				const value = apportioned[category] ?? 0;
				counts[category] += value;
				distributed += value;
			}
			if (distributed < contentTokens) {
				counts.other += contentTokens - distributed;
			}
		}
		// 系统消息本身也是请求中的一条消息，计入一次消息框架开销。
		counts.other += CONTEXT_PER_MESSAGE_OVERHEAD;
	}
	for (const entry of assembly.messages ?? []) {
		addMessageCounts(counts, entry);
	}
	if (assembly.toolDefinitions !== undefined && assembly.toolDefinitions.length > 0) {
		const serialized = JSON.stringify(assembly.toolDefinitions.map(serializeToolDefinition));
		counts.tools += estimateTokens(serialized);
	}
	for (const category of CONTEXT_BREAKDOWN_CATEGORIES) {
		counts[category] += toTokenCount(assembly.extraTokens?.[category]);
	}
}

/**
 * 纯函数：从实际组装的系统片段、带归属的消息、工具定义合成分类统计。
 * 每个片段/消息只计一次；系统消息的估算 token 按片段权重分摊，消息内 chunk 同理。
 */
export function computeContextBreakdown(
	assembly: ContextBreakdownAssembly = {}
): ContextBreakdown {
	const counts = emptyTokenRecord();
	addAssemblyCounts(counts, assembly);
	return composeContextBreakdown(counts, { contextWindow: assembly.contextWindow ?? null });
}

/** 保留已有分类 token，追加新的消息/工具定义后重新合成（用于工具轮次续接）。 */
export function extendContextBreakdown(
	base: ContextBreakdown,
	additions: ContextBreakdownAddition
): ContextBreakdown {
	const counts = { ...base.tokens };
	addAssemblyCounts(counts, {
		messages: additions.messages,
		toolDefinitions: additions.toolDefinitions
	});
	return composeContextBreakdown(counts, {
		contextWindow:
			additions.contextWindow !== undefined ? additions.contextWindow : base.contextWindow
	});
}

/** 仅替换上下文窗口并重算占用率，不改动类别与总量。 */
export function withContextWindow(
	breakdown: ContextBreakdown,
	contextWindow: number | null | undefined
): ContextBreakdown {
	return composeContextBreakdown(breakdown.tokens, { contextWindow: contextWindow ?? null });
}

/** 校验并规整外部传入的统计对象；缺少有效 tokens 时返回 null。 */
export function normalizeContextBreakdown(value: unknown): ContextBreakdown | null {
	if (typeof value !== 'object' || value === null) {
		return null;
	}
	const record = value as Record<string, unknown>;
	const rawTokens = record.tokens;
	if (typeof rawTokens !== 'object' || rawTokens === null) {
		return null;
	}
	const tokenRecord = rawTokens as Record<string, unknown>;
	const counts: Partial<Record<ContextBreakdownCategory, number>> = {};
	for (const category of CONTEXT_BREAKDOWN_CATEGORIES) {
		const token = tokenRecord[category];
		if (typeof token !== 'number' || !Number.isFinite(token) || token < 0) {
			return null;
		}
		counts[category] = token;
	}
	return composeContextBreakdown(counts, {
		contextWindow: record.contextWindow as number | null | undefined
	});
}

/**
 * 安全读取上下文统计：优先使用已附带的 breakdown；
 * 旧上下文没有统计数据或数据损坏时，按 systemMessage/messages 保守回退重算。
 */
export function resolveContextBreakdown(
	source: ContextBreakdownSource | null | undefined,
	options: ResolveContextBreakdownOptions = {}
): ContextBreakdown {
	if (source === null || source === undefined) {
		return emptyContextBreakdown(options.contextWindow ?? null);
	}
	const stored = normalizeContextBreakdown(source.breakdown);
	if (stored !== null) {
		return stored;
	}
	const systemMessage = typeof source.systemMessage === 'string' ? source.systemMessage : '';
	const messages = Array.isArray(source.messages) ? source.messages : [];
	if (systemMessage === '' && messages.length === 0) {
		return emptyContextBreakdown(options.contextWindow ?? null);
	}
	return computeContextBreakdown({
		systemSegments:
			systemMessage !== '' ? [{ category: 'systemPrompt', text: systemMessage }] : undefined,
		messages,
		toolDefinitions: options.toolDefinitions ?? [],
		contextWindow: options.contextWindow ?? null
	});
}
