import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KvRepository } from '../db/kv-repo';
import { CosBoxDatabase } from '../db/schema';
import { createScopeKv } from '../db/scoped-kv';
import { WorkspaceScope } from '../db/workspace-scope';
import { DEFAULT_THEME_CONFIG, type ThemeConfig } from '../theme/theme';
import {
	createSettingsStore,
	DEFAULT_PROFILE,
	normalizeProfile,
	type AppProfile
} from './settings.svelte';

describe('工作区背景设置', () => {
	let db: CosBoxDatabase;
	let kv: KvRepository;
	let scope: WorkspaceScope;

	beforeEach(async () => {
		db = new CosBoxDatabase(`test-settings-bg-${Math.random().toString(36).slice(2)}`);
		kv = new KvRepository(db);
		scope = new WorkspaceScope();
	});

	afterEach(async () => {
		await db.close();
	});

	it('两个工作区背景互不影响，重新加载后恢复', async () => {
		await kv.set<ThemeConfig>('settings.theme', {
			...DEFAULT_THEME_CONFIG,
			colors: { bg: '#101010' },
			backgroundImage: '',
			officialBackgroundId: 'hourglass',
			backgroundOpacity: 0.3,
			backgroundBlur: 4
		});
		await kv.set('ws:a:settings.background', {
			backgroundImage: '',
			officialBackgroundId: 'dark-grid',
			backgroundOpacity: 0.7,
			backgroundBlur: 2
		});
		await kv.set('ws:b:settings.background', {
			backgroundImage: '',
			officialBackgroundId: 'red-spiral',
			backgroundOpacity: 0.2,
			backgroundBlur: 0
		});

		scope.set('a');
		const settings = createSettingsStore(kv, createScopeKv(kv, scope));
		await settings.load();
		expect(settings.theme).toMatchObject({
			officialBackgroundId: 'dark-grid',
			backgroundOpacity: 0.7,
			backgroundBlur: 2
		});

		await settings.saveTheme({
			...settings.theme,
			backgroundImage: 'data:image/png;base64,a',
			officialBackgroundId: '',
			backgroundOpacity: 0.9
		});
		expect(await kv.get('ws:b:settings.background')).toMatchObject({
			officialBackgroundId: 'red-spiral',
			backgroundOpacity: 0.2
		});
		expect(await kv.get('settings.theme')).toEqual({
			presetId: DEFAULT_THEME_CONFIG.presetId,
			colors: { bg: '#101010' },
			themeMode: DEFAULT_THEME_CONFIG.themeMode,
			lightThemeId: DEFAULT_THEME_CONFIG.lightThemeId,
			darkThemeId: DEFAULT_THEME_CONFIG.darkThemeId,
			windowControlsPosition: DEFAULT_THEME_CONFIG.windowControlsPosition,
			windowControlsStyle: DEFAULT_THEME_CONFIG.windowControlsStyle,
			windowTransparency: DEFAULT_THEME_CONFIG.windowTransparency
		});

		scope.set('b');
		await settings.reloadWorkspaceScoped();
		expect(settings.theme).toMatchObject({
			officialBackgroundId: 'red-spiral',
			backgroundOpacity: 0.2,
			backgroundBlur: 0
		});
		await settings.saveTheme({
			...settings.theme,
			officialBackgroundId: 'dino-skeleton',
			backgroundOpacity: 0.6
		});

		scope.set('a');
		await settings.reloadWorkspaceScoped();
		expect(settings.theme).toMatchObject({
			backgroundImage: 'data:image/png;base64,a',
			officialBackgroundId: '',
			backgroundOpacity: 0.9
		});

		const reloaded = createSettingsStore(kv, createScopeKv(kv, scope));
		await reloaded.load();
		expect(reloaded.theme).toMatchObject({
			backgroundImage: 'data:image/png;base64,a',
			officialBackgroundId: '',
			backgroundOpacity: 0.9
		});
	});

	it('旧主题 ID 保存后重新加载仍保留原配色', async () => {
		scope.set('default');
		const settings = createSettingsStore(kv, createScopeKv(kv, scope));
		await settings.load();
		await settings.saveTheme({
			...settings.theme,
			presetId: 'claude',
			colors: { bg: '#faf9f5', accent: '#cc785c' }
		});
		expect(await kv.get('settings.theme')).toMatchObject({
			presetId: 'claude',
			colors: { bg: '#faf9f5', accent: '#cc785c' }
		});
		const reloaded = createSettingsStore(kv, createScopeKv(kv, scope));
		await reloaded.load();
		expect(reloaded.theme).toMatchObject({
			presetId: 'claude',
			colors: { bg: '#faf9f5', accent: '#cc785c' }
		});
	});

	it('旧版全局主题背景在工作区背景缺失时继续生效', async () => {
		await kv.set<ThemeConfig>('settings.theme', {
			...DEFAULT_THEME_CONFIG,
			backgroundImage: 'data:image/png;base64,legacy',
			officialBackgroundId: 'hourglass',
			backgroundOpacity: 0.35,
			backgroundBlur: 6
		});
		scope.set('default');
		const settings = createSettingsStore(kv, createScopeKv(kv, scope));
		await settings.load();
		expect(settings.theme).toMatchObject({
			backgroundImage: 'data:image/png;base64,legacy',
			officialBackgroundId: 'hourglass',
			backgroundOpacity: 0.35,
			backgroundBlur: 6
		});
	});

	it('窗口控制位置、样式与透明开关保存后重新加载仍保留', async () => {
		scope.set('default');
		const settings = createSettingsStore(kv, createScopeKv(kv, scope));
		await settings.load();
		await settings.saveTheme({
			...settings.theme,
			windowControlsPosition: 'left',
			windowControlsStyle: 'traffic-lights',
			windowTransparency: true
		});
		expect(await kv.get('settings.theme')).toMatchObject({
			windowControlsPosition: 'left',
			windowControlsStyle: 'traffic-lights',
			windowTransparency: true
		});
		const reloaded = createSettingsStore(kv, createScopeKv(kv, scope));
		await reloaded.load();
		expect(reloaded.theme).toMatchObject({
			windowControlsPosition: 'left',
			windowControlsStyle: 'traffic-lights',
			windowTransparency: true
		});
	});
});

