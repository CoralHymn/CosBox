import type { CharacterState, ChatMessageView, WorldInfoEntry } from '../core/types';
import type { ChatMessage, StateToolSchema } from '../llm/types';
import { completedToolTurns } from '../llm/tool-history';
import type { MemoryEntry } from '../memory/types';
import { recallMemoriesDetailed, type MemoryRecallDiagnostics } from '../memory/recall';
import type { DataBankHit } from '../data-bank/types';
import { formatDataBankInjection } from '../data-bank/retrieval';
import type { SearchResult } from '../search/types';
import {
	computeContextBreakdown,
	type ContextBreakdown,
	type ContextBreakdownCategory,
	type ContextMessageSegment,
	type ContextTextSegment
} from './breakdown';
import {
	excludeFromContext,
	prepareHistory,
	type HistoryOptions,
	type HistoryResult
} from './history';
import { summarizeState, type StateSummaryOptions } from './state-summary';
import { findWorldInfoHits, type WorldInfoHit, type WorldInfoOptions } from './world-info';

/** 单次请求默认注入的长期记忆条数上限。 */
export const DEFAULT_MEMORY_INJECT_LIMIT = 5;

/** 提示词插入位置。0 / before 位于消息前，1 / after 位于消息后。 */
export type PromptInsertionPosition = 'before' | 'after' | 0 | 1;

export const DEFAULT_CREATOR_NOTES_DEPTH = 4;
export const DEFAULT_POST_HISTORY_DEPTH = 4;
export const DEFAULT_EXAMPLE_DEPTH = 2;

/** 把导入或界面中的深度规整为非负整数。 */
export function normalizeInsertionDepth(value: unknown, fallback: number): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return fallback;
	}
	return Math.max(0, Math.floor(value));
}

/** 兼容 SillyTavern 的数字位置与界面使用的字符串位置。 */
export function normalizeInsertionPosition(value: unknown): 'before' | 'after' {
	if (value === 0 || value === 'before' || value === 'before_history') {
		return 'before';
	}
	return 'after';
}

/** 同一插入点的排序值，越小越靠前。 */
export function normalizeInsertionOrder(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 0;
}

/** 可组合的角色扮演提示词段落。 */
export interface PromptSections {
	/** 系统提示词：回复规则 / 叙事设定；留空时回退到内置默认模板。 */
	systemPrompt?: string | null;
	/** 人物提示词：AI 扮演的角色身份与性格。 */
	characterPrompt?: string | null;
	/** 用户提示词：AI 对用户的认知。 */
	userPrompt?: string | null;
	/** 世界观提示词：故事发生的世界设定。 */
	worldPrompt?: string | null;
	/** 风格提示词：期望的文风（如鲁迅、余华的风格）。 */
	stylePrompt?: string | null;
	creatorNotes?: string | null;
	creatorNotesEnabled?: boolean;
	creatorNotesDepth?: number;
	creatorNotesPosition?: PromptInsertionPosition;
	creatorNotesOrder?: number;
	postHistoryInstructions?: string | null;
	postHistoryInstructionsEnabled?: boolean;
	postHistoryInstructionsDepth?: number;
	postHistoryInstructionsPosition?: PromptInsertionPosition;
	postHistoryInstructionsOrder?: number;
	mesExample?: string | null;
	mesExampleEnabled?: boolean;
	mesExampleDepth?: number;
	mesExampleOrder?: number;
}

