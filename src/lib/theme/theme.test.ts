import { describe, expect, it } from 'vitest';
import { THEME_CATALOG } from './catalog';
import {
	applyThemeToDocument,
	clampBlur,
	clampOpacity,
	DEFAULT_THEME_COLORS,
	DEFAULT_THEME_CONFIG,
	DEFAULT_WORKSPACE_BACKGROUND,
	findOfficialBackground,
	findThemePreset,
	getEffectiveBackgroundUrl,
	normalizeThemeAppearance,
	OFFICIAL_BACKGROUNDS,
	resolveThemeCss,
	resolveThemePalette,
	THEME_PRESETS,
	themeFromPreset,
	normalizeWorkspaceBackground,
	withWorkspaceBackground,
	workspaceBackgroundFromTheme,
	type ThemeColorKey,
	type ThemeConfig
} from './theme';

const COLOR_KEYS: readonly ThemeColorKey[] = [
	'bg',
	'bg-elevated',
	'panel',
	'panel-2',
	'border',
	'border-strong',
	'text',
	'text-dim',
	'text-faint',
	'accent',
	'accent-dim',
	'accent-2',
	'ok',
	'warn',
	'err'
];

describe('OpenChamber theme catalog', () => {
	it('包含 33 套主题的完整浅色/深色目录', () => {
		expect(THEME_CATALOG).toHaveLength(66);
		expect(THEME_CATALOG.filter((theme) => theme.metadata.variant === 'light')).toHaveLength(33);
		expect(THEME_CATALOG.filter((theme) => theme.metadata.variant === 'dark')).toHaveLength(33);
		expect(new Set(THEME_CATALOG.map((theme) => theme.metadata.id)).size).toBe(66);
	});

	it('主题 token 会映射到 CosBox 颜色变量', () => {
		const theme = THEME_CATALOG.find((item) => item.metadata.id === 'catppuccin-dark')!;
		const resolved = resolveThemePalette({
			...DEFAULT_THEME_CONFIG,
			presetId: theme.metadata.id,
			themeMode: 'dark',
			darkThemeId: theme.metadata.id
		});
		expect(resolved.variant).toBe('dark');
		expect(resolved.colors.bg).toBe(theme.colors.surface.background);
		expect(resolved.colors.accent).toBe(theme.colors.primary.base);
		expect(resolved.colors.text).toBe(theme.colors.surface.foreground);
	});
});

describe('THEME_PRESETS', () => {
	it('每个预设字段完整、id 唯一且颜色键齐全', () => {
		const ids = new Set<string>();
		for (const preset of THEME_PRESETS) {
			expect(preset.id.trim()).not.toBe('');
			expect(preset.label.trim()).not.toBe('');
			expect(ids.has(preset.id)).toBe(false);
			ids.add(preset.id);
			for (const key of COLOR_KEYS) {
				expect(preset.colors[key]).toBeTruthy();
			}
		}
	});

	it('恢复 OpenChamber 引入前的全部旧预设（Discord 除外）', () => {
		expect(THEME_PRESETS.map((preset) => preset.id)).toEqual([
			'default',
			'claude',
			'verge',
			'light'
		]);
		expect(THEME_PRESETS.find((preset) => preset.id === 'discord')).toBeUndefined();
		expect(THEME_CATALOG.find((theme) => theme.metadata.id === 'discord')).toBeUndefined();
		expect(findThemePreset('discord')).toBeUndefined();
	});

	it('旧预设使用纯英文显示名称与历史描述', () => {
		expect(THEME_PRESETS.map(({ id, label, description }) => ({ id, label, description }))).toEqual(
			[
				{
					id: 'default',
					label: 'CosBox Dark',
					description: '旧版内置深色主题，蓝紫主色。'
				},
				{
					id: 'claude',
					label: 'Claude',
					description: '暖奶油画布 + 珊瑚橙 CTA + 深海军蓝表面。'
				},
				{
					id: 'verge',
					label: 'The Verge',
					description: '近黑画布 + 酸薄荷 + 紫外紫。'
				},
				{
					id: 'light',
					label: 'Light',
					description: '雾白画布 + 白色卡片 + 靛蓝主色，明亮清晰。'
				}
			]
		);
	});

	it('旧预设 ID 不与现有主题目录冲突', () => {
		const catalogIds = new Set(THEME_CATALOG.map((theme) => theme.metadata.id));
		expect(THEME_PRESETS.every((preset) => !catalogIds.has(preset.id))).toBe(true);
	});

	it('The Verge 旧预设与 DEFAULT_THEME_COLORS 一致', () => {
		expect(findThemePreset('verge')?.colors).toEqual(DEFAULT_THEME_COLORS);
	});

	it('默认使用 OpenChamber 浅色/深色主题并跟随系统', () => {
		expect(DEFAULT_THEME_CONFIG.presetId).toBe('openchamber-dark');
		expect(DEFAULT_THEME_CONFIG.themeMode).toBe('system');
		expect(DEFAULT_THEME_CONFIG.lightThemeId).toBe('openchamber-light');
		expect(DEFAULT_THEME_CONFIG.darkThemeId).toBe('openchamber-dark');
	});

	it('首次使用默认启用低多边形星球背景', () => {
		expect(DEFAULT_WORKSPACE_BACKGROUND).toEqual({
			backgroundImage: '',
			officialBackgroundId: 'lowpoly-planet',
			backgroundOpacity: 1,
			backgroundBlur: 0
		});
		expect(DEFAULT_THEME_CONFIG.officialBackgroundId).toBe('lowpoly-planet');
		expect(findOfficialBackground(DEFAULT_THEME_CONFIG.officialBackgroundId)?.label).toBe(
			'低多边形星球'
		);
	});
});

