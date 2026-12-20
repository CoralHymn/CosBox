<script lang="ts">
	import { onMount } from 'svelte';
	import { ChevronLeft, ChevronRight, Ellipsis } from '@lucide/svelte';
	import type {
		ChatMessageView,
		ClothingItem,
		ConfigPatch,
		MessageSegment,
		StatePatch,
		WorldInfoEntry
	} from '../lib/core/types';
	import { formatWorldTime } from '../lib/core/state';
	import {
		buildBaseSystemPrompt,
		buildContext,
		DEFAULT_MEMORY_INJECT_LIMIT,
		type ContextBundle,
		type ContextPipelineInput,
		type PromptSections
	} from '../lib/context/pipeline';
	import { summarizeState } from '../lib/context/state-summary';
	import { KvRepository } from '../lib/db/kv-repo';
	import { MemoryRepository } from '../lib/db/memory-repo';
	import { getDb } from '../lib/db/schema';
	import { SnapshotRepository } from '../lib/db/snapshot-repo';
	import { WorldInfoRepository } from '../lib/db/world-info-repo';
	import {
		buildCharaCardV3,
		mapCardToCosBox,
		parseCharaCard,
		serializeCharaCard
	} from '../lib/import-export/chara-card-v3';
	import { parseConfigPart, serializeConfigPart } from '../lib/import-export/config-transfer';
	import { parseWorkspace, type WorkspaceData } from '../lib/import-export/workspace';
	import {
		ChatService,
		formatToolArguments,
		type DebugPromptView,
		type PromptPreviewResult
	} from '../lib/llm/chat-service';
	import {
		DEFAULT_COMPACT_THRESHOLD,
		DEFAULT_KEEP_RECENT,
		type CompactionState
	} from '../lib/llm/compaction';
	import { DemoLlmClient } from '../lib/llm/demo-provider';
	import {
		buildImportPatch,
		GeneratorService,
		itemKeyFor,
		KIND_LABELS,
		type GeneratedItem,
		type GenerationRequest,
		type GenerationResult,
		type GeneratorKind
	} from '../lib/llm/generator';
	import { estimateMessagesTokens, resolveContextWindow } from '../lib/llm/model-info';
	import { extractMemoriesFromConversation } from '../lib/memory/extract';
	import type { ExtractedMemory, MemoryEntry } from '../lib/memory/types';
	import { sanitizeAssistantText } from '../lib/llm/message-time';
	import { OpenAiCompatibleClient } from '../lib/llm/openai-client';
	import { findProviderPreset } from '../lib/llm/providers';
	import { resolveServiceConfig } from '../lib/llm/model-services';
	import { fetchModelList, testConnection, type FetchedModel } from '../lib/llm/model-service';
	import type { DecisionDebugView } from '../lib/llm/state-decision';
	import { buildStateTools, isToolErrorOutput, type ExecutedToolCall } from '../lib/llm/state-tools';
	import type { LlmConfig, ToolCall, TokenUsage } from '../lib/llm/types';
	import { SyncService, type SyncResult } from '../lib/sync/sync-service';
	import type { SyncSettings } from '../lib/sync/types';
	import { applyThemeToDocument, type ThemeConfig } from '../lib/theme/theme';
	import {
		getEditionRules,
		isWardrobeItemHidden,
		stateSummaryOptionsFor
	} from '../lib/platform/edition';
	import { checkForUpdate, isTauri } from '../lib/platform/updater';
	import { createHistoryBackSync } from '../lib/platform/back-nav';
	import { rebuildFromNodes } from '../lib/core/snapshot';
	import { createInitialState } from '../lib/core/state';
	import type { SearchResult } from '../lib/search/types';
	import { WebSearchClient } from '../lib/search/search-client';
	import type { AppProfile } from '../lib/stores/settings.svelte';
	import { CharacterManager } from '../lib/manager/character-manager';
	import { applySlashCommand, parseSlashCommand, type SlashCommand } from '../lib/utils/slash';
	import { createCharacterSession } from '../lib/stores/character.svelte';
	import { createContextUsageStore } from '../lib/stores/context-usage.svelte';
	import { createMemoryStore } from '../lib/stores/memory.svelte';
	import { createMetricsStore } from '../lib/stores/metrics.svelte';
	import { createSettingsStore } from '../lib/stores/settings.svelte';
	import { createToasts, type TabId } from '../lib/stores/ui.svelte';
	import { createWorldInfoStore } from '../lib/stores/world-info.svelte';
	import { downloadBytes, downloadTextFile } from '../lib/utils/download';
	import { createScopeKv } from '../lib/db/scoped-kv';
	import { WorkspaceScope } from '../lib/db/workspace-scope';
	import { WorkspaceRegistry } from '../lib/workspace/workspace-registry';
	import { WorkspaceService } from '../lib/workspace/workspace-service';
	import {
		DEMO_CHIPS,
		DEMO_HIDDEN_KEY,
		demoChipDone,
		ensureDemoWorkspace,
		type DemoDockModel,
		type DemoTourStep
	} from '../lib/workspace/demo';
	import type { WorkspaceMeta, WorkspaceAvatar } from '../lib/workspace/types';
	import {
		PRIMARY_NAV,
		SECONDARY_NAV,
		SETTINGS_GROUPS,
		SETTINGS_SECTIONS,
		TAB_META,
		primaryForTab,
		type CommandItem,
		type InspectorTab,
		type PrimaryId,
		type SettingsSectionId
	} from '../lib/nav';
	import AppRail from '../lib/components/AppRail.svelte';
	import AvatarEditor from '../lib/components/AvatarEditor.svelte';
	import ChatPanel from '../lib/components/ChatPanel.svelte';
	import CharacterProfilePanel from '../lib/components/CharacterProfilePanel.svelte';
	import CommandPalette from '../lib/components/CommandPalette.svelte';
	import DemoIntro from '../lib/components/DemoIntro.svelte';
	import DemoTour from '../lib/components/DemoTour.svelte';
	import DemoVersionCue from '../lib/components/DemoVersionCue.svelte';
	import Icon from '../lib/components/Icon.svelte';
	import ImportExportPanel from '../lib/components/ImportExportPanel.svelte';
	import Inspector from '../lib/components/Inspector.svelte';
	import LocationsPanel from '../lib/components/LocationsPanel.svelte';
	import MemoryPanel from '../lib/components/MemoryPanel.svelte';
	import MonitorPanel from '../lib/components/MonitorPanel.svelte';
	import PromptPanel from '../lib/components/PromptPanel.svelte';
	import SchedulePanel from '../lib/components/SchedulePanel.svelte';
	import SettingsModal from '../lib/components/SettingsModal.svelte';
	import SettingsPanel from '../lib/components/SettingsPanel.svelte';
	import StatePanel from '../lib/components/StatePanel.svelte';
	import Toasts from '../lib/components/Toasts.svelte';
	import VersionPanel from '../lib/components/VersionPanel.svelte';
	import WardrobePanel from '../lib/components/WardrobePanel.svelte';
	import WorldInfoPanel from '../lib/components/WorldInfoPanel.svelte';
	import WorkspaceHome from '../lib/components/WorkspaceHome.svelte';
	import WorkspaceListHome from '../lib/components/WorkspaceListHome.svelte';
	import WorkspaceModal from '../lib/components/WorkspaceModal.svelte';
	import WorkspaceSidebar from '../lib/components/WorkspaceSidebar.svelte';
	import MobileFeatureDrawer from '../lib/components/MobileFeatureDrawer.svelte';
	import MobileWorkspaceDrawer from '../lib/components/MobileWorkspaceDrawer.svelte';
	import Titlebar from '../lib/components/Titlebar.svelte';

	/** 自动记忆提取的固定触发阈值：累计 N 条新对话消息后提取一次（用户/角色各算一条）。 */
	const AUTO_MEMORY_EXTRACT_EVERY_MSGS = 10;

	const db = getDb();
	const kv = new KvRepository(db);
	/** 当前工作区定位器：三表仓储按它过滤，切换工作区 = set + 重载。 */
	const scope = new WorkspaceScope();
	const scopedKv = createScopeKv(kv, scope);
	const snapshotRepo = new SnapshotRepository(db, scope);
	const manager = new CharacterManager({
		snapshots: snapshotRepo,
		kv: scopedKv
	});
	const contextUsage = createContextUsageStore(scopedKv);
	const memoryRepo = new MemoryRepository(db, scope);
	const memoryStore = createMemoryStore(memoryRepo);
	const metrics = createMetricsStore(kv);
	const session = createCharacterSession(manager);
	const settings = createSettingsStore(kv, scopedKv);
	const worldInfoRepo = new WorldInfoRepository(db, scope);
	const worldInfo = createWorldInfoStore(worldInfoRepo);
	const syncService = new SyncService(scopedKv);
	const workspaces = new WorkspaceRegistry(kv);
	const workspaceService = new WorkspaceService({
		registry: workspaces,
		scope,
		snapshots: snapshotRepo,
		worldInfo: worldInfoRepo,
		memories: memoryRepo,
		kv,
		manager,
		onSwitched: () => reloadStoresAfterSwitch()
	});
	const toasts = createToasts();
	const demoClient = new DemoLlmClient();
	const openAiClient = new OpenAiCompatibleClient();
	const searchClient = new WebSearchClient();

	/** 版本规则在运行时解析一次，供界面、工具与上下文管道共用。 */
	const editionRules = getEditionRules();
	const editionSummaryOptions = stateSummaryOptionsFor(editionRules);
	const editionStateTools = buildStateTools(editionRules);

	let tab = $state<TabId>('chat');
	/**
	 * Tauri 桌面版（非 Android WebView）：渲染自定义标题栏（窗口控制 + 工作区切换器）；
	 * Web 桌面保留顶部状态栏 .header。
	 */
	const tauriDesktop = isTauri() && !navigator.userAgent.includes('Android');
	/** 首访示例剧本只在 Web（含 Android Tauri）启用；Tauri 桌面端不播种、不引导、不展示演示 Dock/Cue。 */
	const demoFeaturesEnabled = !tauriDesktop;
	/** 是否处于移动端视口（≤768px）：决定是否渲染移动端外壳。 */
	let isMobile = $state(false);
	/** 移动端首屏底部标签：会话列表 / 设置菜单 / 全屏设置详情。 */
	let mobileHomeTab = $state<'chat' | 'settings' | 'settings-detail'>('chat');
	/** 移动端未进入工作区时选中的底部主导航（对话/角色/世界/记忆）。 */
	let mobileLandingPrimary = $state<PrimaryId>('chat');
	/** 移动端聊天页右上角「功能菜单」抽屉是否打开。 */
	let mobileFeatureOpen = $state(false);
	/** 移动端工作区抽屉是否打开（真实 WorkspaceRegistry 列表）。 */
	let mobileWorkspaceDrawerOpen = $state(false);
	/** 移动端「状态检视器」底部 Sheet 是否打开。 */
	let mobileInspectorOpen = $state(false);
	/** 移动端设置钻取的分组（null = 设置分组菜单）。 */
	let mobileSettingsSection = $state<SettingsSectionId | null>(null);
	/** 正在编辑头像的工作区（null = 未打开编辑器）。 */
	let avatarEditing = $state<WorkspaceMeta | null>(null);
	/** 桌面三栏外壳状态：侧栏、右侧检视器、设置浮层。 */
	let sidebarOpen = $state(true);
	let inspectorOpen = $state(
		typeof window === 'undefined' ? true : window.innerWidth >= 1160
	);
	let inspectorTab = $state<InspectorTab>('state');
	let settingsOpen = $state(false);
	let settingsSection = $state<SettingsSectionId>('model');
	/** 真实命令面板（Ctrl/⌘+K）；与设置浮层互斥。 */
	let commandOpen = $state(false);
	/** 工作区管理弹层是否聚焦「新工作区名称」输入框。 */
	let workspaceModalFocusCreate = $state(false);
	/** 移动端设置分组搜索关键词。 */
	let mobileSettingsQuery = $state('');
	let busy = $state(false);
	let searching = $state(false);
	/** LLM 记忆提取进行中（面板按钮与自动提取共用）。 */
	let memoryExtracting = $state(false);
	/** 最近一次成功提取已覆盖的非系统消息数，避免无新消息时重复调用 LLM。 */
	let lastAutoExtractCount = 0;

	/** 从当前角色档案提取五段提示词，供上下文组装与输入预览复用。 */
	function promptOptionsFromProfile(): PromptSections {
		return {
			systemPrompt: settings.profile.systemPrompt ?? undefined,
			characterPrompt: settings.profile.characterPrompt ?? undefined,
			userPrompt: settings.profile.userPrompt ?? undefined,
			worldPrompt: settings.profile.worldPrompt ?? undefined,
			stylePrompt: settings.profile.stylePrompt ?? undefined
		};
	}

	/**
	 * 导出角色卡时的 system_prompt：仅旧系统提示时保持原值； 一旦填写了人物/用户/世界观/风格等扩展段，则导出五段组装后的完整提示词。
	 */
	function charaCardSystemPrompt(name: string): string | null {
		const profile = settings.profile;
		const hasExtendedPrompt =
			(profile.characterPrompt ?? '').trim() !== '' ||
			(profile.userPrompt ?? '').trim() !== '' ||
			(profile.worldPrompt ?? '').trim() !== '' ||
			(profile.stylePrompt ?? '').trim() !== '';
		if (!hasExtendedPrompt) {
			return profile.systemPrompt?.trim() || null;
		}
		return buildBaseSystemPrompt(name, profile);
	}

	/** 注册表与设置已加载：初始界面（工作区选择）可用。 */
	let booted = $state(false);
	/** 首访示例工作区 id（null = 本次运行没有示例）。 */
	let demoId = $state<string | null>(null);
	/** 开场介绍是否展示（每次打开都展示，直到用户明确关闭预览）。 */
	let showDemoIntro = $state(false);
	/** 功能导览当前站；null = 不在导览。 */
	let tourIndex = $state<number | null>(null);
	/** 演示 Dock 最近一次状态反馈。 */
	let demoNote = $state('');
	/** 自动演示进行中。 */
	let demoAutoRunning = $state(false);
	/** 评委主动跳过演示后不再展示 Dock / 提示。 */
	let demoDismissed = $state(false);
	/** 演示时间线已回退。 */
	let demoRolledBack = $state(false);
	/** 状态变化脉冲：递增后重播预览高亮。 */
	let demoPulse = $state(0);
	/** 已进入某个工作区（主界面显示）；false 时显示工作区选择初始界面。 */
	let entered = $state(false);
	/** 正在进入/切换/创建/复制/删除工作区（禁用相关操作，防竞态）。 */
	let switchingWorkspace = $state(false);
	/** 应用内的工作区管理弹层。 */
	let workspaceModalOpen = $state(false);
	/** 工作区列表的响应式镜像（注册表 subscribe 同步）。 */
	let workspaceList = $state<WorkspaceMeta[]>([]);
	/** 当前工作区 id 的响应式镜像。 */
	let currentWorkspaceId = $state<string | null>(null);
	/** 当前工作区名（导航栏切换器展示）。 */
	let currentWorkspaceName = $state('');
	/** 开发者模式下展示的最近一次发送给 AI 的完整提示词。 */
	let debugPrompt = $state<DebugPromptView | null>(null);
	/** 最近一次请求的上下文包、用量与压缩状态（供侧栏上下文面板展示）。 */
	let lastContext = $state<{
		bundle: ContextBundle | null;
		usage: TokenUsage | null;
		compaction: CompactionState | null;
		/** 压缩时保留的最近完整消息数；重启后由持久化数据恢复。 */
		keptRecent: number;
	}>({
		bundle: null,
		usage: null,
		compaction: null,
		keptRecent: 0
	});
	/** 跨请求延续的压缩状态（摘要 + 边界）；只影响发送给模型的内容。 */
	let compactState = $state<CompactionState | null>(null);
	/** 正在执行手动压缩。 */
	let compacting = $state(false);
	/**
	 * 流式分段草稿：正在生成、尚未落快照的 assistant 分段（思考 / 正文 / 工具调用
	 * 按流中实际顺序排列）；null 表示未在生成。
	 */
	let streamingSegments = $state<MessageSegment[] | null>(null);
	/**
	 * 后处理阶段文案（补调重试/状态判断/确认等）：正文已输出后仍可见
	 * 「AI 还在做什么」；null 表示无进行中的后处理。
	 */
	let streamingPhase = $state<string | null>(null);
	/** 当前生成任务的取消控制器（发送按钮在 busy 时变为「停止」）。 */
	let abortController: AbortController | null = null;
	/** 最近消息日志：从最近一次用户发言开始实时记录，再次发言时重置。 */
	let recentLog = $state('');
	/** 本次发送是否发生过流式输出（决定完成后是否需要补记未流式的正文）。 */
	let streamedAny = false;
	/** 最近一次决策模型判断的调试视图（开发者模式查看）。 */
	let lastDecisionDebug = $state<DecisionDebugView | null>(null);

	/** 解析智能体实际请求配置：绑定服务优先，未绑定/服务缺失时回退主配置。 */
	function agentConfig(): LlmConfig {
		return resolveServiceConfig(settings.config);
	}
	/** 当前实际使用的智能体配置（上下文用量面板按它展示模型/窗口/费用）。 */
	const activeChatConfig = $derived(agentConfig());

	const providerLabel = $derived.by(() => {
		const chat = agentConfig();
		if (chat.provider === 'demo') {
			return '演示模式';
		}
		const preset = findProviderPreset(chat.providerId);
		if (preset) {
			return `${preset.label} · ${chat.model}`;
		}
		return chat.model || 'OpenAI-compatible';
	});

	const searchSupported = $derived(
		settings.config.webSearch.enabled && settings.config.webSearch.apiKey.trim() !== ''
	);

	/** 对话里展示的角色发送者名：优先角色档案名，其次状态属性 name。 */
	const assistantName = $derived(
		settings.profile.name.trim() ||
			(typeof session.state.attributes.name === 'string'
				? session.state.attributes.name.trim()
				: '') ||
			'角色'
	);

	/** 重启恢复的用量摘要：bundle 为空但 usage 存在时表示数据来自本地持久化。 */
	const restoredContextSummary = $derived(
		lastContext.bundle === null && lastContext.usage !== null
			? { keptRecent: lastContext.keptRecent }
			: null
	);

	const currentWorkspaceMeta = $derived(
		workspaceList.find((meta) => meta.id === currentWorkspaceId) ?? null
	);

	/** 当前一级导航：由当前内容页与设置浮层状态统一推导。 */
	const primary = $derived<PrimaryId>(
		settingsOpen || tab === 'settings' ? 'settings' : primaryForTab(tab)
	);

	/** 当前一级入口对应的二级导航（角色 / 世界）。 */
	const secondaryTabs = $derived(
		SECONDARY_NAV[primary]?.map((id) => TAB_META[id]) ?? []
	);

	/** 移动端当前生效的设置分组：进入工作区后由 mobileSettingsSection 控制，未进入由 mobileHomeTab 控制。 */
	const activeMobileSettingsSection = $derived<SettingsSectionId | null>(
		entered
			? mobileSettingsSection
			: mobileHomeTab === 'settings-detail'
				? mobileSettingsSection
				: null
	);

	/** 当前是否处在示例工作区（非 Web 平台永远不视为演示工作区）。 */
	const isDemoWorkspace = $derived(
		demoFeaturesEnabled && demoId !== null && currentWorkspaceId === demoId
	);
	/** 每一步是否已落库（只认脚本原句）。 */
	const demoDone = $derived(demoChipDone(session.conversation));
	const demoDoneCount = $derived(demoDone.filter(Boolean).length);
	const demoActiveIndex = $derived(demoDone.findIndex((done) => !done));
	/** 「回到换装前」的目标节点：换装用户消息的上一条。 */
	const demoOutfitParentId = $derived.by(() => {
		const outfitNode = [...session.snapshots]
			.filter(
				(node) =>
					node.metadata.type === 'state' && node.metadata.desc.includes('AI 更换穿着')
			)
			.sort((a, b) => b.timestamp - a.timestamp)[0];
		if (outfitNode === undefined) {
			return null;
		}
		const userNode = session.snapshots.find((node) => node.id === outfitNode.parentId);
		return userNode?.parentId ?? outfitNode.parentId;
	});
	/** 演示 Dock 视图模型：不在示例、已跳过或未进入主界面时为 null。 */
	/** 功能导览：聚光到真实界面，逐站缩放介绍。 */
	const demoTourSteps: DemoTourStep[] = $derived([
		{
			target: '[data-demo-tour="chat"]',
			kicker: '01 / 对话',
			title: '对话不是聊天框',
			text: '每次回复前，系统会把状态摘要、世界书命中、长期记忆和压缩后的历史重新组装进系统提示。'
		},
		{
			target: isMobile ? '[data-demo-tour="mobile-state"]' : '[data-demo-tour="state"]',
			kicker: '02 / 状态',
			title: '状态是真的状态',
			text: '时间、地点、穿着、属性是结构化数据，不是台词。所以下一句回复会被它们约束，而不是演着演着忘设定。'
		},
		{
			target: isMobile ? '[data-demo-tour="mobile-menu"]' : '[data-demo-tour="nav"]',
			kicker: '03 / 世界',
			title: '一整套世界编辑',
			text: '地点库、衣柜、日程、世界书、长期记忆都在导航里。任何改动都会进入下一次对话的上下文。'
		},
		{
			target: '[data-demo-tour="versions"]',
			kicker: '04 / 时间线',
			title: '每一步都能回去',
			text: '每条消息与状态变更都是一个节点。切到版本页，聊天和状态会一起回到那一刻。'
		}
	]);

	const demoDockModel: DemoDockModel | null = $derived(
		demoFeaturesEnabled && isDemoWorkspace && entered && !demoDismissed
			? {
					chips: DEMO_CHIPS,
					done: demoDone,
					activeIndex: demoActiveIndex,
					note: demoNote,
					busy,
					autoRunning: demoAutoRunning,
					completed: demoDone.every(Boolean),
					onPick: (text) => void handleDemoPick(text),
					onAuto: () => void handleDemoAuto(),
					onStopAuto: handleDemoStop,
					onSkip: handleDemoSkip,
					onVersions: handleDemoVersions,
					onOwnStory: () => void handleDemoOwnStory()
				}
			: null
	);

	/** 桌面 / 移动共用的导航动作：切换一级、二级、检视器分页与设置分组。 */
	function selectPrimary(next: PrimaryId): void {
		if (next === 'settings') {
			commandOpen = false;
			settingsOpen = true;
			return;
		}
		settingsOpen = false;
		if (next === 'chat') {
			tab = 'chat';
			return;
		}
		if (next === 'characters') {
			if (tab !== 'character' && tab !== 'prompts' && tab !== 'transfer') {
				tab = 'character';
			}
			return;
		}
		if (next === 'world') {
			if (tab !== 'locations' && tab !== 'wardrobe' && tab !== 'schedule' && tab !== 'world') {
				tab = 'locations';
			}
			return;
		}
		if (next === 'memory') {
			tab = 'memory';
		}
	}

	/** 打开聊天页检视器指定分页（桌面：右侧检视器；移动端：底部 Sheet）。 */
	function openInspectorShortcut(next: InspectorTab): void {
		settingsOpen = false;
		commandOpen = false;
		inspectorTab = next;
		if (isMobile) {
			tab = 'chat';
			mobileInspectorOpen = true;
		} else {
			tab = 'chat';
			inspectorOpen = true;
		}
	}

	/** 角色档案页直达状态编辑（桌面：聊天页检视器；移动端：聊天页状态 Sheet）。 */
	function openCharacterState(): void {
		openInspectorShortcut('state');
	}

	/** 角色档案页直达时间线。 */
	function openCharacterTimeline(): void {
		showVersions();
	}

	function selectSubTab(next: TabId): void {
		settingsOpen = false;
		tab = next;
	}

	/** 切到指定内容页：桌面设置/检视器与移动端全屏页共用入口。 */
	function openTab(next: TabId): void {
		settingsOpen = false;
		mobileInspectorOpen = false;
		if (isMobile) {
			mobileSettingsSection = null;
			tab = next === 'settings' ? 'chat' : next;
			if (next === 'settings' && entered) {
				tab = 'settings';
			}
			return;
		}
		if (next === 'state' || next === 'versions') {
			inspectorTab = next === 'versions' ? 'timeline' : 'state';
			inspectorOpen = true;
			return;
		}
		if (next === 'settings') {
			commandOpen = false;
			settingsOpen = true;
			return;
		}
		tab = next;
	}

	/** 打开设置：桌面弹出浮层，移动端进入分组菜单/钻取详情。 */
	function openSettings(section: SettingsSectionId = 'model'): void {
		commandOpen = false;
		if (isMobile) {
			settingsOpen = false;
			mobileSettingsQuery = '';
			mobileSettingsSection = section;
			if (entered) {
				tab = 'settings';
			} else {
				mobileLandingPrimary = 'settings';
				mobileHomeTab = 'settings-detail';
			}
			return;
		}
		settingsSection = section;
		settingsOpen = true;
		inspectorOpen = false;
	}

	function selectInspectorTab(next: InspectorTab): void {
		inspectorTab = next;
		if (!isMobile) {
			inspectorOpen = true;
		}
	}

	function openSettingsSection(section: SettingsSectionId): void {
		settingsSection = section;
	}

	/** 时间线与版本视图：桌面进右侧检视器；移动端（含 Web 演示导览）进全屏分页。 */
	function showVersions(): void {
		settingsOpen = false;
		mobileInspectorOpen = false;
		if (isMobile) {
			tab = 'versions';
			return;
		}
		inspectorTab = 'timeline';
		inspectorOpen = true;
	}

	/** 打开工作区管理弹层（可选聚焦新建输入框）。 */
	function openWorkspaceModal(focusCreate = false): void {
		commandOpen = false;
		workspaceModalFocusCreate = focusCreate;
		workspaceModalOpen = true;
	}

	function closeWorkspaceModal(): void {
		workspaceModalOpen = false;
		workspaceModalFocusCreate = false;
	}

	/** 打开命令面板：与设置浮层互斥，打开时关闭设置（含移动端设置菜单/详情）。 */
	function openCommandPalette(): void {
		if (commandOpen) {
			return;
		}
		settingsOpen = false;
		mobileSettingsQuery = '';
		if (isMobile) {
			mobileSettingsSection = null;
			if (entered && tab === 'settings') {
				tab = 'chat';
			}
			if (
				!entered &&
				(mobileHomeTab === 'settings' ||
					mobileHomeTab === 'settings-detail' ||
					mobileLandingPrimary === 'settings')
			) {
				mobileHomeTab = 'chat';
				mobileLandingPrimary = 'chat';
			}
		}
		commandOpen = true;
	}

	function closeCommandPalette(): void {
		commandOpen = false;
	}

	function toggleCommandPalette(): void {
		if (commandOpen) {
			closeCommandPalette();
		} else {
			openCommandPalette();
		}
	}

	const isMacPlatform =
		typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform);

	/** 移动端设置分组搜索结果：与桌面共用真实 SETTINGS_GROUPS。 */
	const filteredMobileSettingsGroups = $derived.by(() => {
		const q = mobileSettingsQuery.trim().toLowerCase();
		if (q === '') {
			return SETTINGS_GROUPS;
		}
		return SETTINGS_GROUPS.map((group) => ({
			label: group.label,
			items: group.items.filter((item) => {
				const haystack = `${item.label} ${item.desc} ${group.label} ${item.group}`.toLowerCase();
				return haystack.includes(q);
			})
		})).filter((group) => group.items.length > 0);
	});

	/** 命令面板动作：全部调用现有真实 handler / Store，不包含原型假动作。 */
	const commandItems = $derived.by((): CommandItem[] => {
		const worldTabs: { tab: TabId; label: string; hint: string; icon: CommandItem['icon'] }[] = [
			{ tab: 'locations', label: '世界 · 地点', hint: '地点库与当前所在地', icon: 'map-pin' },
			{ tab: 'wardrobe', label: '世界 · 衣柜', hint: '衣柜条目与当前穿着', icon: 'shirt' },
			{ tab: 'schedule', label: '世界 · 日程', hint: '时间推进与日程表', icon: 'calendar-days' },
			{ tab: 'world', label: '世界 · 世界书', hint: '关键词触发设定', icon: 'book-open' }
		];
		return [
			{
				id: 'workspace-new',
				group: '工作区',
				label: '新建 / 导入工作区…',
				hint: '工作区',
				icon: 'layers',
				keywords: '新建 工作区 创建 导入 cbox',
				run: () => openWorkspaceModal(true)
			},
			{
				id: 'workspace-manage',
				group: '工作区',
				label: '管理工作区…',
				hint: '重命名 / 复制 / 删除 / 导出 / 头像',
				icon: 'layers',
				keywords: '管理 工作区 重命名 复制 删除 导出 头像',
				run: () => openWorkspaceModal(false)
			},
			...workspaceList.map(
				(meta): CommandItem => ({
					id: `workspace-switch-${meta.id}`,
					group: '工作区',
					label: `切换工作区：${meta.name}`,
					hint: meta.id === currentWorkspaceId ? '当前工作区' : '切换',
					icon: 'layers',
					keywords: `${meta.name} 工作区 切换 进入`,
					run: async () => {
						if (meta.id !== currentWorkspaceId) {
							await handleEnterWorkspace(meta.id);
						}
					}
				})
			),
			{
				id: 'page-chat',
				group: '一级页面',
				label: '前往：对话',
				hint: '聊天工作台',
				icon: 'message-circle',
				keywords: '对话 聊天 chat',
				run: () => selectSubTab('chat')
			},
			{
				id: 'page-characters',
				group: '一级页面',
				label: '前往：角色',
				hint: '单角色档案',
				icon: 'user',
				keywords: '角色 档案',
				run: () => selectPrimary('characters')
			},
			{
				id: 'page-world',
				group: '一级页面',
				label: '前往：世界',
				hint: '地点 / 衣柜 / 日程 / 世界书',
				icon: 'map-pin',
				keywords: '世界 地点 衣柜 日程 世界书',
				run: () => selectPrimary('world')
			},
			{
				id: 'page-memory',
				group: '一级页面',
				label: '前往：记忆',
				hint: '长期记忆库',
				icon: 'brain',
				keywords: '记忆 长期记忆',
				run: () => selectPrimary('memory')
			},
			{
				id: 'tab-character',
				group: '角色与世界',
				label: '角色档案',
				hint: '当前工作区单角色',
				icon: 'user',
				keywords: '角色 档案 状态 摘要',
				run: () => selectSubTab('character')
			},
			{
				id: 'tab-prompts',
				group: '角色与世界',
				label: '提示词',
				hint: '五段提示词',
				icon: 'file-text',
				keywords: '提示词 system prompt 人物 世界观 风格',
				run: () => selectSubTab('prompts')
			},
			{
				id: 'tab-transfer',
				group: '角色与世界',
				label: '角色卡导入导出',
				hint: 'SillyTavern V3',
				icon: 'package',
				keywords: '角色卡 导入 导出 chara card v3',
				run: () => selectSubTab('transfer')
			},
			...worldTabs.map(
				(item): CommandItem => ({
					id: `tab-${item.tab}`,
					group: '角色与世界',
					label: item.label,
					hint: item.hint,
					icon: item.icon,
					keywords: `${item.label} ${item.hint}`,
					run: () => selectSubTab(item.tab)
				})
			),
			{
				id: 'tab-memory',
				group: '角色与世界',
				label: '长期记忆',
				hint: '记忆管理与提取',
				icon: 'brain',
				keywords: '记忆 提取 候选',
				run: () => selectSubTab('memory')
			},
			{
				id: 'inspector-state',
				group: '状态与时间线',
				label: '状态编辑',
				hint: '聊天检视器 · 状态',
				icon: 'user',
				keywords: '状态 编辑 穿着 属性 地点 当前',
				run: () => openInspectorShortcut('state')
			},
			{
				id: 'inspector-timeline',
				group: '状态与时间线',
				label: '时间线 / 版本',
				hint: '快照、分支与回退',
				icon: 'git-branch',
				keywords: '时间线 版本 分支 快照 回退',
				run: () => showVersions()
			},
			{
				id: 'inspector-context',
				group: '状态与时间线',
				label: '上下文用量与压缩',
				hint: '聊天检视器 · 上下文',
				icon: 'activity',
				keywords: '上下文 token 压缩 费用',
				run: () => openInspectorShortcut('context')
			},
			...SETTINGS_SECTIONS.map(
				(item): CommandItem => ({
					id: `settings-${item.id}`,
					group: '设置分区',
					label: `打开设置：${item.label}`,
					hint: `${item.group} · ${item.desc}`,
					icon: item.icon,
					keywords: `设置 ${item.label} ${item.desc} ${item.group}`,
					run: () => openSettings(item.id)
				})
			)
		];
	});

	/** 移动端底部主导航切换。 */
	function selectMobilePrimary(next: PrimaryId): void {
		if (!entered) {
			if (next === 'settings') {
				mobileLandingPrimary = 'settings';
				mobileHomeTab = 'settings';
				mobileSettingsSection = null;
				return;
			}
			mobileLandingPrimary = next;
			mobileHomeTab = 'chat';
			return;
		}
		if (next === 'settings') {
			commandOpen = false;
			tab = 'settings';
			mobileSettingsSection = null;
			mobileInspectorOpen = false;
			return;
		}
		mobileSettingsSection = null;
		if (next === 'chat') {
			tab = 'chat';
			return;
		}
		if (next === 'characters') {
			if (tab !== 'character' && tab !== 'prompts' && tab !== 'transfer') {
				tab = 'character';
			}
			return;
		}
		if (next === 'world') {
			if (tab !== 'locations' && tab !== 'wardrobe' && tab !== 'schedule' && tab !== 'world') {
				tab = 'locations';
			}
			return;
		}
		if (next === 'memory') {
			tab = 'memory';
		}
	}

	/** 移动端底部导航当前高亮项。 */
	const mobileActivePrimary = $derived.by((): PrimaryId => {
		if (!entered) {
			return mobileHomeTab === 'settings' || mobileHomeTab === 'settings-detail'
				? 'settings'
				: mobileLandingPrimary;
		}
		if (tab === 'settings') {
			return 'settings';
		}
		return primaryForTab(tab);
	});

	/** 监听视口宽度，移动端才渲染移动端外壳（桌面端 DOM 不受影响）。 */
	$effect(() => {
		const query = window.matchMedia('(max-width: 768px)');
		const update = (): void => {
			isMobile = query.matches;
		};
		update();
		query.addEventListener('change', update);
		return () => query.removeEventListener('change', update);
	});

	/** 主题（颜色变量 + 背景图）即时应用到文档根节点。 */
	$effect(() => {
		applyThemeToDocument(settings.theme);
	});

	/**
	 * 返回键还能退掉的层数：必须与 popMobileBackLevel 的弹出顺序一一对应，
	 * 数字对不上会让 Android 返回键多退或少退一层。
	 */
	const mobileBackDepth = $derived.by(() => {
		if (!isMobile) {
			return 0;
		}
		let depth = 0;
		if (entered) {
			// 聊天沉浸页是一层；功能全屏页/设置菜单再叠一层，设置钻取详情再加一层。
			if (tab === 'settings') {
				depth = 2 + (mobileSettingsSection !== null ? 1 : 0);
			} else {
				depth = tab === 'chat' ? 1 : 2;
			}
		} else if (mobileHomeTab === 'settings') {
			depth = 1;
		} else if (mobileHomeTab === 'settings-detail') {
			depth = 2;
		} else if (mobileLandingPrimary !== 'chat') {
			depth = 1;
		}
		// 浮层最后叠加，因此也最先被返回键关掉。
		if (commandOpen) {
			depth += 1;
		}
		if (mobileInspectorOpen) {
			depth += 1;
		}
		if (mobileWorkspaceDrawerOpen) {
			depth += 1;
		}
		if (mobileFeatureOpen) {
			depth += 1;
		}
		if (workspaceModalOpen) {
			depth += 1;
		}
		if (avatarEditing !== null) {
			depth += 1;
		}
		return depth;
	});

	/** 返回键退一层：从最上面的浮层往下，最后才回「对话」标签 / 退出工作区。 */
	function popMobileBackLevel(): void {
		if (commandOpen) {
			commandOpen = false;
		} else if (avatarEditing !== null) {
			avatarEditing = null;
		} else if (workspaceModalOpen) {
			closeWorkspaceModal();
		} else if (mobileFeatureOpen) {
			mobileFeatureOpen = false;
		} else if (mobileWorkspaceDrawerOpen) {
			mobileWorkspaceDrawerOpen = false;
		} else if (mobileInspectorOpen) {
			mobileInspectorOpen = false;
		} else if (entered) {
			if (tab === 'settings') {
				if (mobileSettingsSection !== null) {
					mobileSettingsSection = null;
				} else {
					tab = 'chat';
				}
			} else if (tab === 'chat') {
				handleExitToLanding();
			} else {
				tab = 'chat';
			}
		} else if (mobileHomeTab === 'settings-detail') {
			mobileHomeTab = 'settings';
			mobileSettingsSection = null;
		} else if (mobileHomeTab === 'settings') {
			mobileHomeTab = 'chat';
			mobileLandingPrimary = 'chat';
		} else if (mobileLandingPrimary !== 'chat') {
			mobileLandingPrimary = 'chat';
		}
	}

	// Android 硬件返回键走 Tauri 的 webView.goBack()，因此把层级镜像到 history；
	// 退到根界面时 history 见底，恢复默认的「退出到桌面」。
	const backSync = createHistoryBackSync({
		depth: () => mobileBackDepth,
		pop: popMobileBackLevel
	});
	$effect(() => {
		backSync.sync();
	});
	onMount(() => backSync.destroy);

	/** 全局命令面板快捷键：Ctrl/⌘+K 打开/关闭。 */
	onMount(() => {
		const onKeydown = (event: KeyboardEvent): void => {
			if (
				(event.metaKey || event.ctrlKey) &&
				!event.altKey &&
				event.key.toLowerCase() === 'k'
			) {
				event.preventDefault();
				toggleCommandPalette();
			}
		};
		window.addEventListener('keydown', onKeydown);
		return () => window.removeEventListener('keydown', onKeydown);
	});

	/** 启动远程同步：读取设置、开始轮询并订阅本地变化。 */
	function startSync(): void {
		syncService.start({
			getSettings: () => settings.sync,
			getWorkspaceId: () => scope.get(),
			collect: () => workspaceService.collectWorkspaceData(scope.get()),
			apply: async (data) => applyWorkspaceData(data),
			onChange: () => syncService.notifyChanged()
		});
	}

	/** 同步工作区列表的响应式镜像（注册表变化时调用）。 */
	function refreshWorkspaceList(): void {
		workspaceList = workspaces.getWorkspaces();
		currentWorkspaceId = workspaces.getCurrentId();
		const current = workspaces.getById(currentWorkspaceId ?? '');
		currentWorkspaceName = current?.name ?? '';
	}

	/** 切换工作区后由 service 触发的宿主重载：stores、瞬态、同步全部复位。 */
	async function reloadStoresAfterSwitch(): Promise<void> {
		// 四个独立的数据源并行加载，避免串行等待放大进入耗时。
		await Promise.all([
			worldInfo.init(),
			memoryStore.load(),
			contextUsage.load(),
			settings.reloadWorkspaceScoped()
		]);
		const restored = contextUsage.usage;
		lastContext =
			restored !== null
				? {
						bundle: null,
						usage: restored.usage,
						compaction: restored.compaction,
						keptRecent: restored.keptRecent
					}
				: { bundle: null, usage: null, compaction: null, keptRecent: 0 };
		compactState = restored?.compaction ?? null;
		debugPrompt = null;
		lastDecisionDebug = null;
		lastAutoExtractCount = 0;
		streamingSegments = null;
		streamingPhase = null;
		recentLog = '';
		refreshWorkspaceList();
		syncService.stop();
		await syncService.reloadForWorkspace();
		startSync();
		// 切换后按新工作区的会话刷新列表摘要（预览/时间）。
		updateWorkspaceSummary();
	}

	/**
	 * 会话摘要写入工作区元信息：最近一条非系统消息的预览与时间，
	 * 供移动端会话列表与桌面端切换器下拉展示（无变化时不写库）。
	 */
	function updateWorkspaceSummary(): void {
		if (!entered) {
			return;
		}
		const id = scope.get();
		const meta = workspaces.getById(id);
		if (meta === undefined) {
			return;
		}
		const last = [...session.conversation].reverse().find((message) => message.role !== 'system');
		const preview = last === undefined ? undefined : last.content.trim().slice(0, 60);
		const at = last?.timestamp;
		if (meta.lastMessagePreview === preview && meta.lastMessageAt === at) {
			return;
		}
		void workspaces
			.patch(id, {
				lastMessagePreview: preview,
				lastMessageAt: at
			})
			.catch(() => undefined);
	}

	/** 保存工作区头像（编辑器确认回调；undefined = 恢复默认）。 */
	async function handleSaveAvatar(avatar: WorkspaceAvatar | undefined): Promise<void> {
		const target = avatarEditing;
		avatarEditing = null;
		if (target === null) {
			return;
		}
		try {
			await workspaces.patch(target.id, { avatar });
			toasts.success('头像已保存');
		} catch (err) {
			toasts.error(err);
		}
	}

	onMount(async () => {
		try {
			await workspaces.migrateLegacy();
			await workspaces.load();
			workspaces.subscribe(refreshWorkspaceList);
			refreshWorkspaceList();
			await settings.load();
			await metrics.load();
			await syncService.load();
			// 首访演示：只在 Web 端且没有任何用户数据时播种；老用户不受打扰。
			// Tauri 端不播种、不自动进入示例，已有示例工作区仅作为普通工作区出现在列表里。
			// `?demo=off` 是给自动化测试/截图用的显式关闭入口，不影响正常访问。
			const demoDisabled =
				!demoFeaturesEnabled || new URLSearchParams(window.location.search).get('demo') === 'off';
			const demoHidden = (await kv.get<boolean>(DEMO_HIDDEN_KEY)) === true;
			const demoWorkspaceId = demoDisabled
				? null
				: await ensureDemoWorkspace({
						workspaces,
						workspaceService,
						settings,
						session,
						memories: memoryStore,
						worldInfo,
						kv
					});
			if (demoWorkspaceId !== null) {
				demoId = demoWorkspaceId;
				if (!demoHidden) {
					// 每次打开都回到示例并展示介绍；只有「不再显示预览」才写隐藏标记。
					await handleEnterWorkspace(demoWorkspaceId);
					showDemoIntro = true;
					demoDismissed = false;
					demoNote = '示例剧本已就位：点下面任意一句，状态会跟着变。';
				}
				refreshWorkspaceList();
			}
			session.subscribe(() => {
				syncService.notifyChanged();
				updateWorkspaceSummary();
			});
			worldInfo.subscribe(() => syncService.notifyChanged());
			settings.subscribe(() => syncService.notifyChanged());
			// 桌面版启动时静默检查更新：仅在新版本可用时提示，去「设置 → 关于」更新。
			if (isTauri()) {
				void checkForUpdate()
					.then((info) => {
						if (info !== null) {
							toasts.push('info', `发现新版本 v${info.version}，可在「设置 → 关于」中更新。`);
						}
					})
					.catch(() => undefined);
			}
		} catch (err) {
			toasts.error(err);
		} finally {
			booted = true;
		}
	});

	async function handleSend(content: string, options: { search: boolean }): Promise<void> {
		if (busy) {
			return;
		}
		busy = true;
		let searchResults: SearchResult[] | undefined;
		try {
			const command = parseSlashCommand(content);
			if (command !== null) {
				// 斜杠命令也是用户输入：重置日志并记录其产生的系统反馈。
				const beforeCount = session.conversation.length;
				recentLog = `[用户] ${content}`;
				await handleSlashCommand(command);
				for (const message of session.conversation.slice(beforeCount)) {
					if (message.role === 'system') {
						recentLog += `\n\n[系统] ${message.content}`;
					}
				}
				return;
			}
			// 普通发言：重置最近日志，从本条用户发言开始实时记录。
			recentLog = `[用户] ${content}`;
			if (options.search) {
				searching = true;
				try {
					searchResults = await searchClient.search(content, settings.config.webSearch);
				} catch (err) {
					toasts.error(err);
				} finally {
					searching = false;
				}
			}
			await session.addMessage('user', content);
			await runAiReply(searchResults);
		} catch (err) {
			// 用户主动停止：请求按 AbortError 结束，不弹错误提示。
			if (abortController?.signal.aborted !== true) {
				toasts.error(err);
			}
		} finally {
			streamingSegments = null;
			streamingPhase = null;
			abortController = null;
			busy = false;
			searching = false;
		}
	}

	/** 打断生成：中止当前请求；busy 时发送按钮变为「停止」。 */
	function handleStop(): void {
		if (!busy) {
			return;
		}
		abortController?.abort();
		streamingSegments = null;
		streamingPhase = null;
		busy = false;
		toasts.push('info', '已停止生成');
	}

	/** 流式正文增量：同类型续接最后一段、异类型新开段；同步清洗时间标注。 */
	function appendStreamText(segments: MessageSegment[], delta: string): MessageSegment[] {
		const list = [...segments];
		const last = list[list.length - 1];
		if (last !== undefined && last.kind === 'text') {
			list[list.length - 1] = { ...last, content: sanitizeAssistantText(last.content + delta) };
		} else {
			list.push({ kind: 'text', content: sanitizeAssistantText(delta) });
		}
		return list;
	}

	/** 流式思考增量：同类型续接最后一段、异类型新开段（保留 思考→正文→思考 的交替顺序）。 */
	function appendStreamThinking(segments: MessageSegment[], delta: string): MessageSegment[] {
		const list = [...segments];
		const last = list[list.length - 1];
		if (last !== undefined && last.kind === 'thinking') {
			list[list.length - 1] = { ...last, content: last.content + delta };
		} else {
			list.push({ kind: 'thinking', content: delta });
		}
		return list;
	}

	/** 工具执行完成：把结果写入对应的「执行中」工具段（工具串行执行，按名称倒序匹配）。 */
	function markStreamToolResult(
		segments: MessageSegment[],
		result: ExecutedToolCall
	): MessageSegment[] {
		for (let index = segments.length - 1; index >= 0; index -= 1) {
			const segment = segments[index]!;
			if (
				segment.kind === 'tool' &&
				segment.status === 'running' &&
				segment.toolName === result.name
			) {
				const next = [...segments];
				next[index] = {
					...segment,
					content: result.output,
					...(isToolErrorOutput(result.output)
						? { status: 'error' as const }
						: { status: undefined })
				};
				return next;
			}
		}
		return [
			...segments,
			{
				kind: 'tool',
				toolName: result.name,
				content: result.output,
				...(isToolErrorOutput(result.output) ? { status: 'error' as const } : {})
			}
		];
	}

	/** 用当前会话状态生成回复并落库（普通发送与消息重试共用）；调用方需已设置 busy。 */
	async function runAiReply(searchResults?: SearchResult[]): Promise<void> {
		streamedAny = false;
		streamingSegments = [];
		const turnStartAt = Date.now();
		let turnRetries = 0;
		let turnFallbacks = 0;
		const controller = new AbortController();
		abortController = controller;
		const input: ContextPipelineInput = {
			state: session.state,
			conversation: session.conversation,
			worldInfo: worldInfo.entries,
			memories: settings.config.memoryEnabled === false ? [] : memoryStore.entries,
			memoryLimit: settings.config.memoryInjectLimit ?? DEFAULT_MEMORY_INJECT_LIMIT,
			enableStateTools: settings.config.allowAiStateTools === true,
			stateSummaryOptions: editionSummaryOptions,
			characterName:
				settings.profile.name ||
				(typeof session.state.attributes.name === 'string'
					? session.state.attributes.name
					: undefined),
			...promptOptionsFromProfile(),
			...(searchResults !== undefined ? { searchResults } : {})
		};
		const chatConfig = agentConfig();
		const service = new ChatService(chatConfig.provider === 'demo' ? demoClient : openAiClient);
		const contextWindow = resolveContextWindow(chatConfig.modelContextWindow, chatConfig.model);
		const compactionOptions =
			chatConfig.autoCompact === true
				? {
						contextWindow,
						threshold: chatConfig.compactThreshold ?? DEFAULT_COMPACT_THRESHOLD,
						keepRecent: DEFAULT_KEEP_RECENT,
						state: compactState
					}
				: undefined;
		const {
			reply,
			debug,
			bundle,
			usage,
			compaction,
			thinking,
			finishReason,
			decisionDebug,
			rounds,
			replySegments,
			executedTools
		} = await service.generateReply(
			input,
			chatConfig,
			{
				onDelta: (delta) => {
					// 边生成边剔除模型误输出的时间标注，保持流式展示与最终落库一致。
					// 分段维护（同类型续接、异类型新开段），保留 思考→正文→思考→正文 的交替顺序。
					streamingSegments = appendStreamText(streamingSegments ?? [], delta);
					// 实时记录原始流式内容（不覆盖、不清洗），供排查流式专属问题。
					recentLog += delta;
					streamedAny = true;
				},
				onThinkingDelta: (delta) => {
					// 思考增量实时展示（流式气泡的工作过程区），让用户知道 AI 正在思考。
					streamingSegments = appendStreamThinking(streamingSegments ?? [], delta);
				},
				onToolStart: (call: ToolCall) => {
					// 工具开始执行：气泡里立即出现「工具调用中」，避免长时间无反馈。
					const argsText = formatToolArguments(call.arguments);
					streamingSegments = [
						...(streamingSegments ?? []),
						{
							kind: 'tool',
							toolName: call.name,
							...(argsText !== '' ? { toolArgs: argsText } : {}),
							content: '',
							status: 'running'
						}
					];
				},
				onToolResult: (result: ExecutedToolCall) => {
					streamingSegments = markStreamToolResult(streamingSegments ?? [], result);
				},
				onRestart: () => {
					// 思考循环中断重启：首次请求已流式输出的内容不会落库，清空草稿保持一致。
					streamingSegments = [];
				},
				onPhase: (label) => {
					streamingPhase = label;
				},
				onMetric: (name) => {
					metrics.record(name);
					if (name.startsWith('retry.') && name.endsWith('.triggered')) {
						turnRetries += 1;
					}
					if (name.includes('text_fallback')) {
						turnFallbacks += 1;
					}
				},
				textToolFallback: settings.config.textToolFallback !== false,
				tools: settings.config.allowAiStateTools === true ? [...editionStateTools] : [],
				toolContext: {
					getState: () => session.state,
					update: (patch, metadata) => session.update(patch, metadata),
					advanceTime: (minutes) => session.advanceTime(minutes)
				},
				enableDecisionConfirm: settings.config.decisionConfirm === true,
				stateSummaryOptions: editionSummaryOptions,
				includeSensitiveOutfitHints: editionRules.showSensitiveSlots,
				...(compactionOptions !== undefined ? { compaction: compactionOptions } : {})
			},
			controller.signal
		);
		debugPrompt = debug;
		lastDecisionDebug = decisionDebug;
		const keptRecent = bundle.history.filter((message) => message.id !== 'context-summary').length;
		lastContext = { bundle, usage: usage ?? null, compaction, keptRecent };
		void persistCurrentContextUsage();
		compactState = compaction;
		streamingSegments = null;
		streamingPhase = null;
		// 监控：记录一轮样本（耗时/用量/工具与兜底计数），供监控 tab 图表展示。
		metrics.recordTurn({
			t: Date.now(),
			latencyMs: Date.now() - turnStartAt,
			promptTokens: usage?.promptTokens ?? 0,
			completionTokens: usage?.completionTokens ?? 0,
			toolCalls: executedTools.length,
			retries: turnRetries,
			textFallbacks: turnFallbacks,
			...(finishReason !== undefined ? { finishReason } : {})
		});
		// AI 一轮回复合并为单条 assistant 消息：思考 / 正文 / 工具调用按序
		// 保存为 segments，气泡内分段展示——不再把每个工具轮次拆成独立消息，
		// 避免「一个思考绑一个输出」导致中间内容被吞。
		const mergedSegments: MessageSegment[] = [];
		for (const round of rounds) {
			if (round.thinking !== undefined && round.thinking.trim() !== '') {
				mergedSegments.push({ kind: 'thinking', content: round.thinking.trim() });
			}
			if (round.content !== null && round.content.trim() !== '') {
				mergedSegments.push({ kind: 'text', content: round.content.trim() });
			}
			for (const tool of round.tools) {
				mergedSegments.push({
					kind: 'tool',
					content: tool.output,
					toolName: tool.name,
					...(tool.args !== undefined && tool.args !== '' ? { toolArgs: tool.args } : {}),
					...(isToolErrorOutput(tool.output) ? { status: 'error' as const } : {})
				});
			}
		}
		// 最终回复若携带思考/正文交替顺序（interleaved thinking），按序分段展示，
		// 避免「思考→正文→思考→正文」被折叠成一段思考 + 一段正文。
		const replySegmentsList = replySegments ?? [];
		// 重试/兜底替换 result 时，替换结果的 segments 可能只剩正文、丢失首轮思考：
		// 若整个 replySegments 不含思考段而最终 thinking 非空，在首个正文段前补回。
		const replyHasThinking = replySegmentsList.some((segment) => segment.kind === 'thinking');
		let replyThinkingInjected = false;
		let replyTextPushed = false;
		if (replySegmentsList.length > 0) {
			for (const segment of replySegmentsList) {
				if (segment.kind === 'thinking') {
					mergedSegments.push({ kind: 'thinking', content: segment.content.trim() });
				} else if (segment.kind === 'text') {
					if (
						!replyHasThinking &&
						!replyThinkingInjected &&
						thinking !== undefined &&
						thinking.trim() !== ''
					) {
						mergedSegments.push({ kind: 'thinking', content: thinking.trim() });
						replyThinkingInjected = true;
					}
					mergedSegments.push({
						kind: 'text',
						content: sanitizeAssistantText(segment.content.trim())
					});
					replyTextPushed = true;
				}
			}
		} else if (thinking !== undefined && thinking.trim() !== '') {
			mergedSegments.push({ kind: 'thinking', content: thinking.trim() });
		}
		const budgetExhausted = finishReason === 'length';
		if (!replyTextPushed && reply.trim() !== '') {
			mergedSegments.push({ kind: 'text', content: reply.trim() });
		}
		if (mergedSegments.length > 0) {
			// content 保留纯正文（供导出/记忆/搜索等消费方使用），展示走 segments。
			const plainText = mergedSegments
				.filter((segment) => segment.kind === 'text')
				.map((segment) => segment.content)
				.join('\n');
			await session.addMessage('assistant', plainText, {
				segments: mergedSegments,
				...(thinking !== undefined && thinking.trim() !== '' ? { thinking: thinking.trim() } : {})
			});
		} else {
			toasts.push(
				'info',
				budgetExhausted
					? '模型输出被 Max Tokens 上限截断，正文为空。请在「设置 → 模型服务」调大 Max Tokens（思考型模型建议 4096 以上）。'
					: '模型返回了空回复，本轮未追加消息，请重试或换一种说法。'
			);
		}
		if (
			mergedSegments.every((segment) => segment.kind !== 'text') &&
			thinking !== undefined &&
			thinking.trim() !== ''
		) {
			// 模型只输出了思考过程、正文为空：消息已保留思考，另提示正文缺失原因。
			if (finishReason === 'length') {
				toasts.push(
					'info',
					'思考耗尽了 Max Tokens 预算，正文被截断。请在「设置 → 模型服务」调大 Max Tokens（思考型模型建议 4096 以上）。'
				);
			} else if (finishReason === 'stop') {
				toasts.push(
					'info',
					'模型只输出思考、未生成正文就结束了（finish_reason=stop）。这通常是模型/端点的思考模式异常：可尝试关闭模型的思考模式、检查代理是否正确转发正文，或换用 DeepSeek 官方端点。'
				);
			}
		}
		// 生成完成：追加未流式输出但应记录的部分（思考、工具反馈），
		// 以及非流式模式下没有实时记录的正文——绝不覆盖已实时记录的流式内容。
		const additions: string[] = [];
		for (const round of rounds) {
			if (!streamedAny && round.content !== null && round.content.trim() !== '') {
				additions.push(`[角色] ${round.content}`);
			}
			if (round.thinking !== undefined && round.thinking.trim() !== '') {
				additions.push(`[角色思考] ${round.thinking}`);
			}
			for (const tool of round.tools) {
				additions.push(`[工具] ${tool.name}：${tool.output}`);
			}
		}
		if (!streamedAny && reply.trim() !== '') {
			additions.push(`[角色] ${reply}`);
		}
		if (thinking !== undefined && thinking.trim() !== '') {
			additions.push(`[角色思考] ${thinking}`);
		}
		if (additions.length > 0) {
			recentLog += `\n\n${additions.join('\n\n')}`;
		}
		// 记忆：标记本次召回注入的条目（供排序衰减），并按设置后台自动提取新事实。
		if (bundle.recalledMemories.length > 0) {
			void memoryStore
				.markUsed(bundle.recalledMemories.map((entry) => entry.id))
				.catch(() => undefined);
		}
		maybeAutoMemoryExtract();
	}

	/** 消息重试（用户气泡）：回溯到该条用户消息并重新生成其回复；旧分支保留为备选。 */
	async function handleRetry(messageId: string): Promise<void> {
		if (busy) {
			return;
		}
		const index = session.conversation.findIndex((message) => message.id === messageId);
		const message = session.conversation[index];
		if (message === undefined || message.role !== 'user') {
			return;
		}
		busy = true;
		try {
			await session.checkout(message.id);
			// 日志从回溯后最近一条用户发言重新开始（与普通发送语义一致）。
			recentLog = `[用户] ${message.content}`;
			toasts.push('info', '已回溯到该回复之前，正在重新生成…');
			await runAiReply();
		} catch (err) {
			// 用户主动停止：请求按 AbortError 结束，不弹错误提示。
			if (abortController?.signal.aborted !== true) {
				toasts.error(err);
			}
		} finally {
			streamingSegments = null;
			streamingPhase = null;
			abortController = null;
			busy = false;
		}
	}

	/** 手动状态补执行：把指定 assistant 消息的那一轮交给决策模型判断并补执行工具。 */
	async function handleConfirmState(messageId: string): Promise<void> {
		if (busy || settings.config.allowAiStateTools !== true) {
			return;
		}
		const index = session.conversation.findIndex((message) => message.id === messageId);
		const assistant = session.conversation[index];
		if (assistant === undefined || assistant.role !== 'assistant') {
			return;
		}
		const lastUser = [...session.conversation.slice(0, index)]
			.reverse()
			.find((message) => message.role === 'user');
		busy = true;
		streamingPhase = '决策模型正在判断状态…';
		try {
			// 用该轮发生时的状态（含世界配置覆盖）做判断，避免被后续消息污染。
			const stateAt = await session.getStateAt(assistant.id);
			const chatConfig = agentConfig();
			const service = new ChatService(chatConfig.provider === 'demo' ? demoClient : openAiClient);
			const { executed, debug } = await service.confirmStateForTurn({
				state: stateAt,
				lastUser,
				lastAssistant: assistant,
				config: chatConfig,
				tools: [...editionStateTools],
				toolContext: {
					getState: () => session.state,
					update: (patch, metadata) => session.update(patch, metadata),
					advanceTime: (minutes) => session.advanceTime(minutes)
				},
				onPhase: (label) => {
					streamingPhase = label;
				},
				onMetric: (name) => metrics.record(name),
				textToolFallback: settings.config.textToolFallback !== false,
				stateSummaryOptions: editionSummaryOptions,
				includeSensitiveOutfitHints: editionRules.showSensitiveSlots
			});
			lastDecisionDebug = debug;
			// 工具反馈追加进原 AI 气泡的分段：前端可见，后续上下文展开为系统反馈。
			if (executed.length > 0) {
				await session.appendSegments(
					assistant.id,
					executed.map((tool) => ({
						kind: 'tool',
						content: tool.output,
						toolName: tool.name,
						...(isToolErrorOutput(tool.output) ? { status: 'error' as const } : {})
					}))
				);
			}
			if (executed.length === 0) {
				toasts.push('info', '决策模型判断：本轮无需变更状态');
			} else {
				toasts.success(`决策模型已同步 ${executed.length} 项变更`);
			}
		} catch (err) {
			toasts.error(err);
		} finally {
			streamingPhase = null;
			busy = false;
		}
	}

	/** 从消息气泡下方快速切换分支（< >）。 */
	async function handleSwitchBranch(tipId: string): Promise<void> {
		if (busy) {
			return;
		}
		try {
			await session.checkout(tipId);
			toasts.success('已切换到该分支');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 手动压缩：立即把早期对话总结为摘要，供下次请求使用。 */
	async function handleCompactNow(): Promise<void> {
		if (busy || compacting) {
			return;
		}
		compacting = true;
		try {
			const chatConfig = agentConfig();
			const service = new ChatService(chatConfig.provider === 'demo' ? demoClient : openAiClient);
			const result = await service.compactConversation(session.conversation, chatConfig, {
				state: compactState,
				keepRecent: DEFAULT_KEEP_RECENT
			});
			compactState = result.state;
			if (result.state === null) {
				toasts.push('info', '对话较短，暂无需压缩');
			} else {
				lastContext = { ...lastContext, compaction: result.state };
				void persistCurrentContextUsage();
				toasts.success('已生成上下文摘要，将在下次请求使用');
			}
		} catch (err) {
			toasts.error(err);
		} finally {
			compacting = false;
		}
	}

	/**
	 * 把当前 lastContext 的用量摘要持久化，重启后仍可显示。
	 * API 未返回 usage 时，用上下文包本地估算输入 token，避免恢复后用量面板为空。
	 */
	async function persistCurrentContextUsage(): Promise<void> {
		try {
			if (lastContext.bundle === null) {
				if (lastContext.usage !== null) {
					// 重启恢复的场景：仅更新压缩状态等字段。
					await contextUsage.save({
						usage: lastContext.usage,
						compaction: lastContext.compaction,
						keptRecent: lastContext.keptRecent,
						savedAt: Date.now()
					});
				}
				return;
			}
			const effectiveUsage: TokenUsage = lastContext.usage ?? {
				promptTokens: estimateMessagesTokens([
					{ role: 'system', content: lastContext.bundle.systemMessage },
					...lastContext.bundle.messages
				]),
				completionTokens: 0,
				cachedTokens: 0
			};
			await contextUsage.save({
				usage: effectiveUsage,
				compaction: lastContext.compaction,
				keptRecent: lastContext.keptRecent,
				savedAt: Date.now()
			});
		} catch (err) {
			// 用量持久化失败不阻断聊天流程，仅提示用户。
			toasts.error(err);
		}
	}

	/** 手动添加一条记忆。 */
	async function handleMemoryAdd(draft: {
		content: string;
		category: string;
		keywords: string[];
		importance: number;
		pinned: boolean;
	}): Promise<void> {
		try {
			await memoryStore.add(draft);
			toasts.success('记忆已保存');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 局部更新一条记忆。 */
	async function handleMemoryUpdate(
		id: string,
		patch: Partial<Omit<MemoryEntry, 'id'>>
	): Promise<void> {
		try {
			await memoryStore.update(id, patch);
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 删除一条记忆。 */
	async function handleMemoryRemove(id: string): Promise<void> {
		try {
			await memoryStore.remove(id);
			toasts.success('记忆已删除');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 触发 LLM 从最近对话提取候选记忆；失败或取消返回 null。 */
	async function handleMemoryExtract(): Promise<ExtractedMemory[] | null> {
		if (memoryExtracting) {
			return null;
		}
		memoryExtracting = true;
		try {
			// 记忆由对话模型管理（生成模型仅用于地点/衣柜/日程生成）。
			const chatConfig = agentConfig();
			const client = chatConfig.provider === 'demo' ? demoClient : openAiClient;
			const result = await extractMemoriesFromConversation({
				client,
				config: chatConfig,
				conversation: session.conversation.slice(-12),
				existing: memoryStore.entries,
				stateSummary: summarizeState(session.state, editionSummaryOptions)
			});
			lastAutoExtractCount = session.conversation.filter(
				(message) => message.role !== 'system'
			).length;
			if (result.items.length === 0) {
				toasts.push('info', '未从最近对话中提取到新的记忆');
				return null;
			}
			return result.items;
		} catch (err) {
			toasts.error(err);
			return null;
		} finally {
			memoryExtracting = false;
		}
	}

	/** 导入勾选的提取候选；返回导入/跳过数量供面板提示。 */
	async function handleMemoryImportExtracted(
		items: ExtractedMemory[]
	): Promise<{ imported: number; skipped: number }> {
		try {
			const result = await memoryStore.importExtracted(items);
			toasts.success(
				result.skipped > 0
					? `已导入 ${result.imported} 条记忆，跳过重复 ${result.skipped} 条`
					: `已导入 ${result.imported} 条记忆`
			);
			return result;
		} catch (err) {
			toasts.error(err);
			return { imported: 0, skipped: 0 };
		}
	}

	/**
	 * 按固定消息数触发自动记忆提取：累计 N 条新对话（用户/角色各算一条）后
	 * 才调用一次 LLM，避免每条消息都提取；失败不推进计数，等下一个窗口重试，
	 * 不会形成连续轮询。
	 */
	function maybeAutoMemoryExtract(): void {
		if (settings.config.memoryEnabled !== true || settings.config.memoryAutoExtract !== true) {
			return;
		}
		const nonSystemCount = session.conversation.filter(
			(message) => message.role !== 'system'
		).length;
		if (nonSystemCount - lastAutoExtractCount >= AUTO_MEMORY_EXTRACT_EVERY_MSGS) {
			void runAutoMemoryExtract();
		}
	}

	/** 自动提取：按固定消息数窗口运行，重复条目自动跳过；失败仅提示一次。 */
	async function runAutoMemoryExtract(): Promise<void> {
		if (memoryExtracting) {
			return;
		}
		// 防御性检查：没有新对话时不重复调用 LLM（正常由 maybeAutoMemoryExtract 把关）。
		const nonSystemCount = session.conversation.filter(
			(message) => message.role !== 'system'
		).length;
		if (nonSystemCount <= lastAutoExtractCount) {
			return;
		}
		memoryExtracting = true;
		try {
			// 记忆由对话模型管理（生成模型仅用于地点/衣柜/日程生成）。
			const chatConfig = agentConfig();
			const client = chatConfig.provider === 'demo' ? demoClient : openAiClient;
			const result = await extractMemoriesFromConversation({
				client,
				config: chatConfig,
				conversation: session.conversation.slice(-8),
				existing: memoryStore.entries,
				stateSummary: summarizeState(session.state, editionSummaryOptions)
			});
			lastAutoExtractCount = nonSystemCount;
			if (result.items.length > 0) {
				const imported = await memoryStore.importExtracted(result.items);
				if (imported.imported > 0) {
					toasts.push(
						'info',
						`已自动记录 ${imported.imported} 条新记忆${
							imported.skipped > 0 ? `，跳过重复 ${imported.skipped} 条` : ''
						}`
					);
				}
			}
		} catch (err) {
			toasts.push('info', `自动记忆提取失败：${err instanceof Error ? err.message : '未知错误'}`);
		} finally {
			memoryExtracting = false;
		}
	}

	/**
	 * 预览「如果现在点击发送，会发送给 AI 什么」：把输入框内容当作待发送的用户消息，
	 * 走与真实发送相同的上下文组装（状态摘要 + 世界信息 + 历史），但不调用 LLM、
	 * 不落快照、不触发网络搜索。
	 */
	function handlePreview(draft: string): PromptPreviewResult {
		const trimmed = draft.trim();
		if (parseSlashCommand(trimmed) !== null) {
			return {
				kind: 'notice',
				text: `「${trimmed}」将以斜杠命令执行，不会调用 LLM；执行后会在对话中追加一条系统提示让 AI 感知。`
			};
		}
		if (trimmed === '') {
			return { kind: 'notice', text: '输入为空：点击发送不会调用 LLM。' };
		}
		const pending: ChatMessageView = {
			id: 'preview-pending',
			role: 'user',
			content: trimmed,
			timestamp: Date.now(),
			worldTime: session.state.schedule.time
		};
		const conversation = [...session.conversation, pending];
		const input: ContextPipelineInput = {
			state: session.state,
			conversation,
			worldInfo: worldInfo.entries,
			memories: settings.config.memoryEnabled === false ? [] : memoryStore.entries,
			memoryLimit: settings.config.memoryInjectLimit ?? DEFAULT_MEMORY_INJECT_LIMIT,
			stateSummaryOptions: editionSummaryOptions,
			characterName:
				settings.profile.name ||
				(typeof session.state.attributes.name === 'string'
					? session.state.attributes.name
					: undefined),
			...promptOptionsFromProfile(),
			historyOptions: { maxMessages: Math.max(1, conversation.length) }
		};
		const bundle = buildContext(input);
		const chatConfig = agentConfig();
		const notes: string[] = [];
		if (chatConfig.autoCompact === true) {
			notes.push('若发送时达到压缩阈值，系统消息前还会插入模型生成的上下文摘要（预览未包含）。');
		}
		if (searchSupported) {
			notes.push('若勾选网络搜索，发送时还会注入实时搜索结果（预览未包含）。');
		}
		return {
			kind: 'prompt',
			debug: {
				systemMessage: bundle.systemMessage,
				messages: [{ role: 'system', content: bundle.systemMessage }, ...bundle.messages],
				request: {
					model: chatConfig.model,
					maxTokens: chatConfig.maxTokens,
					stream: chatConfig.stream === true,
					toolsEnabled: chatConfig.allowAiStateTools === true
				}
			},
			note: notes.join('\n')
		};
	}

	/** 斜杠命令：直接改状态并生成快照，再补一条系统提示让 AI 感知。 */
	async function handleSlashCommand(command: SlashCommand): Promise<void> {
		const result = applySlashCommand(session.state, command, editionRules);
		if (result.error !== undefined) {
			toasts.error(result.error);
			return;
		}
		if (result.patch !== undefined) {
			await session.update(result.patch, { desc: `斜杠命令：${command.kind}` });
		}
		if (result.minutes !== undefined) {
			await session.advanceTime(result.minutes);
		}
		if (result.checkpointDesc !== undefined) {
			await session.addCheckpoint(result.checkpointDesc);
		}
		if (result.helpText !== undefined) {
			// 帮助文本只给用户看，不进入发送给 AI 的上下文。
			await session.addMessage('system', result.helpText, { skipContext: true });
		} else if (result.message !== '') {
			await session.addMessage('system', `（命令）${result.message}`);
		}
	}

	async function handleStateUpdate(patch: StatePatch, desc: string): Promise<void> {
		try {
			await session.update(patch, { desc });
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 编辑已有消息正文：原地改写该消息快照（不新增快照）。失败时上抛保持编辑态。 */
	async function handleEditMessage(id: string, content: string): Promise<void> {
		try {
			await session.editMessage(id, content);
			toasts.success('消息已更新');
		} catch (err) {
			toasts.error(err);
			throw err;
		}
	}

	/** 世界配置覆盖（地点库/衣柜/日程条目）：不生成快照。 */
	async function handleConfigUpdate(patch: ConfigPatch): Promise<void> {
		try {
			await session.applyConfig(patch);
		} catch (err) {
			toasts.error(err);
		}
	}

	async function handleAdvance(minutes: number): Promise<void> {
		try {
			await session.advanceTime(minutes);
		} catch (err) {
			toasts.error(err);
		}
	}

	async function handleCheckout(id: string): Promise<void> {
		try {
			await session.checkout(id);
			toasts.success('已切换到该快照');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 演示：点一句剧本，走一步并重播状态高亮。 */
	async function handleDemoPick(text: string): Promise<void> {
		if (busy || demoAutoRunning) {
			return;
		}
		await handleSend(text, { search: false });
		demoNote = DEMO_CHIPS.find((chip) => chip.text === text)?.note ?? '';
		demoPulse += 1;
	}

	/** 演示：自动跑完剩余剧本，最后切到版本页。 */
	async function handleDemoAuto(): Promise<void> {
		if (busy || demoAutoRunning) {
			return;
		}
		demoAutoRunning = true;
		try {
			for (let index = 0; index < DEMO_CHIPS.length; index += 1) {
				if (!demoAutoRunning) {
					return;
				}
				// 上一步可能仍在生成：等空闲再继续，避免按钮被 busy 吞掉。
				while (busy) {
					await new Promise((resolve) => setTimeout(resolve, 120));
					if (!demoAutoRunning) {
						return;
					}
				}
				const done = demoChipDone(session.conversation);
				if (done[index]) {
					continue;
				}
				const chip = DEMO_CHIPS[index]!;
				await handleSend(chip.text, { search: false });
				demoNote = chip.note;
				demoPulse += 1;
				if (!demoAutoRunning) {
					return;
				}
				await new Promise((resolve) => setTimeout(resolve, 850));
			}
			await new Promise((resolve) => setTimeout(resolve, 500));
			if (demoAutoRunning) {
				handleDemoVersions();
			}
		} finally {
			demoAutoRunning = false;
		}
	}

	function handleDemoStop(): void {
		demoAutoRunning = false;
	}

	function handleDemoSkip(): void {
		demoAutoRunning = false;
		demoDismissed = true;
	}

	function handleDemoVersions(): void {
		demoRolledBack = false;
		showVersions();
	}

	/** 演示：切到换装前的节点，让聊天与状态一起倒退。 */
	async function handleDemoRollback(): Promise<void> {
		const target = demoOutfitParentId;
		if (target === null || busy) {
			return;
		}
		try {
			await session.checkout(target);
			demoRolledBack = true;
			demoPulse += 1;
			showVersions();
			demoNote = `已回到换装前：${formatWorldTime(session.state.schedule.time)} · ${session.state.location.name}`;
			toasts.success('已回到换装前');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 演示：直接开一个空白工作区，转入正常使用。 */
	async function handleDemoOwnStory(): Promise<void> {
		demoAutoRunning = false;
		let name = '我的故事';
		let index = 2;
		while (workspaces.getWorkspaces().some((meta) => meta.name === name)) {
			name = `我的故事 ${index}`;
			index += 1;
		}
		await handleCreateWorkspace(name);
		demoDismissed = true;
	}

	function handleDemoIntroStart(): void {
		showDemoIntro = false;
		tourIndex = 0;
	}

	function handleDemoIntroSkip(): void {
		showDemoIntro = false;
	}

	/** 导览切换站：最后一站需要先把版本页切出来，其余站回到对话。 */
	function handleTourStep(next: number): void {
		if (next === demoTourSteps.length - 1) {
			demoRolledBack = false;
			showVersions();
			return;
		}
		if (isMobile && tab === 'versions') {
			tab = 'chat';
		} else if (!isMobile && inspectorTab === 'timeline') {
			inspectorTab = 'state';
		}
	}

	function handleTourNext(): void {
		if (tourIndex === null) {
			return;
		}
		if (tourIndex >= demoTourSteps.length - 1) {
			handleTourFinish();
			return;
		}
		const next = tourIndex + 1;
		tourIndex = next;
		handleTourStep(next);
	}

	function handleTourPrev(): void {
		if (tourIndex === null || tourIndex === 0) {
			return;
		}
		const next = tourIndex - 1;
		tourIndex = next;
		handleTourStep(next);
	}

	function handleTourFinish(): void {
		tourIndex = null;
		openTab('chat');
		demoRolledBack = false;
		demoNote = '从第一句开始：先问时间，再看看地点怎么变。';
	}

	/** 结尾：跳到设置页填自己的 Key；本演示页没有后端，不收集数据。 */
	async function handleDemoGoSettings(): Promise<void> {
		demoAutoRunning = false;
		demoRolledBack = false;
		tourIndex = null;
		openSettings('model');
		toasts.push('info', '在「模型服务管理」里填自己的 Key；本页不收集数据，Key 只保存在你的浏览器里。');
	}

	/** 结尾：明确关闭预览，下次打开直接进工作区。 */
	async function handleDemoHidePreview(): Promise<void> {
		demoAutoRunning = false;
		demoDismissed = true;
		demoRolledBack = false;
		tourIndex = null;
		showDemoIntro = false;
		await kv.set(DEMO_HIDDEN_KEY, true);
		handleExitToLanding();
		toasts.success('已关闭预览，下次打开会直接进入工作区');
	}

	async function handleCheckpoint(desc: string): Promise<void> {
		try {
			await session.addCheckpoint(desc);
			toasts.success('检查点已保存');
		} catch (err) {
			toasts.error(err);
		}
	}

	async function handleDeleteBranch(tipId: string): Promise<void> {
		if (!window.confirm('删除该分支将移除从分支点到末端的所有快照，且不可恢复。确定删除？')) {
			return;
		}
		try {
			const deleted = await session.deleteBranch(tipId);
			toasts.success(`已删除 ${deleted} 个快照`);
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 批量删除分支（每个分支只删除其独有快照）。 */
	async function handleDeleteBranches(tipIds: string[]): Promise<void> {
		if (tipIds.length === 0) {
			return;
		}
		try {
			const removed = await session.deleteBranches(tipIds);
			toasts.success(`已删除 ${removed} 个快照`);
		} catch (err) {
			toasts.error(err);
		}
	}

	async function handleWorldUpsert(entry: WorldInfoEntry): Promise<void> {
		try {
			await worldInfo.upsert(entry);
		} catch (err) {
			toasts.error(err);
		}
	}

	async function handleWorldRemove(id: string): Promise<void> {
		try {
			await worldInfo.remove(id);
		} catch (err) {
			toasts.error(err);
		}
	}

	async function handleSaveConfig(
		config: Parameters<typeof settings.saveConfig>[0]
	): Promise<void> {
		try {
			await settings.saveConfig(config);
			toasts.success('模型设置已保存');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 模型服务管理的即时保存（换绑/保存服务/调温度等），静默持久化、失败才提示。 */
	async function handleAutoSaveConfig(
		config: Parameters<typeof settings.saveConfig>[0]
	): Promise<void> {
		try {
			await settings.saveConfig(config);
		} catch (err) {
			toasts.error(err);
		}
	}

	async function handleSaveProfile(profile: AppProfile): Promise<void> {
		try {
			await settings.saveProfile(profile);
			toasts.success('角色档案已保存');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 「提示词」标签页保存：同一份档案，仅成功文案不同。 */
	async function handleSavePrompts(profile: AppProfile): Promise<void> {
		try {
			await settings.saveProfile(profile);
			toasts.success('提示词已保存');
		} catch (err) {
			toasts.error(err);
		}
	}

	async function handleSaveDeveloperMode(enabled: boolean): Promise<void> {
		try {
			await settings.saveDeveloperMode(enabled);
			toasts.success(enabled ? '开发者功能已开启' : '开发者功能已关闭');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 保存远程同步设置；启用时立即开始轮询同步。 */
	async function handleSaveSync(next: SyncSettings): Promise<void> {
		try {
			await settings.saveSync(next);
			if (next.enabled) {
				startSync();
			} else {
				syncService.stop();
			}
			toasts.success('数据同步设置已保存');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 进入/切换工作区：切换成功后进入主界面。 */
	async function handleEnterWorkspace(id: string): Promise<void> {
		if (switchingWorkspace) {
			return;
		}
		switchingWorkspace = true;
		try {
			await workspaceService.switchTo(id);
			entered = true;
			settingsOpen = false;
			tab = 'chat';
			workspaceModalOpen = false;
			mobileInspectorOpen = false;
			mobileFeatureOpen = false;
			mobileWorkspaceDrawerOpen = false;
			mobileSettingsSection = null;
			mobileHomeTab = 'chat';
			mobileLandingPrimary = 'chat';
			if (!isMobile) {
				inspectorTab = 'state';
			}
		} catch (err) {
			toasts.error(err);
		} finally {
			switchingWorkspace = false;
		}
	}

	/** 新建工作区并进入。 */
	async function handleCreateWorkspace(name: string): Promise<void> {
		try {
			const meta = await workspaceService.createWorkspace(name);
			entered = true;
			settingsOpen = false;
			tab = 'chat';
			workspaceModalOpen = false;
			mobileInspectorOpen = false;
			mobileFeatureOpen = false;
			mobileWorkspaceDrawerOpen = false;
			mobileSettingsSection = null;
			mobileHomeTab = 'chat';
			mobileLandingPrimary = 'chat';
			if (!isMobile) {
				inspectorTab = 'state';
			}
			toasts.success(`工作区「${meta.name}」已创建`);
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 重命名工作区。 */
	async function handleRenameWorkspace(id: string, name: string): Promise<void> {
		try {
			await workspaces.rename(id, name);
			refreshWorkspaceList();
			toasts.success('工作区已重命名');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 复制工作区：service 自动生成不重名的「xx 副本」并切换过去。 */
	async function handleDuplicateWorkspace(id: string): Promise<void> {
		if (switchingWorkspace) {
			return;
		}
		const source = workspaces.getById(id);
		if (source === undefined) {
			return;
		}
		switchingWorkspace = true;
		try {
			const meta = await workspaceService.duplicateWorkspace(id, `${source.name} 副本`);
			entered = true;
			settingsOpen = false;
			tab = 'chat';
			workspaceModalOpen = false;
			mobileInspectorOpen = false;
			mobileFeatureOpen = false;
			mobileWorkspaceDrawerOpen = false;
			mobileSettingsSection = null;
			toasts.success(`已复制为「${meta.name}」并切换过去`);
		} catch (err) {
			toasts.error(err);
		} finally {
			switchingWorkspace = false;
		}
	}

	/** 删除工作区（确认弹窗展示数据量；删除当前工作区会自动切走）。 */
	async function handleDeleteWorkspace(id: string): Promise<void> {
		const meta = workspaces.getById(id);
		if (meta === undefined) {
			return;
		}
		try {
			const [snapshotCount, worldInfoCount, memoryCount] = await Promise.all([
				snapshotRepo.count(id),
				worldInfoRepo.getAll(id).then((entries) => entries.length),
				memoryRepo.getAll(id).then((entries) => entries.length)
			]);
			if (
				!window.confirm(
					`删除工作区「${meta.name}」？将移除 ${snapshotCount} 个快照、${worldInfoCount} 条世界信息、${memoryCount} 条记忆，且不可恢复。`
				)
			) {
				return;
			}
		} catch (err) {
			toasts.error(err);
			return;
		}
		if (switchingWorkspace) {
			return;
		}
		switchingWorkspace = true;
		try {
			await workspaceService.removeWorkspace(id);
			toasts.success(`工作区「${meta.name}」已删除`);
		} catch (err) {
			toasts.error(err);
		} finally {
			switchingWorkspace = false;
		}
	}

	/** 导出任意工作区（含非当前工作区）为 .cbox。 */
	async function handleExportWorkspaceById(id: string): Promise<void> {
		try {
			const meta = workspaces.getById(id);
			const safeName = (meta?.name ?? 'workspace').replace(/[\\/:*?"<>|]/g, '_');
			const bytes = await workspaceService.exportWorkspace(id);
			const saved = await downloadBytes(`cosbox-${safeName}-${stamp()}.cbox`, bytes);
			toasts.success(saved !== null ? `工作区已导出，保存于：${saved}` : '工作区已导出');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 导入 .cbox 为新工作区并切换过去。 */
	async function handleImportAsNewWorkspace(file: File): Promise<void> {
		if (switchingWorkspace) {
			return;
		}
		switchingWorkspace = true;
		try {
			const bytes = new Uint8Array(await file.arrayBuffer());
			const data = parseWorkspace(bytes);
			const meta = await workspaceService.importAsNewWorkspace(data);
			entered = true;
			settingsOpen = false;
			tab = 'chat';
			workspaceModalOpen = false;
			mobileInspectorOpen = false;
			mobileFeatureOpen = false;
			mobileWorkspaceDrawerOpen = false;
			mobileSettingsSection = null;
			mobileHomeTab = 'chat';
			mobileLandingPrimary = 'chat';
			if (!isMobile) {
				inspectorTab = 'state';
			}
			toasts.success(`已导入为新工作区「${meta.name}」`);
		} catch (err) {
			toasts.error(err);
		} finally {
			switchingWorkspace = false;
		}
	}

	/** 退出到工作区选择初始界面（生成中不可退出）。 */
	function handleExitToLanding(): void {
		if (busy) {
			toasts.push('info', '请先停止当前生成，再退出到工作区选择');
			return;
		}
		syncService.stop();
		workspaceModalOpen = false;
		mobileFeatureOpen = false;
		mobileWorkspaceDrawerOpen = false;
		mobileInspectorOpen = false;
		settingsOpen = false;
		mobileSettingsSection = null;
		entered = false;
		tab = 'chat';
		// 回到会话列表首屏：底部标签复位到「对话」。
		mobileHomeTab = 'chat';
		mobileLandingPrimary = 'chat';
	}

	/** 保存主题（即时生效，SettingsPanel 在每次修改时调用）。 */
	async function handleSaveTheme(next: ThemeConfig): Promise<void> {
		try {
			await settings.saveTheme(next);
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 连接测试：用当前草稿配置验证服务器可用。 */
	async function handleTestSync(draft: SyncSettings): Promise<SyncResult> {
		return syncService.testConnection(draft);
	}

	/** 手动立即同步（先拉远端较新数据，再推送本地）。 */
	async function handleSyncNow(): Promise<SyncResult> {
		return syncService.syncNow();
	}

	/** 获取模型列表（使用设置面板当前草稿配置）。失败返回空列表并由面板显示 toast。 */
	async function handleFetchModels(draft: LlmConfig): Promise<FetchedModel[]> {
		try {
			const models = await fetchModelList(draft.baseUrl, draft.apiKey, draft.useProxy);
			toasts.success(`获取到 ${models.length} 个模型`);
			return models;
		} catch (err) {
			toasts.error(err);
			return [];
		}
	}

	/** 连接测试：验证当前草稿配置的端点与 API Key 是否可用。 */
	async function handleTestConnection(draft: LlmConfig): Promise<void> {
		try {
			await testConnection(draft.baseUrl, draft.apiKey, draft.useProxy);
			toasts.success('连接成功，API 可用');
		} catch (err) {
			toasts.error(err);
		}
	}

	async function handleImport(text: string): Promise<void> {
		try {
			const card = parseCharaCard(text);
			const mapped = mapCardToCosBox(card);
			await session.update(mapped.statePatch, { desc: `导入角色卡「${card.data.name}」` });
			await worldInfo.importEntries(mapped.worldInfo);
			const importedProfile: AppProfile = { ...settings.profile, name: card.data.name };
			if (mapped.systemPrompt !== null) {
				importedProfile.systemPrompt = mapped.systemPrompt;
			}
			await settings.saveProfile(importedProfile);
			if (mapped.greeting !== null) {
				await session.addMessage('assistant', mapped.greeting);
			}
			toasts.success(`角色卡「${card.data.name}」导入成功`);
		} catch (err) {
			toasts.error(err);
		}
	}

	/** AI 生成（地点/衣柜/日程）：走当前模型服务 + review_generation 审查循环。 */
	async function handleAiGenerate(request: GenerationRequest): Promise<GenerationResult> {
		const genConfig = agentConfig();
		const service = new GeneratorService(genConfig.provider === 'demo' ? demoClient : openAiClient);
		// 衣柜生成按版本收敛类型：Web 版不会生成私密穿着条目。
		const editionRequest: GenerationRequest =
			request.kind === 'wardrobe'
				? { ...request, allowedClothingKinds: editionRules.clothingKinds }
				: request;
		const result = await service.generate(editionRequest, genConfig);
		if (request.kind !== 'wardrobe') {
			return result;
		}
		// 二次兜底：模型仍可能把私密词写进名称/描述，Web 版不把它交给候选列表。
		return {
			...result,
			items: result.items.filter(
				(item) => !isWardrobeItemHidden(item as ClothingItem, editionRules)
			)
		};
	}

	/** AI 生成结果批量导入：合并去重后作为世界配置（不生成快照）。 */
	async function handleAiImport(kind: GeneratorKind, items: GeneratedItem[]): Promise<void> {
		const existing: GeneratedItem[] =
			kind === 'locations'
				? session.state.places
				: kind === 'wardrobe'
					? session.state.outfit.wardrobe
					: session.state.schedule.entries;
		const patch = buildImportPatch(kind, items, existing);
		await session.applyConfig(patch);
		toasts.success(`已导入 ${items.length} 项到${KIND_LABELS[kind]}`);
	}

	/** 导出单个配置段（地点/衣柜/日程）为 JSON 模板。 */
	async function handleExportConfig(kind: GeneratorKind, items: GeneratedItem[]): Promise<void> {
		try {
			const saved = await downloadTextFile(
				`${KIND_LABELS[kind]}-${stamp()}.json`,
				serializeConfigPart(kind, items)
			);
			toasts.success(
				saved !== null
					? `已导出${KIND_LABELS[kind]}，保存于：${saved}`
					: `已导出${KIND_LABELS[kind]}`
			);
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 导入单个配置段：解析、去重合并进世界配置。 */
	async function handleImportConfig(kind: GeneratorKind, raw: string): Promise<void> {
		const parsed = parseConfigPart(kind, raw);
		if (parsed.issues.length > 0) {
			toasts.error(parsed.issues.join('；'));
			return;
		}
		const existing: GeneratedItem[] =
			kind === 'locations'
				? session.state.places
				: kind === 'wardrobe'
					? session.state.outfit.wardrobe
					: session.state.schedule.entries;
		const names = new Set(existing.map((item) => itemKeyFor(kind, item)));
		const freshCount = parsed.items.filter((item) => !names.has(itemKeyFor(kind, item))).length;
		await session.applyConfig(buildImportPatch(kind, parsed.items, existing));
		toasts.success(`已导入 ${freshCount} 项到${KIND_LABELS[kind]}`);
	}

	/**
	 * 应用工作区数据到当前工作区：校验快照链后整体恢复本地
	 * （保留当前模型配置与 Key）。仅用于「导入到当前工作区」。
	 */
	async function applyWorkspaceData(data: WorkspaceData): Promise<void> {
		if (data.headId !== null) {
			rebuildFromNodes(
				new Map(data.snapshots.map((node) => [node.id, node])),
				data.headId,
				createInitialState()
			);
		}
		await snapshotRepo.clearAll();
		await snapshotRepo.bulkAdd(data.snapshots);
		await worldInfo.clear();
		await worldInfo.importEntries(data.worldInfo);
		await memoryRepo.clear();
		await memoryRepo.bulkPut(data.memories ?? []);
		await memoryStore.load();
		await settings.saveProfile(data.profile);
		await settings.saveDeveloperMode(data.developerMode);
		await manager.restoreWorkspace(data.config, data.headId);
		// 导入整体替换了剧情数据：压缩边界/调试视图/最近日志一并复位。
		compactState = null;
		debugPrompt = null;
		lastDecisionDebug = null;
		lastAutoExtractCount = 0;
		recentLog = '';
		lastContext = { bundle: null, usage: null, compaction: null, keptRecent: 0 };
	}

	/** 导出当前工作区：除模型配置外的全部数据打包为 .cbox。 */
	async function handleExportWorkspace(): Promise<void> {
		try {
			const bytes = await workspaceService.exportWorkspace(scope.get());
			const saved = await downloadBytes(`cosbox-${stamp()}.cbox`, bytes);
			toasts.success(saved !== null ? `工作区已导出，保存于：${saved}` : '工作区已导出');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 导入工作区到当前工作区：校验后整体恢复（保留当前模型配置与 Key）。 */
	async function handleImportWorkspace(file: File): Promise<void> {
		const bytes = new Uint8Array(await file.arrayBuffer());
		const data = parseWorkspace(bytes);
		await applyWorkspaceData(data);
		toasts.success('工作区已导入');
	}

	/** 生成文件名时间戳：YYYYMMDD-HHmm。 */
	function stamp(): string {
		const now = new Date();
		const pad = (value: number): string => String(value).padStart(2, '0');
		return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
	}

	async function handleExport(): Promise<void> {
		try {
			const attributes = session.state.attributes;
			const name =
				settings.profile.name || (typeof attributes.name === 'string' ? attributes.name : '角色');
			const tags =
				typeof attributes.tags === 'string'
					? attributes.tags
							.split(',')
							.map((tag) => tag.trim())
							.filter((tag) => tag !== '')
					: undefined;
			const card = buildCharaCardV3({
				name,
				systemPrompt: charaCardSystemPrompt(name),
				worldInfo: worldInfo.entries,
				conversation: session.conversation,
				creator: typeof attributes.creator === 'string' ? attributes.creator : undefined,
				characterVersion:
					typeof attributes.character_version === 'string'
						? attributes.character_version
						: undefined,
				tags
			});
			const saved = await downloadTextFile(`${name}.chara-v3.json`, serializeCharaCard(card));
			toasts.success(saved !== null ? `角色卡已导出，保存于：${saved}` : '角色卡已导出');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 导出最近消息日志（从最近一次用户发言开始的全部文本）。 */
	async function handleExportLog(): Promise<void> {
		if (recentLog.trim() === '') {
			toasts.push('info', '暂无最近日志，发送一条消息后即可导出');
			return;
		}
		try {
			const saved = await downloadTextFile(`cosbox-log-${stamp()}.txt`, recentLog);
			toasts.success(saved !== null ? `最近日志已导出，保存于：${saved}` : '最近日志已导出');
		} catch (err) {
			toasts.error(err);
		}
	}
</script>

{#snippet versionCue()}
	{#if demoFeaturesEnabled && isDemoWorkspace && !demoDismissed && demoDoneCount > 0}
		<DemoVersionCue
			rolledBack={demoRolledBack}
			canRollback={demoOutfitParentId !== null}
			onRollback={() => void handleDemoRollback()}
			onContinue={() => openTab('chat')}
			onOwnStory={() => void handleDemoOwnStory()}
			onGoSettings={() => void handleDemoGoSettings()}
			onHidePreview={() => void handleDemoHidePreview()}
		/>
	{/if}
{/snippet}

{#snippet monitorPanel()}
	<MonitorPanel
		counters={metrics.counters}
		turns={metrics.turns}
		events={metrics.events}
		onReset={() => {
			void metrics.reset().then(() => toasts.success('已清空监控数据'));
		}}
	/>
{/snippet}

{#snippet settingsPanel(section: SettingsSectionId | 'all')}
	<SettingsPanel
		config={settings.config}
		profile={settings.profile}
		developerMode={settings.developerMode}
		syncSettings={settings.sync}
		onSaveConfig={handleSaveConfig}
		onSaveProfile={handleSaveProfile}
		onSaveDeveloperMode={handleSaveDeveloperMode}
		onSaveSync={handleSaveSync}
		onTestSync={handleTestSync}
		onSyncNow={handleSyncNow}
		theme={settings.theme}
		onSaveTheme={handleSaveTheme}
		onAutoSaveConfig={handleAutoSaveConfig}
		onFetchModels={handleFetchModels}
		onTestConnection={handleTestConnection}
		onExportWorkspace={handleExportWorkspace}
		onImportWorkspace={handleImportWorkspace}
		{section}
	/>
{/snippet}

{#snippet inspectorPane()}
	<Inspector
		active={inspectorTab}
		onSelect={selectInspectorTab}
		pulse={demoPulse}
		characterState={session.state}
		onStateUpdate={handleStateUpdate}
		snapshots={session.snapshots}
		headId={session.headId}
		branches={session.branches}
		onCheckout={handleCheckout}
		onAddCheckpoint={handleCheckpoint}
		onDeleteBranch={handleDeleteBranch}
		onDeleteBranches={handleDeleteBranches}
		config={activeChatConfig}
		context={lastContext.bundle}
		usage={lastContext.usage}
		restored={restoredContextSummary}
		compaction={lastContext.compaction}
		autoCompact={settings.config.autoCompact === true}
		compactThreshold={settings.config.compactThreshold ?? DEFAULT_COMPACT_THRESHOLD}
		{compacting}
		onCompactNow={handleCompactNow}
		cue={versionCue}
	/>
{/snippet}

{#snippet mainPanels()}
	{#if tab === 'chat'}
		<ChatPanel
			conversation={session.conversation}
			characterState={session.state}
			{assistantName}
			{busy}
			{searchSupported}
			{searching}
			developerMode={settings.developerMode}
			{debugPrompt}
			decisionDebug={lastDecisionDebug}
			onPreview={handlePreview}
			onSend={handleSend}
			onEditMessage={handleEditMessage}
			{recentLog}
			onExportLog={handleExportLog}
			{streamingSegments}
			{streamingPhase}
			branches={session.branches}
			snapshots={session.snapshots}
			headId={session.headId}
			allowStateTools={settings.config.allowAiStateTools === true}
			onRetry={handleRetry}
			onConfirmState={handleConfirmState}
			onSwitchBranch={handleSwitchBranch}
			onStop={handleStop}
			demo={demoDockModel}
		/>
	{:else if tab === 'character'}
		<CharacterProfilePanel
			profile={settings.profile}
			characterState={session.state}
			workspaceName={currentWorkspaceName}
			pulse={demoPulse}
			onOpenState={openCharacterState}
			onOpenWardrobe={() => selectSubTab('wardrobe')}
			onOpenSchedule={() => selectSubTab('schedule')}
			onOpenTimeline={openCharacterTimeline}
		/>
	{:else if tab === 'locations'}
		<LocationsPanel
			places={session.state.places}
			location={session.state.location}
			onUpdate={handleStateUpdate}
			onConfig={handleConfigUpdate}
			onAiGenerate={handleAiGenerate}
			onAiImport={handleAiImport}
			onExportConfig={handleExportConfig}
			onImportConfig={handleImportConfig}
		/>
	{:else if tab === 'wardrobe'}
		<WardrobePanel
			outfit={session.state.outfit}
			onUpdate={handleStateUpdate}
			onConfig={handleConfigUpdate}
			onAiGenerate={handleAiGenerate}
			onAiImport={handleAiImport}
			onExportConfig={handleExportConfig}
			onImportConfig={handleImportConfig}
		/>
	{:else if tab === 'schedule'}
		<SchedulePanel
			schedule={session.state.schedule}
			onAdvance={handleAdvance}
			onConfig={handleConfigUpdate}
			onAiGenerate={handleAiGenerate}
			onAiImport={handleAiImport}
			onExportConfig={handleExportConfig}
			onImportConfig={handleImportConfig}
		/>
	{:else if tab === 'versions'}
		<div class="version-tab">
			{@render versionCue()}
			<VersionPanel
				snapshots={session.snapshots}
				headId={session.headId}
				branches={session.branches}
				onCheckout={handleCheckout}
				onAddCheckpoint={handleCheckpoint}
				onDeleteBranch={handleDeleteBranch}
				onDeleteBranches={handleDeleteBranches}
			/>
		</div>
	{:else if tab === 'state'}
		<StatePanel characterState={session.state} onUpdate={handleStateUpdate} />
	{:else if tab === 'world'}
		<WorldInfoPanel
			entries={worldInfo.entries}
			onUpsert={handleWorldUpsert}
			onRemove={handleWorldRemove}
		/>
	{:else if tab === 'prompts'}
		<PromptPanel profile={settings.profile} onSaveProfile={handleSavePrompts} />
	{:else if tab === 'memory'}
		<MemoryPanel
			entries={memoryStore.sorted}
			extracting={memoryExtracting}
			onAdd={handleMemoryAdd}
			onUpdate={handleMemoryUpdate}
			onRemove={handleMemoryRemove}
			onExtract={handleMemoryExtract}
			onImportExtracted={handleMemoryImportExtracted}
		/>
	{:else if tab === 'monitor'}
		{@render monitorPanel()}
	{:else if tab === 'transfer'}
		<ImportExportPanel
			onImport={handleImport}
			onExport={handleExport}
			profileName={settings.profile.name}
		/>
	{:else}
		<ChatPanel
			conversation={session.conversation}
			characterState={session.state}
			{assistantName}
			{busy}
			{searchSupported}
			{searching}
			developerMode={settings.developerMode}
			{debugPrompt}
			decisionDebug={lastDecisionDebug}
			onPreview={handlePreview}
			onSend={handleSend}
			onEditMessage={handleEditMessage}
			{recentLog}
			onExportLog={handleExportLog}
			{streamingSegments}
			{streamingPhase}
			branches={session.branches}
			snapshots={session.snapshots}
			headId={session.headId}
			allowStateTools={settings.config.allowAiStateTools === true}
			onRetry={handleRetry}
			onConfirmState={handleConfirmState}
			onSwitchBranch={handleSwitchBranch}
			onStop={handleStop}
			demo={demoDockModel}
		/>
	{/if}
{/snippet}

{#snippet mobileSettingsMenu()}
	<div class="mobile-settings-menu">
		{#if entered}
			<div class="mobile-screen-head">
				<button
					class="mobile-back"
					aria-label="返回对话"
					onclick={() => {
						tab = 'chat';
						mobileSettingsSection = null;
					}}><ChevronLeft size={20} /></button
				>
				<span class="mobile-screen-title">设置</span>
			</div>
		{/if}
		<div class="mobile-settings-title">设置</div>
		<div class="mobile-settings-search">
			<Icon name="search" size={15} />
			<input
				bind:value={mobileSettingsQuery}
				placeholder="搜索设置"
				aria-label="搜索设置"
				autocomplete="off"
				spellcheck="false"
				onkeydown={(event) => {
					if (event.key === 'Escape' && mobileSettingsQuery !== '') {
						event.preventDefault();
						mobileSettingsQuery = '';
					}
				}}
			/>
		</div>
		{#if filteredMobileSettingsGroups.length === 0}
			<div class="mobile-settings-empty" role="status">
				<strong>没有匹配的设置分组</strong>
				<span>试试「模型」「主题」「工作区」等关键词。</span>
			</div>
		{:else}
			{#each filteredMobileSettingsGroups as group (group.label)}
				<div class="mobile-settings-group-label">{group.label}</div>
				<div class="mobile-settings-group">
					{#each group.items as item (item.id)}
						<button
							class="mobile-settings-item"
							data-section={item.id}
							onclick={() => {
								mobileSettingsSection = item.id;
								if (!entered) {
									mobileHomeTab = 'settings-detail';
								}
							}}
						>
							<span class="mobile-settings-icon"><Icon name={item.icon} size={16} /></span>
							<span class="mobile-settings-text">
								<span class="mobile-settings-label">{item.label}</span>
								<span class="mobile-settings-desc">{item.desc}</span>
							</span>
							<span class="mobile-settings-caret"><ChevronRight size={16} /></span>
						</button>
					{/each}
				</div>
			{/each}
		{/if}
	</div>
{/snippet}

{#snippet mobileSettingsDetail()}
	{@const section = activeMobileSettingsSection ?? 'model'}
	{@const meta = SETTINGS_SECTIONS.find((item) => item.id === section) ?? SETTINGS_SECTIONS[0]!}
	<div class="mobile-screen">
		<div class="mobile-screen-head">
			<button
				class="mobile-back"
				aria-label="返回设置菜单"
				onclick={() => {
					mobileSettingsSection = null;
					if (!entered) {
						mobileHomeTab = 'settings';
					}
				}}><ChevronLeft size={20} /></button
			>
			<span class="mobile-screen-title">{meta.label}</span>
		</div>
		<div class="mobile-screen-body">
			{#if section === 'monitor'}
				{@render monitorPanel()}
			{:else}
				{@render settingsPanel(section)}
			{/if}
		</div>
	</div>
{/snippet}

{#snippet mobileBottomNav()}
	<nav class="mobile-home-tabs" aria-label="主导航">
		{#each PRIMARY_NAV as item (item.id)}
			<button
				class="mobile-home-tab"
				class:active={mobileActivePrimary === item.id}
				data-primary={item.id}
				aria-current={mobileActivePrimary === item.id ? 'page' : undefined}
				onclick={() => selectMobilePrimary(item.id)}
			>
				<span class="mobile-home-tab-ico"><Icon name={item.icon} size={19} /></span>
				<span>{item.label}</span>
			</button>
		{/each}
	</nav>
{/snippet}

{#snippet secondaryNav(mobile = false)}
	<div class="workspace-subnav" class:mobile-subnav={mobile} aria-label="二级导航">
		{#each secondaryTabs as item (item.id)}
			<button
				class="subnav-btn"
				class:active={tab === item.id}
				data-tab={item.id}
				aria-current={tab === item.id ? 'page' : undefined}
				onclick={() => selectSubTab(item.id)}
			>
				<Icon name={item.icon} size={14} />
				<span>{item.label}</span>
			</button>
		{/each}
	</div>
{/snippet}

<div class="app" class:titlebar-mode={tauriDesktop}>
	{#if demoFeaturesEnabled && showDemoIntro}
		<DemoIntro onStart={handleDemoIntroStart} onSkip={handleDemoIntroSkip} />
	{/if}
	{#if demoFeaturesEnabled && tourIndex !== null && demoTourSteps[tourIndex] !== undefined}
		{#key tourIndex}
			<DemoTour
				steps={demoTourSteps}
				index={tourIndex}
				onNext={handleTourNext}
				onPrev={handleTourPrev}
				onSkip={handleTourFinish}
			/>
		{/key}
	{/if}
	<!-- 主题背景图图层：图片与透明度由 JS 直接设置，不走 CSS 变量
	     （超长 data URL 存 CSS 变量在部分浏览器会解析失败）。 -->
	<div class="theme-backdrop" aria-hidden="true"></div>
	{#if tauriDesktop}
		<Titlebar
			workspaces={workspaceList}
			{currentWorkspaceId}
			timeText={formatWorldTime(session.state.schedule.time)}
			{providerLabel}
			snapshotCount={session.snapshots.length}
			{busy}
		/>
	{/if}
	{#if entered && !tauriDesktop && !isMobile}
		<header class="header">
			<div class="brand">
				<span class="brand-mark" aria-hidden="true"></span>
				<span>CosBox</span>
			</div>
			<div class="header-spacer"></div>
			<span class="chip"
				><span class="dot"></span>{formatWorldTime(session.state.schedule.time)}</span
			>
			<span class="chip ok"><span class="dot"></span>{providerLabel}</span>
			<span class="chip"><span class="dot"></span>{session.snapshots.length} 快照</span>
			{#if busy}
				<span class="chip busy"><span class="dot"></span>思考中…</span>
			{/if}
		</header>
	{/if}

	{#if !booted}
		<div class="body landing">
			<main class="content full">
				<div class="panel">
					<p class="empty-hint">正在加载本地数据库…</p>
				</div>
			</main>
		</div>
	{:else if !entered}
		{#if isMobile}
			<div class="mobile-home">
				{#if mobileHomeTab === 'settings' || mobileHomeTab === 'settings-detail' || mobileLandingPrimary === 'settings'}
					{#if mobileHomeTab === 'settings-detail'}
						{@render mobileSettingsDetail()}
					{:else}
						{@render mobileSettingsMenu()}
					{/if}
				{:else if mobileLandingPrimary === 'chat'}
					<WorkspaceListHome
						workspaces={workspaceList}
						busy={switchingWorkspace}
						onEnter={handleEnterWorkspace}
						onOpenManager={() => openWorkspaceModal(false)}
						onEditAvatar={(meta) => (avatarEditing = meta)}
					/>
				{:else}
					<div class="mobile-guard">
						<div class="mobile-guard-icon">
							<Icon
								name={PRIMARY_NAV.find((item) => item.id === mobileLandingPrimary)?.icon ??
									'message-circle'}
								size={26}
							/>
						</div>
						<h2>{PRIMARY_NAV.find((item) => item.id === mobileLandingPrimary)?.label}</h2>
						<p>选择一个工作区后，这里会显示该工作区的真实内容。</p>
						<button
							class="btn btn-primary"
							onclick={() => {
								mobileLandingPrimary = 'chat';
								mobileHomeTab = 'chat';
							}}
						>
							去选择工作区
						</button>
					</div>
				{/if}
				{@render mobileBottomNav()}
			</div>
		{:else}
			<div class="body landing">
				<main class="content full">
					<WorkspaceHome
						workspaces={workspaceList}
						currentId={currentWorkspaceId}
						busy={switchingWorkspace}
						onEnter={handleEnterWorkspace}
						onCreate={handleCreateWorkspace}
						onRename={handleRenameWorkspace}
						onDuplicate={handleDuplicateWorkspace}
						onDelete={handleDeleteWorkspace}
						onExport={handleExportWorkspaceById}
						onImportFile={handleImportAsNewWorkspace}
						onEditAvatar={(meta) => (avatarEditing = meta)}
					/>
				</main>
			</div>
		{/if}
	{:else if isMobile}
		{#if tab !== 'settings'}
			<header class="mobile-chat-head">
				<button
					class="mobile-back"
					aria-label={tab === 'chat' ? '返回会话列表' : '返回对话'}
					onclick={() => {
						if (tab === 'chat') {
							handleExitToLanding();
						} else {
							tab = 'chat';
							mobileSettingsSection = null;
						}
					}}><ChevronLeft size={20} /></button
				>
				{#if tab === 'chat'}
					<button
						class="mobile-chat-title"
						data-demo-tour="mobile-state"
						aria-label="实时状态"
						title="查看状态、版本与上下文"
						onclick={() => (mobileInspectorOpen = true)}
					>
						<span class="mobile-chat-name">{currentWorkspaceName}</span>
						<span class="mobile-chat-sub"
							>{formatWorldTime(session.state.schedule.time)} ·
							{session.state.location.name}</span
						>
					</button>
				{:else}
					<div class="mobile-chat-title static">
						<span class="mobile-chat-name">{currentWorkspaceName}</span>
						<span class="mobile-chat-sub"
							>{TAB_META[tab].label ?? ''} · {formatWorldTime(
								session.state.schedule.time
							)}</span
						>
					</div>
				{/if}
				{#if busy}
					<span class="chip busy"><span class="dot"></span>思考中…</span>
				{/if}
				{#if tab === 'chat'}
					<button
						class="mobile-feature-toggle"
						data-demo-tour="mobile-menu"
						aria-label="功能菜单"
						title="功能菜单"
						onclick={() => (mobileFeatureOpen = true)}><Ellipsis size={20} /></button
					>
				{/if}
			</header>
		{/if}

		{#if tab === 'chat'}
			<main class="content mobile-content">
				{@render mainPanels()}
			</main>
		{:else if tab === 'settings'}
			<div class="mobile-content mobile-settings-page">
				{#if activeMobileSettingsSection === null}
					{@render mobileSettingsMenu()}
				{:else}
					{@render mobileSettingsDetail()}
				{/if}
			</div>
		{:else}
			{#if secondaryTabs.length > 0}
				{@render secondaryNav(true)}
			{/if}
			<main class="content mobile-content mobile-feature-content">
				{@render mainPanels()}
			</main>
		{/if}

		{#if tab !== 'chat' && tab !== 'versions'}
			{@render mobileBottomNav()}
		{/if}

		{#if mobileInspectorOpen}
			<div
				class="mp-sheet-backdrop open"
				role="presentation"
				onclick={() => (mobileInspectorOpen = false)}
			></div>
			<div class="mobile-inspector-sheet" role="dialog" aria-label="状态检视器">
				<div class="mobile-sheet-head">
					<button
						class="sheet-grab"
						aria-label="关闭状态检视器"
						title="关闭"
						onclick={() => (mobileInspectorOpen = false)}
					></button>
				</div>
				{@render inspectorPane()}
			</div>
		{/if}
	{:else}
		<div class="body">
			<AppRail active={primary} onSelect={selectPrimary} />
			<WorkspaceSidebar
				workspaces={workspaceList}
				currentId={currentWorkspaceId}
				currentName={currentWorkspaceName}
				open={sidebarOpen}
				busy={busy || switchingWorkspace}
				onEnter={(id) => void handleEnterWorkspace(id)}
				onManage={() => openWorkspaceModal(false)}
				onExit={handleExitToLanding}
			/>
			<main class="stage">
				<div class="topbar">
					<div class="topbar-left">
						<button
							class="btn-ghost topbar-icon"
							title="展开/收起左侧工作区侧栏"
							aria-label="切换工作区侧栏"
							onclick={() => (sidebarOpen = !sidebarOpen)}
						>
							<Icon name="sidebar-left" size={17} />
						</button>
						<div class="topbar-titles">
							<div class="topbar-title">
								{settingsOpen
									? '设置'
									: tab === 'chat'
										? currentWorkspaceName
										: TAB_META[tab].label}
							</div>
							<div class="topbar-sub">
								{#if settingsOpen}
									模型、外观与数据
								{:else if tab === 'chat'}
									{formatWorldTime(session.state.schedule.time)} · {session.state.location.name} ·
									{session.snapshots.length} 快照
								{:else}
									{currentWorkspaceName}
								{/if}
							</div>
						</div>
					</div>
					<div class="topbar-actions">
						{#if busy}
							<span class="badge-pill accent">思考中…</span>
						{/if}
						<button
							class="btn-ghost topbar-cmd-btn"
							title="命令面板 (Ctrl/⌘+K)"
							aria-label="命令面板"
							onclick={openCommandPalette}
						>
							<Icon name="command" size={16} />
							<span class="topbar-action-label">命令</span>
							<kbd class="kbd-chip topbar-kbd">{isMacPlatform ? '⌘K' : 'Ctrl K'}</kbd>
						</button>
						{#if tab === 'chat' && !settingsOpen}
							<button
								class="btn-ghost topbar-inspector-toggle"
								class:active={inspectorOpen}
								title="开关右侧状态检视器"
								aria-label="切换检视器"
								aria-pressed={inspectorOpen}
								onclick={() => (inspectorOpen = !inspectorOpen)}
							>
								<Icon name="sidebar" size={16} />
								<span class="topbar-action-label">检视器</span>
							</button>
						{/if}
					</div>
				</div>
				{#if secondaryTabs.length > 0 && !settingsOpen}
					{@render secondaryNav(false)}
				{/if}
				<div class="stage-content">
					{@render mainPanels()}
				</div>
				{#if settingsOpen}
					<SettingsModal
						section={settingsSection}
						onSelectSection={openSettingsSection}
						onClose={() => (settingsOpen = false)}
						workspaceName={currentWorkspaceName}
						config={settings.config}
						profile={settings.profile}
						developerMode={settings.developerMode}
						syncSettings={settings.sync}
						theme={settings.theme}
						onSaveConfig={handleSaveConfig}
						onSaveProfile={handleSaveProfile}
						onSaveDeveloperMode={handleSaveDeveloperMode}
						onSaveSync={handleSaveSync}
						onSaveTheme={handleSaveTheme}
						onAutoSaveConfig={handleAutoSaveConfig}
						onTestSync={handleTestSync}
						onSyncNow={handleSyncNow}
						onFetchModels={handleFetchModels}
						onTestConnection={handleTestConnection}
						onExportWorkspace={handleExportWorkspace}
						onImportWorkspace={handleImportWorkspace}
						monitor={monitorPanel}
					/>
				{/if}
			</main>
			{#if tab === 'chat' && !settingsOpen}
				<aside class="inspector" class:open={inspectorOpen} aria-label="状态检视器">
					<div class="inspector-inner">
						{@render inspectorPane()}
					</div>
				</aside>
			{/if}
		</div>
	{/if}

	{#if entered && isMobile && mobileFeatureOpen}
		<MobileFeatureDrawer
			active={tab}
			workspace={currentWorkspaceMeta ?? { name: currentWorkspaceName }}
			onSelect={(next) => {
				mobileFeatureOpen = false;
				mobileInspectorOpen = false;
				if (next === 'settings') {
					tab = 'settings';
					mobileSettingsSection = null;
				} else if (next === 'monitor') {
					tab = 'settings';
					mobileSettingsSection = 'monitor';
				} else {
					mobileSettingsSection = null;
					tab = next;
				}
			}}
			onOpenWorkspaces={() => {
				mobileFeatureOpen = false;
				mobileWorkspaceDrawerOpen = true;
			}}
			onClose={() => (mobileFeatureOpen = false)}
		/>
	{/if}

	{#if entered && isMobile && mobileWorkspaceDrawerOpen}
		<MobileWorkspaceDrawer
			workspaces={workspaceList}
			currentId={currentWorkspaceId}
			busy={busy || switchingWorkspace}
			onEnter={(id) => {
				mobileWorkspaceDrawerOpen = false;
				void handleEnterWorkspace(id);
			}}
			onManage={() => openWorkspaceModal(false)}
			onClose={() => (mobileWorkspaceDrawerOpen = false)}
		/>
	{/if}

	{#if avatarEditing !== null}
		<AvatarEditor
			name={avatarEditing.name}
			avatar={avatarEditing.avatar}
			fullscreen={isMobile}
			onSave={(avatar) => void handleSaveAvatar(avatar)}
			onClose={() => (avatarEditing = null)}
		/>
	{/if}

	{#if workspaceModalOpen}
		<WorkspaceModal
			workspaces={workspaceList}
			currentId={currentWorkspaceId}
			busy={busy || switchingWorkspace}
			focusCreate={workspaceModalFocusCreate}
			onClose={closeWorkspaceModal}
			onEnter={handleEnterWorkspace}
			onCreate={handleCreateWorkspace}
			onRename={handleRenameWorkspace}
			onDuplicate={handleDuplicateWorkspace}
			onDelete={handleDeleteWorkspace}
			onExport={handleExportWorkspaceById}
			onImportFile={handleImportAsNewWorkspace}
			onEditAvatar={(meta) => (avatarEditing = meta)}
		/>
	{/if}

	{#if commandOpen}
		<CommandPalette items={commandItems} onClose={closeCommandPalette} />
	{/if}

	<Toasts toasts={toasts.toasts} onDismiss={(id) => toasts.remove(id)} />
</div>