/** 上下文管道的输入：当前状态 + 最近对话 + 世界信息。 */
export interface ContextPipelineInput extends PromptSections {
	state: CharacterState;
	conversation: ReadonlyArray<ChatMessageView>;
	worldInfo: ReadonlyArray<WorldInfoEntry>;
	/** 世界书扫描深度、注入预算与递归选项，预览和真实请求共用。 */
	worldInfoOptions?: WorldInfoOptions;
	/** 角色名（默认取 attributes.name）。 */
	characterName?: string;
	/** 历史压缩参数。 */
	historyOptions?: HistoryOptions;
	/** 允许 AI 调用状态工具时，在系统提示中注入工具使用说明。 */
	enableStateTools?: boolean;
	/** 最近一次工具执行反馈（agent 循环注入），让模型确认工具已调用并生效。 */
	toolFeedback?: string;
	/** 可选的网络搜索结果，命中时注入系统提示。 */
	searchResults?: ReadonlyArray<SearchResult>;
	/** Data Bank 已按相似度、阈值与预算筛选的本地资料命中。 */
	dataBankHits?: ReadonlyArray<DataBankHit>;
	/** 长期记忆库：按最近对话召回后注入系统提示，弥补压缩丢失的细节。 */
	memories?: ReadonlyArray<MemoryEntry>;
	/** 单次请求最多注入的记忆条数（默认 5）。 */
	memoryLimit?: number;
	/** 状态摘要的版本化选项（Web 版用于过滤私密穿着槽位与衣柜条目）。 */
	stateSummaryOptions?: StateSummaryOptions;
	/** 实际随请求发送的工具声明（用于统计工具定义 token）。 */
	toolDefinitions?: ReadonlyArray<StateToolSchema>;
	/** 模型上下文窗口（tokens）；未知或省略时占用百分比为 null。 */
	contextWindow?: number | null;
}

/** 上下文管道的结构化输出。 */
export interface ContextBundle {
	/** 最终系统消息：基础提示 + 状态摘要 + 世界信息命中。 */
	systemMessage: string;
	/** 可直接发给 OpenAI-compatible API 的消息数组。 */
	messages: ChatMessage[];
	stateSummary: string;
	worldInfoHits: WorldInfoHit[];
	/** 处理后的历史（可能含压缩占位）。 */
	history: ChatMessageView[];
	compressedCount: number;
	searchResults: SearchResult[];
	/** 本次实际注入的 Data Bank 命中（供 UI 检查来源与分数）。 */
	dataBankHits: DataBankHit[];
	/** 本次实际召回注入的记忆条目（供 UI 标记使用情况）。 */
	recalledMemories: MemoryEntry[];
	/** 记忆召回诊断：冲突抑制与过期条目，供本地监控与调试视图排查误注入。 */
	memoryDiagnostics: MemoryRecallDiagnostics;
	/** 本次实际组装上下文的分类 token 统计；旧上下文可能缺失，可用 resolveContextBreakdown 回退。 */
	breakdown?: ContextBreakdown;
}

/** 默认角色扮演系统提示模板。 */
export function defaultSystemPrompt(name: string): string {
	return (
		`你是「${name}」，一名生活在虚拟学园中的角色。请以沉浸式角色扮演回应：\n` +
		`- 始终以角色身份说话，绝不承认自己是 AI 或模型。\n` +
		`- 下列【当前状态】是事实约束：穿着、地点、时间、日程与属性不得违背。\n` +
		`- 使用自然、简短的口语，符合角色年龄与性格。`
	);
}

/**
 * 组装五段提示词为系统提示正文：
 * 系统提示词（回复规则）打底，依次追加人物 / 用户认知 / 世界观 / 风格。
 * 系统提示词留空时回退到 defaultSystemPrompt；其余字段留空不注入。
 */
/**
 * 把五段提示词拆成「系统提示词」与「角色/世界设定扩展段」两部分，
 * 供上下文组装拼接并分别计入分类统计；拼接结果与 buildBaseSystemPrompt 完全一致。
 */
export function buildBaseSystemPromptParts(
	name: string,
	prompts: PromptSections = {}
): { systemPrompt: string; characterWorldbook: string } {
	const base = prompts.systemPrompt?.trim() || defaultSystemPrompt(name);
	const sections: Array<{ title: string; content: string }> = [
		{ title: '【人物提示词】', content: prompts.characterPrompt ?? '' },
		{ title: '【用户提示词】', content: prompts.userPrompt ?? '' },
		{ title: '【世界观提示词】', content: prompts.worldPrompt ?? '' },
		{ title: '【风格提示词】', content: prompts.stylePrompt ?? '' }
	];
	const custom = sections
		.map((section) => ({ ...section, content: section.content.trim() }))
		.filter((section) => section.content !== '')
		.map((section) => section.title + '\n' + section.content);
	return {
		systemPrompt: base,
		characterWorldbook: custom.join('\n\n')
	};
}