describe('findThemePreset', () => {
	it('按 id 命中预设', () => {
		expect(findThemePreset('default')?.label).toContain('CosBox');
		expect(findThemePreset('claude')?.label).toContain('Claude');
		expect(findThemePreset('verge')?.label).toContain('Verge');
		expect(findThemePreset('light')?.label).toBe('Light');
	});

	it('浅色预设使用浅色调色板', () => {
		expect(findThemePreset('light')?.colors).toMatchObject({
			bg: '#f4f5f8',
			'bg-elevated': '#ffffff',
			'panel-2': '#f0f2f6',
			text: '#111827',
			accent: '#6366f1',
			'accent-2': '#4f46e5',
			ok: '#059669',
			warn: '#d97706',
			err: '#dc2626'
		});
	});

	it('未知 id（含 custom 与已移除的 Discord）返回 undefined', () => {
		expect(findThemePreset('custom')).toBeUndefined();
		expect(findThemePreset('discord')).toBeUndefined();
		expect(findThemePreset('nope')).toBeUndefined();
	});
});

describe('旧主题兼容', () => {
	it.each(['default', 'claude', 'verge', 'light'])('旧存档 %s 继续按原 ID 与配色解析', (id) => {
		const preset = findThemePreset(id)!;
		const resolved = resolveThemePalette({
			...DEFAULT_THEME_CONFIG,
			presetId: id,
			colors: { ...preset.colors },
			themeMode: undefined,
			lightThemeId: undefined,
			darkThemeId: undefined
		});
		expect(resolved.id).toBe(id);
		expect(resolved.colors).toEqual(preset.colors);
		expect(resolved.variant).toBe(id === 'claude' || id === 'light' ? 'light' : 'dark');
	});

	it('旧预设与当前 OpenChamber 主题均可持久化并重新解析', () => {
		for (const id of ['claude', 'verge', 'openchamber-light', 'catppuccin-dark']) {
			const restored = resolveThemePalette({
				...themeFromPreset(id),
				themeMode: undefined,
				lightThemeId: undefined,
				darkThemeId: undefined
			});
			expect(restored.id).toBe(id);
			expect(restored.colors).toEqual(findThemePreset(id)?.colors);
		}
	});
});

describe('OFFICIAL_BACKGROUNDS', () => {
	it('每个官方背景字段完整、id 唯一且指向 static 资源', () => {
		const ids = new Set<string>();
		for (const bg of OFFICIAL_BACKGROUNDS) {
			expect(bg.id.trim()).not.toBe('');
			expect(bg.label.trim()).not.toBe('');
			expect(bg.description.trim()).not.toBe('');
			expect(bg.thumbnailPath.startsWith('/backgrounds/thumbs/')).toBe(true);
			expect(bg.fullPath.startsWith('/backgrounds/')).toBe(true);
			expect(ids.has(bg.id)).toBe(false);
			ids.add(bg.id);
		}
		expect(OFFICIAL_BACKGROUNDS.length).toBeGreaterThan(0);
	});

	it('findOfficialBackground 按 id 命中；未知 id 返回 undefined', () => {
		const first = OFFICIAL_BACKGROUNDS[0];
		expect(first).toBeDefined();
		expect(findOfficialBackground(first!.id)).toBe(first);
		expect(findOfficialBackground('nope')).toBeUndefined();
	});
});

