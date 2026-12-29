<script lang="ts">
	import { Eye, EyeOff, X } from '@lucide/svelte';
	import { requestConfirmation } from '../stores/confirm.svelte';
	import {
		groupModelServicesByProvider,
		type ModelEntryDraft,
		normalizeModelService
	} from '../llm/model-services';
	import type { FetchedModel } from '../llm/model-service';
	import { CUSTOM_PROVIDER_ID, findProviderPreset, LLM_PROVIDER_PRESETS } from '../llm/providers';
	import { normalizeDecisionConfig } from '../llm/state-decision';
	import {
		DEFAULT_DECISION_MODEL_CONFIG,
		DEFAULT_LLM_CONFIG,
		DEFAULT_MODEL_CONTEXT_WINDOW,
		DEFAULT_MODEL_MAX_TOKENS,
		MODEL_CONTEXT_OPTIONS,
		effectiveModelMaxTokens,
		type LlmConfig,
		type LlmProtocol,
		type ModelService
	} from '../llm/types';
	import type { SettingsSectionId } from '../nav';
	import { DEFAULT_PROFILE, type AppProfile } from '../stores/settings.svelte';
	import type { SyncConflictChoice, SyncResult } from '../sync/sync-service';
	import SegmentedControl from './SegmentedControl.svelte';
	import type { SyncSettings } from '../sync/types';
	import {
		DEFAULT_THEME_CONFIG,
		OFFICIAL_BACKGROUNDS,
		THEME_PRESETS,
		findThemePreset,
		type ThemeColorKey,
		type ThemeConfig
	} from '../theme/theme';
	import { getCreditGroups } from '../legal/credits';
	import {
		APP_VERSION,
		checkForUpdate,
		downloadAndInstall,
		isAndroidTauri,
		isDesktopTauri,
		type UpdateInfo
	} from '../platform/updater';
	import { checkMobileUpdate, downloadMobileUpdate } from '../platform/mobile-updater';
	import ModelCombobox from './ModelCombobox.svelte';
	import Select from './Select.svelte';
	import type { SelectOption } from './Select.svelte';
	import Checkbox from './Checkbox.svelte';
	import Icon from './Icon.svelte';
	import { newId } from '../utils/id';

	interface Props {
		config: LlmConfig;
		profile: AppProfile;
		developerMode: boolean;
		syncSettings: SyncSettings;
		syncConflict: boolean;
		theme: ThemeConfig;
		onSaveConfig: (config: LlmConfig) => Promise<void>;
		onSaveProfile: (profile: AppProfile) => Promise<void>;
		onSaveDeveloperMode: (enabled: boolean) => Promise<void>;
		onSaveSync: (settings: SyncSettings) => Promise<void>;
		onSaveTheme: (theme: ThemeConfig) => Promise<void>;
		/** 模型服务管理的即时保存（换绑/保存服务/温度等），静默持久化。 */
		onAutoSaveConfig: (config: LlmConfig) => Promise<void>;
		onTestSync: (draft: SyncSettings) => Promise<SyncResult>;
		onSyncNow: () => Promise<SyncResult>;
		onResolveSyncConflict: (choice: SyncConflictChoice) => Promise<SyncResult>;
		onFetchModels: (draft: LlmConfig) => Promise<FetchedModel[]>;
		onTestConnection: (draft: LlmConfig) => Promise<void>;
		onExportWorkspace: () => void;
		onImportWorkspace: (file: File) => Promise<void>;
		/** 只展示指定分组（移动端钻取详情）；缺省展示全部。 */
		section?: SettingsSectionId | 'all';
	}

	let {
		config,
		profile,
		developerMode,
		syncSettings,
		syncConflict,
		theme,
		onSaveConfig,
		onSaveProfile,
		onSaveDeveloperMode,
		onSaveSync,
		onSaveTheme,
		onAutoSaveConfig,
		onTestSync,
		onSyncNow,
		onResolveSyncConflict,
		onFetchModels,
		onTestConnection,
		onExportWorkspace,
		onImportWorkspace,
		section = 'all'
	}: Props = $props();

	/** 当前分组是否展示（桌面设置浮层按分组切换，移动端按分组钻取）。 */
	function show(id: SettingsSectionId): boolean {
		return section === 'all' || section === id;
	}

	/** 服务商选择：'demo' | 预设 id | CUSTOM_PROVIDER_ID。 */
	let presetSelection = $state<string>('demo');
	let baseUrl = $state('');
	let apiKey = $state('');
	let model = $state('');
	let temperature = $state(0.8);
	let maxTokens = $state(DEFAULT_MODEL_MAX_TOKENS);
	let modelContextWindow = $state<number | undefined>(DEFAULT_MODEL_CONTEXT_WINDOW);
	let autoCompact = $state(true);
	let compactThreshold = $state(0.8);
	let stream = $state(true);
	let allowAiStateTools = $state(true);
	let decisionConfirm = $state(false);
	let textToolFallback = $state(true);
	let memoryEnabled = $state(true);
	let memoryInjectLimit = $state(5);
	let memoryAutoExtract = $state(false);
	let devMode = $state(false);
	let syncEnabled = $state(false);
	let syncServerUrl = $state('');
	let syncServerKey = $state('');
	let syncStatus = $state('');
	let syncBusy = $state(false);
	let themePresetId = $state(DEFAULT_THEME_CONFIG.presetId);
	let themeColors = $state<Partial<Record<ThemeColorKey, string>>>({});
	let themeBackground = $state('');
	let officialBackgroundId = $state('');
	let themeOpacity = $state(1);
	let themeBlur = $state(0);
	let themeBusy = $state(false);
	let themeInput = $state<HTMLInputElement | null>(null);
	/** 「开源协议声明」弹窗是否打开。 */
	let showCredits = $state(false);
	let profileName = $state('');
	let saving = $state(false);
	let fetchingModels = $state(false);
	let testingConnection = $state(false);
	let workspaceInput = $state<HTMLInputElement | null>(null);
	/** 「获取模型列表」拉取到的模型 id 与上下文窗口。 */
	let availableModels = $state<string[]>([]);
	let modelContexts = $state<Record<string, number>>({});
	/** 已保存的模型服务列表与智能体绑定（服务 id + 模型条目 id）。 */
	let services = $state<ModelService[]>([]);
	let agentModelId = $state('');
	let agentModelEntryId = $state('');
	/** 决策模型（TypeSafe Jev / System One）连接草稿。 */
	let decisionBaseUrl = $state(DEFAULT_DECISION_MODEL_CONFIG.baseUrl);
	let decisionApiKey = $state('');
	let decisionModel = $state(DEFAULT_DECISION_MODEL_CONFIG.model);
	let decisionThreshold = $state(DEFAULT_DECISION_MODEL_CONFIG.threshold);
	/** 服务编辑草稿（复用 provider/baseUrl/apiKey/model 等字段）。 */
	let editingServiceId = $state<string | null>(null);
	let modelView = $state<'connect' | 'grid' | 'provider' | 'account'>('grid');
	let connectQuery = $state('');
	let selectedProviderKey = $state('');
	let modelProviderQuery = $state('');
	let modelDetailQuery = $state('');
	let serviceLabel = $state('');
	let serviceNote = $state('');
	let serviceProviderName = $state('');
	let serviceIcon = $state('layers');
	let serviceProtocol = $state<LlmProtocol>('openai-chat');
	let serviceHeaders = $state<{ id: string; key: string; value: string }[]>([]);
	let modelDiscoveryMode = $state<'auto' | 'manual'>('manual');
	let customProviderId = $state('');
	let serviceMaxTokens = $state<number | undefined>(undefined);
	/** 编辑器里已加入的模型行（多选）。 */
	let editorModels = $state<ModelEntryDraft[]>([]);
	/** 「获取模型列表」后勾选待批量添加的模型 id。 */
	let selectedFetchedModels = $state<string[]>([]);
	let savingService = $state(false);
	/** 「关于」卡片：更新检查状态。 */
	let updateBusy = $state(false);
	let updateStatus = $state('');
	let updateInfo = $state<UpdateInfo | null>(null);
	let installProgress = $state('');

	/** 主题颜色项：rgba 项只能文本输入，其余用取色器。 */
	const themeColorKeys: { key: ThemeColorKey; label: string; rgba: boolean }[] = [
		{ key: 'bg', label: '页面背景', rgba: false },
		{ key: 'bg-elevated', label: '顶栏 / 浮层背景', rgba: false },
		{ key: 'panel', label: '卡片背景', rgba: false },
		{ key: 'panel-2', label: '次级面板背景', rgba: false },
		{ key: 'border', label: '边框', rgba: false },
		{ key: 'border-strong', label: '强调边框', rgba: false },
		{ key: 'text', label: '正文文字', rgba: false },
		{ key: 'text-dim', label: '次级文字', rgba: false },
		{ key: 'text-faint', label: '弱化文字', rgba: false },
		{ key: 'accent', label: '主色', rgba: false },
		{ key: 'accent-dim', label: '主色淡背景', rgba: true },
		{ key: 'accent-2', label: '辅助主色', rgba: false },
		{ key: 'ok', label: '成功', rgba: false },
		{ key: 'warn', label: '警告', rgba: false },
		{ key: 'err', label: '错误', rgba: false }
	];

	const currentPreset = $derived(findProviderPreset(presetSelection));
	/** 模型候选：拉取到列表后优先使用服务端列表，否则回退预设建议。 */
	const modelCandidates = $derived(
		availableModels.length > 0 ? availableModels : (currentPreset?.models ?? [])
	);
	const modelProviderGroups = $derived(
		groupModelServicesByProvider({
			...config,
			modelServices: services,
			agentModelId,
			agentModelEntryId
		})
	);
	const filteredModelProviderGroups = $derived.by(() => {
		const q = modelProviderQuery.trim().toLowerCase();
		if (q === '') return modelProviderGroups;
		return modelProviderGroups.filter((group) =>
			`${group.providerLabel} ${group.providerId}`.toLowerCase().includes(q)
		);
	});
	const connectableProviders = $derived.by(() => {
		const q = connectQuery.trim().toLowerCase();
		const items = [
			{ id: 'demo', label: '演示模式', description: '内置离线演示', models: 1 },
			...LLM_PROVIDER_PRESETS.map((preset) => ({
				id: preset.id,
				label: preset.label,
				description: preset.notes ?? '模型服务',
				models: preset.models.length
			})),
			{
				id: CUSTOM_PROVIDER_ID,
				label: '自定义提供商',
				description: '自定义 Base URL 与协议',
				models: 0
			}
		];
		return items.filter((item) => `${item.label} ${item.description}`.toLowerCase().includes(q));
	});
	const selectedModelProvider = $derived(
		modelProviderGroups.find((group) => group.key === selectedProviderKey) ?? null
	);
	const selectedProviderModels = $derived.by(() => {
		const group = selectedModelProvider;
		if (group === null) return [];
		const q = modelDetailQuery.trim().toLowerCase();
		return group.services.flatMap((service) =>
			(service.models ?? [])
				.filter((entry) => q === '' || entry.model.toLowerCase().includes(q))
				.map((entry) => ({ service, entry }))
		);
	});

	$effect(() => {
		presetSelection =
			config.provider === 'demo'
				? 'demo'
				: findProviderPreset(config.providerId)
					? config.providerId
					: CUSTOM_PROVIDER_ID;
		baseUrl = config.baseUrl;
		apiKey = config.apiKey;
		model = config.model;
		temperature = config.temperature;
		maxTokens = config.maxTokens;
		modelContextWindow = config.modelContextWindow;
		autoCompact = config.autoCompact !== false;
		compactThreshold = config.compactThreshold ?? 0.8;
		stream = config.stream === true;
		allowAiStateTools = config.allowAiStateTools === true;
		decisionConfirm = config.decisionConfirm === true;
		textToolFallback = config.textToolFallback !== false;
		memoryEnabled = config.memoryEnabled !== false;
		memoryInjectLimit = config.memoryInjectLimit ?? 5;
		memoryAutoExtract = config.memoryAutoExtract === true;
		services = (config.modelServices ?? []).map((service) => ({ ...service }));
		agentModelId = config.agentModelId ?? '';
		agentModelEntryId = config.agentModelEntryId ?? '';
		const decision = normalizeDecisionConfig(config.decisionModel);
		decisionBaseUrl = decision.baseUrl;
		decisionApiKey = decision.apiKey;
		decisionModel = decision.model;
		decisionThreshold = decision.threshold;
		profileName = profile.name;
		devMode = developerMode;
		syncEnabled = syncSettings.enabled;
		syncServerUrl = syncSettings.serverUrl;
		syncServerKey = syncSettings.serverKey;
		themePresetId = theme.presetId;
		themeColors = { ...theme.colors };
		themeBackground = theme.backgroundImage;
		officialBackgroundId = theme.officialBackgroundId;
		themeOpacity = theme.backgroundOpacity;
		themeBlur = theme.backgroundBlur;
	});

	/** 上下文选项包含旧存档的自定义值，不因读取或切换下拉而丢值。 */
	function contextOptions(value: number | undefined): SelectOption[] {
		const options = MODEL_CONTEXT_OPTIONS.map((option): SelectOption => ({
			value: String(option.value),
			label: option.label
		}));
		if (value !== undefined && !MODEL_CONTEXT_OPTIONS.some((option) => option.value === value)) {
			options.push({ value: `custom:${value}`, label: `${value}（自定义）` });
		}
		return options;
	}

	function contextValue(value: number | undefined): string {
		if (value === undefined) return String(DEFAULT_MODEL_CONTEXT_WINDOW);
		return MODEL_CONTEXT_OPTIONS.some((option) => option.value === value)
			? String(value)
			: `custom:${value}`;
	}

	function contextLabel(value: number): string {
		return MODEL_CONTEXT_OPTIONS.find((option) => option.value === value)?.label ?? String(value);
	}

	function selectContext(value: string, apply: (contextWindow: number | undefined) => void): void {
		apply(value === '' ? undefined : Number(value.replace(/^custom:/, '')));
	}

	function outputInput(value: string): number | undefined {
		return value.trim() === '' ? undefined : effectiveModelMaxTokens(Number(value));
	}

	/** 当前主题草稿（颜色合并预设默认值，保证变量齐全）。 */
	function buildThemeDraft(): ThemeConfig {
		const base = findThemePreset(themePresetId)?.colors ?? {};
		return {
			presetId: themePresetId,
			colors: { ...base, ...themeColors },
			backgroundImage: themeBackground,
			officialBackgroundId,
			backgroundOpacity: themeOpacity,
			backgroundBlur: themeBlur
		};
	}

	/** 主题保存串行队列：连续修改（如快速切换预设后立刻换图）不丢任何一次。 */
	let themeSaveChain: Promise<void> = Promise.resolve();
	let themePending = 0;

	/** 主题修改即时保存（与其它设置走「保存设置」不同，主题需要实时预览）。 */
	function persistTheme(): void {
		const draft = buildThemeDraft();
		themePending += 1;
		themeBusy = true;
		themeSaveChain = themeSaveChain
			.then(() => onSaveTheme(draft))
			.catch(() => {})
			.finally(() => {
				themePending -= 1;
				if (themePending === 0) {
					themeBusy = false;
				}
			});
	}

	/** 选择预设：用预设完整颜色覆盖并保存；浅色预设回到原型纯净浅底，移除背景图。 */
	function selectThemePreset(id: string): void {
		const preset = findThemePreset(id);
		themePresetId = id;
		themeColors = preset ? { ...preset.colors } : {};
		if (id === 'light') {
			officialBackgroundId = '';
			themeBackground = '';
		}
		void persistTheme();
	}

	/** 修改单个颜色：切到自定义并即时保存。 */
	function setThemeColor(key: ThemeColorKey, value: string): void {
		themePresetId = 'custom';
		themeColors = { ...themeColors, [key]: value.trim() };
		void persistTheme();
	}

	/** 选择官方背景：与自定义上传互斥，选中后清除已上传的 data URL。 */
	function selectOfficialBackground(id: string): void {
		officialBackgroundId = officialBackgroundId === id ? '' : id;
		themeBackground = '';
		void persistTheme();
	}

	/** 选择自定义背景图：读取为 data URL 并即时保存（清除官方背景选择）。 */
	async function pickThemeBackground(): Promise<void> {
		const file = themeInput?.files?.[0];
		if (file === undefined) {
			return;
		}
		const dataUrl = await readFileAsDataUrl(file);
		officialBackgroundId = '';
		themeBackground = dataUrl;
		void persistTheme();
	}

	/** 移除背景图（官方或自定义）。 */
	function removeThemeBackground(): void {
		officialBackgroundId = '';
		themeBackground = '';
		void persistTheme();
	}

	/** 恢复默认主题（默认配色 + 默认官方背景）。 */
	function resetTheme(): void {
		themePresetId = DEFAULT_THEME_CONFIG.presetId;
		themeColors = {};
		officialBackgroundId = DEFAULT_THEME_CONFIG.officialBackgroundId;
		themeBackground = DEFAULT_THEME_CONFIG.backgroundImage;
		themeOpacity = DEFAULT_THEME_CONFIG.backgroundOpacity;
		themeBlur = DEFAULT_THEME_CONFIG.backgroundBlur;
		void persistTheme();
	}

	function serviceHeadersRecord(): Record<string, string> {
		const headers: Record<string, string> = {};
		for (const row of serviceHeaders) {
			const key = row.key.trim();
			if (key !== '') headers[key] = row.value.trim();
		}
		return headers;
	}

	/** 从当前表单构建完整配置草稿（保存、获取模型列表、连接测试共用）。 */
	function buildConfig(): LlmConfig {
		return {
			provider: presetSelection === 'demo' ? 'demo' : 'openai-compatible',
			providerId: presetSelection === 'demo' ? CUSTOM_PROVIDER_ID : presetSelection,
			baseUrl: baseUrl.trim(),
			apiKey: apiKey.trim(),
			model: model.trim() || DEFAULT_LLM_CONFIG.model,
			temperature: Math.min(2, Math.max(0, temperature)),
			maxTokens: effectiveModelMaxTokens(maxTokens),
			modelContextWindow,
			autoCompact,
			compactThreshold,
			stream,
			allowAiStateTools,
			decisionConfirm,
			decisionModel: normalizeDecisionConfig({
				baseUrl: decisionBaseUrl,
				apiKey: decisionApiKey,
				model: decisionModel,
				threshold: decisionThreshold
			}),
			textToolFallback,
			memoryEnabled,
			memoryInjectLimit,
			memoryAutoExtract,
			modelServices: services.map((service) => ({ ...service })),
			agentModelId,
			agentModelEntryId,
			headers: serviceHeadersRecord(),
			webSearch: { ...config.webSearch }
		};
	}

	async function save(): Promise<void> {
		saving = true;
		try {
			// 先捕获输入值：await 期间 $effect 会用旧 profile 覆盖本地字段，避免保存空值。
			// 提示词已经移到「提示词」标签页：这里只更新角色名，保留其余提示词字段。
			const name = profileName.trim() || DEFAULT_PROFILE.name;
			const dev = devMode;
			const sync = {
				enabled: syncEnabled,
				serverUrl: syncServerUrl.trim(),
				serverKey: syncServerKey.trim()
			};
			await onSaveConfig(buildConfig());
			await onSaveProfile({ ...profile, name });
			await onSaveDeveloperMode(dev);
			await onSaveSync(sync);
		} finally {
			saving = false;
		}
	}

	/** 连接测试：用当前草稿配置验证服务器可用。 */
	async function testSync(): Promise<void> {
		if (syncServerUrl.trim() === '') {
			syncStatus = '请先填写服务器地址';
			return;
		}
		syncBusy = true;
		try {
			const result = await onTestSync({
				enabled: syncEnabled,
				serverUrl: syncServerUrl.trim(),
				serverKey: syncServerKey.trim()
			});
			syncStatus = result.message;
		} finally {
			syncBusy = false;
		}
	}

	/** 手动立即同步。 */
	async function syncNow(): Promise<void> {
		syncBusy = true;
		try {
			const result = await onSyncNow();
			syncStatus = result.message;
		} finally {
			syncBusy = false;
		}
	}

	/** 用户明确选择冲突保留方。 */
	async function resolveSyncConflict(choice: SyncConflictChoice): Promise<void> {
		syncBusy = true;
		try {
			const result = await onResolveSyncConflict(choice);
			syncStatus = result.message;
		} finally {
			syncBusy = false;
		}
	}

	/** 「恢复默认角色名」只重置名字，不动提示词与 LLM 配置。 */
	async function resetProfileName(): Promise<void> {
		const next: AppProfile = { ...profile, name: DEFAULT_PROFILE.name };
		profileName = next.name;
		await onSaveProfile(next);
	}

	/** 拉取模型列表并填充 datalist；自动补全当前模型的上下文窗口。 */
	async function fetchModels(): Promise<void> {
		if (presetSelection === 'demo') {
			return;
		}
		fetchingModels = true;
		try {
			const models = await onFetchModels(buildServiceDraftConfig());
			availableModels = models.map((entry) => entry.id);
			const contexts: Record<string, number> = {};
			for (const entry of models) {
				if (entry.contextWindow !== undefined) {
					contexts[entry.id] = entry.contextWindow;
				}
			}
			modelContexts = contexts;
			const known = contexts[model.trim()];
			if (known !== undefined) {
				modelContextWindow = known;
			}
		} finally {
			fetchingModels = false;
		}
	}

	/** 连接测试：验证当前草稿的端点和 Key。 */
	async function test(): Promise<void> {
		if (presetSelection === 'demo') {
			return;
		}
		testingConnection = true;
		try {
			await onTestConnection(buildServiceDraftConfig());
		} finally {
			testingConnection = false;
		}
	}

	/** 把「服务编辑草稿」合成一份配置，供获取模型列表 / 连接测试使用。 */
	function buildServiceDraftConfig(): LlmConfig {
		return {
			...buildConfig(),
			provider: presetSelection === 'demo' ? 'demo' : 'openai-compatible',
			providerId: presetSelection === 'demo' ? CUSTOM_PROVIDER_ID : presetSelection,
			baseUrl: baseUrl.trim(),
			apiKey: apiKey.trim(),
			model: model.trim() || DEFAULT_LLM_CONFIG.model,
			modelContextWindow,
			maxTokens: effectiveModelMaxTokens(serviceMaxTokens ?? maxTokens)
		};
	}

	/** 打开新增表单，或回填某个服务进行编辑。 */
	function openServiceEditor(service: ModelService | null, presetId?: string): void {
		editingServiceId = service?.id ?? null;
		serviceLabel = service?.label ?? '';
		serviceNote = service?.notes ?? '';
		serviceProviderName = service?.providerName ?? '';
		serviceIcon = service?.icon ?? 'layers';
		serviceProtocol = service?.protocol ?? 'openai-chat';
		serviceHeaders = Object.entries(service?.headers ?? {}).map(([key, value]) => ({
			id: newId(),
			key,
			value
		}));
		modelDiscoveryMode = 'manual';
		customProviderId =
			service && service.provider !== 'demo' && !findProviderPreset(service.providerId)
				? service.providerId === CUSTOM_PROVIDER_ID
					? ''
					: service.providerId
				: '';
		editorModels = (service?.models ?? []).map((entry) => ({ ...entry }));
		selectedFetchedModels = [];
		if (service === null) {
			const requested = presetId ?? CUSTOM_PROVIDER_ID;
			const preset = findProviderPreset(requested);
			presetSelection =
				requested === 'demo' || preset !== undefined || requested === CUSTOM_PROVIDER_ID
					? requested
					: CUSTOM_PROVIDER_ID;
			baseUrl = preset?.baseUrl ?? '';
			serviceProtocol = preset?.protocol ?? 'openai-chat';
			apiKey = '';
			model = preset?.defaultModel ?? (requested === 'demo' ? 'demo' : '');
			modelContextWindow = DEFAULT_MODEL_CONTEXT_WINDOW;
			serviceMaxTokens = undefined;
			editorModels = model !== '' ? [{ model, contextWindow: DEFAULT_MODEL_CONTEXT_WINDOW }] : [];
			model = '';
		} else {
			presetSelection =
				service.provider === 'demo'
					? 'demo'
					: findProviderPreset(service.providerId)
						? service.providerId
						: CUSTOM_PROVIDER_ID;
			baseUrl = service.baseUrl;
			apiKey = service.apiKey;
			model = '';
			modelContextWindow = DEFAULT_MODEL_CONTEXT_WINDOW;
			serviceMaxTokens = undefined;
		}
		availableModels = [];
		modelContexts = {};
		selectedProviderKey =
			service === null
				? CUSTOM_PROVIDER_ID
				: service.provider === 'demo'
					? 'demo'
					: findProviderPreset(service.providerId)
						? service.providerId
						: `custom:${service.id}`;
		modelView = 'account';
	}

	/** 把「添加模型」草稿（model/窗口/Max）追加为一行。 */
	function addEditorModel(): void {
		const next = model.trim();
		if (next === '' || editorModels.some((entry) => entry.model === next)) {
			return;
		}
		editorModels = [
			...editorModels,
			{
				model: next,
				contextWindow: modelContextWindow ?? DEFAULT_MODEL_CONTEXT_WINDOW,
				...(serviceMaxTokens !== undefined ? { maxTokens: serviceMaxTokens } : {})
			}
		];
		model = '';
		modelContextWindow = DEFAULT_MODEL_CONTEXT_WINDOW;
		serviceMaxTokens = undefined;
	}

	/** 局部更新编辑器里的某行模型。 */
	function updateEditorModel(index: number, patch: Partial<ModelEntryDraft>): void {
		editorModels = editorModels.map((entry, i) => (i === index ? { ...entry, ...patch } : entry));
	}

	/** 删除编辑器里的一行模型。 */
	function removeEditorModel(index: number): void {
		editorModels = editorModels.filter((_, i) => i !== index);
	}

	/** 把「获取模型列表」勾选的模型批量加入编辑器。 */
	function addFetchedModels(): void {
		const existingModels = editorModels.map((entry) => entry.model);
		const fresh = selectedFetchedModels.filter((id) => !existingModels.includes(id));
		editorModels = [
			...editorModels,
			...fresh.map((id) => ({
				model: id,
				contextWindow: modelContexts[id] ?? DEFAULT_MODEL_CONTEXT_WINDOW
			}))
		];
		selectedFetchedModels = [];
		availableModels = [];
	}

	/** 保存（新增或更新）一个模型服务；首个服务自动绑定智能体。 */
	async function saveService(): Promise<void> {
		if (savingService || editorModels.length === 0) {
			return;
		}
		savingService = true;
		try {
			const existing =
				editingServiceId === null
					? undefined
					: services.find((item) => item.id === editingServiceId);
			const draft = {
				id: editingServiceId ?? undefined,
				label: serviceLabel,
				provider: (presetSelection === 'demo'
					? 'demo'
					: 'openai-compatible') as ModelService['provider'],
				providerId:
					presetSelection === CUSTOM_PROVIDER_ID
						? customProviderId.trim() || CUSTOM_PROVIDER_ID
						: presetSelection,
				baseUrl,
				apiKey,
				models: editorModels,
				notes: serviceNote,
				createdAt: existing?.createdAt,
				enabled: existing?.enabled !== false,
				headers: serviceHeadersRecord(),
				icon: serviceIcon,
				providerName: serviceProviderName,
				protocol: serviceProtocol
			};
			const normalized = normalizeModelService(draft);
			if (editingServiceId === null) {
				services = [...services, normalized];
				if (services.length === 1) {
					agentModelId = normalized.id;
					agentModelEntryId = normalized.models[0]?.id ?? '';
				}
			} else {
				services = services.map((service) => (service.id === normalized.id ? normalized : service));
				// 编辑已有服务：若智能体绑定的是该服务但条目已不存在，回退第一条。
				const firstEntryId = normalized.models[0]?.id ?? '';
				if (
					agentModelId === normalized.id &&
					!normalized.models.some((entry) => entry.id === agentModelEntryId)
				) {
					agentModelEntryId = firstEntryId;
				}
			}
			await persistModelConfig();
			editingServiceId = null;
			selectedProviderKey =
				normalized.provider === 'demo'
					? 'demo'
					: findProviderPreset(normalized.providerId)
						? normalized.providerId
						: `custom:${normalized.id}`;
			modelView = 'provider';
		} finally {
			savingService = false;
		}
	}

	/** 删除服务：先弹出应用内确认，再执行真实删除。 */
	async function deleteService(service: ModelService): Promise<void> {
		const confirmed = await requestConfirmation({
			title: '移除模型服务',
			message: `确定移除「${service.label}」？${service.apiKey ? 'API Key 将一并移除。' : ''}`,
			confirmLabel: '移除'
		});
		if (!confirmed) {
			return;
		}
		const remaining = services.filter((item) => item.id !== service.id);
		services = remaining;
		if (agentModelId === service.id) {
			agentModelId = remaining[0]?.id ?? '';
			agentModelEntryId = remaining[0]?.models[0]?.id ?? '';
		}
		if (editingServiceId === service.id) {
			editingServiceId = null;
			modelView = selectedProviderKey ? 'provider' : 'grid';
		}
		await persistModelConfig();
	}

	async function toggleServiceEnabled(service: ModelService): Promise<void> {
		const enabled = service.enabled === false;
		services = services.map((item) => (item.id === service.id ? { ...item, enabled } : item));
		if (!enabled && agentModelId === service.id) {
			const next = services.find(
				(item) => item.id !== service.id && item.enabled !== false && item.models.length > 0
			);
			agentModelId = next?.id ?? '';
			agentModelEntryId = next?.models[0]?.id ?? '';
		}
		await persistModelConfig();
	}

	async function toggleModelHidden(service: ModelService, entryId: string): Promise<void> {
		const target = service.models.find((entry) => entry.id === entryId);
		if (target === undefined) return;
		const hidden = target.hidden !== true;
		services = services.map((item) =>
			item.id === service.id
				? {
						...item,
						models: item.models.map((entry) =>
							entry.id === entryId ? { ...entry, hidden } : entry
						)
					}
				: item
		);
		if (hidden && agentModelId === service.id && agentModelEntryId === entryId) {
			const next = services
				.filter((item) => item.enabled !== false)
				.flatMap((item) =>
					item.models
						.filter((entry) => entry.hidden !== true)
						.map((entry) => ({ service: item, entry }))
				)
				.find((item) => !(item.service.id === service.id && item.entry.id === entryId));
			agentModelId = next?.service.id ?? '';
			agentModelEntryId = next?.entry.id ?? '';
		}
		await persistModelConfig();
	}

	/** 模型服务管理区改动即时落库（静默保存，失败由父级提示）。 */
	async function persistModelConfig(): Promise<void> {
		try {
			await onAutoSaveConfig(buildConfig());
		} catch (err) {
			// 父级已弹出错误提示，这里不再重复处理。
			void err;
		}
	}

	async function onImportFile(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (file === undefined) {
			return;
		}
		try {
			await onImportWorkspace(file);
		} finally {
			input.value = '';
		}
	}

	/** 输入/选中模型时，若已拉取到该模型的上下文窗口则自动填充。 */
	function onModelChange(next: string): void {
		model = next;
		const known = modelContexts[model.trim()];
		if (known !== undefined) {
			modelContextWindow = known;
		}
	}

	/** 把图片文件读为 data URL（背景图以 base64 随设置持久化）。 */
	function readFileAsDataUrl(file: File): Promise<string> {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
			reader.onerror = () => reject(new Error('读取图片失败'));
			reader.readAsDataURL(file);
		});
	}

	/** 取色器需要 #rrggbb：归一化 hex，非法值回退黑色。 */
	function toHex(value: string): string {
		const trimmed = value.trim();
		if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
			return trimmed.toLowerCase();
		}
		if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
			return `#${trimmed
				.slice(1)
				.split('')
				.map((char) => char + char)
				.join('')}`;
		}
		return '#000000';
	}

	/** 检查更新：桌面端自动更新，Android 下载安装包。 */
	async function checkUpdates(): Promise<void> {
		updateBusy = true;
		updateStatus = '';
		updateInfo = null;
		installProgress = '';
		try {
			const info = isAndroidTauri() ? await checkMobileUpdate() : await checkForUpdate();
			if (info === null) {
				updateStatus = '已是最新版本';
			} else {
				updateInfo = info;
				updateStatus = `发现新版本 v${info.version}`;
			}
		} catch (err) {
			updateStatus = `检查更新失败：${err instanceof Error ? err.message : '未知错误'}`;
		} finally {
			updateBusy = false;
		}
	}

	/** 桌面端下载并安装；Android 下载 APK 到系统下载目录。 */
	async function installUpdateNow(): Promise<void> {
		updateBusy = true;
		installProgress = isAndroidTauri() ? '正在下载更新包…' : '正在下载并安装…';
		updateStatus = '';
		const updateProgress = (progress: { downloaded: number; total: number | null }): void => {
			if (progress.total !== null && progress.total > 0) {
				const percent = Math.min(100, Math.round((progress.downloaded / progress.total) * 100));
				installProgress = `${isAndroidTauri() ? '正在下载更新包' : '正在下载并安装'}… ${percent}%`;
			} else {
				installProgress = isAndroidTauri() ? '正在下载更新包…' : '正在下载并安装…';
			}
		};
		try {
			if (isAndroidTauri()) {
				const result = await downloadMobileUpdate(updateProgress);
				installProgress = '';
				updateStatus =
					result.status === 'permission_required'
						? '请允许安装未知应用后再次点击更新'
						: '已打开安装程序';
			} else {
				await downloadAndInstall(updateProgress);
				// 正常流程会在安装完成后自动重启，这里到不了。
			}
		} catch (err) {
			installProgress = '';
			updateStatus = `更新失败：${err instanceof Error ? err.message : '未知错误'}`;
		} finally {
			updateBusy = false;
		}
	}