export function buildBaseSystemPrompt(name: string, prompts: PromptSections = {}): string {
	const parts = buildBaseSystemPromptParts(name, prompts);
	return parts.characterWorldbook !== ''
		? `${parts.systemPrompt}\n\n${parts.characterWorldbook}`
		: parts.systemPrompt;
}

/** 状态工具使用说明：让模型知道它可以主动调用工具更新剧情状态。 */
export function buildToolGuidance(): string {
	return [
		'【工具使用】',
		'你必须在剧情中主动调用工具来同步状态，不允许只口头描述或假设状态已变化：',
		'- 调用时机：当剧情需要状态变化时，先发出 tool_calls、收到工具反馈后再写正文；正文中描述的状态变化必须与工具调用结果一致；',
		'- 允许一次回复并行发出多个工具调用（如同时推进时间 + 换装 + 改地点），不必逐个等待；',
		'- 只要剧情暗示时间流逝（排队、等待、赶路、闲聊、用餐、入夜等）→ 立即调用 advance_time 推进到合理时刻；',
		'- 离开某地或到达新地点 → 立即调用 goto_location（优先从【已知地点】中选择）；',
		'- 穿上/脱下衣物 → 立即调用 set_outfit（必须从【衣柜】中选择，item 用精确名称；用「无」表示脱掉；配饰是多件列表，slot=配饰 可逐件添加、action=remove 移除指定一件）；',
		'- 属性发生变化 → 立即调用 set_attribute。',
		'- 工具调用必须通过 tool_calls 字段发出并带完整参数（advance_time 给 minutes、goto_location 给地点名、set_outfit 给 slot+item、set_attribute 给 key+value）；',
		'- 思考过程（reasoning）里写「我要调用 xxx」不算数：决定调用后立即在本次回复中发出结构化的 tool_calls。',
		'- 禁止把工具调用写成纯文本或 JSON 放在正文里（如 {"tool":"..."}）：正文只写台词/旁白，调用一律走 tool_calls 字段。',
		'- 未调用工具 = 状态未同步：正文中描述的时间/地点/穿着/属性变化若没有对应 tool_calls，将被视为剧情事实错误；',
		'每次调用工具都会立即生效并返回反馈；「我这就去」「过了几分钟」这类表述不算数，必须真的发出 tool_calls。'
	].join('\n');
}

/** 用户发言中的时间流逝信号（每轮提醒的针对性提示触发条件）。 */
const TIME_FLOW_HINT_PATTERNS: readonly RegExp[] = [
	/过了一?段时间|过了一?会儿|过了(?:很久|好久|许久|一阵子)/,
	/等了|等待|排队|赶路|耽误了/,
	/已经(?:是)?(?:下午|傍晚|晚上|入夜|深夜|凌晨|中午|黄昏|天黑)/,
	/过了?(?:一|两|几|\d+)?\s*(?:分钟|小时|钟头)/,
	/(?:一|两|几|\d+)\s*(?:分钟|小时|钟头)/,
	/(?:起床|睡觉|睡醒|晚安|早上好|中午好|放学|下课|午休|天黑了)/,
	/(?:快进|快转|跳到|来到|到了|已是|已经是|到了第)?(?:第二天|次日|隔天|过了一天|过了一夜|新的一天)/,
	/(?:快进|快转|跳到)(?:到)?(?:了)?(?:第?[一二三四五六日天]\s*天)?\s*(?:早上|上午|中午|下午|傍晚|晚上|凌晨|深夜|清晨)/,
	/天亮了|天亮|晨曦|黄昏|入夜|夜深/
];

/** 用户发言中的地点变化信号。 */
const LOCATION_HINT_PATTERNS: readonly RegExp[] = [
	/(?:去|回|离开|前往|来到|到达|出发|走出|走进|进了|去了|回家了?|回宿舍|回学校)/,
	/(?:到|去)(?:了)?(?:学校|教室|食堂|宿舍|图书馆|操场|游泳馆|家|商场|商店|超市|公园|医院|车站|咖啡|电影院|天台|走廊|校门)/,
	/(?:到了|赶到|冲向|跑向|走向|走回|回到|离开)(?:了)?/
];

