import { SvelteSet } from 'svelte/reactivity';
import { ensureModelServiceBindings } from '../llm/model-services';
import { normalizeLlmConfig } from '../llm/providers';
import { DEFAULT_LLM_CONFIG, type LlmConfig } from '../llm/types';
import {
	defaultSystemPrompt,
	DEFAULT_CREATOR_NOTES_DEPTH,
	DEFAULT_EXAMPLE_DEPTH,
	DEFAULT_POST_HISTORY_DEPTH,
	normalizeInsertionDepth,
	normalizeInsertionOrder,
	normalizeInsertionPosition,
	type PromptInsertionPosition
} from '../context/pipeline';
import { DEFAULT_SYNC_SETTINGS, type SyncSettings } from '../sync/types';
import {
	DEFAULT_THEME_CONFIG,
	normalizeThemeAppearance,
	normalizeWorkspaceBackground,
	withWorkspaceBackground,
	workspaceBackgroundFromTheme,
	type ThemeAppearance,
	type ThemeConfig,
	type WorkspaceBackground
} from '../theme/theme';
import type { KvStore } from '../db/repository';
import type { ScopedKv } from '../db/scoped-kv';

/** 应用级角色档案：名字、五段提示词与导入提示配置。 */
export interface AppProfile {
	name: string;
	/**
	 * 系统提示词：回复规则 / 叙事设定；空值表示使用内置默认模板。
	 * 原「角色档案 → 系统提示」字段迁移到这里，沿用同一持久化键。
	 */
	systemPrompt: string | null;
	/** 人物提示词：AI 扮演的角色身份与性格。 */
	characterPrompt?: string | null;
	/** 用户提示词：AI 对用户的认知。 */
	userPrompt?: string | null;
	/** 世界观提示词：故事发生的世界设定。 */
	worldPrompt?: string | null;
	/** 风格提示词：期望的文风（如鲁迅、余华的风格）。 */
	stylePrompt?: string | null;
	/** 作者注释：按深度插入角色扮演历史。 */
	creatorNotes?: string | null;
	creatorNotesEnabled?: boolean;
	creatorNotesDepth?: number;
	creatorNotesPosition?: PromptInsertionPosition;
	/** 角色卡原始扩展字段，供完整往返。 */
	cardMetadata?: Record<string, unknown>;
	creatorNotesOrder?: number;
	/** 历史后指令：按深度插入最近对话之后。 */
	postHistoryInstructions?: string | null;
	postHistoryInstructionsEnabled?: boolean;
	postHistoryInstructionsDepth?: number;
	postHistoryInstructionsPosition?: PromptInsertionPosition;
	postHistoryInstructionsOrder?: number;
	/** 示例对话：支持 <START> 与 {{user}} / {{char}} 标记。 */
	mesExample?: string | null;
	mesExampleEnabled?: boolean;
	mesExampleDepth?: number;
	mesExampleOrder?: number;
}

/** 应用级键：模型服务 / 同步设置 / 主题颜色（不随工作区切换）。 */
const LLM_KEY = 'settings.llm';
const SYNC_KEY = 'settings.sync';
const THEME_KEY = 'settings.theme';
/** 工作区级键（经 scopedKv 自动带 `ws:{id}:` 前缀）。 */
const PROFILE_KEY = 'settings.profile';
const DEVELOPER_KEY = 'settings.developer';
export const WORKSPACE_BACKGROUND_KEY = 'settings.background';

/** 全局主题只持久化外观配置，背景单独保存在当前工作区。 */

/** 默认角色档案：与内置角色「绫音」及默认系统提示模板一致。 */
export const DEFAULT_PROFILE: AppProfile = {
	name: '绫音',
	systemPrompt: defaultSystemPrompt('绫音'),
	characterPrompt: null,
	userPrompt: null,
	worldPrompt: null,
	stylePrompt: null,
	creatorNotes: null,
	creatorNotesEnabled: true,
	creatorNotesDepth: 4,
	creatorNotesPosition: 'after',
	creatorNotesOrder: 0,
	postHistoryInstructions: null,
	postHistoryInstructionsEnabled: true,
	postHistoryInstructionsDepth: 4,
	postHistoryInstructionsPosition: 'after',
	postHistoryInstructionsOrder: 0,
	mesExample: null,
	mesExampleEnabled: true,
	mesExampleDepth: 2,
	mesExampleOrder: 0
};