describe('normalizeProfile', () => {
	it('老存档缺少扩展提示词时补齐为 null', () => {
		const legacy: AppProfile = { name: '绫音', systemPrompt: '你是绫音' };
		expect(normalizeProfile(legacy)).toEqual({
			name: '绫音',
			systemPrompt: '你是绫音',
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
		});
	});

	it('空名字回退到默认角色名', () => {
		const profile: AppProfile = {
			name: '   ',
			systemPrompt: null,
			characterPrompt: '角色',
			userPrompt: null,
			worldPrompt: null,
			stylePrompt: null
		};
		expect(normalizeProfile(profile).name).toBe(DEFAULT_PROFILE.name);
	});

	it('保留已填写的扩展提示词', () => {
		const profile: AppProfile = {
			name: '小夜',
			systemPrompt: '规则',
			characterPrompt: '你叫小夜',
			userPrompt: '用户是同学',
			worldPrompt: '现代都市',
			stylePrompt: '鲁迅式白描'
		};
		expect(normalizeProfile(profile)).toMatchObject(profile);
	});

	it('保留导入提示配置并规整深度、位置与顺序', () => {
		const profile: AppProfile = {
			name: '小夜',
			systemPrompt: null,
			creatorNotes: '注释',
			creatorNotesEnabled: false,
			creatorNotesDepth: -2,
			creatorNotesPosition: 0,
			creatorNotesOrder: 3.8,
			postHistoryInstructions: '后指令',
			postHistoryInstructionsPosition: 1,
			mesExample: '<START>{{user}}：你好',
			mesExampleDepth: Number.NaN,
			cardMetadata: { custom: '保留' }
		};
		expect(normalizeProfile(profile)).toMatchObject({
			creatorNotes: '注释',
			creatorNotesEnabled: false,
			creatorNotesDepth: 0,
			creatorNotesPosition: 'before',
			creatorNotesOrder: 3,
			postHistoryInstructions: '后指令',
			postHistoryInstructionsPosition: 'after',
			mesExampleDepth: 2,
			cardMetadata: { custom: '保留' }
		});
	});

	it('保留角色卡元数据供工作区往返', () => {
		const profile: AppProfile = {
			name: '小夜',
			systemPrompt: null,
			cardMetadata: {
				sourceFormat: 'png-ccv3',
				sourceCard: {
					spec: 'chara_card_v3',
					spec_version: '3.0',
					data: { name: '小夜', x_future: { keep: true } }
				}
			}
		};
		expect(normalizeProfile(profile).cardMetadata).toEqual(profile.cardMetadata);
	});
});