</script>

<div class="panel">
	<h2 class="panel-title">设置</h2>

	{#if show('model')}
		{#if modelView === 'connect'}
			<div class="model-providers-view" data-settings-item="model.services">
				<button type="button" class="provider-back-btn" onclick={() => (modelView = 'grid')}
					>‹ 提供商</button
				>
				<div class="connect-provider-head">
					<h2>连接提供商</h2>
				</div>
				<div class="search-box model-provider-search connect-search">
					<Icon name="search" size={14} />
					<input bind:value={connectQuery} placeholder="搜索提供商" aria-label="搜索提供商" />
				</div>
				<div class="model-provider-grid">
					{#each connectableProviders as provider (provider.id)}
						<button
							type="button"
							class="model-provider-card"
							onclick={() => openServiceEditor(null, provider.id)}
						>
							<span class="provider-card-top"
								><span class="provider-card-icon"><Icon name="layers" size={20} /></span></span
							>
							<strong class="provider-card-title">{provider.label}</strong>
							<span class="provider-card-desc">{provider.description}</span>
							<span class="provider-card-foot"
								><span
									>{provider.models > 0 ? `${provider.models} 个建议模型` : '手动配置模型'}</span
								><span>连接</span></span
							>
						</button>
					{/each}
				</div>
			</div>
		{:else if modelView === 'grid'}
			<div class="model-providers-view" data-settings-item="model.services">
				<div class="model-providers-toolbar">
					<div class="search-box model-provider-search">
						<Icon name="search" size={14} />
						<input
							bind:value={modelProviderQuery}
							placeholder="搜索提供商"
							aria-label="搜索提供商"
						/>
					</div>
				</div>
				<div class="model-provider-grid">
					<button
						type="button"
						class="model-provider-card add-provider-card"
						onclick={() => (modelView = 'connect')}
					>
						<span class="provider-add-icon">＋</span>
						<strong>连接提供商</strong>
						<small>API 密钥或自定义端点</small>
					</button>
					{#each filteredModelProviderGroups as group (group.key)}
						{@const preset =
							group.key === 'demo' || group.key === CUSTOM_PROVIDER_ID
								? null
								: findProviderPreset(group.key)}
						<button
							type="button"
							class="model-provider-card"
							onclick={() => {
								selectedProviderKey = group.key;
								modelDetailQuery = '';
								modelView = 'provider';
							}}
						>
							<span class="provider-card-top">
								<span class="provider-card-icon"><Icon name="layers" size={20} /></span>
								<span class="badge-pill">已连接</span>
							</span>
							<strong class="provider-card-title">{group.providerLabel}</strong>
							<span class="provider-card-desc"
								>{preset?.description ?? preset?.notes ?? '模型服务'}</span
							>
							<span class="provider-card-foot">
								<span>{group.services.length} 个账号</span>
								<span>{group.modelCount} 个模型</span>
							</span>
						</button>
					{/each}
				</div>
				{#if filteredModelProviderGroups.length === 0}
					<p class="empty-hint">没有匹配的提供商</p>
				{/if}
			</div>
		{:else if modelView === 'provider' && selectedModelProvider !== null}
			{@const group = selectedModelProvider}
			{@const preset =
				group.key === 'demo' || group.key === CUSTOM_PROVIDER_ID
					? null
					: findProviderPreset(group.key)}
			<div class="model-provider-detail" data-settings-item="model.services">
				<button type="button" class="provider-back-btn" onclick={() => (modelView = 'grid')}
					>‹ 提供商</button
				>
				<div class="provider-detail-head">
					<div class="provider-detail-title">
						<span class="provider-card-icon"><Icon name="layers" size={22} /></span>
						<div>
							<h2>{group.providerLabel}</h2>
							<p>{preset?.description ?? preset?.notes ?? '模型服务'}</p>
						</div>
					</div>
					<button
						type="button"
						class="btn"
						onclick={() =>
							openServiceEditor(
								null,
								group.key === 'demo' ? 'demo' : (preset?.id ?? CUSTOM_PROVIDER_ID)
							)}>＋ 添加账号</button
					>
				</div>

				<section class="provider-detail-section">
					<div class="provider-section-head">
						<h3>账号</h3>
						<span>{group.services.length}</span>
					</div>
					<div class="provider-account-list">
						{#each group.services as service (service.id)}
							<div class="provider-account-row">
								<span class="provider-account-mark"><Icon name="user" size={16} /></span>
								<span class="provider-account-copy">
									<strong>{service.label}</strong>
									<small
										>{service.apiKey
											? 'API 密钥已保存'
											: service.provider === 'demo'
												? '内置离线演示'
												: '未填写 API 密钥'}</small
									>
								</span>
								{#if service.enabled === false}<span class="badge-pill">已停用</span>{/if}
								<button
									type="button"
									class="btn btn-small"
									onclick={() => openServiceEditor(service)}>编辑</button
								>
								<button
									type="button"
									class="btn btn-small"
									onclick={() => void toggleServiceEnabled(service)}
									>{service.enabled === false ? '启用' : '停用'}</button
								>
								<button
									type="button"
									class="btn btn-small btn-danger"
									onclick={() => void deleteService(service)}>移除</button
								>
							</div>
						{/each}
					</div>
				</section>

				<section class="provider-detail-section">
					<div class="provider-section-head">
						<h3>可用模型</h3>
						<div class="provider-model-tools">
							<div class="search-box model-search">
								<Icon name="search" size={13} />
								<input
									bind:value={modelDetailQuery}
									placeholder="筛选模型…"
									aria-label="筛选模型"
								/>
							</div>
						</div>
					</div>
					<div class="provider-model-list">
						{#each selectedProviderModels as { service, entry } (service.id + '::' + entry.id)}
							<div class="provider-model-row" class:hidden={entry.hidden === true}>
								<span class="provider-model-copy">
									<strong>{entry.model}</strong>
									<small
										>{service.label}{entry.contextWindow !== undefined
											? ` · ${contextLabel(entry.contextWindow)} 上下文`
											: ''}{entry.maxTokens !== undefined
											? ` · 输出 ${entry.maxTokens}`
											: ''}</small
									>
								</span>
								<button
									type="button"
									class="provider-model-visibility"
									aria-label={entry.hidden ? '显示模型' : '隐藏模型'}
									title={entry.hidden ? '显示模型' : '隐藏模型'}
									onclick={() => void toggleModelHidden(service, entry.id)}
								>
									{#if entry.hidden}<EyeOff size={16} />{:else}<Eye size={16} />{/if}
								</button>
							</div>
						{/each}
					</div>
				</section>
			</div>
		{:else}
			<div class="card provider-editor-card" data-settings-item="model.services">
				<button
					type="button"
					class="provider-back-btn"
					onclick={() =>
						(modelView = modelProviderGroups.some((group) => group.key === selectedProviderKey)
							? 'provider'
							: 'grid')}>‹ 返回</button
				>
				<div class="provider-editor-head">
					<div>
						<h2>{editingServiceId === null ? '连接提供商' : '编辑提供商'}</h2>
						<p>
							{presetSelection === CUSTOM_PROVIDER_ID
								? '自定义 API 端点与协议'
								: (findProviderPreset(presetSelection)?.label ?? '演示模式')} · 用户配置
						</p>
					</div>
					<div class="provider-editor-actions">
						{#if presetSelection !== 'demo'}
							<button
								type="button"
								class="btn"
								onclick={test}
								disabled={fetchingModels || testingConnection}
								>{testingConnection ? '测试中…' : '连接测试'}</button
							>
						{/if}
						<button
							type="button"
							class="btn btn-primary"
							onclick={saveService}
							disabled={savingService || editorModels.length === 0}
							>{savingService ? '保存中…' : '保存'}</button
						>
					</div>
				</div>

				<section class="provider-editor-section">
					<div class="provider-section-head"><h3>基本信息</h3></div>
					<div class="provider-editor-grid">
						<label class="editor-field">
							<span>提供商 ID</span>
							<input
								id="svc-provider-id"
								class="input"
								value={customProviderId}
								disabled={presetSelection !== CUSTOM_PROVIDER_ID || editingServiceId !== null}
								placeholder="my-provider"
								oninput={(event) => (customProviderId = event.currentTarget.value)}
							/>
						</label>
						<label class="editor-field">
							<span>API 协议</span>
							<Select
								id="svc-protocol"
								value={serviceProtocol}
								options={[
									{ value: 'openai-chat', label: 'OpenAI Chat Completions' },
									{ value: 'openai-responses', label: 'OpenAI Responses' },
									{ value: 'anthropic-messages', label: 'Anthropic Messages' },
									{ value: 'gemini-native', label: 'Gemini Native' }
								]}
								disabled={editingServiceId !== null}
								onChange={(value) => (serviceProtocol = value as LlmProtocol)}
							/>
						</label>
						<label class="editor-field">
							<span>显示名称</span>
							<input
								id="svc-provider-name"
								class="input"
								bind:value={serviceProviderName}
								placeholder="提供商显示名"
							/>
						</label>
						<label class="editor-field">
							<span>账号名称</span>
							<input
								id="svc-label"
								class="input"
								bind:value={serviceLabel}
								placeholder="例如：DeepSeek 主账号"
							/>
						</label>
						<label class="editor-field">
							<span>图标</span>
							<Select
								id="svc-icon"
								value={serviceIcon}
								options={[
									{ value: 'layers', label: '图层' },
									{ value: 'globe', label: '地球' },
									{ value: 'brain', label: '智能' },
									{ value: 'user', label: '用户' },
									{ value: 'package', label: '服务' }
								]}
								onChange={(value) => (serviceIcon = value)}
							/>
						</label>
						<label class="editor-field">
							<span>Base URL</span>
							<input
								id="svc-base-url"
								class="input"
								bind:value={baseUrl}
								placeholder="https://api.example.com/v1"
							/>
						</label>
						<label class="editor-field editor-field-wide">
							<span>API Key</span>
							<input
								id="svc-api-key"
								class="input"
								type="password"
								bind:value={apiKey}
								placeholder={currentPreset?.requiresApiKey === false
									? '本地服务通常无需 Key'
									: 'your-api-key'}
							/>
						</label>
					</div>
				</section>

				<section class="provider-editor-section">
					<div class="provider-section-head">
						<h3>模型</h3>
						<SegmentedControl
							class="provider-model-mode"
							value={modelDiscoveryMode}
							label="模型列表模式"
							options={[
								{
									value: 'auto',
									label: '自动',
									buttonClass: 'btn btn-small',
									activeClass: 'btn-primary'
								},
								{
									value: 'manual',
									label: '手动',
									buttonClass: 'btn btn-small',
									activeClass: 'btn-primary'
								}
							]}
							onChange={(next) => (modelDiscoveryMode = next as 'auto' | 'manual')}
						/>
					</div>
					{#if modelDiscoveryMode === 'auto' && presetSelection !== 'demo'}
						<div class="model-discovery-box">
							<button
								type="button"
								class="btn"
								onclick={fetchModels}
								disabled={fetchingModels || testingConnection}
								>{fetchingModels ? '获取中…' : '获取模型列表'}</button
							>
							{#if availableModels.length > 0}
								<div class="fetched-models">
									<p class="muted">已获取 {availableModels.length} 个模型，勾选后导入。</p>
									<div class="fetched-model-grid">
										{#each availableModels as fetched (fetched)}
											<div class="fetched-model-item">
												<Checkbox
													checked={selectedFetchedModels.includes(fetched)}
													ariaLabel={`选择模型 ${fetched}`}
													onChange={(checked) => {
														selectedFetchedModels = checked
															? [...selectedFetchedModels, fetched]
															: selectedFetchedModels.filter((id) => id !== fetched);
													}}
												/>
												<span>{fetched}</span>
											</div>
										{/each}
									</div>
									<button
										type="button"
										class="btn btn-small"
										onclick={addFetchedModels}
										disabled={selectedFetchedModels.length === 0}
										>导入所选（{selectedFetchedModels.length}）</button
									>
								</div>
							{/if}
						</div>
					{/if}
					<div class="editor-model-list">
						{#each editorModels as entry, index (index)}
							<div class="editor-model-row">
								<label class="editor-model-field editor-model-name">
									<span>模型 ID</span>
									<input
										class="input"
										value={entry.model}
										placeholder="模型 ID"
										aria-label="模型 ID"
										onchange={(event) =>
											updateEditorModel(index, { model: event.currentTarget.value })}
									/>
								</label>
								<label class="editor-model-field">
									<span>上下文</span>
									<Select
										value={contextValue(entry.contextWindow)}
										options={contextOptions(entry.contextWindow)}
										ariaLabel="上下文"
										onChange={(value) =>
											selectContext(value, (contextWindow) =>
												updateEditorModel(index, { contextWindow })
											)}
									/>
								</label>
								<label class="editor-model-field">
									<span>输出</span>
									<input
										class="input"
										type="number"
										min="1"
										value={entry.maxTokens ?? ''}
										aria-label="输出"
										onchange={(event) =>
											updateEditorModel(index, {
												maxTokens: outputInput(event.currentTarget.value)
											})}
									/>
								</label>
								<button
									type="button"
									class="btn btn-danger btn-small"
									onclick={() => removeEditorModel(index)}
									aria-label="移除模型"><X size={13} /></button
								>
							</div>
						{/each}
					</div>
					<div class="editor-model-add">
						<label class="editor-model-field editor-model-name">
							<span>模型 ID</span>
							<ModelCombobox
								value={model}
								candidates={modelCandidates}
								inputId="svc-model"
								placeholder="输入或选择模型"
								onChange={onModelChange}
							/>
						</label>
						<label class="editor-model-field">
							<span>上下文</span>
							<Select
								value={contextValue(modelContextWindow)}
								options={contextOptions(modelContextWindow)}
								ariaLabel="上下文"
								onChange={(value) =>
									selectContext(value, (contextWindow) => (modelContextWindow = contextWindow))}
							/>
						</label>
						<label class="editor-model-field">
							<span>输出</span>
							<input
								class="input"
								type="number"
								min="1"
								value={serviceMaxTokens ?? ''}
								aria-label="输出"
								onchange={(event) => (serviceMaxTokens = outputInput(event.currentTarget.value))}
							/>
						</label>
						<button
							type="button"
							class="btn"
							onclick={addEditorModel}
							disabled={model.trim() === ''}>添加模型</button
						>
					</div>
				</section>

				<section class="provider-editor-section">
					<div class="provider-section-head">
						<h3>请求头</h3>
						<button
							type="button"
							class="btn btn-small"
							onclick={() =>
								(serviceHeaders = [...serviceHeaders, { id: newId(), key: '', value: '' }])}
							>＋ 添加请求头</button
						>
					</div>
					<div class="editor-header-list">
						{#each serviceHeaders as row (row.id)}
							<div class="editor-header-row">
								<input
									class="input"
									value={row.key}
									placeholder="请求头名称"
									aria-label="请求头名称"
									oninput={(event) =>
										(serviceHeaders = serviceHeaders.map((item) =>
											item.id === row.id ? { ...item, key: event.currentTarget.value } : item
										))}
								/>
								<input
									class="input"
									value={row.value}
									placeholder="请求头值"
									aria-label="请求头值"
									oninput={(event) =>
										(serviceHeaders = serviceHeaders.map((item) =>
											item.id === row.id ? { ...item, value: event.currentTarget.value } : item
										))}
								/>
								<button
									type="button"
									class="btn btn-danger btn-small"
									onclick={() =>
										(serviceHeaders = serviceHeaders.filter((item) => item.id !== row.id))}
									aria-label="移除请求头"><X size={13} /></button
								>
							</div>
						{/each}
					</div>
				</section>

				<section class="provider-editor-section">
					<label class="editor-field editor-field-wide">
						<span>备注</span>
						<input id="svc-note" class="input" bind:value={serviceNote} placeholder="用途说明" />
					</label>
				</section>

				<div class="provider-editor-footer">
					<button
						type="button"
						class="btn"
						onclick={() => {
							editingServiceId = null;
							modelView = modelProviderGroups.some((group) => group.key === selectedProviderKey)
								? 'provider'
								: 'grid';
						}}>取消</button
					>
					<button
						type="button"
						class="btn btn-primary"
						onclick={saveService}
						disabled={savingService || editorModels.length === 0}
						>{savingService ? '保存中…' : editingServiceId === null ? '连接提供商' : '更新'}</button
					>
				</div>
			</div>
		{/if}

		{#if modelView === 'grid'}
			<div class="card" data-settings-item="model.decision">
				<h3 class="card-title">决策模型</h3>
				<div class="field">
					<label for="decision-base-url">System One 端点</label>
					<input
						id="decision-base-url"
						class="input"
						bind:value={decisionBaseUrl}
						placeholder={DEFAULT_DECISION_MODEL_CONFIG.baseUrl}
						onchange={() => void persistModelConfig()}
					/>
				</div>
				<div class="grid-2">
					<div class="field">
						<label for="decision-api-key">API Key</label>
						<input
							id="decision-api-key"
							class="input"
							type="password"
							bind:value={decisionApiKey}
							placeholder="ts_..."
							onchange={() => void persistModelConfig()}
						/>
					</div>
					<div class="field">
						<label for="decision-model">模型</label>
						<input
							id="decision-model"
							class="input"
							bind:value={decisionModel}
							placeholder={DEFAULT_DECISION_MODEL_CONFIG.model}
							onchange={() => void persistModelConfig()}
						/>
					</div>
				</div>
				<div class="field">
					<label for="decision-threshold">补执行阈值：{Math.round(decisionThreshold * 100)}%</label>
					<input
						id="decision-threshold"
						type="range"
						min="0.1"
						max="0.9"
						step="0.05"
						bind:value={decisionThreshold}
						style="width: 100%;"
						onchange={() => void persistModelConfig()}
					/>
				</div>
				<p class="muted" style="margin: 0;">未配置 Key 或请求失败时仍会补执行状态。</p>
			</div>
		{/if}
	{/if}

	{#if show('behavior')}
		<div class="card">
			<h3 class="card-title">AI 行为</h3>
			<div class="row-actions" style="margin-bottom: 10px;" data-settings-item="behavior.stream">
				<Checkbox
					id="stream-enabled"
					checked={stream}
					label="流式输出"
					onChange={(checked) => (stream = checked)}
				/>
			</div>
			<div
				class="row-actions"
				style="margin-bottom: 10px;"
				data-settings-item="behavior.state-tools"
			>
				<Checkbox
					id="ai-tools-enabled"
					checked={allowAiStateTools}
					label="允许 AI 修改状态"
					onChange={(checked) => (allowAiStateTools = checked)}
				/>
			</div>
			<div class="row-actions" style="margin-bottom: 10px;">
				<Checkbox
					id="decision-confirm"
					checked={decisionConfirm}
					disabled={!allowAiStateTools}
					label="决策模型补执行"
					onChange={(checked) => (decisionConfirm = checked)}
				/>
			</div>
			<div class="row-actions" style="margin-bottom: 10px;">
				<Checkbox
					id="text-tool-fallback"
					checked={textToolFallback}
					disabled={!allowAiStateTools}
					label="解析文本形式工具调用"
					onChange={(checked) => (textToolFallback = checked)}
				/>
			</div>
		</div>
	{/if}

	{#if show('memory')}
		<div class="card">
			<h3 class="card-title">长期记忆</h3>
			<div class="row-actions" style="margin-bottom: 10px;">
				<Checkbox
					id="memory-enabled"
					checked={memoryEnabled}
					label="启用记忆召回"
					onChange={(checked) => (memoryEnabled = checked)}
				/>
			</div>
			<div
				class="row-actions"
				style="margin-bottom: 10px;"
				data-settings-item="memory.auto-extract"
			>
				<Checkbox
					id="memory-auto-extract"
					checked={memoryAutoExtract}
					disabled={!memoryEnabled}
					label="每次回复后提取新记忆（消耗 token）"
					onChange={(checked) => (memoryAutoExtract = checked)}
				/>
			</div>
			<div class="field">
				<label for="memory-inject-limit">单次请求最多注入 {memoryInjectLimit} 条记忆</label>
				<input
					id="memory-inject-limit"
					type="range"
					min="1"
					max="12"
					step="1"
					bind:value={memoryInjectLimit}
					disabled={!memoryEnabled}
					style="width: 100%;"
				/>
			</div>
		</div>

		<div class="card" data-settings-item="memory.compact">
			<h3 class="card-title">上下文压缩</h3>
			<div class="row-actions" style="margin-bottom: 10px;">
				<Checkbox
					id="auto-compact-enabled"
					checked={autoCompact}
					label="自动压缩"
					onChange={(checked) => (autoCompact = checked)}
				/>
			</div>
			<div class="field">
				<label for="compact-threshold">触发阈值：{Math.round(compactThreshold * 100)}%</label>
				<input
					id="compact-threshold"
					type="range"
					min="0.5"
					max="0.95"
					step="0.05"
					bind:value={compactThreshold}
					disabled={!autoCompact}
					style="width: 100%;"
				/>
			</div>
		</div>
	{/if}

	{#if show('theme')}
		<div class="card" data-settings-item="theme.preset">
			<h3 class="card-title">主题</h3>
			<div class="field">
				<label for="theme-preset">预设</label>
				<Select
					id="theme-preset"
					value={themePresetId}
					options={[
						...THEME_PRESETS.map((preset) => ({ value: preset.id, label: preset.label })),
						{ value: 'custom', label: '自定义…' }
					]}
					onChange={selectThemePreset}
				/>
			</div>

			<fieldset class="field official-bg-fieldset">
				<legend>官方背景</legend>
				<div class="official-bg-grid">
					{#each OFFICIAL_BACKGROUNDS as bg (bg.id)}
						<button
							type="button"
							class="official-bg-card"
							class:selected={officialBackgroundId === bg.id}
							onclick={() => selectOfficialBackground(bg.id)}
							title={bg.description}
						>
							<img class="official-bg-thumb" src={bg.thumbnailPath} alt={bg.label} loading="lazy" />
							<span class="official-bg-label">{bg.label}</span>
						</button>
					{/each}
				</div>
			</fieldset>

			<div class="field">
				<label for="theme-bg-file">自定义背景图</label>
				<div class="row-actions">
					<button class="btn btn-small" onclick={() => themeInput?.click()}>
						{officialBackgroundId !== ''
							? '上传自定义图片'
							: themeBackground === ''
								? '选择背景图'
								: '更换背景图'}
					</button>
					{#if themeBackground !== '' || officialBackgroundId !== ''}
						<button class="btn btn-small btn-danger" onclick={removeThemeBackground}>
							移除背景图
						</button>
					{/if}
					<input
						id="theme-bg-file"
						bind:this={themeInput}
						type="file"
						accept="image/*"
						style="display: none;"
						onchange={pickThemeBackground}
					/>
				</div>
				{#if themeBackground !== '' || officialBackgroundId !== ''}
					<div class="field">
						<label for="theme-bg-opacity">背景图透明度：{Math.round(themeOpacity * 100)}%</label>
						<input
							id="theme-bg-opacity"
							type="range"
							min="0"
							max="100"
							value={Math.round(themeOpacity * 100)}
							oninput={(event) => {
								themeOpacity = Number((event.currentTarget as HTMLInputElement).value) / 100;
								void persistTheme();
							}}
						/>
					</div>
					<div class="field">
						<label for="theme-bg-blur">磨砂程度：{themeBlur}px</label>
						<input
							id="theme-bg-blur"
							type="range"
							min="0"
							max="50"
							value={themeBlur}
							oninput={(event) => {
								themeBlur = Number((event.currentTarget as HTMLInputElement).value);
								void persistTheme();
							}}
						/>
					</div>
				{/if}
			</div>

			<div class="theme-grid">
				{#each themeColorKeys as item (item.key)}
					<div class="field theme-color-field">
						<label for={`theme-color-${item.key}`}>{item.label}</label>
						<div style="display: flex; gap: 6px; align-items: center;">
							{#if !item.rgba}
								<input
									id={`theme-color-${item.key}`}
									class="color-input"
									type="color"
									value={toHex(themeColors[item.key] ?? '')}
									oninput={(event) =>
										setThemeColor(item.key, (event.currentTarget as HTMLInputElement).value)}
								/>
							{/if}
							<input
								class="input"
								value={themeColors[item.key] ?? ''}
								placeholder={item.rgba ? 'rgba(…)' : '#rrggbb'}
								onchange={(event) =>
									setThemeColor(item.key, (event.currentTarget as HTMLInputElement).value)}
							/>
						</div>
					</div>
				{/each}
			</div>
			<div class="row-actions" style="margin-top: 10px;">
				<button class="btn btn-small" onclick={resetTheme} disabled={themeBusy}>恢复默认主题</button
				>
				{#if themeBusy}<span class="muted">保存中…</span>{/if}
			</div>
		</div>
	{/if}

	{#if show('profile')}
		<div class="card">
			<h3 class="card-title">角色档案</h3>
			<div class="field">
				<label for="profile-name">角色名</label>
				<input id="profile-name" class="input" bind:value={profileName} />
			</div>
			<button class="btn" onclick={resetProfileName}>恢复默认角色名</button>
		</div>

		<div class="card">
			<h3 class="card-title">开发者功能</h3>
			<div class="row-actions" style="margin-bottom: 10px;">
				<Checkbox
					id="dev-mode-enabled"
					checked={devMode}
					label="开发者模式"
					onChange={(checked) => (devMode = checked)}
				/>
			</div>
		</div>
	{/if}

	{#if show('data')}
		<div class="card" data-settings-item="data.import">
			<h3 class="card-title">工作区</h3>
			<p class="muted" style="margin: 0 0 10px;">
				导入会覆盖当前工作区，无法撤销。不含模型配置与 API Key。
			</p>
			<div class="row-actions">
				<button class="btn" onclick={onExportWorkspace}>导出工作区</button>
				<button class="btn" onclick={() => workspaceInput?.click()}>导入工作区</button>
				<input
					bind:this={workspaceInput}
					type="file"
					accept=".cbox"
					style="display: none;"
					onchange={onImportFile}
				/>
			</div>
		</div>

		<div class="card" data-settings-item="data.sync">
			<h3 class="card-title">数据同步</h3>
			<p class="muted" style="margin: 0 0 10px;">不同步模型配置与 API Key。</p>
			{#if syncConflict && syncEnabled}
				<div class="sync-conflict" role="alert">
					<strong>本地与远端都有更新</strong>
					<span>自动同步已暂停。选择保留一端后才会继续，未选择前不会覆盖任何数据。</span>
					<div class="row-actions">
						<button
							class="btn"
							onclick={() => void resolveSyncConflict('local')}
							disabled={syncBusy}
						>
							用本地覆盖远端
						</button>
						<button
							class="btn"
							onclick={() => void resolveSyncConflict('remote')}
							disabled={syncBusy}
						>
							用远端覆盖本地
						</button>
					</div>
				</div>
			{/if}
			<div class="row-actions" style="margin-bottom: 10px;">
				<Checkbox
					id="sync-enabled"
					checked={syncEnabled}
					label="启用远程同步"
					onChange={(checked) => (syncEnabled = checked)}
				/>
			</div>
			<div class="field">
				<label for="sync-server-url">服务器地址</label>
				<input
					id="sync-server-url"
					class="input"
					bind:value={syncServerUrl}
					placeholder="https://sync.example.com 或 http://1.2.3.4:8787"
				/>
			</div>
			<div class="field">
				<label for="sync-server-key">服务器密钥</label>
				<input
					id="sync-server-key"
					class="input"
					bind:value={syncServerKey}
					placeholder="服务器生成的同步密钥"
				/>
			</div>
			<div class="row-actions">
				<button class="btn" onclick={testSync} disabled={syncBusy}>连接测试</button>
				<button class="btn" onclick={syncNow} disabled={syncBusy || !syncEnabled}>立即同步</button>
				{#if syncStatus}
					<span class="muted">{syncStatus}</span>
				{/if}
			</div>
		</div>
	{/if}

	{#if show('about')}
		<div class="card">
			<h3 class="card-title">开源协议声明</h3>
			<button class="btn" onclick={() => (showCredits = true)}>查看开源协议声明</button>
		</div>

		<div class="card">
			<h3 class="card-title">关于</h3>
			<p class="muted" style="margin: 0 0 10px;">
				CosBox v{APP_VERSION}（测试版）。{isDesktopTauri() || isAndroidTauri()
					? ''
					: 'Web 版不支持自动更新，请使用桌面版或 Android 端。'}
			</p>
			{#if isDesktopTauri() || isAndroidTauri()}
				<div class="row-actions">
					<button class="btn" onclick={checkUpdates} disabled={updateBusy}>
						{updateBusy && updateInfo === null ? '检查中…' : '检查更新'}
					</button>
					{#if updateInfo !== null}
						<button class="btn btn-primary" onclick={installUpdateNow} disabled={updateBusy}>
							{installProgress !== ''
								? installProgress
								: isAndroidTauri()
									? '更新'
									: `立即更新到 v${updateInfo.version}`}
						</button>
					{/if}
					{#if updateStatus}
						<span class="muted">{updateStatus}</span>
					{/if}
				</div>
				{#if updateInfo !== null && updateInfo.notes !== ''}
					<p class="muted" style="margin: 8px 0 0;">更新说明：{updateInfo.notes}</p>
				{/if}
			{/if}
		</div>
	{/if}

	{#if showCredits}
		<div
			class="prompt-backdrop"
			role="presentation"
			onclick={(event) => {
				if (event.target === event.currentTarget) {
					showCredits = false;
				}
			}}
		>
			<div class="prompt-modal credits-modal" role="dialog" aria-label="开源协议声明">
				<div class="prompt-modal-head">
					<span class="prompt-modal-title credits-title">开源协议声明</span>
					<button class="btn btn-small" onclick={() => (showCredits = false)}>关闭</button>
				</div>
				<div class="prompt-modal-body">
					{#each getCreditGroups() as group (group.label)}
						{#if group.items.length > 0}
							<h4 class="credit-group-title">{group.label}</h4>
							<div class="credit-list">
								{#each group.items as item (item.name)}
									<div class="credit-row">
										<a
											class="credit-name"
											href={item.url}
											target="_blank"
											rel="external noreferrer"
										>
											{item.name}
										</a>
										<span class="license-badge">{item.license}</span>
										<span class="muted credit-usage">{item.usage}</span>
									</div>
								{/each}
							</div>
						{/if}
					{/each}
				</div>
			</div>
		</div>
	{/if}

	{#if show('behavior') || show('memory') || show('profile')}
		<button class="btn btn-primary" onclick={save} disabled={saving}>保存设置</button>
	{/if}
</div>

<style>
	.sync-conflict {
		display: grid;
		gap: 6px;
		margin: 0 0 12px;
		padding: 12px;
		border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--border));
		border-radius: 10px;
		background: color-mix(in srgb, var(--accent) 8%, var(--panel));
	}
	.sync-conflict strong {
		font-size: 13px;
	}
	.sync-conflict span {
		color: var(--text-dim);
		font-size: 12px;
		line-height: 1.5;
	}
	.fetched-models {
		border: 1px solid var(--border);
		border-radius: 8px;
		padding: 8px;
		margin-bottom: 10px;
		background: var(--panel);
	}
	.credit-group-title {
		margin: 14px 0 6px;
		font-size: 13px;
		font-weight: 600;
		color: var(--text-dim);
	}
	.credit-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.credit-row {
		display: flex;
		align-items: baseline;
		gap: 8px;
		flex-wrap: wrap;
		padding: 4px 0;
		border-bottom: 1px solid var(--border);
	}
	.credit-row:last-child {
		border-bottom: none;
	}
	.credit-name {
		font-weight: 600;
		color: var(--accent);
		text-decoration: none;
	}
	.credit-name:hover {
		text-decoration: underline;
	}
	.license-badge {
		font-size: 11px;
		padding: 1px 8px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--accent) 15%, transparent);
		color: var(--accent);
		border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent);
		white-space: nowrap;
	}
	.credit-usage {
		font-size: 12px;
		flex: 1;
		min-width: 180px;
	}
	.credits-modal {
		width: min(720px, 94vw);
		border-color: var(--border-2);
		background: var(--surface-popover);
		color: var(--text-1);
	}

	.credits-title {
		color: var(--text-1);
		font-size: 14px;
		font-weight: 650;
	}

	.model-providers-view {
		padding: 2px 0 12px;
	}

	.model-providers-toolbar {
		display: flex;
		justify-content: flex-end;
		margin-bottom: 14px;
	}

	.model-provider-search {
		width: min(280px, 100%);
	}

	.model-provider-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
	}

	.model-provider-card {
		min-height: 156px;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 8px;
		padding: 16px;
		border: none;
		border-radius: 16px;
		background: var(--surface-card);
		box-shadow: inset 0 0 0 0.5px var(--ring-light);
		color: var(--text-1);
		text-align: left;
		cursor: pointer;
		transition:
			background 0.14s,
			transform 0.14s,
			box-shadow 0.14s;
	}

	.model-provider-card:hover {
		background: color-mix(in srgb, var(--text-1) 7%, var(--bg-1));
		transform: translateY(-1px);
	}

	.add-provider-card {
		align-items: center;
		justify-content: center;
		border: 1px dashed var(--border-2);
		background: transparent;
		box-shadow: none;
		text-align: center;
	}

	.provider-add-icon {
		width: 42px;
		height: 42px;
		display: grid;
		place-items: center;
		border-radius: 12px;
		background: var(--surface-popover);
		color: var(--accent);
		font-size: 22px;
	}

	.model-provider-card strong {
		font-size: 13.5px;
		font-weight: 600;
	}

	.model-provider-card small {
		color: var(--text-3);
		font-size: 11.5px;
	}

	.provider-card-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.provider-card-icon {
		width: 38px;
		height: 38px;
		display: grid;
		place-items: center;
		border-radius: 11px;
		background: var(--surface-popover);
		color: var(--accent);
		box-shadow: inset 0 0 0 0.5px var(--ring-light);
	}

	.provider-card-title {
		margin-top: 2px;
	}

	.provider-card-desc {
		min-height: 32px;
		color: var(--text-3);
		font-size: 11.5px;
		line-height: 1.45;
	}

	.provider-card-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-top: auto;
		padding-top: 8px;
		border-top: 1px solid var(--border-1);
		color: var(--text-3);
		font-size: 10.5px;
	}

	.model-provider-detail {
		padding: 2px 0 12px;
	}

	.provider-back-btn {
		margin-bottom: 14px;
		padding: 4px 0;
		border: none;
		background: transparent;
		color: var(--accent);
		font-size: 12.5px;
		cursor: pointer;
	}

	.provider-detail-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 24px;
	}

	.provider-detail-title {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
	}

	.provider-detail-title h2 {
		margin: 0;
		font-size: 18px;
		font-weight: 650;
	}

	.provider-detail-title p {
		margin: 3px 0 0;
		color: var(--text-3);
		font-size: 12px;
	}

	.provider-detail-section + .provider-detail-section {
		margin-top: 28px;
		padding-top: 24px;
		border-top: 1px solid var(--border-1);
	}

	.provider-section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 12px;
	}

	.provider-section-head h3 {
		margin: 0;
		font-size: 14px;
		font-weight: 600;
	}

	.provider-section-head > span {
		color: var(--text-3);
		font-size: 12px;
	}

	.provider-account-list,
	.provider-model-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.provider-account-row,
	.provider-model-row {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 12px;
		border-radius: 12px;
		background: var(--surface-card);
		box-shadow: inset 0 0 0 0.5px var(--ring-light);
	}

	.provider-model-row.hidden {
		opacity: 0.55;
	}

	.provider-model-visibility {
		width: 30px;
		height: 30px;
		flex: none;
		display: grid;
		place-items: center;
		padding: 0;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--text-3);
	}

	.provider-model-visibility:hover {
		background: var(--bg-hover);
		color: var(--text-1);
	}

	.provider-account-mark {
		width: 32px;
		height: 32px;
		flex: none;
		display: grid;
		place-items: center;
		border-radius: 9px;
		background: var(--surface-popover);
		color: var(--text-2);
	}

	.provider-account-copy,
	.provider-model-copy {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.provider-account-copy strong,
	.provider-model-copy strong {
		overflow: hidden;
		font-size: 13px;
		font-weight: 550;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.provider-account-copy small,
	.provider-model-copy small {
		overflow: hidden;
		color: var(--text-3);
		font-size: 11px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.provider-model-tools {
		width: min(240px, 100%);
	}

	.model-search {
		width: 100%;
	}

	@media (max-width: 900px) {
		.model-provider-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (max-width: 620px) {
		.model-provider-grid {
			grid-template-columns: 1fr;
		}

		.provider-detail-head {
			align-items: flex-start;
			flex-direction: column;
		}

		.provider-account-row,
		.provider-model-row {
			flex-wrap: wrap;
		}
	}

	.connect-provider-head {
		margin-bottom: 16px;
	}

	.connect-provider-head h2 {
		margin: 0;
		font-size: 18px;
		font-weight: 650;
	}

	.connect-search {
		width: min(320px, 100%);
		margin-bottom: 14px;
	}

	.provider-editor-card {
		padding: 20px;
	}

	.provider-editor-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 24px;
	}

	.provider-editor-head h2 {
		margin: 0;
		font-size: 18px;
		font-weight: 650;
	}

	.provider-editor-head p {
		margin: 4px 0 0;
		color: var(--text-3);
		font-size: 12px;
	}

	.provider-editor-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		flex: none;
	}

	.provider-editor-section {
		padding: 22px 0;
		border-top: 1px solid var(--border-1);
	}

	.provider-editor-section:first-of-type {
		padding-top: 0;
		border-top: none;
	}

	.provider-editor-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 14px;
	}

	.editor-field {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
		color: var(--text-2);
		font-size: 12px;
	}

	.editor-field-wide {
		grid-column: 1 / -1;
	}

	.model-discovery-box {
		margin-bottom: 14px;
		padding: 12px;
		border-radius: 12px;
		background: var(--surface-canvas);
		box-shadow: inset 0 0 0 0.5px var(--ring-light);
	}

	.fetched-models {
		margin-top: 12px;
	}

	.fetched-model-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 6px;
		margin: 8px 0 10px;
	}

	.fetched-model-item {
		display: flex;
		align-items: center;
		gap: 7px;
		min-width: 0;
		padding: 7px 8px;
		border-radius: 8px;
		background: var(--surface-card);
		color: var(--text-2);
		font-size: 11.5px;
	}

	.fetched-model-item span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.editor-model-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.editor-model-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 120px 110px 32px;
		gap: 8px;
		align-items: end;
	}

	.editor-model-field {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
		color: var(--text-2);
		font-size: 12px;
	}

	.editor-model-add {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 120px 110px auto;
		gap: 8px;
		align-items: end;
		margin-top: 10px;
		padding-top: 10px;
		border-top: 1px solid var(--border-1);
	}

	.editor-header-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.editor-header-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 32px;
		gap: 8px;
		align-items: center;
	}

	.provider-editor-footer {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		padding-top: 18px;
		border-top: 1px solid var(--border-1);
	}

	@media (max-width: 760px) {
		.provider-editor-head {
			flex-direction: column;
		}

		.provider-editor-grid,
		.fetched-model-grid {
			grid-template-columns: 1fr;
		}

		.editor-model-row,
		.editor-model-add {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 32px;
		}

		.editor-model-name {
			grid-column: 1 / -1;
		}

		.editor-model-add > .btn {
			grid-column: 1 / -1;
		}
	}
</style>