/** 用户发言中的穿着变化信号。 */
const OUTFIT_HINT_PATTERNS: readonly RegExp[] = [
	/(?:穿上|脱下|脱掉|换上|换下|换掉|穿好|披上|系上|戴上|摘下|没穿|光着|不穿|穿着|衣服|衬衫|裙子|外套|袜子|鞋子|帽子|内衣|内裤|泳衣|校服|制服|睡衣)/,
	/(?:换了|脱了|穿了|换了衣服|换衣服|衣衫|裤子|上衣|围巾|领带|手套|耳环|项链|发卡|发带|腰带)/
];

/**
 * 每轮工具提醒（对齐 opencode 的逐轮 system-reminder 做法）：
 * 启用状态工具时，在每次请求注入一段简短提醒，让模型在输出正文前
 * 先判断本段剧情是否需要同步状态；当用户发言命中明确的状态信号
 * （时间流逝 / 地点变化 / 穿着变化）时，追加对应工具的针对性提醒。
 * 采用确定性关键词判断（非 LLM），避免额外请求与误判扩散。
 */
export function buildPerTurnToolReminder(lastUserContent: string | undefined): string {
	const hints: string[] = [];
	if (lastUserContent !== undefined && lastUserContent.trim() !== '') {
		if (TIME_FLOW_HINT_PATTERNS.some((pattern) => pattern.test(lastUserContent))) {
			hints.push(
				'- 本次发言可能涉及时间流逝或时段变化：如果剧情确实发生了时间流逝，请调用 advance_time（minutes 为具体分钟数）后再输出正文；'
			);
		}
		if (LOCATION_HINT_PATTERNS.some((pattern) => pattern.test(lastUserContent))) {
			hints.push(
				'- 本次发言可能涉及地点变化：如果剧情确实发生了地点变化，请调用 goto_location（优先从【已知地点】中选择）后再输出正文；'
			);
		}
		if (OUTFIT_HINT_PATTERNS.some((pattern) => pattern.test(lastUserContent))) {
			hints.push(
				'- 本次发言可能涉及穿着变化：如果剧情确实发生了穿着变化，请调用 set_outfit（item 用【衣柜】中的精确名称，「无」表示脱掉）后再输出正文；'
			);
		}
	}
	return [
		'<system-reminder>',
		'本消息是状态同步提醒，不属于剧情内容：',
		'- 输出正文前，先判断本段剧情是否发生了时间流逝、地点变化、穿着变化或属性变化；',
		'- 关键词命中只是提醒你复核，不代表状态一定变化：只有确认剧情确实发生了时间/地点/穿着/属性变化时，才必须先在本次回复中发出对应的工具调用（tool_calls），收到工具反馈后再输出正文；',
		'- 只口头描述状态变化而不调用工具，视为未完成状态同步，正文中的状态描述将与实际状态不一致。',
		...hints,
		'</system-reminder>'
	].join('\n');
}

/**
 * 世界时间元数据使用说明：注入系统提示，防止模型把【世界时间：…】标注
 * 当作台词、旁白而在回复中复述或模仿。
 */
export const TIME_MARKER_GUIDANCE =
	'对话消息中形如【世界时间：周一 09:00】的标注是剧情时间元数据，' +
	'用于帮助你感知每条消息发生的时刻，不是台词、旁白或输出格式；' +
	'回复正文中严禁出现【世界时间：…】或（周X HH:MM）等任何时间标注格式，' +
	'需要表达时刻时用自然叙述（如「已经中午了」），并配合 advance_time 工具推进世界时间。';

interface PromptInjection {
	boundary: number;
	order: number;
	priority: number;
	sequence: number;
	messages: ContextMessageSegment[];
}

/** 深度按最终发送消息计算，先统一解析插入点，避免彼此挤动深度。 */
function injectPromptMessages(
	messages: ContextMessageSegment[],
	injections: ReadonlyArray<PromptInjection>
): ContextMessageSegment[] {
	if (injections.length === 0) {
		return messages;
	}
	const groups = new Map<number, PromptInjection[]>();
	for (const injection of injections) {
		const boundary = Math.max(0, Math.min(messages.length, injection.boundary));
		const group = groups.get(boundary) ?? [];
		group.push(injection);
		groups.set(boundary, group);
	}
	const result: ContextMessageSegment[] = [];
	let cursor = 0;
	for (const boundary of [...groups.keys()].sort((a, b) => a - b)) {
		result.push(...messages.slice(cursor, boundary));
		const group = groups.get(boundary)!;
		group.sort((a, b) => a.order - b.order || b.priority - a.priority || a.sequence - b.sequence);
		for (const injection of group) {
			result.push(...injection.messages);
		}
		cursor = boundary;
	}
	result.push(...messages.slice(cursor));
	return result;
}