describe('themeFromPreset', () => {
	it('用预设完整颜色构造主题并保留背景图设置', () => {
		const base: ThemeConfig = {
			presetId: 'custom',
			colors: {},
			backgroundImage: 'data:image/png;base64,xxx',
			officialBackgroundId: 'hourglass',
			backgroundOpacity: 0.5,
			backgroundBlur: 12
		};
		const result = themeFromPreset('verge', base);
		expect(result.presetId).toBe('verge');
		expect(result.colors.accent).toBe('#3cffd0');
		expect(result.backgroundImage).toBe(base.backgroundImage);
		expect(result.officialBackgroundId).toBe('hourglass');
		expect(result.backgroundOpacity).toBe(0.5);
		expect(result.backgroundBlur).toBe(12);
	});

	it('未知预设回退空颜色（不炸）', () => {
		const result = themeFromPreset('ghost');
		expect(result.colors).toEqual({});
	});
});

describe('工作区背景', () => {
	it('从旧版全局主题提取背景并规范化范围', () => {
		expect(
			workspaceBackgroundFromTheme({
				...DEFAULT_THEME_CONFIG,
				backgroundImage: 'data:image/png;base64,legacy',
				officialBackgroundId: '',
				backgroundOpacity: 2,
				backgroundBlur: -4
			})
		).toEqual({
			backgroundImage: 'data:image/png;base64,legacy',
			officialBackgroundId: '',
			backgroundOpacity: 1,
			backgroundBlur: 0
		});
	});

	it('旧背景缺字段时使用默认值，不丢失已有上传图', () => {
		expect(normalizeWorkspaceBackground({ backgroundImage: 'data:image/png;base64,abc' })).toEqual({
			backgroundImage: 'data:image/png;base64,abc',
			officialBackgroundId: '',
			backgroundOpacity: 1,
			backgroundBlur: 0
		});
	});

	it('合并全局颜色与工作区背景', () => {
		const result = withWorkspaceBackground(
			{ presetId: 'claude', colors: { bg: '#faf9f5' } },
			{ officialBackgroundId: 'hourglass', backgroundOpacity: 0.4 }
		);
		expect(result).toMatchObject({
			presetId: 'claude',
			colors: { bg: '#faf9f5' },
			officialBackgroundId: 'hourglass',
			backgroundOpacity: 0.4
		});
	});
});

describe('clampOpacity', () => {
	it('限制在 0-1 并处理非法值', () => {
		expect(clampOpacity(0)).toBe(0);
		expect(clampOpacity(0.37)).toBe(0.37);
		expect(clampOpacity(1.5)).toBe(1);
		expect(clampOpacity(-1)).toBe(0);
		expect(clampOpacity(Number.NaN)).toBe(1);
	});
});

describe('clampBlur', () => {
	it('限制在 0-50、取整并处理非法值', () => {
		expect(clampBlur(0)).toBe(0);
		expect(clampBlur(12.6)).toBe(13);
		expect(clampBlur(80)).toBe(50);
		expect(clampBlur(-5)).toBe(0);
		expect(clampBlur(Number.NaN)).toBe(0);
	});
});