/** 把任意存档档案规整为完整 AppProfile（老存档自动补齐新字段）。 */
export function normalizeProfile(profile: AppProfile): AppProfile {
	return {
		...profile,
		name: profile.name?.trim() || DEFAULT_PROFILE.name,
		systemPrompt: profile.systemPrompt ?? null,
		characterPrompt: profile.characterPrompt ?? null,
		userPrompt: profile.userPrompt ?? null,
		worldPrompt: profile.worldPrompt ?? null,
		stylePrompt: profile.stylePrompt ?? null,
		creatorNotes: profile.creatorNotes ?? null,
		creatorNotesEnabled: profile.creatorNotesEnabled !== false,
		creatorNotesDepth: normalizeInsertionDepth(
			profile.creatorNotesDepth,
			DEFAULT_CREATOR_NOTES_DEPTH
		),
		creatorNotesPosition: normalizeInsertionPosition(profile.creatorNotesPosition),
		creatorNotesOrder: normalizeInsertionOrder(profile.creatorNotesOrder),
		postHistoryInstructions: profile.postHistoryInstructions ?? null,
		postHistoryInstructionsEnabled: profile.postHistoryInstructionsEnabled !== false,
		postHistoryInstructionsDepth: normalizeInsertionDepth(
			profile.postHistoryInstructionsDepth,
			DEFAULT_POST_HISTORY_DEPTH
		),
		postHistoryInstructionsPosition: normalizeInsertionPosition(
			profile.postHistoryInstructionsPosition
		),
		postHistoryInstructionsOrder: normalizeInsertionOrder(profile.postHistoryInstructionsOrder),
		mesExample: profile.mesExample ?? null,
		mesExampleEnabled: profile.mesExampleEnabled !== false,
		mesExampleDepth: normalizeInsertionDepth(profile.mesExampleDepth, DEFAULT_EXAMPLE_DEPTH),
		mesExampleOrder: normalizeInsertionOrder(profile.mesExampleOrder),
		...(profile.cardMetadata !== null &&
		typeof profile.cardMetadata === 'object' &&
		!Array.isArray(profile.cardMetadata)
			? { cardMetadata: profile.cardMetadata }
			: {})
	};
}

/**
 * 设置 store：LLM 配置、角色档案与主题的持久化封装。
 * LLM / 同步 / 主题颜色是应用级设置（全局 kv）；
 * 角色档案、开发者开关与背景是工作区级设置（作用域 kv），切换工作区后调用
 * `reloadWorkspaceScoped()` 重读。
 */