/** 计算 ST 风格插入边界：depth 0 在末尾，depth N 距末尾 N 条消息。 */
function insertionBoundary(
	messageCount: number,
	depth: unknown,
	position: unknown,
	fallbackDepth: number
): number {
	const normalizedDepth = Math.min(messageCount, normalizeInsertionDepth(depth, fallbackDepth));
	const boundary = messageCount - normalizedDepth;
	return normalizeInsertionPosition(position) === 'after' ? boundary + 1 : boundary;
}

/** 解析角色卡示例对话；没有说话人标记时作为一条系统示例保留。 */
export function parseExampleDialogue(source: string, characterName: string): ChatMessage[] {
	const blocks = source
		.replace(/\r\n?/g, '\n')
		.split(/(?:^|\n)\s*<START>\s*/i)
		.map((block) => block.trim())
		.filter((block) => block !== '');
	const result: ChatMessage[] = [];
	for (const block of blocks) {
		const parsed: ChatMessage[] = [];
		for (const line of block.split('\n')) {
			const speaker = line.match(/^\s*(\{\{\s*(?:char|user)\s*\}\})\s*[:：]\s?(.*)$/i);
			if (speaker === null) {
				if (parsed.length > 0) {
					const last = parsed[parsed.length - 1]!;
					last.content += `\n${line}`;
				} else {
					parsed.push({ role: 'system', content: line });
				}
				continue;
			}
			const macro = speaker[1]!.replace(/\s+/g, '').toLowerCase();
			const role = macro === '{{char}}' ? 'assistant' : 'user';
			const content = speaker[2]!
				.replace(/\{\{\s*char\s*\}\}/gi, characterName)
				.replace(/\{\{\s*user\s*\}\}/gi, '用户');
			const previous = parsed[parsed.length - 1];
			if (previous?.role === role) {
				previous.content += `\n${content}`;
			} else {
				parsed.push({ role, content });
			}
		}
		if (parsed.length === 1 && parsed[0]!.role === 'system') {
			parsed[0]!.content = `【示例对话】\n${parsed[0]!.content}`;
		}
		result.push(...parsed);
	}
	return result;
}

/**
 * 组装上下文：
 * 1) 世界信息关键词触发；
 * 2) 状态摘要注入；
 * 3) 历史压缩；
 * 4) 作者注释、历史后指令与示例对话按最终请求深度插入。
 */