describe('resolveThemeCss / applyThemeToDocument', () => {
	it('解析 CSS 变量：合并默认值 + 覆盖色 + 背景图与透明度', () => {
		const vars = resolveThemeCss({
			presetId: 'custom',
			colors: { bg: '#123456', accent: '#abcdef' },
			backgroundImage: 'data:image/png;base64,abc',
			officialBackgroundId: '',
			backgroundOpacity: 0.4,
			backgroundBlur: 0
		});
		expect(vars['--bg']).toBe('#123456');
		expect(vars['--accent']).toBe('#abcdef');
		expect(vars['--panel']).toBe(DEFAULT_THEME_COLORS.panel);
		expect(vars['--bg-app-header']).toBe('rgba(26, 26, 26, 0.86)');
		expect(vars['--bg-app-panel']).toBe('rgba(18, 52, 86, 0.86)');
		// 内容面半透明：由主题色动态换算 rgba（默认 The Verge）
		expect(vars['--bg-app-surface']).toBe('rgba(45, 45, 45, 0.92)');
		expect(vars['--bg-app-surface-2']).toBe('rgba(35, 35, 35, 0.92)');
		// bg 被覆盖为 #123456，surface-3 按覆盖后的颜色换算
		expect(vars['--bg-app-surface-3']).toBe('rgba(18, 52, 86, 0.92)');
	});

	it('无背景图时不输出背景图变量', () => {
		const vars = resolveThemeCss({
			...DEFAULT_THEME_CONFIG,
			presetId: 'custom',
			officialBackgroundId: '',
			colors: { bg: '#000000' }
		});
		expect(vars['--bg-app-header']).toBeUndefined();
		expect(vars['--bg-app-panel']).toBeUndefined();
		expect(vars['--bg-app-surface']).toBeUndefined();
		expect(vars['--bg-app-surface-2']).toBeUndefined();
		expect(vars['--bg-app-surface-3']).toBeUndefined();
		expect(vars['--bg']).toBe('#000000');
	});

	it('内容面半透明随自定义主题色换算，非 hex 退化为透明', () => {
		const vars = resolveThemeCss({
			...DEFAULT_THEME_CONFIG,
			presetId: 'custom',
			backgroundImage: 'data:image/png;base64,abc',
			backgroundOpacity: 1,
			colors: { panel: '#ff0000', 'panel-2': '#00ff00', bg: 'rgba(1,2,3,0.5)' }
		});
		expect(vars['--bg-app-surface']).toBe('rgba(255, 0, 0, 0.92)');
		expect(vars['--bg-app-surface-2']).toBe('rgba(0, 255, 0, 0.92)');
		expect(vars['--bg-app-surface-3']).toBe('transparent');
	});

	it('官方背景生效：输出背景图层变量（无需自定义 data URL）', () => {
		const vars = resolveThemeCss({
			...DEFAULT_THEME_CONFIG,
			presetId: 'custom',
			colors: { ...DEFAULT_THEME_COLORS },
			officialBackgroundId: 'dark-grid',
			backgroundOpacity: 0.8,
			backgroundBlur: 6
		});
		expect(vars['--bg-app-header']).toBe('rgba(26, 26, 26, 0.86)');
		expect(vars['--bg-app-panel']).toBe('rgba(19, 19, 19, 0.86)');
		expect(vars['--bg-app-surface']).toBe('rgba(45, 45, 45, 0.92)');
	});

	it('getEffectiveBackgroundUrl：自定义 data URL 优先，官方背景兜底，都没有时为空', () => {
		expect(
			getEffectiveBackgroundUrl({
				...DEFAULT_THEME_CONFIG,
				backgroundImage: 'data:image/png;base64,abc',
				officialBackgroundId: 'hourglass'
			})
		).toBe('data:image/png;base64,abc');
		expect(
			getEffectiveBackgroundUrl({
				...DEFAULT_THEME_CONFIG,
				officialBackgroundId: 'hourglass'
			})
		).toBe('/backgrounds/hourglass.webp');
		expect(getEffectiveBackgroundUrl({ ...DEFAULT_THEME_CONFIG })).toBe(
			'/backgrounds/lowpoly-planet.webp'
		);
		// 未知官方 id 回退为空，不输出背景图层变量
		expect(
			getEffectiveBackgroundUrl({ ...DEFAULT_THEME_CONFIG, officialBackgroundId: 'ghost' })
		).toBe('');
		expect(
			resolveThemeCss({ ...DEFAULT_THEME_CONFIG, officialBackgroundId: 'ghost' })['--bg-app-header']
		).toBeUndefined();
	});

	it('无 document 环境下 applyThemeToDocument 安全跳过（node 测试环境）', () => {
		expect(() =>
			applyThemeToDocument({ ...DEFAULT_THEME_CONFIG, colors: { bg: '#000000' } })
		).not.toThrow();
	});
});

describe('normalizeThemeAppearance', () => {
	it('保留窗口控制位置、样式与透明开关并收敛非法值', () => {
		expect(
			normalizeThemeAppearance({
				presetId: 'catppuccin-dark',
				colors: { accent: '#7130c7' },
				themeMode: 'light',
				lightThemeId: 'catppuccin-light',
				darkThemeId: 'catppuccin-dark',
				windowControlsPosition: 'left',
				windowControlsStyle: 'traffic-lights',
				windowTransparency: true
			})
		).toEqual({
			presetId: 'catppuccin-dark',
			colors: { accent: '#7130c7' },
			themeMode: 'light',
			lightThemeId: 'catppuccin-light',
			darkThemeId: 'catppuccin-dark',
			windowControlsPosition: 'left',
			windowControlsStyle: 'traffic-lights',
			windowTransparency: true
		});

		expect(
			normalizeThemeAppearance({
				themeMode: 'invalid' as never,
				windowControlsPosition: 'top' as never,
				windowControlsStyle: 'unknown' as never,
				windowTransparency: 'yes' as never
			})
		).toMatchObject({
			presetId: DEFAULT_THEME_CONFIG.presetId,
			themeMode: undefined,
			windowControlsPosition: 'right',
			windowControlsStyle: 'classic',
			windowTransparency: false
		});
	});
});