export function createSettingsStore(kv: KvStore, scopedKv: ScopedKv) {
	let config = $state<LlmConfig>({ ...DEFAULT_LLM_CONFIG });
	let profile = $state<AppProfile>({ ...DEFAULT_PROFILE });
	let developerMode = $state(false);
	let sync = $state<SyncSettings>({ ...DEFAULT_SYNC_SETTINGS });
	let themeAppearance = $state<ThemeAppearance>(normalizeThemeAppearance(DEFAULT_THEME_CONFIG));
	let theme = $state<ThemeConfig>({ ...DEFAULT_THEME_CONFIG });
	let loaded = $state(false);
	const listeners = new SvelteSet<() => void>();

	function emit(): void {
		for (const listener of listeners) {
			listener();
		}
	}

	/** 从 kv 加载设置；首次使用默认值。 */
	async function load(): Promise<void> {
		const [savedConfig, savedProfile, savedDeveloper, savedSync, savedTheme, savedBackground] =
			await Promise.all([
				kv.get<LlmConfig>(LLM_KEY),
				scopedKv.get<AppProfile>(PROFILE_KEY),
				scopedKv.get<boolean>(DEVELOPER_KEY),
				kv.get<SyncSettings>(SYNC_KEY),
				kv.get<ThemeConfig>(THEME_KEY),
				scopedKv.get<WorkspaceBackground>(WORKSPACE_BACKGROUND_KEY)
			]);
		if (savedConfig) {
			const normalized = normalizeLlmConfig(savedConfig);
			// 老存档迁移：无模型服务列表时用主配置生成「默认模型」服务并绑定三个角色；
			// 迁移结果与存档不同则写回，保证后续保存不丢角色绑定。
			const migrated = ensureModelServiceBindings(normalized);
			config = migrated;
			if (JSON.stringify(migrated) !== JSON.stringify(normalized)) {
				await kv.set(LLM_KEY, migrated);
			}
		}
		if (savedProfile) {
			profile = normalizeProfile(savedProfile);
		}
		developerMode = savedDeveloper === true;
		if (savedSync) {
			sync = { ...DEFAULT_SYNC_SETTINGS, ...savedSync };
		}
		themeAppearance = normalizeThemeAppearance(savedTheme ?? DEFAULT_THEME_CONFIG);
		theme = withWorkspaceBackground(
			themeAppearance,
			savedBackground ?? workspaceBackgroundFromTheme(savedTheme)
		);
		loaded = true;
	}

	/** 切换工作区后重读工作区级设置（档案、开发者开关与背景）。 */
	async function reloadWorkspaceScoped(): Promise<void> {
		const [savedProfile, savedDeveloper, savedBackground, savedTheme] = await Promise.all([
			scopedKv.get<AppProfile>(PROFILE_KEY),
			scopedKv.get<boolean>(DEVELOPER_KEY),
			scopedKv.get<WorkspaceBackground>(WORKSPACE_BACKGROUND_KEY),
			kv.get<ThemeConfig>(THEME_KEY)
		]);
		profile = savedProfile ? normalizeProfile(savedProfile) : { ...DEFAULT_PROFILE };
		developerMode = savedDeveloper === true;
		theme = withWorkspaceBackground(
			themeAppearance,
			savedBackground ?? workspaceBackgroundFromTheme(savedTheme)
		);
		emit();
	}

	/** 保存 LLM 配置并立即生效。 */
	async function saveConfig(next: LlmConfig): Promise<void> {
		const normalized = normalizeLlmConfig(next);
		config = normalized;
		await kv.set(LLM_KEY, normalized);
		emit();
	}

	/** 保存角色档案（当前工作区）。 */
	async function saveProfile(next: AppProfile): Promise<void> {
		const normalized = normalizeProfile(next);
		profile = normalized;
		await scopedKv.set(PROFILE_KEY, normalized);
		emit();
	}

	/** 角色档案恢复默认（仅影响角色档案，不动 LLM 配置）。 */
	async function resetProfile(): Promise<void> {
		profile = { ...DEFAULT_PROFILE };
		await scopedKv.set(PROFILE_KEY, profile);
		emit();
	}

	/** 切换开发者功能开关（当前工作区）。 */
	async function saveDeveloperMode(enabled: boolean): Promise<void> {
		developerMode = enabled;
		await scopedKv.set(DEVELOPER_KEY, enabled);
		emit();
	}

	/** 保存远程同步设置（服务器地址 + 密钥，密钥不随工作区同步）。 */
	async function saveSync(next: SyncSettings): Promise<void> {
		const plain = { ...DEFAULT_SYNC_SETTINGS, ...next };
		sync = plain;
		await kv.set(SYNC_KEY, plain);
		emit();
	}

	/** 保存主题：颜色全局生效，背景写入当前工作区。 */
	async function saveTheme(next: ThemeConfig): Promise<void> {
		const appearance = normalizeThemeAppearance(next);
		const background = normalizeWorkspaceBackground(next);
		themeAppearance = appearance;
		theme = { ...appearance, ...background };
		await Promise.all([
			kv.set(THEME_KEY, appearance),
			scopedKv.set(WORKSPACE_BACKGROUND_KEY, background)
		]);
		emit();
	}

	/** 订阅设置变化（同步推送用）。 */
	function subscribe(listener: () => void): () => void {
		listeners.add(listener);
		return () => listeners.delete(listener);
	}

	return {
		get config() {
			return config;
		},
		get profile() {
			return profile;
		},
		get developerMode() {
			return developerMode;
		},
		get sync() {
			return sync;
		},
		get theme() {
			return theme;
		},
		get loaded() {
			return loaded;
		},
		load,
		reloadWorkspaceScoped,
		saveConfig,
		saveProfile,
		resetProfile,
		saveDeveloperMode,
		saveSync,
		saveTheme,
		subscribe
	};
}