export function buildContext(input: ContextPipelineInput): ContextBundle {
	// 只展示不给模型的消息（如 /help）不参与历史与世界信息触发。
	const contextConversation = excludeFromContext(input.conversation);
	const name =
		(input.characterName && input.characterName.trim()) ||
		(typeof input.state.attributes.name === 'string' ? input.state.attributes.name : '角色');
	const stateSummary = summarizeState(input.state, input.stateSummaryOptions);
	const historyResult: HistoryResult = prepareHistory(
		contextConversation,
		input.historyOptions ?? { maxMessages: 20 }
	);
	const worldInfoHits = findWorldInfoHits(
		contextConversation.map((message) => message.content),
		input.worldInfo,
		input.worldInfoOptions
	);
	const memoryRecall = recallMemoriesDetailed(
		input.memories ?? [],
		[...contextConversation.map((message) => message.content), stateSummary],
		input.memoryLimit ?? DEFAULT_MEMORY_INJECT_LIMIT
	);
	const recalledMemories = memoryRecall.entries;
	const searchResults = [...(input.searchResults ?? [])];
	const dataBankHits = [...(input.dataBankHits ?? [])];
	const lastUserMessage = [...contextConversation]
		.reverse()
		.find((message) => message.role === 'user');

	const systemWorldInfoHits = worldInfoHits.filter(
		(hit) => hit.position === 'system' && hit.injectedContent !== ''
	);
	const worldInfoBlock =
		systemWorldInfoHits.length > 0
			? `\n【世界设定】\n${systemWorldInfoHits.map((hit) => `- ${hit.injectedContent}`).join('\n')}`
			: '';
	const memoryNotices: string[] = [];
	if (memoryRecall.diagnostics.conflicts.length > 0) {
		memoryNotices.push(
			`检测到 ${memoryRecall.diagnostics.conflicts.length} 组冲突记忆，已仅注入优先条目，请勿把被抑制的旧事实视为当前设定。`
		);
	}
	if (memoryRecall.diagnostics.expiredIds.length > 0) {
		memoryNotices.push(`${memoryRecall.diagnostics.expiredIds.length} 条记忆已过期，未注入。`);
	}
	const memoryBlock =
		recalledMemories.length > 0 || memoryNotices.length > 0
			? `\n【长期记忆】\n${recalledMemories
					.map((entry) => `- [${entry.category}] ${entry.content}`)
					.join(
						'\n'
					)}${recalledMemories.length > 0 ? '\n以上是角色过往经历中值得记住的事实，剧情需要时自然引用，不要生硬复述。' : ''}${memoryNotices.length > 0 ? `\n${memoryNotices.join('\n')}` : ''}`
			: '';
	const basePromptParts = buildBaseSystemPromptParts(name, {
		systemPrompt: input.systemPrompt,
		characterPrompt: input.characterPrompt,
		userPrompt: input.userPrompt,
		worldPrompt: input.worldPrompt,
		stylePrompt: input.stylePrompt
	});
	const searchBlock =
		searchResults.length > 0
			? `\n【网络搜索结果】\n${searchResults
					.map((result) => `- ${result.title}：${result.snippet}（${result.url}）`)
					.join('\n')}`
			: '';
	const dataBankBlock = formatDataBankInjection(dataBankHits);
	const toolBlock = input.enableStateTools === true ? `\n\n${buildToolGuidance()}` : '';
	// 每轮工具提醒默认附在最后一条用户消息里（对齐 opencode：提醒紧贴本次发言，
	// 模型读到最新输入时注意力最强）；仅当上下文没有用户消息时回退到系统提示。
	const reminderText =
		input.enableStateTools === true ? buildPerTurnToolReminder(lastUserMessage?.content) : '';
	const turnReminderBlock =
		reminderText !== '' && lastUserMessage === undefined ? `\n\n${reminderText}` : '';
	const feedbackBlock =
		input.toolFeedback !== undefined && input.toolFeedback.trim() !== ''
			? `\n\n${input.toolFeedback.trim()}`
			: '';
	const systemSegments: ContextTextSegment[] = [
		{ category: 'systemPrompt', text: basePromptParts.systemPrompt }
	];
	if (basePromptParts.characterWorldbook !== '') {
		systemSegments.push(
			{ category: 'other', text: '\n\n' },
			{ category: 'characterWorldbook', text: basePromptParts.characterWorldbook }
		);
	}
	systemSegments.push({ category: 'other', text: '\n\n' });
	systemSegments.push({ category: 'characterWorldbook', text: stateSummary });
	if (worldInfoBlock !== '') {
		systemSegments.push({ category: 'characterWorldbook', text: worldInfoBlock });
	}
	if (memoryBlock !== '') {
		systemSegments.push({ category: 'longTermMemory', text: memoryBlock });
	}
	if (searchBlock !== '') {
		systemSegments.push({ category: 'other', text: searchBlock });
	}
	if (dataBankBlock !== '') {
		systemSegments.push({ category: 'dataBank', text: dataBankBlock });
	}
	if (toolBlock !== '') {
		systemSegments.push({ category: 'tools', text: toolBlock });
	}
	if (turnReminderBlock !== '') {
		systemSegments.push({ category: 'tools', text: turnReminderBlock });
	}
	if (feedbackBlock !== '') {
		systemSegments.push({ category: 'tools', text: feedbackBlock });
	}
	systemSegments.push(
		{ category: 'other', text: '\n\n' },
		{ category: 'systemPrompt', text: TIME_MARKER_GUIDANCE }
	);
	const systemMessage = systemSegments.map((segment) => segment.text).join('');
	const taggedMessages: ContextMessageSegment[] = [];
	for (const message of historyResult.messages) {
		// 分段消息（AI 一轮回复）：把思考/正文合并回 assistant 消息、工具调用还原为
		// 系统反馈，保持与旧落库一致的发送结构（assistant + 【工具调用】system）。
		if (
			message.role === 'assistant' &&
			message.segments !== undefined &&
			message.segments.length > 0
		) {
			for (const expanded of expandSegmentedMessage(message)) {
				taggedMessages.push({
					message: expanded,
					category: expanded.role === 'tool' || expanded.content.startsWith('【工具调用】')
						? 'tools'
						: 'conversationHistory'
				});
			}
			continue;
		}
		const chatMessage: ChatMessage = {
			role: message.role,
			content: message.protocolContent ?? message.content,
			...(message.worldTime !== undefined ? { worldTime: message.worldTime } : {}),
			...(message.role === 'assistant' && message.reasoningDetails !== undefined
				? { reasoningDetails: message.reasoningDetails }
				: {}),
			// DeepSeek V4 思考模式要求历史中的 assistant 消息尽量带 reasoning_content
			// （部分部署对缺失字段会续答异常）；把落库的思考原样回传，非 DeepSeek 端点忽略。
			...(message.role === 'assistant' && message.thinking !== undefined
				? { reasoning: message.thinking }
				: {})
		};
		const category: ContextBreakdownCategory =
			chatMessage.role === 'tool' || chatMessage.content.startsWith('【工具调用】')
				? 'tools'
				: 'conversationHistory';
		taggedMessages.push({ message: chatMessage, category });
	}
	// 把每轮提醒附到请求中的最后一条用户消息（仅影响本次发送，不落库）。
	if (reminderText !== '' && lastUserMessage !== undefined) {
		let lastUserIndex = -1;
		for (let index = taggedMessages.length - 1; index >= 0; index -= 1) {
			if (taggedMessages[index]!.message.role === 'user') {
				lastUserIndex = index;
				break;
			}
		}
		if (lastUserIndex !== -1) {
			const entry = taggedMessages[lastUserIndex]!;
			const target = entry.message;
			const baseChunks: ContextTextSegment[] =
				entry.chunks !== undefined && entry.chunks.length > 0
					? [...entry.chunks]
					: [
							{
								category: entry.category ?? 'conversationHistory',
								text: target.content
							}
						];
			taggedMessages[lastUserIndex] = {
				...entry,
				message: {
					...target,
					content: `${target.content}\n\n${reminderText}`
				},
				chunks: [...baseChunks, { category: 'tools', text: `\n\n${reminderText}` }]
			};
		}
	}

	const injections: PromptInjection[] = [];
	let sequence = 0;
	const addInjection = (
		content: string | null | undefined,
		enabled: boolean | undefined,
		title: string,
		depth: unknown,
		position: unknown,
		order: unknown,
		fallbackDepth: number,
		category: ContextBreakdownCategory,
		priority = 0,
		messageList?: ChatMessage[]
	): void => {
		if (enabled === false) {
			return;
		}
		const text = content?.trim() ?? '';
		const injectedMessages: ContextMessageSegment[] =
			messageList !== undefined
				? messageList.map((message) => ({ message, category }))
				: text === ''
					? []
					: [
							{
								message: { role: 'system' as const, content: `${title}\n${text}` },
								category
							}
						];
		if (injectedMessages.length === 0) {
			return;
		}
		injections.push({
			boundary: insertionBoundary(taggedMessages.length, depth, position, fallbackDepth),
			order: normalizeInsertionOrder(order),
			priority,
			sequence: sequence++,
			messages: injectedMessages
		});
	};
	addInjection(
		input.creatorNotes,
		input.creatorNotesEnabled,
		'【作者注释】',
		input.creatorNotesDepth,
		input.creatorNotesPosition,
		input.creatorNotesOrder,
		DEFAULT_CREATOR_NOTES_DEPTH,
		'authorNotesExamples'
	);
	addInjection(
		input.postHistoryInstructions,
		input.postHistoryInstructionsEnabled,
		'【历史后指令】',
		input.postHistoryInstructionsDepth,
		input.postHistoryInstructionsPosition,
		input.postHistoryInstructionsOrder,
		DEFAULT_POST_HISTORY_DEPTH,
		'authorNotesExamples'
	);
	addInjection(
		input.mesExample,
		input.mesExampleEnabled,
		'【示例对话】',
		input.mesExampleDepth,
		'before',
		input.mesExampleOrder,
		DEFAULT_EXAMPLE_DEPTH,
		'authorNotesExamples',
		0,
		parseExampleDialogue(input.mesExample ?? '', name)
	);
	for (const hit of worldInfoHits) {
		if (hit.position === 'system' || hit.injectedContent === '') {
			continue;
		}
		addInjection(
			hit.injectedContent,
			true,
			'【世界设定】',
			hit.insertionDepth,
			hit.position,
			hit.insertionOrder,
			DEFAULT_CREATOR_NOTES_DEPTH,
			'characterWorldbook',
			hit.priority
		);
	}
	const injectedMessages = injectPromptMessages(taggedMessages, injections);
	const messages = injectedMessages.map((entry) => entry.message);
	const breakdown = computeContextBreakdown({
		systemSegments,
		messages: injectedMessages,
		toolDefinitions: input.toolDefinitions ?? [],
		contextWindow: input.contextWindow ?? null
	});

	return {
		systemMessage,
		messages,
		stateSummary,
		worldInfoHits,
		history: historyResult.messages,
		compressedCount: historyResult.compressedCount,
		searchResults,
		dataBankHits,
		recalledMemories,
		memoryDiagnostics: memoryRecall.diagnostics,
		breakdown
	};
}

