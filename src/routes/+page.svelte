<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { ChevronRight } from '@lucide/svelte';
	import type {
		ChatMessageView,
		ClothingItem,
		ConfigPatch,
		MessageSegment,
		StatePatch,
		WorldInfoEntry
	} from '../lib/core/types';
	import { formatWorldTime } from '../lib/core/state';
	import { clonePlain } from '../lib/core/clone';
	import {
		buildBaseSystemPrompt,
		buildContext,
		DEFAULT_MEMORY_INJECT_LIMIT,
		type ContextBundle,
		type ContextPipelineInput,
		type PromptSections
	} from '../lib/context/pipeline';
	import { summarizeState } from '../lib/context/state-summary';
	import { evaluateWorldInfo, type WorldInfoOptions } from '../lib/context/world-info';
	import { excludeFromContext } from '../lib/context/history';
	import { StorageProvider } from '../lib/storage/storage-provider';
	import {
		buildCharaCardPng,
		buildCharaCardV3,
		mapCardToCosBox,
		parseCharaCard,
		parseCharaCardPng,
		serializeCharaCard,
		type CharaCardProfilePatch,
		type CharaCardV3,
		type ImportImpactReport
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
		buildCompactedHistory,
		DEFAULT_COMPACT_THRESHOLD,
		DEFAULT_KEEP_RECENT,
		messagesAfterBoundary,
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
	import {
		estimateCost,
		estimateMessagesTokens,
		findModelInfo,
		resolveContextWindow
	} from '../lib/llm/model-info';
	import {
		extractMemoriesFromConversation,
		memoryExtractionProvenance
	} from '../lib/memory/extract';
	import type {
		ExtractedMemory,
		MemoryEntry,
		MemoryExtractionProvenance
	} from '../lib/memory/types';
	import { newId } from '../lib/utils/id';
	import { sanitizeAssistantText } from '../lib/llm/message-time';
	import { createLlmClient } from '../lib/llm/client';
	import { findProviderPreset } from '../lib/llm/providers';
	import {
		deriveModelPickerOptions,
		parseBindingValue,
		resolveModelPickerOption,
		resolveServiceConfig
	} from '../lib/llm/model-services';
	import { fetchModelList, testConnection, type FetchedModel } from '../lib/llm/model-service';
	import type { DecisionDebugView } from '../lib/llm/state-decision';
	import {
		buildStateTools,
		isToolErrorOutput,
		type ExecutedToolCall
	} from '../lib/llm/state-tools';
	import type { LlmConfig, ToolCall, TokenUsage } from '../lib/llm/types';
	import type { GenerationSnapshot } from '../lib/llm/generation-metrics';
	import { SyncService, type SyncResult } from '../lib/sync/sync-service';
	import type { SyncSettings } from '../lib/sync/types';
	import { applyThemeToDocument, type ThemeConfig } from '../lib/theme/theme';
	import { applyWindowAppearance } from '../lib/platform/window-appearance';
	import {
		getEditionRules,
		isWardrobeItemHidden,
		stateSummaryOptionsFor
	} from '../lib/platform/edition';
	import { isDesktopTauri, isTauri } from '../lib/platform/updater';
	import {
		focusMainWindow,
		isMiniChatWindow,
		openMiniChatWindow
	} from '../lib/platform/mini-chat-window';
	import {
		createWindowSync,
		type WindowSync,
		type WindowSyncMessage
	} from '../lib/platform/window-sync';
	import { createHistoryBackSync } from '../lib/platform/back-nav';
	import { hasStorageInitializationMarker, markStorageInitialized } from '../lib/platform/storage';
	import { validateSnapshotGraph } from '../lib/core/snapshot';
	import type { SearchResult } from '../lib/search/types';
	import { WebSearchClient } from '../lib/search/search-client';
	import { isWebSearchConfigured } from '../lib/search/providers';
	import type { AppProfile } from '../lib/stores/settings.svelte';
	import { CharacterManager } from '../lib/manager/character-manager';
	import { applySlashCommand, parseSlashCommand, type SlashCommand } from '../lib/utils/slash';
	import { createCharacterSession } from '../lib/stores/character.svelte';
	import { createContextUsageStore } from '../lib/stores/context-usage.svelte';
	import { createMemoryStore } from '../lib/stores/memory.svelte';
	import { createDataBankStore } from '../lib/stores/data-bank.svelte';
	import type { DataBankHit } from '../lib/data-bank/types';
	import { createMetricsStore } from '../lib/stores/metrics.svelte';
	import { createGenerationMetricsStore } from '../lib/stores/generation-metrics.svelte';
	import {
		buildContextPanelView,
		buildMonitorPanelView
	} from '../lib/components/context-panel/view-models';
	import { createSettingsStore } from '../lib/stores/settings.svelte';
	import { createToasts, type TabId } from '../lib/stores/ui.svelte';
	import { requestConfirmation } from '../lib/stores/confirm.svelte';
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
		demoFeaturesEnabledForRuntime,
		ensureDemoWorkspace,
		type DemoDockModel,
		type DemoTourStep
	} from '../lib/workspace/demo';
	import type { WorkspaceMeta, WorkspaceAvatar } from '../lib/workspace/types';
	import {
		GUIDED_DEMO_STEPS,
		guidedAppearanceKey,
		guidedBackgroundKey,
		guidedMessageFlags,
		type GuidedDemoBaseline
	} from '../lib/workspace/guided-demo';
	import {
		SECONDARY_NAV,
		SETTINGS_GROUPS,
		SETTINGS_SECTIONS,
		TAB_META,
		defaultTabForPrimary,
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
	import ConfirmDialog from '../lib/components/ConfirmDialog.svelte';
	import DemoDirector from '../lib/components/DemoDirector.svelte';
	import MobileBottomNav from '../lib/components/MobileBottomNav.svelte';
	import MobileSessionsPage from '../lib/components/MobileSessionsPage.svelte';
	import DemoTour from '../lib/components/DemoTour.svelte';
	import DemoVersionCue from '../lib/components/DemoVersionCue.svelte';
	import Icon from '../lib/components/Icon.svelte';
	import ImportExportPanel from '../lib/components/ImportExportPanel.svelte';
	import Inspector from '../lib/components/Inspector.svelte';
	import MiniChatWindow from '../lib/components/MiniChatWindow.svelte';
	import LocationsPanel from '../lib/components/LocationsPanel.svelte';
	import MemoryPanel from '../lib/components/MemoryPanel.svelte';
	import StatisticsPanel from '../lib/components/StatisticsPanel.svelte';
	import PromptPanel from '../lib/components/PromptPanel.svelte';
	import SchedulePanel from '../lib/components/SchedulePanel.svelte';
	import SettingsModal from '../lib/components/SettingsModal.svelte';
	import SettingsPanel from '../lib/components/SettingsPanel.svelte';
	import SettingsSearch from '../lib/components/settings/SettingsSearch.svelte';
	import NewBadge from '../lib/components/NewBadge.svelte';
	import { confirmNewBadgeSection, initializeNewBadges } from '../lib/settings/new-badges';
	import ProfileSettings from '../lib/components/settings/pages/ProfileSettings.svelte';
	import AboutSettings from '../lib/components/settings/pages/AboutSettings.svelte';
	import WebSearchSettings from '../lib/components/settings/pages/WebSearchSettings.svelte';
	import DataBankSettings from '../lib/components/settings/pages/DataBankSettings.svelte';
	import AppearanceSettings from '../lib/components/settings/pages/AppearanceSettings.svelte';
	import type { SettingsSearchItem } from '../lib/settings/search';
	import StatePanel from '../lib/components/StatePanel.svelte';
	import Toasts from '../lib/components/Toasts.svelte';
	import VersionPanel from '../lib/components/VersionPanel.svelte';
	import WardrobePanel from '../lib/components/WardrobePanel.svelte';
	import WorldInfoPanel from '../lib/components/WorldInfoPanel.svelte';
	import WorkspaceModal from '../lib/components/WorkspaceModal.svelte';
	import WorkspaceSidebar from '../lib/components/WorkspaceSidebar.svelte';
	import Titlebar from '../lib/components/Titlebar.svelte';

	// 在启动存储初始化前探测旧用户数据，区分升级与新装。
	void initializeNewBadges();

	/** 自动记忆提取的固定触发阈值：累计 N 条新对话消息后提取一次（用户/角色各算一条）。 */
	const AUTO_MEMORY_EXTRACT_EVERY_MSGS = 10;

	/** 当前工作区定位器：三表仓储按它过滤，切换工作区 = set + 重载。 */
	const scope = new WorkspaceScope();
	const storage = new StorageProvider(scope);
	const kv = storage.kv;
	const scopedKv = createScopeKv(kv, scope);
	const snapshotRepo = storage.snapshots;
	const manager = new CharacterManager({
		snapshots: snapshotRepo,
		kv: scopedKv
	});
	const contextUsage = createContextUsageStore(scopedKv);
	const memoryRepo = storage.memories;
	const memoryStore = createMemoryStore(memoryRepo);
	const metrics = createMetricsStore(kv);
	const generationMetrics = createGenerationMetricsStore(scopedKv);
	const session = createCharacterSession(manager);
	const settings = createSettingsStore(kv, scopedKv);
	const dataBank = createDataBankStore(kv, scopedKv);
	const worldInfoRepo = storage.worldInfo;
	const worldInfo = createWorldInfoStore(worldInfoRepo);
	const worldInfoEvaluation = $derived(
		evaluateWorldInfo(
			excludeFromContext(session.conversation).map((message) => message.content),
			worldInfo.entries,
			settings.config.worldInfo
		)
	);
	const syncService = new SyncService(scopedKv);
	const workspaces = new WorkspaceRegistry(kv);
	const workspaceService = new WorkspaceService({
		registry: workspaces,
		scope,
		snapshots: snapshotRepo,
		worldInfo: worldInfoRepo,
		memories: memoryRepo,
		kv,
		restoreWorkspaceData: (data, workspaceId) => storage.restoreWorkspaceData(data, workspaceId),
		manager,
		onSwitched: () => reloadStoresAfterSwitch()
	});
	const toasts = createToasts();
	const demoClient = new DemoLlmClient();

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
	const tauriDesktop = isDesktopTauri();
	const miniWindow = isMiniChatWindow();
	/** 首访示例与导览仅限浏览器 WebUI；所有 Tauri 环境均不播种、不引导、不展示演示 Dock/Cue。 */
	const demoFeaturesEnabled = demoFeaturesEnabledForRuntime(isTauri());
	/** 是否处于移动端视口（≤768px）：决定是否渲染移动端外壳。 */
	let isMobile = $state(false);
	/** 跟随系统颜色模式时使用的系统偏好。 */
	let systemPrefersDark = $state(false);
	/** 移动端根 Tab（对话/角色/世界/记忆/设置）。 */
	let mobileTab = $state<PrimaryId>('chat');
	/** 移动端是否已从「对话」列表推入全屏聊天页。 */
	let mobileChatOpen = $state(false);
	/** 移动端是否推入版本与分支页。 */
	let mobileVersionsOpen = $state(false);
	/** 移动端「状态检视器」底部 Sheet 是否打开。 */
	let mobileInspectorOpen = $state(false);
	/** 拖动后的 Sheet 高度（px）；null = 使用默认 76dvh。 */
	let mobileSheetHeight = $state<number | null>(null);
	let mobileSheetDragging = $state(false);
	let mobileSheetEl = $state<HTMLDivElement | null>(null);
	/** 移动端设置钻取的分组（null = 设置分组菜单）。 */
	let mobileSettingsSection = $state<SettingsSectionId | null>(null);
	/** 正在编辑头像的工作区（null = 未打开编辑器）。 */
	let avatarEditing = $state<WorkspaceMeta | null>(null);
	/** 桌面三栏外壳状态：侧栏、右侧检视器、设置浮层。 */
	let sidebarOpen = $state(true);
	let sidebarWidth = $state(268);
	let inspectorOpen = $state(typeof window === 'undefined' ? true : window.innerWidth >= 1160);
	let inspectorWidth = $state(326);
	let inspectorTab = $state<InspectorTab>('state');
	let settingsOpen = $state(false);
	let settingsSection = $state<SettingsSectionId>('model');
	/** 真实命令面板（Ctrl/⌘+K）；与设置浮层互斥。 */
	let commandOpen = $state(false);
	/** 工作区管理弹层是否聚焦「新工作区名称」输入框。 */
	let workspaceModalFocusCreate = $state(false);
	let busy = $state(false);
	let searching = $state(false);
	/** LLM 记忆提取进行中（面板按钮与自动提取共用）。 */
	let memoryExtracting = $state(false);
	/** 最近一次成功提取已覆盖的非系统消息数，避免无新消息时重复调用 LLM。 */
	let lastAutoExtractCount = 0;
	/** 手动提取候选待导入时保留来源，避免 UI 停留期间对话继续变化。 */
	let pendingMemoryProvenance = $state<MemoryExtractionProvenance | null>(null);

	/** 从当前角色档案提取提示词配置，供上下文组装与输入预览复用。 */
	function promptOptionsFromProfile(): PromptSections {
		const profile = settings.profile;
		return {
			systemPrompt: profile.systemPrompt ?? undefined,
			characterPrompt: profile.characterPrompt ?? undefined,
			userPrompt: profile.userPrompt ?? undefined,
			worldPrompt: profile.worldPrompt ?? undefined,
			stylePrompt: profile.stylePrompt ?? undefined,
			creatorNotes: profile.creatorNotes ?? undefined,
			creatorNotesEnabled: profile.creatorNotesEnabled,
			creatorNotesDepth: profile.creatorNotesDepth,
			creatorNotesPosition: profile.creatorNotesPosition,
			creatorNotesOrder: profile.creatorNotesOrder,
			postHistoryInstructions: profile.postHistoryInstructions ?? undefined,
			postHistoryInstructionsEnabled: profile.postHistoryInstructionsEnabled,
			postHistoryInstructionsDepth: profile.postHistoryInstructionsDepth,
			postHistoryInstructionsPosition: profile.postHistoryInstructionsPosition,
			postHistoryInstructionsOrder: profile.postHistoryInstructionsOrder,
			mesExample: profile.mesExample ?? undefined,
			mesExampleEnabled: profile.mesExampleEnabled,
			mesExampleDepth: profile.mesExampleDepth,
			mesExampleOrder: profile.mesExampleOrder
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

	/** 注册表与设置已加载：可以自动进入当前/首个工作区。 */
	let booted = $state(false);
	/** 存储后端已成功打开并完成必要迁移。 */
	let storageReady = $state(false);
	/** 存储健康门禁：true 时禁止静默首启，只能导入备份恢复。 */
	let storageRecoveryRequired = $state(false);
	let storageRecoveryMessage = $state('');
	/** 首访示例工作区 id（null = 本次运行没有示例）。 */
	let demoId = $state<string | null>(null);
	/** 真实界面操作引导；只定位与提示，不替代用户操作。 */
	let guidedActive = $state(false);
	let guidedPhase = $state<'opening' | 'guided'>('opening');
	let guidedStep = $state(0);
	let directorPlaying = $state(false);
	let guidedBaseline = $state<GuidedDemoBaseline | null>(null);
	let guidedSawReasoning = $state(false);
	let guidedSawTool = $state(false);
	/** 旧功能导览状态保留给既有组件兼容，新入口不再启动。 */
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
	/** 已进入某个工作区：启动时自动进入当前工作区或第一个可用工作区，不再有选择界面。 */
	let entered = $state(false);
	/** 正在进入/切换/创建/复制/删除工作区（禁用相关操作，防竞态）。 */
	let switchingWorkspace = $state(false);
	/** 应用内的工作区管理弹层。 */
	let workspaceModalOpen = $state(false);
	/** 存储恢复页的备份文件输入。 */
	let recoveryInput = $state<HTMLInputElement | null>(null);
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
		/** 摘要已生效但尚未重新发送：占比待下一轮回复后重新测量。 */
		compacted: boolean;
	}>({
		bundle: null,
		usage: null,
		compaction: null,
		keptRecent: 0,
		compacted: false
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
	/** 最近一次生成错误；在消息流内显示并提供重试。 */
	let generationError = $state<string | null>(null);
	/** Another webview owns the active generation for this workspace. */
	let remoteStream = $state<{
		ownerId: string;
		segments: MessageSegment[];
		phase: string | null;
		error: string | null;
	} | null>(null);
	let windowSync: WindowSync | null = null;
	let applyingRemoteState = false;
	const chatBusy = $derived(busy || remoteStream !== null);
	const visibleStreamingSegments = $derived(
		busy ? streamingSegments : (remoteStream?.segments ?? null)
	);
	const visibleStreamingPhase = $derived(busy ? streamingPhase : (remoteStream?.phase ?? null));
	const visibleGenerationError = $derived(generationError ?? remoteStream?.error ?? null);
	/** 当前生成任务的取消控制器（发送按钮在 busy 时变为「停止」）。 */
	let abortController: AbortController | null = null;
	/** 最近消息日志：从最近一次用户发言开始实时记录，再次发言时重置。 */
	let recentLog = $state('');
	let importReport = $state<ImportImpactReport | null>(null);
	/** 同步冲突状态：true 时自动同步暂停，等待用户选择保留本地或远端。 */
	let syncConflict = $state(false);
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
	const modelPickerOptions = $derived(deriveModelPickerOptions(settings.config));
	const activeModelOption = $derived(resolveModelPickerOption(settings.config));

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

	const searchSupported = $derived(isWebSearchConfigured(settings.config.webSearch));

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

	/** 真实上下文用量视图：来自 buildContext/send 的分类统计与用量。 */
	const contextPanelView = $derived(
		buildContextPanelView({
			bundle: lastContext.bundle,
			usage: lastContext.usage,
			config: activeChatConfig,
			compaction: lastContext.compaction,
			compacted: lastContext.compacted,
			keptRecent: lastContext.keptRecent,
			autoCompact: settings.config.autoCompact === true,
			compactThreshold: settings.config.compactThreshold ?? DEFAULT_COMPACT_THRESHOLD,
			compacting,
			restored: restoredContextSummary,
			loading: !contextUsage.loaded,
			error: contextUsage.error
		})
	);

	/** 真实生成指标视图：来自 generation metrics store 的活跃/最近完成快照。 */
	const monitorPanelView = $derived(
		buildMonitorPanelView({
			active: generationMetrics.active,
			lastCompleted: generationMetrics.lastCompleted,
			loaded: generationMetrics.loaded,
			error: generationMetrics.error
		})
	);

	/** 上下文面板失败重试：重新从本地读取持久化用量。 */
	async function reloadContextUsage(): Promise<void> {
		await contextUsage.load();
		const restored = contextUsage.usage;
		if (restored === null) {
			return;
		}
		lastContext = {
			bundle: null,
			usage: restored.usage,
			compaction: restored.compaction,
			keptRecent: restored.keptRecent,
			compacted: restored.compaction !== null
		};
		compactState = restored.compaction ?? compactState;
	}

	/** 工作状态面板重试：重新读取持久化的生成指标。 */
	async function reloadGenerationMetrics(): Promise<void> {
		await generationMetrics.load();
	}

	/** 当前一级导航：由当前内容页与设置浮层状态统一推导。 */
	const primary = $derived<PrimaryId>(settingsOpen ? 'settings' : primaryForTab(tab));

	/** 当前一级入口对应的二级导航（角色 / 世界）。 */
	const secondaryTabs = $derived(SECONDARY_NAV[primary]?.map((id) => TAB_META[id]) ?? []);

	/** 移动端设置详情页当前分组元信息（null = 设置分组列表）。 */
	const mobileSettingsMeta = $derived(
		mobileSettingsSection !== null
			? (SETTINGS_SECTIONS.find((item) => item.id === mobileSettingsSection) ?? null)
			: null
	);
	/** 移动端当前推入的原生子页（null = 根 Tab 页）。 */
	const mobilePushedPage = $derived.by((): 'chat' | 'versions' | 'settings' | null => {
		if (!isMobile) {
			return null;
		}
		if (mobileVersionsOpen) {
			return 'versions';
		}
		if (mobileChatOpen && mobileTab === 'chat') {
			return 'chat';
		}
		if (mobileTab === 'settings' && mobileSettingsSection !== null) {
			return 'settings';
		}
		return null;
	});
	$effect(() => {
		if (mobilePushedPage === 'settings' && mobileSettingsSection !== null) {
			confirmNewBadgeSection(mobileSettingsSection);
		}
	});

	const mobileRootTitle = $derived.by(() => {
		if (mobileTab === 'characters') {
			return '角色库';
		}
		if (mobileTab === 'world') {
			return currentWorkspaceName || '世界';
		}
		if (mobileTab === 'memory') {
			return '记忆库';
		}
		return '对话';
	});
	const mobileRootBadge = $derived.by(() => {
		if (mobileTab === 'characters') {
			return '1 位';
		}
		if (mobileTab === 'world') {
			return session.state.location.name;
		}
		if (mobileTab === 'memory') {
			return `${memoryStore.sorted.length} 条`;
		}
		return '';
	});

	/** 系统顶栏是否显示右侧检视器开关：聊天工作台且已进入工作区。 */
	const showInspectorToggle = $derived(entered && tab === 'chat');

	/** 当前是否处在示例工作区（非 Web 平台永远不视为演示工作区）。 */
	const isDemoWorkspace = $derived(
		demoFeaturesEnabled && demoId !== null && currentWorkspaceId === demoId
	);
	const guidedVisible = $derived(guidedActive && demoFeaturesEnabled && isDemoWorkspace && entered);
	const directorViewKey = $derived(
		`${tab}:${settingsOpen}:${mobileSettingsSection}:${mobileTab}:${isMobile}:${guidedSawTool}`
	);
	/** 每一步是否已落库（只认脚本原句）。 */
	const demoDone = $derived(demoChipDone(session.conversation));
	const demoDoneCount = $derived(demoDone.filter(Boolean).length);
	const demoActiveIndex = $derived(demoDone.findIndex((done) => !done));
	/** 「回到换装前」的目标节点：换装用户消息的上一条。 */
	const demoOutfitParentId = $derived.by(() => {
		const outfitNode = [...session.snapshots]
			.filter(
				(node) => node.metadata.type === 'state' && node.metadata.desc.includes('AI 更换穿着')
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
			title: '对话不是聊天框'
		},
		{
			target: isMobile ? '[data-demo-tour="mobile-state"]' : '[data-demo-tour="state"]',
			kicker: '02 / 状态',
			title: '状态是真的状态'
		},
		{
			target: isMobile ? '[data-demo-tour="mobile-menu"]' : '[data-demo-tour="nav"]',
			kicker: '03 / 世界',
			title: '一整套世界编辑'
		},
		{
			target: '[data-demo-tour="versions"]',
			kicker: '04 / 时间线',
			title: '每一步都能回去'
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
		if (isMobile) {
			selectMobilePrimary(next);
			return;
		}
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
			if (tab !== 'character' && tab !== 'state' && tab !== 'prompts' && tab !== 'transfer') {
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
			mobileTab = 'chat';
			mobileChatOpen = true;
			mobileVersionsOpen = false;
			mobileSettingsSection = null;
			mobileInspectorOpen = true;
			tab = 'chat';
		} else {
			tab = 'chat';
			inspectorOpen = true;
		}
	}

	/** 角色档案页直达时间线。 */
	function openCharacterTimeline(): void {
		showVersions();
	}

	function selectSubTab(next: TabId): void {
		settingsOpen = false;
		if (isMobile && next !== 'versions') {
			mobileVersionsOpen = false;
			mobileTab = primaryForTab(next);
			mobileChatOpen = false;
		}
		tab = next;
	}

	/** 切到指定内容页：桌面设置浮层/检视器与移动端原生分页共用入口。 */
	function openTab(next: TabId): void {
		settingsOpen = false;
		mobileInspectorOpen = false;
		if (isMobile) {
			if (next === 'settings') {
				openMobileSettingsMenu();
				return;
			}
			if (next === 'versions') {
				showVersions();
				return;
			}
			if (next === 'monitor') {
				openSettings('monitor');
				return;
			}
			mobileSettingsSection = null;
			mobileVersionsOpen = false;
			if (next === 'chat') {
				mobileTab = 'chat';
				mobileChatOpen = true;
				tab = 'chat';
				return;
			}
			mobileTab = primaryForTab(next);
			mobileChatOpen = false;
			tab = next;
			return;
		}
		mobileSettingsSection = null;
		if (next === 'versions') {
			inspectorTab = 'timeline';
			inspectorOpen = true;
			return;
		}
		if (next === 'settings') {
			commandOpen = false;
			settingsSection = 'model';
			settingsOpen = true;
			return;
		}
		tab = next;
	}

	/** 打开移动端设置根页：展示原生分组列表。 */
	function openMobileSettingsMenu(): void {
		commandOpen = false;
		closeTransientOverlays();
		settingsOpen = false;
		mobileTab = 'settings';
		mobileChatOpen = false;
		mobileVersionsOpen = false;
		mobileSettingsSection = null;
	}

	/** 关闭移动端瞬态浮层（底部 Sheet）。 */
	function closeTransientOverlays(): void {
		mobileInspectorOpen = false;
	}

	/** 关闭设置浮层（桌面）；移动端按其所在层级返回。 */
	function closeSettings(): void {
		if (isMobile) {
			if (mobileTab === 'settings' && mobileSettingsSection !== null) {
				mobileSettingsSection = null;
				return;
			}
			selectMobilePrimary('chat');
			return;
		}
		settingsOpen = false;
		mobileSettingsSection = null;
	}

	/** 打开设置：桌面弹出浮层，移动端进入原生分页详情。 */
	function openSettings(section: SettingsSectionId = 'model'): void {
		commandOpen = false;
		if (isMobile) {
			closeTransientOverlays();
			settingsOpen = false;
			mobileTab = 'settings';
			mobileChatOpen = false;
			mobileVersionsOpen = false;
			mobileSettingsSection = section;
			return;
		}
		settingsSection = section;
		settingsOpen = true;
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

	function clampPanelWidth(value: number, min: number, max: number): number {
		return Math.min(max, Math.max(min, Math.round(value)));
	}

	function persistPanelWidths(): void {
		try {
			localStorage.setItem('cosbox.ui.sidebarWidth', String(sidebarWidth));
			localStorage.setItem('cosbox.ui.inspectorWidth', String(inspectorWidth));
		} catch {
			// 存储不可用时保留当前会话的拖动结果。
		}
	}

	function startPanelResize(event: PointerEvent, side: 'sidebar' | 'inspector'): void {
		if (event.button !== 0) {
			return;
		}
		event.preventDefault();
		const startX = event.clientX;
		const startWidth = side === 'sidebar' ? sidebarWidth : inspectorWidth;
		const min = side === 'sidebar' ? 220 : 280;
		const max = side === 'sidebar' ? 420 : 460;
		document.body.classList.add('panel-resizing');

		const onMove = (moveEvent: PointerEvent): void => {
			const delta = moveEvent.clientX - startX;
			if (side === 'sidebar') {
				sidebarWidth = clampPanelWidth(startWidth + delta, min, max);
			} else {
				inspectorWidth = clampPanelWidth(startWidth - delta, min, max);
			}
		};
		const onUp = (): void => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onUp);
			document.body.classList.remove('panel-resizing');
			persistPanelWidths();
		};

		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onUp);
	}

	function resizePanelWithKeyboard(event: KeyboardEvent, side: 'sidebar' | 'inspector'): void {
		if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
			return;
		}
		event.preventDefault();
		const step = event.shiftKey ? 32 : 16;
		const direction = event.key === 'ArrowRight' ? 1 : -1;
		if (side === 'sidebar') {
			sidebarWidth = clampPanelWidth(sidebarWidth + direction * step, 220, 420);
		} else {
			inspectorWidth = clampPanelWidth(inspectorWidth - direction * step, 280, 460);
		}
		persistPanelWidths();
	}

	/** 拖动移动端状态 Sheet 手柄：上下调整高度，向下拖过阈值关闭。 */
	function startMobileSheetDrag(event: PointerEvent): void {
		if (event.pointerType === 'mouse' && event.button !== 0) {
			return;
		}
		const sheet = mobileSheetEl;
		if (sheet === null) {
			return;
		}
		const startY = event.clientY;
		const startHeight = sheet.getBoundingClientRect().height;
		const viewportHeight = window.innerHeight;
		const minHeight = Math.max(180, Math.round(viewportHeight * 0.28));
		const maxHeight = Math.max(minHeight, viewportHeight - 48);
		let moved = false;
		let lastHeight = startHeight;
		mobileSheetDragging = true;

		const onMove = (moveEvent: PointerEvent): void => {
			const deltaY = moveEvent.clientY - startY;
			if (Math.abs(deltaY) > 4) {
				moved = true;
			}
			lastHeight = Math.min(maxHeight, Math.max(minHeight, startHeight - deltaY));
			mobileSheetHeight = Math.round(lastHeight);
		};
		const finish = (finishEvent: PointerEvent): void => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', finish);
			window.removeEventListener('pointercancel', finish);
			mobileSheetDragging = false;
			if (!moved) {
				// 未发生拖动则视为点击手柄关闭（pointercancel 不算点击）。
				if (finishEvent.type === 'pointerup') {
					mobileInspectorOpen = false;
					mobileSheetHeight = null;
				}
				return;
			}
			// 拖到接近底部（低于视口约 32%）时视为关闭。
			if (lastHeight <= Math.max(180, viewportHeight * 0.32)) {
				mobileInspectorOpen = false;
				mobileSheetHeight = null;
			}
		};

		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', finish);
		window.addEventListener('pointercancel', finish);
	}

	/** 键盘（Enter/Space）触发的 click：指针交互已在 pointerup 中处理。 */
	function handleMobileSheetGrabClick(event: MouseEvent): void {
		if (event.detail !== 0) {
			return;
		}
		mobileInspectorOpen = false;
		mobileSheetHeight = null;
	}

	onMount(() => {
		initializeNewBadges();
		try {
			const savedSidebar = Number(localStorage.getItem('cosbox.ui.sidebarWidth'));
			const savedInspector = Number(localStorage.getItem('cosbox.ui.inspectorWidth'));
			if (Number.isFinite(savedSidebar) && savedSidebar >= 220 && savedSidebar <= 420) {
				sidebarWidth = savedSidebar;
			}
			if (Number.isFinite(savedInspector) && savedInspector >= 280 && savedInspector <= 460) {
				inspectorWidth = savedInspector;
			}
		} catch {
			// 无 localStorage 时使用默认宽度。
		}
	});

	async function openMobileSettingsItem(item: SettingsSearchItem): Promise<void> {
		mobileSettingsSection = item.section;
		await tick();
		requestAnimationFrame(() => {
			const target = document.querySelector<HTMLElement>(
				`[data-mobile-page="settings-detail"] [data-settings-item="${item.id}"]`
			);
			if (target === null) {
				return;
			}
			target.scrollIntoView({ behavior: 'smooth', block: 'center' });
			target.classList.remove('settings-highlight');
			void target.offsetWidth;
			target.classList.add('settings-highlight');
			window.setTimeout(() => target.classList.remove('settings-highlight'), 1700);
		});
	}

	/** 时间线与版本视图：桌面进右侧检视器；移动端（含 Web 演示导览）进原生推送页。 */
	function showVersions(): void {
		settingsOpen = false;
		mobileInspectorOpen = false;
		if (isMobile) {
			mobileVersionsOpen = true;
			tab = 'versions';
			return;
		}
		inspectorTab = 'timeline';
		inspectorOpen = true;
	}

	/** 关闭移动端版本推送页，回到来源页。 */
	function closeMobileVersions(): void {
		mobileVersionsOpen = false;
		if (tab === 'versions') {
			tab = mobileTab === 'chat' ? 'chat' : defaultTabForPrimary(mobileTab);
		}
	}

	/** 返回移动端「对话」根列表。 */
	function closeMobileChat(): void {
		mobileChatOpen = false;
		mobileInspectorOpen = false;
	}

	/** 从移动端「对话」列表进入指定工作区聊天页。 */
	async function openMobileWorkspace(id: string): Promise<void> {
		if (switchingWorkspace) {
			return;
		}
		if (id !== currentWorkspaceId) {
			await handleEnterWorkspace(id);
		}
		mobileTab = 'chat';
		mobileChatOpen = true;
		mobileVersionsOpen = false;
		mobileSettingsSection = null;
		mobileInspectorOpen = false;
		tab = 'chat';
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
		mobileSettingsSection = null;
		mobileVersionsOpen = false;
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
			...workspaceList.map((meta): CommandItem => ({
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
			})),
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
			...worldTabs.map((item): CommandItem => ({
				id: `tab-${item.tab}`,
				group: '角色与世界',
				label: item.label,
				hint: item.hint,
				icon: item.icon,
				keywords: `${item.label} ${item.hint}`,
				run: () => selectSubTab(item.tab)
			})),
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
				id: 'character-state',
				group: '角色与世界',
				label: '状态编辑',
				hint: '角色 · 状态',
				icon: 'user',
				keywords: '状态 编辑 穿着 属性 地点 当前',
				run: () => selectSubTab('state')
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
			...SETTINGS_SECTIONS.map((item): CommandItem => ({
				id: `settings-${item.id}`,
				group: '设置分区',
				label: `打开设置：${item.label}`,
				hint: `${item.group} · ${item.desc}`,
				icon: item.icon,
				keywords: `设置 ${item.label} ${item.desc} ${item.group}`,
				run: () => openSettings(item.id)
			}))
		];
	});

	/** 移动端底部主导航切换：始终回到该 Tab 的原生根页。 */
	function selectMobilePrimary(next: PrimaryId): void {
		settingsOpen = false;
		commandOpen = false;
		mobileInspectorOpen = false;
		mobileChatOpen = false;
		mobileVersionsOpen = false;
		mobileTab = next;
		mobileSettingsSection = null;
		if (next === 'chat') {
			tab = 'chat';
			return;
		}
		if (next === 'settings') {
			return;
		}
		if (next === 'characters') {
			if (tab !== 'character' && tab !== 'state' && tab !== 'prompts' && tab !== 'transfer') {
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

	/** 跟随系统颜色模式。 */
	$effect(() => {
		const query = window.matchMedia('(prefers-color-scheme: dark)');
		const update = (): void => {
			systemPrefersDark = query.matches;
		};
		update();
		query.addEventListener('change', update);
		return () => query.removeEventListener('change', update);
	});

	/** 主题（颜色变量 + 背景图 + 原生窗口效果）即时应用。 */
	$effect(() => {
		const resolved = applyThemeToDocument(settings.theme, systemPrefersDark);
		if (resolved !== undefined) {
			void applyWindowAppearance(settings.theme, resolved);
		}
	});

	/** 引导只观察真实消息分段，章节推进由用户确认。 */
	$effect(() => {
		if (!guidedActive || guidedBaseline === null || guidedStep !== 2) return;
		const flags = guidedMessageFlags(session.conversation.slice(guidedBaseline.messages));
		if (flags.reasoning) guidedSawReasoning = true;
		if (flags.tool) guidedSawTool = true;
	});

	/** 关闭移动端状态 Sheet 时复位拖动高度，下次打开回到默认高度。 */
	$effect(() => {
		if (!mobileInspectorOpen) {
			mobileSheetHeight = null;
			mobileSheetDragging = false;
		}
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
		if (commandOpen) {
			depth += 1;
		}
		if (avatarEditing !== null) {
			depth += 1;
		}
		if (workspaceModalOpen) {
			depth += 1;
		}
		if (mobileInspectorOpen) {
			depth += 1;
		}
		if (mobilePushedPage !== null) {
			depth += 1;
		}
		if (mobileTab !== 'chat') {
			depth += 1;
		}
		return depth;
	});

	/** 返回键退一层：浮层 → 推入子页 → 非对话根 Tab → 退出应用。 */
	function popMobileBackLevel(): void {
		if (commandOpen) {
			commandOpen = false;
		} else if (avatarEditing !== null) {
			avatarEditing = null;
		} else if (workspaceModalOpen) {
			closeWorkspaceModal();
		} else if (mobileInspectorOpen) {
			mobileInspectorOpen = false;
		} else if (mobilePushedPage === 'versions') {
			closeMobileVersions();
		} else if (mobilePushedPage === 'settings') {
			mobileSettingsSection = null;
		} else if (mobilePushedPage === 'chat') {
			closeMobileChat();
		} else if (mobileTab !== 'chat') {
			selectMobilePrimary('chat');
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
			if (miniWindow) return;
			if ((event.metaKey || event.ctrlKey) && event.altKey && event.key.toLowerCase() === 'm') {
				event.preventDefault();
				void openMiniChatWindow().catch((err) => toasts.error(err));
				return;
			}
			if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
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
			onChange: () => syncService.notifyChanged(),
			onConflictChange: (conflict) => (syncConflict = conflict)
		});
	}

	/** 同步工作区列表的响应式镜像（注册表变化时调用）。 */
	function refreshWorkspaceList(): void {
		workspaceList = workspaces.getWorkspaces();
		currentWorkspaceId = workspaces.getCurrentId();
		const current = workspaces.getById(currentWorkspaceId ?? '');
		currentWorkspaceName = current?.name ?? '';
	}

	function publishWindowStream(phase: string | null = streamingPhase): void {
		if (windowSync === null || !busy) return;
		windowSync.publish({
			type: 'stream-state',
			workspaceId: scope.get(),
			segments: clonePlain(streamingSegments ?? []),
			phase,
			error: generationError
		});
	}

	async function reloadRemoteSnapshot(): Promise<void> {
		applyingRemoteState = true;
		try {
			await Promise.all([
				manager.reload(),
				worldInfo.init(),
				memoryStore.load(),
				workspaces.load(),
				settings.load()
			]);
			refreshWorkspaceList();
			updateWorkspaceSummary();
		} finally {
			applyingRemoteState = false;
		}
	}

	function handleWindowSyncMessage(message: WindowSyncMessage): void {
		if (message.sender === windowSync?.id || !entered) return;
		if (message.type === 'hello') {
			windowSync?.publish({ type: 'workspace', workspaceId: scope.get() });
			if (chatBusy) {
				windowSync?.publish({ type: 'stream-start', workspaceId: scope.get() });
				publishWindowStream();
			}
			return;
		}
		if (message.type === 'stop-request') {
			if (message.ownerId === windowSync?.id) handleStop();
			return;
		}
		if (message.type === 'workspace') {
			if (message.workspaceId !== currentWorkspaceId) {
				void (async () => {
					await workspaces.load();
					refreshWorkspaceList();
					await handleEnterWorkspace(message.workspaceId, false);
				})();
			}
			return;
		}
		if (message.workspaceId !== scope.get()) return;
		if (message.type === 'snapshot') {
			void reloadRemoteSnapshot();
			return;
		}
		if (message.type === 'stream-start') {
			remoteStream = { ownerId: message.sender, segments: [], phase: null, error: null };
			return;
		}
		if (message.type === 'stream-state') {
			remoteStream = {
				ownerId: message.sender,
				segments: message.segments,
				phase: message.phase,
				error: message.error
			};
			return;
		}
		if (message.type === 'stream-end' && remoteStream?.ownerId === message.sender) {
			remoteStream = null;
			void reloadRemoteSnapshot();
		}
	}

	function startWindowSync(): void {
		if (!tauriDesktop || windowSync !== null) return;
		windowSync = createWindowSync(miniWindow ? 'mini' : 'main', handleWindowSyncMessage);
		const beforeUnload = (): void => {
			if (chatBusy) windowSync?.publish({ type: 'stream-end', workspaceId: scope.get() });
		};
		window.addEventListener('beforeunload', beforeUnload);
		windowSyncDisposers.push(() => window.removeEventListener('beforeunload', beforeUnload));
	}

	const windowSyncDisposers: Array<() => void> = [];
	onMount(() => () => {
		for (const dispose of windowSyncDisposers) dispose();
		windowSync?.dispose();
		windowSync = null;
	});

	/** 切换工作区后由 service 触发的宿主重载：stores、瞬态、同步全部复位。 */
	async function reloadStoresAfterSwitch(): Promise<void> {
		// 四个独立的数据源并行加载，避免串行等待放大进入耗时。
		await Promise.all([
			worldInfo.init(),
			memoryStore.load(),
			dataBank.load(),
			contextUsage.load(),
			generationMetrics.load(),
			settings.reloadWorkspaceScoped()
		]);
		const restored = contextUsage.usage;
		lastContext =
			restored !== null
				? {
						bundle: null,
						usage: restored.usage,
						compaction: restored.compaction,
						keptRecent: restored.keptRecent,
						compacted: restored.compaction !== null
					}
				: { bundle: null, usage: null, compaction: null, keptRecent: 0, compacted: false };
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
			await storage.init();
			storageReady = true;
			const hadStorageMarker = await hasStorageInitializationMarker();
			await workspaces.load();
			refreshWorkspaceList();
			if (hadStorageMarker && workspaceList.length === 0) {
				storageRecoveryMessage =
					'检测到应用曾初始化过存储，但工作区注册表为空。为避免覆盖或掩盖存档丢失，已暂停自动初始化。';
				storageRecoveryRequired = true;
				return;
			}
			if (workspaceList.length === 0) {
				await workspaces.migrateLegacy();
				await workspaces.load();
				refreshWorkspaceList();
			}
			workspaces.subscribe(refreshWorkspaceList);
			await workspaceService.migrateWorkspaceBackgrounds();
			await settings.load();
			await dataBank.load();
			await metrics.load();
			await syncService.load();
			const startupWorkspaceId = currentWorkspaceId ?? workspaceList[0]?.id ?? null;
			if (startupWorkspaceId !== null) {
				try {
					const startupData = await workspaceService.collectWorkspaceData(startupWorkspaceId);
					validateSnapshotGraph(startupData.snapshots, startupData.headId);
				} catch (err) {
					storageRecoveryMessage = `本地存档检查失败：${err instanceof Error ? err.message : '未知错误'}。已暂停自动进入，请导入备份恢复。`;
					storageRecoveryRequired = true;
					return;
				}
			}
			// 首访演示：只在 Web 端且没有任何用户数据时播种；老用户不受打扰。
			// Tauri 端不播种，已有示例工作区仅作为普通工作区展示。
			// `?demo=off` 是给自动化测试/截图用的显式关闭入口，不影响正常访问。
			const demoParams = new URLSearchParams(window.location.search);
			const demoDisabled = !demoFeaturesEnabled || demoParams.get('demo') === 'off';
			const guidedRequested = demoParams.get('demo') === 'guided';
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
				if (guidedRequested || !demoHidden) {
					await handleEnterWorkspace(demoWorkspaceId);
					demoDismissed = true;
					demoNote = '';
					startGuidedDemo();
				} else {
					demoDismissed = true;
				}
				refreshWorkspaceList();
			}
			// 没有工作区选择界面：自动进入当前工作区；没有当前工作区时进入第一个可用工作区。
			if (!entered) {
				const targetId = currentWorkspaceId ?? workspaceList[0]?.id ?? null;
				if (targetId !== null) {
					await handleEnterWorkspace(targetId);
				}
			}
			session.subscribe(() => {
				syncService.notifyChanged();
				updateWorkspaceSummary();
				if (!applyingRemoteState) {
					windowSync?.publish({ type: 'snapshot', workspaceId: scope.get() });
				}
			});
			worldInfo.subscribe(() => {
				syncService.notifyChanged();
				if (!applyingRemoteState) {
					windowSync?.publish({ type: 'snapshot', workspaceId: scope.get() });
				}
			});
			settings.subscribe(() => {
				syncService.notifyChanged();
				if (!applyingRemoteState) {
					windowSync?.publish({ type: 'snapshot', workspaceId: scope.get() });
				}
			});
		} catch (err) {
			toasts.error(err);
			if (!storageReady) {
				storageRecoveryMessage = `本地存储初始化失败：${err instanceof Error ? err.message : '未知错误'}。已暂停自动进入，请检查备份或重新安装后导入 .cbox。`;
				storageRecoveryRequired = true;
				return;
			}
			// 兜底：即使演示播种/初始化失败，也尝试进入当前或首个可用工作区。
			if (!entered && !switchingWorkspace && !storageRecoveryRequired) {
				const fallbackId = currentWorkspaceId ?? workspaceList[0]?.id ?? null;
				if (fallbackId !== null) {
					await handleEnterWorkspace(fallbackId);
				}
			}
		} finally {
			booted = true;
			startWindowSync();
		}
	});

	/** 首次发送与重试共用检索入口，关闭时不会发起嵌入请求。 */
	async function retrieveDataBankHits(query: string): Promise<DataBankHit[] | undefined> {
		if (!dataBank.settings.enabled) return undefined;
		try {
			const result = await dataBank.retrieve(query);
			if (result.status === 'disabled') {
				toasts.push('info', result.reason);
				return undefined;
			}
			return result.hits.length > 0 ? result.hits : undefined;
		} catch (err) {
			toasts.error(err);
			return undefined;
		}
	}

	async function handleSend(content: string, options: { search: boolean }): Promise<void> {
		if (chatBusy) {
			return;
		}
		busy = true;
		generationError = null;
		remoteStream = null;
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
			windowSync?.publish({ type: 'stream-start', workspaceId: scope.get() });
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
			const dataBankHits = await retrieveDataBankHits(content);
			await runAiReply(searchResults, dataBankHits);
		} catch (err) {
			// 用户主动停止：请求按 AbortError 结束，不弹错误提示。
			if (abortController?.signal.aborted !== true) {
				generationError = err instanceof Error ? err.message : String(err);
				publishWindowStream();
				toasts.error(err);
			}
		} finally {
			streamingSegments = null;
			streamingPhase = null;
			abortController = null;
			busy = false;
			searching = false;
			windowSync?.publish({ type: 'stream-end', workspaceId: scope.get() });
		}
	}

	/** 打断本地生成，或把停止请求转发给拥有当前流式任务的原生窗口。 */
	function handleStop(): void {
		if (!busy) {
			if (remoteStream !== null && windowSync !== null) {
				windowSync.publish({ type: 'stop-request', ownerId: remoteStream.ownerId });
			}
			return;
		}
		abortController?.abort();
		windowSync?.publish({ type: 'stream-end', workspaceId: scope.get() });
		streamingSegments = null;
		streamingPhase = null;
		generationError = null;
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
	async function runAiReply(
		searchResults?: SearchResult[],
		dataBankHits?: DataBankHit[]
	): Promise<void> {
		streamedAny = false;
		streamingSegments = [];
		generationError = null;
		windowSync?.publish({ type: 'stream-start', workspaceId: scope.get() });
		publishWindowStream();
		let turnRetries = 0;
		let turnFallbacks = 0;
		const toolStarts: Record<string, number> = Object.create(null) as Record<string, number>;
		const controller = new AbortController();
		abortController = controller;
		const input: ContextPipelineInput = {
			state: session.state,
			conversation: session.conversation,
			worldInfo: worldInfo.entries,
			worldInfoOptions: settings.config.worldInfo,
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
			...(searchResults !== undefined ? { searchResults } : {}),
			...(dataBankHits !== undefined ? { dataBankHits } : {})
		};
		const chatConfig = agentConfig();
		const service = new ChatService(
			chatConfig.provider === 'demo' ? demoClient : createLlmClient(chatConfig)
		);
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
			protocolContent,
			debug,
			bundle,
			usage,
			compaction,
			thinking,
			finishReason,
			decisionDebug,
			rounds,
			replySegments,
			reasoningDetails,
			toolTurns
		} = await service.generateReply(
			input,
			chatConfig,
			{
				onDelta: (delta) => {
					// 边生成边剔除模型误输出的时间标注，保持流式展示与最终落库一致。
					// 分段维护（同类型续接、异类型新开段），保留 思考→正文→思考→正文 的交替顺序。
					streamingSegments = appendStreamText(streamingSegments ?? [], delta);
					// 实时记录原始流式内容（不覆盖、不清洗），供排查流式专属问题。
					if (!streamedAny) recentLog += '\n\n[角色] ';
					recentLog += delta;
					streamedAny = true;
					publishWindowStream();
				},
				onThinkingDelta: (delta) => {
					// 思考增量实时展示（流式气泡的工作过程区），让用户知道 AI 正在思考。
					streamingSegments = appendStreamThinking(streamingSegments ?? [], delta);
					publishWindowStream();
				},
				onToolStart: (call: ToolCall) => {
					toolStarts[call.id] = Date.now();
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
					publishWindowStream();
				},
				onToolResult: (result: ExecutedToolCall) => {
					const startedAt = toolStarts[result.id];
					recordToolResult(result, startedAt);
					delete toolStarts[result.id];
					streamingSegments = markStreamToolResult(streamingSegments ?? [], result);
					publishWindowStream();
				},
				onRestart: () => {
					// 思考循环中断重启：首次请求已流式输出的内容不会落库，清空草稿保持一致。
					streamingSegments = [];
					publishWindowStream();
				},
				onPhase: (label) => {
					streamingPhase = label;
					publishWindowStream(label);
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
				onGeneration: (snapshot) => {
					generationMetrics.record(snapshot);
					if (
						snapshot.phase === 'completed' ||
						snapshot.phase === 'failed' ||
						snapshot.phase === 'cancelled'
					) {
						recordGenerationTurn(snapshot, turnRetries, turnFallbacks);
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
		if (decisionDebug?.confirmation?.error != null) {
			toasts.error(`状态补执行失败：${decisionDebug.confirmation.error}`);
		}
		const keptRecent = bundle.history.filter((message) => message.id !== 'context-summary').length;
		lastContext = { bundle, usage: usage ?? null, compaction, keptRecent, compacted: false };
		void persistCurrentContextUsage();
		compactState = compaction;
		streamingSegments = null;
		streamingPhase = null;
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
				protocolContent,
				...(thinking !== undefined && thinking.trim() !== '' ? { thinking: thinking.trim() } : {}),
				...(reasoningDetails !== undefined ? { reasoningDetails } : {}),
				...(toolTurns.length > 0 ? { toolTurns } : {})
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
			metrics.record(
				'memory.inject.recalled',
				bundle.recalledMemories.map((entry) => `${entry.id}:${entry.content}`).join(' | '),
				bundle.recalledMemories.length
			);
			void memoryStore
				.markUsed(bundle.recalledMemories.map((entry) => entry.id))
				.catch(() => undefined);
		}
		if (bundle.memoryDiagnostics.conflicts.length > 0) {
			metrics.record(
				'memory.inject.conflict_suppressed',
				undefined,
				bundle.memoryDiagnostics.conflicts.length
			);
		}
		if (bundle.memoryDiagnostics.expiredIds.length > 0) {
			metrics.record(
				'memory.inject.expired_suppressed',
				undefined,
				bundle.memoryDiagnostics.expiredIds.length
			);
		}
		maybeAutoMemoryExtract();
	}

	function recordToolResult(result: ExecutedToolCall, startedAt: number | undefined): void {
		metrics.recordTool({
			t: Date.now(),
			name: result.name,
			success: !isToolErrorOutput(result.output),
			durationMs: startedAt === undefined ? 0 : Math.max(0, Date.now() - startedAt),
			workspaceId: scope.get(),
			workspaceName: currentWorkspaceName
		});
	}

	/** 将完整生成快照写入应用级统计；切换工作区不会拆分或清空这份数据。 */
	function recordGenerationTurn(
		snapshot: GenerationSnapshot,
		retries: number,
		textFallbacks: number
	): void {
		const usage: TokenUsage = {
			promptTokens: snapshot.inputTokens,
			completionTokens: snapshot.outputTokens,
			cachedTokens: snapshot.cachedTokens
		};
		metrics.recordTurn({
			t: snapshot.completedAt ?? snapshot.updatedAt,
			latencyMs: snapshot.durationMs,
			promptTokens: snapshot.inputTokens,
			completionTokens: snapshot.outputTokens,
			cachedTokens: snapshot.cachedTokens,
			toolCalls: snapshot.toolCalls,
			retries,
			textFallbacks,
			requestCount: snapshot.requestCount,
			ttftMs: snapshot.ttftMs ?? undefined,
			outputTps: snapshot.outputTps ?? undefined,
			cost: estimateCost(usage, findModelInfo(snapshot.model)),
			workspaceId: scope.get(),
			workspaceName: currentWorkspaceName,
			providerId: snapshot.providerId,
			model: snapshot.model,
			status:
				snapshot.phase === 'completed'
					? 'completed'
					: snapshot.phase === 'failed'
						? 'failed'
						: 'cancelled',
			...(snapshot.finishReason !== null ? { finishReason: snapshot.finishReason } : {})
		});
	}

	/** 消息重试（用户气泡）：回溯到该条用户消息并重新生成其回复；旧分支保留为备选。 */
	async function handleRetry(messageId: string): Promise<void> {
		if (chatBusy) {
			return;
		}
		const index = session.conversation.findIndex((message) => message.id === messageId);
		const message = session.conversation[index];
		if (message === undefined || message.role !== 'user') {
			return;
		}
		busy = true;
		generationError = null;
		try {
			await session.checkout(message.id);
			// 日志从回溯后最近一条用户发言重新开始（与普通发送语义一致）。
			recentLog = `[用户] ${message.content}`;
			toasts.push('info', '已回溯到该回复之前，正在重新生成…');
			await runAiReply(undefined, await retrieveDataBankHits(message.content));
		} catch (err) {
			// 用户主动停止：请求按 AbortError 结束，不弹错误提示。
			if (abortController?.signal.aborted !== true) {
				generationError = err instanceof Error ? err.message : String(err);
				publishWindowStream();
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
		if (chatBusy || settings.config.allowAiStateTools !== true) {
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
		const toolStarts: Record<string, number> = Object.create(null) as Record<string, number>;
		try {
			// 用该轮发生时的状态（含世界配置覆盖）做判断，避免被后续消息污染。
			const stateAt = await session.getStateAt(assistant.id);
			const chatConfig = agentConfig();
			const service = new ChatService(
				chatConfig.provider === 'demo' ? demoClient : createLlmClient(chatConfig)
			);
			const { executed, toolTurns, debug } = await service.confirmStateForTurn({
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
				onToolStart: (call) => (toolStarts[call.id] = Date.now()),
				onToolResult: (result) => {
					recordToolResult(result, toolStarts[result.id]);
					delete toolStarts[result.id];
				},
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
					})),
					toolTurns
				);
			}
			const failedTools = executed.filter((tool) => isToolErrorOutput(tool.output));
			if (debug?.confirmation?.error != null) {
				toasts.error(`状态补执行失败：${debug.confirmation.error}`);
			} else if (executed.length === 0) {
				toasts.push('info', '决策模型判断：本轮无需变更状态');
			} else if (failedTools.length > 0) {
				toasts.error(`${failedTools.length} 项状态更新失败，可在状态页手动纠正`);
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
		if (chatBusy) {
			return;
		}
		try {
			await session.checkout(tipId);
			generationError = null;
			toasts.success('已切换到该分支');
		} catch (err) {
			toasts.error(err);
		}
	}

	/** 手动压缩：立即把早期对话总结为摘要，供下次请求使用。 */
	async function handleCompactNow(): Promise<void> {
		if (chatBusy || compacting) {
			return;
		}
		compacting = true;
		try {
			const chatConfig = agentConfig();
			const service = new ChatService(
				chatConfig.provider === 'demo' ? demoClient : createLlmClient(chatConfig)
			);
			const result = await service.compactConversation(session.conversation, chatConfig, {
				state: compactState,
				keepRecent: DEFAULT_KEEP_RECENT
			});
			compactState = result.state;
			if (result.state === null) {
				toasts.push('info', '对话较短，暂无需压缩');
			} else {
				lastContext = { ...lastContext, compaction: result.state, compacted: true };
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
		metrics.record('memory.extract.attempted');
		try {
			// 记忆由对话模型管理（生成模型仅用于地点/衣柜/日程生成）。
			const chatConfig = agentConfig();
			const client = chatConfig.provider === 'demo' ? demoClient : createLlmClient(chatConfig);
			const sourceConversation = [...session.conversation];
			const result = await extractMemoriesFromConversation({
				client,
				config: chatConfig,
				conversation: sourceConversation,
				existing: memoryStore.entries,
				stateSummary: summarizeState(session.state, editionSummaryOptions)
			});
			metrics.record('memory.extract.succeeded');
			metrics.record('memory.extract.candidates', undefined, result.items.length);
			pendingMemoryProvenance = memoryExtractionProvenance(sourceConversation);
			lastAutoExtractCount = session.conversation.filter(
				(message) => message.role !== 'system'
			).length;
			if (result.items.length === 0) {
				toasts.push('info', '未从最近对话中提取到新的记忆');
				return null;
			}
			return result.items;
		} catch (err) {
			metrics.record('memory.extract.failed');
			toasts.error(err);
			return null;
		} finally {
			memoryExtracting = false;
		}
	}

	/** 导入勾选的提取候选；返回导入/跳过数量供面板提示。 */
	async function handleMemoryImportExtracted(items: ExtractedMemory[]): Promise<{
		imported: number;
		skipped: number;
		conflicts: Array<{ incomingId: string; existingId: string }>;
	}> {
		try {
			const result = await memoryStore.importExtracted(items, pendingMemoryProvenance ?? {});
			pendingMemoryProvenance = null;
			metrics.record('memory.extract.imported', undefined, result.imported);
			metrics.record('memory.extract.duplicate', undefined, result.skipped);
			metrics.record('memory.extract.conflict', undefined, result.conflicts.length);
			const conflictNote =
				result.conflicts.length > 0 ? `，发现 ${result.conflicts.length} 条冲突` : '';
			toasts.success(
				result.skipped > 0
					? `已导入 ${result.imported} 条记忆，跳过重复 ${result.skipped} 条${conflictNote}`
					: `已导入 ${result.imported} 条记忆${conflictNote}`
			);
			return result;
		} catch (err) {
			toasts.error(err);
			return { imported: 0, skipped: 0, conflicts: [] };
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
		metrics.record('memory.extract.attempted');
		try {
			// 记忆由对话模型管理（生成模型仅用于地点/衣柜/日程生成）。
			const chatConfig = agentConfig();
			const client = chatConfig.provider === 'demo' ? demoClient : createLlmClient(chatConfig);
			const sourceConversation = [...session.conversation];
			const result = await extractMemoriesFromConversation({
				client,
				config: chatConfig,
				conversation: sourceConversation,
				existing: memoryStore.entries,
				stateSummary: summarizeState(session.state, editionSummaryOptions)
			});
			metrics.record('memory.extract.succeeded');
			metrics.record('memory.extract.candidates', undefined, result.items.length);
			lastAutoExtractCount = nonSystemCount;
			if (result.items.length > 0) {
				const imported = await memoryStore.importExtracted(result.items, {
					...memoryExtractionProvenance(sourceConversation, newId()),
					automatic: true
				});
				metrics.record('memory.extract.imported', undefined, imported.imported);
				metrics.record('memory.extract.duplicate', undefined, imported.skipped);
				metrics.record('memory.extract.conflict', undefined, imported.conflicts.length);
				if (imported.imported > 0) {
					toasts.push(
						'info',
						`已自动记录 ${imported.imported} 条新记忆${
							imported.skipped > 0 ? `，跳过重复 ${imported.skipped} 条` : ''
						}${imported.conflicts.length > 0 ? `，发现 ${imported.conflicts.length} 条冲突` : ''}`
					);
				}
			}
		} catch (err) {
			metrics.record('memory.extract.failed');
			toasts.push('info', `自动记忆提取失败：${err instanceof Error ? err.message : '未知错误'}`);
		} finally {
			memoryExtracting = false;
		}
	}

	/** 撤销最近一次自动提取，保留手动添加与更早批次。 */
	async function handleUndoAutoMemoryExtract(): Promise<void> {
		try {
			const undone = await memoryStore.undoLastAutoExtraction();
			if (undone === null) {
				toasts.push('info', '没有可撤销的自动提取');
				return;
			}
			metrics.record('memory.extract.undo', undefined, undone.count);
			toasts.success(`已撤销最近一次自动提取的 ${undone.count} 条记忆`);
		} catch (err) {
			toasts.error(err);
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
		const contextConversation = excludeFromContext([...session.conversation, pending]);
		const conversation =
			compactState === null
				? contextConversation
				: buildCompactedHistory(
						compactState.summary,
						messagesAfterBoundary(contextConversation, compactState.boundaryId)
					);
		const chatConfig = agentConfig();
		const contextWindow = resolveContextWindow(chatConfig.modelContextWindow, chatConfig.model);
		const toolDefinitions =
			settings.config.allowAiStateTools === true ? [...editionStateTools] : [];
		const input: ContextPipelineInput = {
			state: session.state,
			conversation,
			worldInfo: worldInfo.entries,
			worldInfoOptions: settings.config.worldInfo,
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
			historyOptions: { maxMessages: Math.max(1, conversation.length) },
			toolDefinitions,
			contextWindow
		};
		const bundle = buildContext(input);
		const notes: string[] = [];
		if (chatConfig.autoCompact === true) {
			notes.push('若发送时达到压缩阈值，系统消息前还会插入模型生成的上下文摘要（预览未包含）。');
		}
		if (searchSupported) {
			notes.push('若勾选网络搜索，发送时还会注入实时搜索结果（预览未包含）。');
		}
		if (dataBank.settings.enabled) {
			notes.push('Data Bank 已启用，发送或重试时会检索并注入本地资料（预览未包含）。');
		}
		return {
			kind: 'prompt',
			debug: {
				systemMessage: bundle.systemMessage,
				messages: [{ role: 'system', content: bundle.systemMessage }, ...bundle.messages],
				breakdown: bundle.breakdown,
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
		if (chatBusy || demoAutoRunning) {
			return;
		}
		await handleSend(text, { search: false });
		demoNote = DEMO_CHIPS.find((chip) => chip.text === text)?.note ?? '';
		demoPulse += 1;
	}

	/** 演示：自动跑完剩余剧本，最后切到版本页。 */
	async function handleDemoAuto(): Promise<void> {
		if (chatBusy || demoAutoRunning) {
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

	function startGuidedDemo(): void {
		guidedBaseline = {
			background: guidedBackgroundKey(settings.theme),
			appearance: guidedAppearanceKey(settings.theme),
			messages: session.conversation.length
		};
		guidedStep = 0;
		guidedSawReasoning = false;
		guidedSawTool = false;
		guidedPhase = 'opening';
		directorPlaying = false;
		guidedActive = true;
		openTab('chat');
	}

	function beginGuidedDemo(): void {
		guidedPhase = 'guided';
		directorPlaying = true;
		void locateGuidedStep(0);
	}

	function restartGuidedDemo(): void {
		startGuidedDemo();
	}

	function skipGuidedDemo(): void {
		guidedActive = false;
		directorPlaying = false;
		openTab('chat');
	}

	function finishGuidedDemo(): void {
		guidedActive = false;
		directorPlaying = false;
		openTab('chat');
		toasts.success('导览完成，继续写你的故事吧');
	}

	function completeGuidedStep(): void {
		directorPlaying = false;
		if (guidedStep >= GUIDED_DEMO_STEPS.length - 1) {
			finishGuidedDemo();
			return;
		}
		guidedStep += 1;
		void locateGuidedStep(guidedStep);
	}

	function nextGuidedStep(): void {
		if (guidedStep >= GUIDED_DEMO_STEPS.length - 1) {
			finishGuidedDemo();
			return;
		}
		guidedStep += 1;
		void locateGuidedStep(guidedStep);
	}

	function prevGuidedStep(): void {
		directorPlaying = false;
		guidedStep = Math.max(0, guidedStep - 1);
		void locateGuidedStep(guidedStep);
	}

	function goToGuidedStep(index: number): void {
		directorPlaying = false;
		guidedStep = Math.max(0, Math.min(GUIDED_DEMO_STEPS.length - 1, index));
		void locateGuidedStep(guidedStep);
	}

	async function highlightGuidedTarget(selector: string): Promise<void> {
		if (selector === '') return;
		await tick();
		requestAnimationFrame(() => {
			const target = document.querySelector<HTMLElement>(selector);
			if (target === null) return;
			target.scrollIntoView({
				behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
				block: 'center'
			});
			target.classList.remove('guided-target');
			void target.offsetWidth;
			target.classList.add('guided-target');
			window.setTimeout(() => target.classList.remove('guided-target'), 1500);
		});
	}

	async function locateGuidedStep(index = guidedStep): Promise<void> {
		const task = GUIDED_DEMO_STEPS[index];
		if (task === undefined) return;
		if (index === 0 || (index === 2 && !guidedSawTool)) {
			openTab('chat');
			await highlightGuidedTaskInput();
			return;
		}
		if (index === 1) {
			openTab('character');
			await highlightGuidedTarget(task.target);
			return;
		}
		if (index === 2) {
			showVersions();
			await highlightGuidedTarget('[data-demo-tour="versions"]');
			return;
		}
		if (index === 3) {
			openSettings('model');
			await tick();
			requestAnimationFrame(() => {
				const connect = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
					(button) => button.textContent?.includes('连接提供商') === true
				);
				connect?.click();
				void highlightGuidedTarget('[data-settings-item="model.services"]');
			});
			return;
		}
		if (index === 4) {
			openSettings('theme');
			await highlightGuidedTarget(task.target);
			return;
		}
		openTab('chat');
	}

	async function highlightGuidedTaskInput(): Promise<void> {
		await tick();
		requestAnimationFrame(() => {
			const input = document.querySelector<HTMLTextAreaElement>('[data-chat-input]');
			input?.focus();
			input?.scrollIntoView({
				behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
				block: 'center'
			});
		});
	}

	async function fillGuidedMessage(): Promise<void> {
		openTab('chat');
		await tick();
		requestAnimationFrame(() => {
			const input = document.querySelector<HTMLTextAreaElement>('[data-chat-input]');
			if (input === null) return;
			const value = guidedSawTool ? '一起修好它' : '风把展板吹倒了';
			const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
			setter?.call(input, value);
			input.dispatchEvent(new Event('input', { bubbles: true }));
			input.focus();
		});
	}

	async function copyGuidedLink(): Promise<void> {
		try {
			await navigator.clipboard.writeText(`${window.location.origin}/demo`);
			toasts.success('手机演示入口已复制');
		} catch {
			toasts.push('info', `手机打开：${window.location.origin}/demo`);
		}
	}

	/** 导览切换站：最后一站需要先把版本页切出来，其余站回到对话。 */
	function handleTourStep(next: number): void {
		if (next === demoTourSteps.length - 1) {
			demoRolledBack = false;
			showVersions();
			return;
		}
		if (isMobile && mobileVersionsOpen) {
			closeMobileVersions();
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
		demoNote = '';
	}

	/** 结尾：跳到设置页填自己的 Key；本演示页没有后端，不收集数据。 */
	async function handleDemoGoSettings(): Promise<void> {
		demoAutoRunning = false;
		demoRolledBack = false;
		tourIndex = null;
		openSettings('model');
		toasts.push('info', '不收集对话、状态或 Key。');
	}

	/** 结尾：明确关闭预览，下次打开直接进工作区。 */
	async function handleDemoHidePreview(): Promise<void> {
		demoAutoRunning = false;
		demoDismissed = true;
		demoRolledBack = false;
		tourIndex = null;
		await kv.set(DEMO_HIDDEN_KEY, true);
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
		const confirmed = await requestConfirmation({
			title: '删除分支',
			message: '删除该分支将移除从分支点到末端的所有快照，且不可恢复。确定删除？',
			confirmLabel: '删除'
		});
		if (!confirmed) {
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

	async function handleWorldOptions(options: WorldInfoOptions): Promise<void> {
		await settings.saveConfig({ ...settings.config, worldInfo: options });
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

	async function handleAgentModelChange(value: string): Promise<void> {
		const parsed = parseBindingValue(value);
		if (parsed === null || busy) {
			return;
		}
		try {
			await settings.saveConfig({
				...settings.config,
				agentModelId: parsed.serviceId,
				agentModelEntryId: parsed.entryId
			});
			toasts.success('模型已切换');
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
	async function handleEnterWorkspace(id: string, announce = true): Promise<void> {
		if (switchingWorkspace) {
			return;
		}
		switchingWorkspace = true;
		try {
			await workspaceService.switchTo(id);
			await markStorageInitialized();
			storageRecoveryRequired = false;
			storageRecoveryMessage = '';
			entered = true;
			settingsOpen = false;
			tab = 'chat';
			workspaceModalOpen = false;
			mobileInspectorOpen = false;
			mobileVersionsOpen = false;
			mobileSettingsSection = null;
			if (!isMobile) {
				inspectorTab = 'state';
			}
			if (announce) windowSync?.publish({ type: 'workspace', workspaceId: id });
		} catch (err) {
			toasts.error(err);
		} finally {
			switchingWorkspace = false;
		}
	}

	/** 管理工作区弹层里点击进入：移动端进入后推入聊天页。 */
	async function handleWorkspaceModalEnter(id: string): Promise<void> {
		if (id !== currentWorkspaceId) {
			await handleEnterWorkspace(id);
		}
		if (isMobile) {
			mobileTab = 'chat';
			mobileChatOpen = true;
			mobileVersionsOpen = false;
			mobileSettingsSection = null;
			mobileInspectorOpen = false;
			workspaceModalOpen = false;
			tab = 'chat';
		}
	}

	/** 新建工作区并进入。 */
	async function handleCreateWorkspace(name: string): Promise<void> {
		try {
			const meta = await workspaceService.createWorkspace(name);
			await markStorageInitialized();
			storageRecoveryRequired = false;
			storageRecoveryMessage = '';
			entered = true;
			settingsOpen = false;
			tab = 'chat';
			workspaceModalOpen = false;
			mobileInspectorOpen = false;
			mobileVersionsOpen = false;
			mobileSettingsSection = null;
			if (isMobile) {
				mobileTab = 'chat';
				mobileChatOpen = true;
			}
			if (!isMobile) {
				inspectorTab = 'state';
			}
			windowSync?.publish({ type: 'workspace', workspaceId: meta.id });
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
			await markStorageInitialized();
			storageRecoveryRequired = false;
			storageRecoveryMessage = '';
			entered = true;
			settingsOpen = false;
			tab = 'chat';
			workspaceModalOpen = false;
			mobileInspectorOpen = false;
			mobileVersionsOpen = false;
			mobileSettingsSection = null;
			if (isMobile) {
				mobileTab = 'chat';
				mobileChatOpen = true;
			}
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
			const confirmed = await requestConfirmation({
				title: '删除工作区',
				message: `删除工作区「${meta.name}」？将移除 ${snapshotCount} 个快照、${worldInfoCount} 条世界信息、${memoryCount} 条记忆，且不可恢复。`,
				confirmLabel: '删除工作区'
			});
			if (!confirmed) {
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
			await markStorageInitialized();
			storageRecoveryRequired = false;
			storageRecoveryMessage = '';
			entered = true;
			settingsOpen = false;
			tab = 'chat';
			workspaceModalOpen = false;
			mobileInspectorOpen = false;
			mobileVersionsOpen = false;
			mobileSettingsSection = null;
			if (isMobile) {
				mobileTab = 'chat';
				mobileChatOpen = true;
			}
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

	/** 用户明确选择同步冲突保留方。 */
	async function handleResolveSyncConflict(choice: 'local' | 'remote'): Promise<SyncResult> {
		return syncService.resolveConflict(choice);
	}

	/** 获取模型列表（使用设置面板当前草稿配置）。失败返回空列表并由面板显示 toast。 */
	async function handleFetchModels(draft: LlmConfig): Promise<FetchedModel[]> {
		try {
			const models = await fetchModelList(
				draft.baseUrl,
				draft.apiKey,
				draft.headers,
				draft.protocol
			);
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
			await testConnection(draft.baseUrl, draft.apiKey, draft.headers, draft.protocol);
			toasts.success('连接成功，API 可用');
		} catch (err) {
			toasts.error(err);
		}
	}

	async function handleImport(text: string): Promise<void> {
		try {
			const card = parseCharaCard(text);
			await applyCharacterCard(card, 'json');
		} catch (err) {
			toasts.error(err);
		}
	}

	async function handleImportFile(file: File): Promise<void> {
		try {
			const bytes = new Uint8Array(await file.arrayBuffer());
			if (file.name.toLowerCase().endsWith('.png') || file.type === 'image/png') {
				const parsed = parseCharaCardPng(bytes);
				await applyCharacterCard(parsed.card, parsed.format, parsed.ignored);
			} else {
				const card = parseCharaCard(new TextDecoder().decode(bytes));
				await applyCharacterCard(card, 'json');
			}
		} catch (err) {
			toasts.error(err);
		}
	}

	async function applyCharacterCard(
		card: CharaCardV3,
		format: 'json' | 'png-chara' | 'png-ccv3',
		ignored: ImportImpactReport['ignored'] = []
	): Promise<void> {
		const mapped = mapCardToCosBox(card, format, ignored);
		await session.update(mapped.statePatch, { desc: `导入角色卡「${card.data.name}」` });
		for (const entry of worldInfo.entries) {
			if (entry.cardSourceId !== undefined) await worldInfo.remove(entry.id);
		}
		await worldInfo.importEntries(mapped.worldInfo);
		const importedProfile: AppProfile & CharaCardProfilePatch = {
			...settings.profile,
			...mapped.profilePatch,
			name: card.data.name,
			cardMetadata: mapped.metadata as unknown as Record<string, unknown>
		};
		if (mapped.systemPrompt !== null) importedProfile.systemPrompt = mapped.systemPrompt;
		await settings.saveProfile(importedProfile);
		if (mapped.greeting !== null) await session.addMessage('assistant', mapped.greeting);
		importReport = mapped.report;
		toasts.success(
			`角色卡「${card.data.name}」导入成功 · 已转换 ${mapped.report.converted.length} · 保留 ${mapped.report.preserved.length} · 已忽略 ${mapped.report.ignored.length}`
		);
	}

	/** AI 生成（地点/衣柜/日程）：走当前模型服务 + review_generation 审查循环。 */
	async function handleAiGenerate(request: GenerationRequest): Promise<GenerationResult> {
		const genConfig = agentConfig();
		const service = new GeneratorService(
			genConfig.provider === 'demo' ? demoClient : createLlmClient(genConfig)
		);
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
		await workspaceService.restoreCurrentWorkspace(data);
		await Promise.all([
			worldInfo.init(),
			memoryStore.load(),
			dataBank.load(),
			settings.reloadWorkspaceScoped(),
			contextUsage.load(),
			generationMetrics.load()
		]);
		// 导入整体替换了剧情数据：压缩边界/调试视图/最近日志一并复位。
		compactState = null;
		debugPrompt = null;
		lastDecisionDebug = null;
		lastAutoExtractCount = 0;
		recentLog = '';
		lastContext = {
			bundle: null,
			usage: null,
			compaction: null,
			keptRecent: 0,
			compacted: false
		};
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

	function currentCharacterCard(): CharaCardV3 {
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
		const profile = settings.profile as AppProfile & CharaCardProfilePatch;
		return buildCharaCardV3({
			name,
			systemPrompt: charaCardSystemPrompt(name),
			worldInfo: worldInfo.entries,
			conversation: session.conversation,
			creator: typeof attributes.creator === 'string' ? attributes.creator : undefined,
			characterVersion:
				typeof attributes.character_version === 'string' ? attributes.character_version : undefined,
			tags,
			profile,
			metadata: settings.profile.cardMetadata
		});
	}

	async function handleExport(): Promise<void> {
		try {
			const card = currentCharacterCard();
			const saved = await downloadTextFile(
				`${card.data.name}.chara-v3.json`,
				serializeCharaCard(card)
			);
			toasts.success(saved !== null ? `角色卡已导出，保存于：${saved}` : '角色卡已导出');
		} catch (err) {
			toasts.error(err);
		}
	}

	async function handleExportPng(): Promise<void> {
		try {
			const card = currentCharacterCard();
			const bytes = buildCharaCardPng(card);
			const saved = await downloadBytes(`${card.data.name}.png`, bytes, 'image/png');
			toasts.success(saved !== null ? `PNG 角色卡已导出，保存于：${saved}` : 'PNG 角色卡已导出');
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

{#snippet statisticsPanel()}
	<StatisticsPanel
		turns={metrics.turns}
		tools={metrics.tools}
		workspaces={workspaceList.map((workspace) => ({ id: workspace.id, name: workspace.name }))}
		onReset={() => {
			void metrics.reset().then(() => toasts.success('已清空全部工作区的统计数据'));
		}}
	/>
{/snippet}

{#snippet settingsPanel(section: SettingsSectionId | 'all')}
	{#if section === 'profile'}
		<ProfileSettings
			profile={settings.profile}
			developerMode={settings.developerMode}
			onSaveProfile={handleSaveProfile}
			onSaveDeveloperMode={handleSaveDeveloperMode}
		/>
	{:else if section === 'about'}
		<AboutSettings />
	{:else if section === 'websearch'}
		<WebSearchSettings config={settings.config} onAutoSaveConfig={handleAutoSaveConfig} />
	{:else if section === 'data-bank'}
		<DataBankSettings store={dataBank} />
	{:else if section === 'theme'}
		<AppearanceSettings theme={settings.theme} onSaveTheme={handleSaveTheme} />
	{:else if section === 'monitor'}
		{@render statisticsPanel()}
	{:else}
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
			onResolveSyncConflict={handleResolveSyncConflict}
			{syncConflict}
			theme={settings.theme}
			onSaveTheme={handleSaveTheme}
			onAutoSaveConfig={handleAutoSaveConfig}
			onFetchModels={handleFetchModels}
			onTestConnection={handleTestConnection}
			onExportWorkspace={handleExportWorkspace}
			onImportWorkspace={handleImportWorkspace}
			{section}
		/>
	{/if}
{/snippet}

{#snippet guidedDemo()}
	{#if guidedVisible}
		<DemoDirector
			phase={guidedPhase}
			step={guidedStep}
			playing={directorPlaying}
			{isMobile}
			sawReasoning={guidedSawReasoning}
			sawTool={guidedSawTool}
			{busy}
			worldTime={formatWorldTime(session.state.schedule.time)}
			location={session.state.location.name}
			viewKey={directorViewKey}
			onBegin={beginGuidedDemo}
			onTogglePlay={() => (directorPlaying = !directorPlaying)}
			onNext={nextGuidedStep}
			onPrev={prevGuidedStep}
			onStep={goToGuidedStep}
			onLocate={() => void locateGuidedStep()}
			onFillMessage={() => void fillGuidedMessage()}
			onOpenMemory={() => openTab('memory')}
			onComplete={completeGuidedStep}
			onSkip={skipGuidedDemo}
			onReplay={restartGuidedDemo}
			onCopyLink={() => void copyGuidedLink()}
			onInteract={() => (directorPlaying = false)}
		/>
	{/if}
{/snippet}

{#snippet inspectorPane(mobile = false)}
	<Inspector
		active={inspectorTab}
		onSelect={selectInspectorTab}
		{mobile}
		pulse={demoPulse}
		characterState={session.state}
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
		contextView={contextPanelView}
		monitorView={monitorPanelView}
		restored={restoredContextSummary}
		compaction={lastContext.compaction}
		autoCompact={settings.config.autoCompact === true}
		compactThreshold={settings.config.compactThreshold ?? DEFAULT_COMPACT_THRESHOLD}
		{compacting}
		onCompactNow={handleCompactNow}
		onRetryContext={() => void reloadContextUsage()}
		onRetryMonitor={() => void reloadGenerationMetrics()}
		cue={versionCue}
	/>
{/snippet}

{#snippet chatPanel(compact = false)}
	<ChatPanel
		conversation={session.conversation}
		characterState={session.state}
		{assistantName}
		busy={chatBusy}
		{searchSupported}
		{searching}
		developerMode={settings.developerMode}
		{debugPrompt}
		decisionDebug={lastDecisionDebug}
		onPreview={(draft) => handlePreview(draft)}
		onSend={(content, options) => void handleSend(content, options)}
		onEditMessage={(id, content) => handleEditMessage(id, content)}
		{recentLog}
		onExportLog={() => handleExportLog()}
		streamingSegments={visibleStreamingSegments}
		streamingPhase={visibleStreamingPhase}
		generationError={visibleGenerationError}
		branches={session.branches}
		snapshots={session.snapshots}
		headId={session.headId}
		allowStateTools={settings.config.allowAiStateTools === true}
		onRetry={(id) => handleRetry(id)}
		onConfirmState={(id) => handleConfirmState(id)}
		onOpenStateEditor={() => openTab('state')}
		onSwitchBranch={(tipId) => handleSwitchBranch(tipId)}
		onStop={() => handleStop()}
		demo={demoDockModel}
		mobile={compact ? false : isMobile}
		{compact}
		onOpenStateSheet={() => {
			inspectorTab = 'state';
			mobileInspectorOpen = true;
		}}
		onAdvanceTime={async (minutes: number) => {
			await handleAdvance(minutes);
			toasts.success(`世界时间推进 ${minutes} 分钟`);
		}}
		onNotify={(message: string) => toasts.push('info', message)}
		modelOptions={modelPickerOptions}
		modelValue={activeModelOption?.value ?? ''}
		onSelectModel={(value: string) => void handleAgentModelChange(value)}
	/>
{/snippet}

{#snippet mainPanels()}
	{#if tab === 'chat'}
		{@render chatPanel()}
	{:else if tab === 'character'}
		<CharacterProfilePanel
			profile={settings.profile}
			characterState={session.state}
			workspaceName={currentWorkspaceName}
			pulse={demoPulse}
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
			evaluation={worldInfoEvaluation}
			options={settings.config.worldInfo}
			onOptions={handleWorldOptions}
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
			canUndoAutoExtract={memoryStore.lastAutoExtraction !== undefined}
			onUndoAutoExtract={handleUndoAutoMemoryExtract}
			counters={metrics.counters}
			memoryEvents={metrics.events.filter((event) => event.name.startsWith('memory.'))}
		/>
	{:else if tab === 'monitor'}
		{@render statisticsPanel()}
	{:else if tab === 'transfer'}
		<ImportExportPanel
			onImport={handleImport}
			onImportFile={handleImportFile}
			onExport={handleExport}
			onExportPng={handleExportPng}
			profileName={settings.profile.name}
			{importReport}
		/>
	{:else}
		{@render chatPanel()}
	{/if}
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

<div
	class="app"
	class:mini-window-mode={miniWindow}
	class:titlebar-mode={tauriDesktop}
	class:settings-open={settingsOpen && !isMobile}
	class:demo-opening={guidedVisible && guidedPhase === 'opening'}
	class:demo-director={guidedVisible && guidedPhase === 'guided'}
	style:--director-zoom={guidedStep === 2 ? 1.008 : 1}
>
	{#if miniWindow}
		<MiniChatWindow
			workspaceName={currentWorkspaceName}
			busy={chatBusy}
			ready={booted && entered}
			onSelectConversation={() => openWorkspaceModal(false)}
			onNewConversation={() => openWorkspaceModal(true)}
			onOpenMain={() => {
				void focusMainWindow().catch((err) => toasts.error(err));
			}}
			controlsPosition={settings.theme.windowControlsPosition ?? 'right'}
			controlsStyle={settings.theme.windowControlsStyle ?? 'classic'}
		>
			{#if booted && entered}
				{@render chatPanel(true)}
			{:else}
				<div class="body landing">
					<main class="content full">
						<div class="panel">
							<p class="empty-hint">
								{storageRecoveryRequired ? storageRecoveryMessage : '正在加载本地数据库…'}
							</p>
						</div>
					</main>
				</div>
			{/if}
		</MiniChatWindow>
	{:else}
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
				busy={chatBusy}
				{sidebarOpen}
				onToggleSidebar={() => (sidebarOpen = !sidebarOpen)}
				{inspectorOpen}
				{showInspectorToggle}
				onToggleInspector={() => (inspectorOpen = !inspectorOpen)}
				onOpenMiniChat={() => {
					void openMiniChatWindow().catch((err) => toasts.error(err));
				}}
				controlsPosition={settings.theme.windowControlsPosition ?? 'right'}
				controlsStyle={settings.theme.windowControlsStyle ?? 'classic'}
			/>
		{/if}
		{#if entered && !tauriDesktop && !isMobile}
			<header class="header">
				<div class="brand">
					<img class="brand-mark" src="/cosbox-mark.svg" alt="" width="32" height="32" />
					<span>CosBox</span>
				</div>
				<button
					class="btn-ghost header-icon"
					class:active={sidebarOpen}
					type="button"
					title="展开/收起左侧工作区侧栏"
					aria-label="切换工作区侧栏"
					aria-pressed={sidebarOpen}
					onclick={() => (sidebarOpen = !sidebarOpen)}
				>
					<Icon name="sidebar-left" size={17} />
				</button>
				<div class="header-spacer"></div>
				<span class="chip"
					><span class="dot"></span>{formatWorldTime(session.state.schedule.time)}</span
				>
				<span class="chip ok"><span class="dot"></span>{providerLabel}</span>
				<span class="chip"><span class="dot"></span>{session.snapshots.length} 快照</span>
				{#if busy}
					<span class="chip busy"><span class="dot"></span>思考中…</span>
				{/if}
				{#if showInspectorToggle}
					<button
						class="btn-ghost header-icon"
						class:active={inspectorOpen}
						type="button"
						title="切换右侧状态检视器"
						aria-label="切换检视器"
						aria-pressed={inspectorOpen}
						onclick={() => (inspectorOpen = !inspectorOpen)}
					>
						<Icon name="sidebar" size={16} />
					</button>
				{/if}
			</header>
		{/if}

		{#if !booted || !entered}
			<div class="body landing">
				<main class="content full">
					{#if storageRecoveryRequired}
						<div class="panel" role="alert">
							<h3>需要恢复工作区</h3>
							<p class="empty-hint">{storageRecoveryMessage}</p>
							<div class="row-actions">
								<button
									class="btn btn-primary"
									onclick={() => recoveryInput?.click()}
									disabled={!storageReady}
								>
									选择 .cbox 备份
								</button>
								<button class="btn" onclick={() => window.location.reload()}>重新检查</button>
								<input
									bind:this={recoveryInput}
									type="file"
									accept=".cbox"
									style="display: none;"
									onchange={(event) => {
										const file = (event.currentTarget as HTMLInputElement).files?.[0];
										if (file) void handleImportAsNewWorkspace(file);
									}}
								/>
							</div>
						</div>
					{:else}
						<div class="panel">
							<p class="empty-hint">
								{!booted ? '正在加载本地数据库…' : '正在进入工作区…'}
							</p>
						</div>
					{/if}
				</main>
			</div>
		{:else if isMobile}
			<div class="mp-stack">
				{#if mobilePushedPage === 'chat'}
					<div class="mp-push-page" data-mobile-page="chat">
						<header class="mp-header mp-chat-header">
							<button
								type="button"
								class="mp-back-btn"
								aria-label="返回对话"
								onclick={closeMobileChat}
							>
								‹ 对话
							</button>
							<div class="mp-chat-head-center">
								<div class="mp-header-title mp-chat-head-title">{currentWorkspaceName}</div>
								<div class="mp-header-sub">
									{assistantName} · {formatWorldTime(session.state.schedule.time)}{#if busy}
										· 生成中…{/if}
								</div>
							</div>
							{#if isDemoWorkspace && !guidedActive}
								<button type="button" class="mp-pill-btn" onclick={startGuidedDemo}>引导</button>
							{/if}
							<button
								type="button"
								class="mp-pill-btn"
								data-demo-tour="mobile-state"
								aria-label="实时状态"
								title="查看状态、版本与上下文"
								onclick={() => {
									inspectorTab = 'state';
									mobileInspectorOpen = true;
								}}
							>
								状态
							</button>
						</header>
						<main class="mp-chat-main">
							{@render mainPanels()}
						</main>
					</div>
				{:else if mobilePushedPage === 'settings' && mobileSettingsSection !== null}
					<div class="mp-push-page" data-mobile-page="settings-detail">
						<header class="mp-header">
							<button
								type="button"
								class="mp-back-btn"
								aria-label="返回设置"
								onclick={() => (mobileSettingsSection = null)}
							>
								‹ 设置
							</button>
							<div class="mp-header-title mp-header-title-center">
								{mobileSettingsMeta?.label ?? '设置'}
							</div>
							<span class="mp-header-spacer" aria-hidden="true"></span>
						</header>
						<div
							class="mp-scroll mp-settings-detail"
							role="region"
							aria-label={mobileSettingsMeta?.label ?? '设置'}
						>
							{#if mobileSettingsSection === 'monitor'}
								{@render statisticsPanel()}
							{:else}
								{@render settingsPanel(mobileSettingsSection)}
							{/if}
						</div>
					</div>
				{:else if mobilePushedPage === 'versions'}
					<div class="mp-push-page" data-mobile-page="versions">
						<header class="mp-header">
							<button
								type="button"
								class="mp-back-btn"
								aria-label="返回上一页"
								onclick={closeMobileVersions}
							>
								‹ 返回
							</button>
							<div class="mp-header-title mp-header-title-center">版本与分支</div>
							<span class="mp-header-spacer" aria-hidden="true"></span>
						</header>
						<main class="mp-scroll mp-panel-scroll">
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
						</main>
					</div>
				{:else if mobileTab === 'chat'}
					<MobileSessionsPage
						workspaces={workspaceList}
						currentId={currentWorkspaceId}
						busy={chatBusy || switchingWorkspace}
						onOpen={(id) => void openMobileWorkspace(id)}
						onManage={() => openWorkspaceModal(false)}
						onNew={() => openWorkspaceModal(true)}
					/>
				{:else if mobileTab === 'settings'}
					<div class="mp-root-page" data-mobile-page="settings">
						<header class="mp-header">
							<div class="mp-header-title">设置</div>
						</header>
						<div class="mp-scroll">
							<div class="mp-settings-search">
								<SettingsSearch
									onSelect={(item) => void openMobileSettingsItem(item)}
									onEscape={() => (mobileSettingsSection = null)}
								/>
							</div>
							{#each SETTINGS_GROUPS as group (group.label)}
								<div class="mp-set-group-lbl">{group.label}</div>
								<div class="mp-set-group">
									{#each group.items as item (item.id)}
										<button
											type="button"
											class="mp-set-row"
											data-section={item.id}
											onclick={() => {
												mobileSettingsSection = item.id;
											}}
										>
											<span class="mp-set-left">
												<span class="mp-set-ico"><Icon name={item.icon} size={16} /></span>
												<span class="mp-set-label">{item.label}</span>
												{#if item.id === 'data-bank'}
													<NewBadge anchor="settings.data-bank" scope="page" />
												{/if}
											</span>
											<span class="mp-set-right">
												<span class="mp-set-desc">{item.desc}</span>
												<ChevronRight size={16} />
											</span>
										</button>
									{/each}
								</div>
							{/each}
						</div>
					</div>
				{:else}
					<div class="mp-root-page" data-mobile-page={mobileTab}>
						<header class="mp-header">
							<div class="mp-header-title">{mobileRootTitle}</div>
							{#if mobileRootBadge !== ''}
								<span class="badge-pill">{mobileRootBadge}</span>
							{/if}
						</header>
						{#if secondaryTabs.length > 0}
							{@render secondaryNav(true)}
						{/if}
						<main class="mp-scroll mp-panel-scroll">
							{@render mainPanels()}
						</main>
					</div>
				{/if}

				{#if mobilePushedPage === null}
					<MobileBottomNav active={mobileTab} onSelect={selectMobilePrimary} />
				{/if}
			</div>

			{#if mobileInspectorOpen}
				<div
					class="mp-sheet-backdrop open"
					role="presentation"
					onclick={() => (mobileInspectorOpen = false)}
				></div>
				<div
					class="mp-sheet open"
					class:dragging={mobileSheetDragging}
					role="dialog"
					aria-label="状态检视器"
					bind:this={mobileSheetEl}
					style={mobileSheetHeight === null ? undefined : `height: ${mobileSheetHeight}px;`}
				>
					<button
						type="button"
						class="mp-sheet-grab"
						aria-label="关闭状态检视器"
						title="拖动调整大小，下滑关闭"
						onpointerdown={startMobileSheetDrag}
						onclick={handleMobileSheetGrabClick}
					></button>
					{@render inspectorPane(true)}
				</div>
			{/if}
		{:else}
			<div
				class="body"
				style={`--sidebar-width: ${sidebarOpen ? sidebarWidth : 0}px; --inspector-width: ${tab === 'chat' && inspectorOpen ? inspectorWidth : 0}px;`}
			>
				<AppRail active={primary} onSelect={selectPrimary} />
				<WorkspaceSidebar
					workspaces={workspaceList}
					currentId={currentWorkspaceId}
					open={sidebarOpen}
					busy={chatBusy || switchingWorkspace}
					onEnter={(id) => void handleEnterWorkspace(id)}
				/>
				{#if sidebarOpen}
					<button
						type="button"
						class="panel-resize-handle sidebar-resize-handle"
						aria-label="调整工作区侧栏宽度"
						title="拖动调整宽度"
						onpointerdown={(event) => startPanelResize(event, 'sidebar')}
						onkeydown={(event) => resizePanelWithKeyboard(event, 'sidebar')}
					></button>
				{/if}
				<main class="stage">
					<div class="topbar">
						<div class="topbar-left">
							<div class="topbar-titles">
								<div class="topbar-title">
									{tab === 'chat' ? currentWorkspaceName : TAB_META[tab].label}
								</div>
								<div class="topbar-sub">
									{#if tab === 'chat'}
										{formatWorldTime(session.state.schedule.time)} · {session.state.location.name} ·
										{session.snapshots.length} 快照
									{:else}
										{currentWorkspaceName}
									{/if}
								</div>
							</div>
						</div>
						<div class="topbar-actions">
							{#if isDemoWorkspace && !guidedActive}
								<button class="btn-ghost topbar-cmd-btn" type="button" onclick={startGuidedDemo}>
									<Icon name="message-circle" size={14} />
									<span class="topbar-action-label">3 分钟引导</span>
								</button>
							{/if}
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
						</div>
					</div>
					{#if secondaryTabs.length > 0}
						{@render secondaryNav(false)}
					{/if}
					<div class="stage-content">
						{@render mainPanels()}
					</div>
				</main>
				{#if tab === 'chat'}
					<aside class="inspector" class:open={inspectorOpen} aria-label="状态检视器">
						<div class="inspector-inner">
							{@render inspectorPane()}
						</div>
					</aside>
					{#if inspectorOpen}
						<button
							type="button"
							class="panel-resize-handle inspector-resize-handle"
							aria-label="调整状态检视器宽度"
							title="拖动调整宽度"
							onpointerdown={(event) => startPanelResize(event, 'inspector')}
							onkeydown={(event) => resizePanelWithKeyboard(event, 'inspector')}
						></button>
					{/if}
				{/if}
			</div>
		{/if}
	{/if}

	{#if settingsOpen && !isMobile && !miniWindow}
		<SettingsModal
			section={settingsSection}
			onSelectSection={openSettingsSection}
			onClose={closeSettings}
			workspaceName={currentWorkspaceName}
			onManageWorkspace={() => openWorkspaceModal(false)}
			config={settings.config}
			{dataBank}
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
			onResolveSyncConflict={handleResolveSyncConflict}
			{syncConflict}
			onFetchModels={handleFetchModels}
			onTestConnection={handleTestConnection}
			onExportWorkspace={handleExportWorkspace}
			onImportWorkspace={handleImportWorkspace}
			statistics={statisticsPanel}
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
			busy={chatBusy || switchingWorkspace}
			focusCreate={workspaceModalFocusCreate}
			onClose={closeWorkspaceModal}
			onEnter={(id) => void handleWorkspaceModalEnter(id)}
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
	<ConfirmDialog />
</div>

{@render guidedDemo()}