/**
 * 把一条分段 assistant 消息展开为发送给 LLM 的消息序列：
 * - 工具调用段还原为系统反馈消息（格式与旧落库一致），供模型感知状态已更新；
 * - 最后一次工具调用之后的正文段作为最终 assistant 正文（思考段合并挂 reasoning）；
 * - 工具调用之前的中间叙事（「假正文」）不发送：它与最终正文高度相似，
 *   以 assistant「自己的话」回传会让模型学到重复表达、引发复述/车轱辘
 *   （repetition degeneration）；状态变更事实已由工具反馈承载。
 * 世界时间标注与原实现一致：跟随消息注入。
 */
function expandSegmentedMessage(message: ChatMessageView): ChatMessage[] {
	const result: ChatMessage[] = completedToolTurns(message.toolTurns ?? []);
	const segments = message.segments ?? [];
	const worldTime = message.worldTime;
	let lastToolIndex = -1;
	segments.forEach((segment, index) => {
		if (segment.kind === 'tool') {
			lastToolIndex = index;
		}
	});
	const reasoningParts: string[] = [];
	const finalTexts: string[] = [];
	segments.forEach((segment, index) => {
		if (segment.kind === 'thinking') {
			reasoningParts.push(segment.content);
		} else if (segment.kind === 'tool') {
			if (result.length === 0) {
				result.push({
					role: 'system',
					content: `【工具调用】${segment.toolName ?? ''}：${segment.content}`,
					...(worldTime !== undefined ? { worldTime } : {})
				});
			}
		} else if (index > lastToolIndex && segment.content.trim() !== '') {
			finalTexts.push(segment.content);
		}
	});
	let text = finalTexts.join('\n');
	// 消息以工具段收尾（如状态确认后追加的工具反馈）时拆不出最终正文：
	// 回退保留全部正文，任何情况不丢内容。
	if (text.trim() === '' && lastToolIndex >= 0) {
		text = segments
			.filter((segment) => segment.kind === 'text' && segment.content.trim() !== '')
			.map((segment) => segment.content)
			.join('\n');
	}
	const reasoning = reasoningParts.map((part) => part.trim()).filter((part) => part !== '');
	if (text.trim() !== '' || reasoning.length > 0) {
		result.push({
			role: 'assistant',
			content: message.protocolContent ?? text,
			...(worldTime !== undefined ? { worldTime } : {}),
			...(reasoning.length > 0 ? { reasoning: reasoning.join('\n\n') } : {}),
			...(message.reasoningDetails !== undefined
				? { reasoningDetails: message.reasoningDetails }
				: {})
		});
	}
	return result;
}
