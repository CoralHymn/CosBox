/**
 * 主题系统：可高度自定义的颜色变量 + 背景图。
 * 颜色通过 CSS 变量（--bg、--panel、--accent 等）覆盖 :root；
 * 背景图以 data URL 存储（纯客户端，随设置持久化到 IndexedDB），
 * 透明度由 body::before 图层控制。
 */

import { THEME_CATALOG, type ThemeDefinition } from './catalog';

/** 可自定义的主题颜色变量（键为 CSS 变量名去掉 `--` 前缀）。 */
export type ThemeColorKey =
	| 'bg'
	| 'bg-elevated'
	| 'panel'
	| 'panel-2'
	| 'border'
	| 'border-strong'
	| 'text'
	| 'text-dim'
	| 'text-faint'
	| 'accent'
	| 'accent-dim'
	| 'accent-2'
	| 'ok'
	| 'warn'
	| 'err';

/** 工作区背景：随工作区独立保存，不随全局主题颜色一起切换。 */
export interface WorkspaceBackground {
	/** 自定义背景图 data URL（base64）；空串表示未上传自定义背景图。 */
	backgroundImage: string;
	/** 官方背景图 id（OFFICIAL_BACKGROUNDS 中的一项）；空串表示未选择官方背景。 */
	officialBackgroundId: string;
	/** 背景图透明度，0-1（0 = 完全透明不显示，1 = 不透明）。 */
	backgroundOpacity: number;
	/** 背景图磨砂（模糊）程度，0-50 px；0 = 清晰。 */
	backgroundBlur: number;
}

export type ThemeMode = 'system' | 'light' | 'dark';
export type WindowControlsPosition = 'left' | 'right';
export type WindowControlsStyle = 'classic' | 'traffic-lights';

/** 主题配置：预设 id + 颜色覆盖 + 当前工作区背景。 */
export interface ThemeConfig extends WorkspaceBackground {
	/** 当前预设 id；目录主题使用 OpenChamber 主题 id，旧预设与 custom 继续兼容。 */
	presetId: string;
	/** 已应用的颜色值（键与 ThemeColorKey 一致，值为 CSS 颜色）。 */
	colors: Partial<Record<ThemeColorKey, string>>;
	/** 颜色模式：跟随系统 / 浅色 / 深色。 */
	themeMode?: ThemeMode;
	/** 跟随系统或手动模式时分别使用的主题 id。 */
	lightThemeId?: string;
	darkThemeId?: string;
	/** 桌面窗口控制按钮位置与样式。 */
	windowControlsPosition?: WindowControlsPosition;
	windowControlsStyle?: WindowControlsStyle;
	/** 桌面窗口透明效果。 */
	windowTransparency?: boolean;
}

/** 应用级外观配置；工作区背景单独持久化。 */
export type ThemeAppearance = Pick<
	ThemeConfig,
	| 'presetId'
	| 'colors'
	| 'themeMode'
	| 'lightThemeId'
	| 'darkThemeId'
	| 'windowControlsPosition'
	| 'windowControlsStyle'
	| 'windowTransparency'
>;

/** 主题预设：一组完整颜色 + 展示名。 */
export interface ThemePreset {
	id: string;
	label: string;
	description: string;
	colors: Record<ThemeColorKey, string>;
}

/** 官方背景图：静态文件位于 static/backgrounds/（用户自创图片，无版权问题）。 */
export interface OfficialBackground {
	id: string;
	label: string;
	description: string;
	/** 小图预览路径（thumbs 下的压缩缩略图）。 */
	thumbnailPath: string;
	/** 全屏背景图 URL（构建后为 /backgrounds/xxx.webp）。 */
	fullPath: string;
}

/** 内置官方背景列表：官方背景与自定义上传互斥（官方 id 与 data URL 同时只保留一个）。 */
export const OFFICIAL_BACKGROUNDS: readonly OfficialBackground[] = [
	{
		id: 'lowpoly-planet',
		label: '低多边形星球',
		description: '深空悬浮的低多边形微缩世界：蓝海绿洲、小屋与飞行的飞机。',
		thumbnailPath: '/backgrounds/thumbs/lowpoly-planet.webp',
		fullPath: '/backgrounds/lowpoly-planet.webp'
	},
	{
		id: 'hourglass',
		label: '琥珀沙漏',
		description: '极简沙漏置于纯黑背景，琥珀色流沙与圆形光晕，静谧的时间意象。',
		thumbnailPath: '/backgrounds/thumbs/hourglass.webp',
		fullPath: '/backgrounds/hourglass.webp'
	},
	{
		id: 'dark-grid',
		label: '暗色网格',
		description: '深色细线方格铺满全屏，低调科技感，最不影响文字可读性。',
		thumbnailPath: '/backgrounds/thumbs/dark-grid.webp',
		fullPath: '/backgrounds/dark-grid.webp'
	},
	{
		id: 'red-spiral',
		label: '赤红螺旋',
		description: '纯黑底色上的鲜红几何螺旋，极简高饱和，冷静而富有张力。',
		thumbnailPath: '/backgrounds/thumbs/red-spiral.webp',
		fullPath: '/backgrounds/red-spiral.webp'
	},
	{
		id: 'dino-skeleton',
		label: '恐龙骨架',
		description: '深色底上的银灰几何恐龙骨架剪影，极简趣味图标风。',
		thumbnailPath: '/backgrounds/thumbs/dino-skeleton.webp',
		fullPath: '/backgrounds/dino-skeleton.webp'
	}
];

/** 按 id 查找官方背景；不存在返回 undefined。 */
export function findOfficialBackground(id: string): OfficialBackground | undefined {
	return OFFICIAL_BACKGROUNDS.find((bg) => bg.id === id);
}

/** 获取当前生效的背景图 URL（自定义 data URL 优先于官方背景）。 */
export function getEffectiveBackgroundUrl(theme: ThemeConfig): string {
	if (theme.backgroundImage.trim() !== '') {
		return theme.backgroundImage;
	}
	const official = findOfficialBackground(theme.officialBackgroundId);
	return official ? official.fullPath : '';
}

/**
 * CosBox 内置默认主题（The Verge 酸薄荷：近黑画布 + 酸薄荷 + 紫外紫，
 * 与 app.css :root 保持一致）。
 */
export const DEFAULT_THEME_COLORS: Record<ThemeColorKey, string> = {
	bg: '#131313',
	'bg-elevated': '#1a1a1a',
	panel: '#2d2d2d',
	'panel-2': '#232323',
	border: '#313131',
	'border-strong': '#4a4a4a',
	text: '#ffffff',
	'text-dim': '#949494',
	'text-faint': '#6b6b6b',
	accent: '#3cffd0',
	'accent-dim': 'rgba(60, 255, 208, 0.12)',
	'accent-2': '#5200ff',
	ok: '#3cffd0',
	warn: '#f5c542',
	err: '#ff5d5d'
};

/**
 * 内置预设（灵感来自 tmp 下的设计分析）：
 * - Claude：暖奶油画布 + 珊瑚橙 CTA + 深海军蓝表面；
 * - Discord：深靛蓝画布 + Blurple 主色 + 电光绿/品红点缀；
 * - The Verge：近黑画布 + 酸薄荷 + 紫外紫。
 */
export const THEME_PRESETS: readonly ThemePreset[] = [
	{
		id: 'default',
		label: 'CosBox 深色（旧默认）',
		description: '旧版内置深色主题，蓝紫主色。',
		colors: {
			bg: '#0e1016',
			'bg-elevated': '#141821',
			panel: '#171b26',
			'panel-2': '#1d2230',
			border: '#2a3040',
			'border-strong': '#374055',
			text: '#e8eaf1',
			'text-dim': '#9aa3b8',
			'text-faint': '#6b7387',
			accent: '#7c9cff',
			'accent-dim': 'rgba(124, 156, 255, 0.14)',
			'accent-2': '#b18cff',
			ok: '#4ade80',
			warn: '#fbbf24',
			err: '#f87171'
		}
	},
	{
		id: 'claude',
		label: 'Claude 暖奶油',
		description: '暖奶油画布 + 珊瑚橙主色，明亮人文风。',
		colors: {
			bg: '#faf9f5',
			'bg-elevated': '#f5f0e8',
			panel: '#efe9de',
			'panel-2': '#e8e0d2',
			border: '#e6dfd8',
			'border-strong': '#d6cdc0',
			text: '#141413',
			'text-dim': '#3d3d3a',
			'text-faint': '#6c6a64',
			accent: '#cc785c',
			'accent-dim': 'rgba(204, 120, 92, 0.14)',
			'accent-2': '#5db8a6',
			ok: '#5db872',
			warn: '#d4a017',
			err: '#c64545'
		}
	},
	{
		id: 'discord',
		label: 'Discord 深靛蓝',
		description: '深靛蓝画布 + Blurple 主色，游戏感高饱和。',
		colors: {
			bg: '#0a0d3a',
			'bg-elevated': '#141852',
			panel: '#1e2353',
			'panel-2': '#23272a',
			border: '#2c3160',
			'border-strong': '#3a4077',
			text: '#ffffff',
			'text-dim': '#aeb3d8',
			'text-faint': '#7c82ad',
			accent: '#5865f2',
			'accent-dim': 'rgba(88, 101, 242, 0.16)',
			'accent-2': '#35ed7e',
			ok: '#35ed7e',
			warn: '#fbbf24',
			err: '#f87171'
		}
	},
	{
		id: 'verge',
		label: 'The Verge 酸薄荷',
		description: '近黑画布 + 酸薄荷与紫外紫，编辑部霓虹感。',
		colors: {
			bg: '#131313',
			'bg-elevated': '#1a1a1a',
			panel: '#2d2d2d',
			'panel-2': '#232323',
			border: '#313131',
			'border-strong': '#4a4a4a',
			text: '#ffffff',
			'text-dim': '#949494',
			'text-faint': '#6b6b6b',
			accent: '#3cffd0',
			'accent-dim': 'rgba(60, 255, 208, 0.12)',
			'accent-2': '#5200ff',
			ok: '#3cffd0',
			warn: '#f5c542',
			err: '#ff5d5d'
		}
	},
	{
		id: 'light',
		label: '浅色',
		description: '雾白画布 + 白色卡片 + 靛蓝主色，明亮清晰。',
		colors: {
			bg: '#f4f5f8',
			'bg-elevated': '#ffffff',
			panel: '#ffffff',
			'panel-2': '#f0f2f6',
			border: 'rgba(15, 23, 42, 0.08)',
			'border-strong': 'rgba(15, 23, 42, 0.14)',
			text: '#111827',
			'text-dim': '#4b5563',
			'text-faint': '#8b95a7',
			accent: '#6366f1',
			'accent-dim': 'rgba(99, 102, 241, 0.12)',
			'accent-2': '#4f46e5',
			ok: '#059669',
			warn: '#d97706',
			err: '#dc2626'
		}
	}
];

/** 新工作区的默认背景：低多边形星球。 */
export const DEFAULT_WORKSPACE_BACKGROUND: WorkspaceBackground = {
	backgroundImage: '',
	officialBackgroundId: 'lowpoly-planet',
	backgroundOpacity: 1,
	backgroundBlur: 0
};

/** 默认主题配置：跟随系统，默认使用 OpenChamber 浅色/深色主题。 */
export const DEFAULT_THEME_CONFIG: ThemeConfig = {
	presetId: 'openchamber-dark',
	colors: {},
	themeMode: 'system',
	lightThemeId: 'openchamber-light',
	darkThemeId: 'openchamber-dark',
	windowControlsPosition: 'right',
	windowControlsStyle: 'classic',
	windowTransparency: false,
	...DEFAULT_WORKSPACE_BACKGROUND
};

/** 规范化应用级外观配置；缺失的新字段保持缺省，旧预设仍由原 presetId 解析。 */
export function normalizeThemeAppearance(theme: Partial<ThemeConfig> | undefined): ThemeAppearance {
	const mode = theme?.themeMode;
	return {
		presetId: theme?.presetId ?? DEFAULT_THEME_CONFIG.presetId,
		colors: { ...(theme?.colors ?? {}) },
		themeMode: mode === 'system' || mode === 'light' || mode === 'dark' ? mode : undefined,
		lightThemeId: theme?.lightThemeId?.trim() || undefined,
		darkThemeId: theme?.darkThemeId?.trim() || undefined,
		windowControlsPosition:
			theme?.windowControlsPosition === 'left'
				? 'left'
				: DEFAULT_THEME_CONFIG.windowControlsPosition,
		windowControlsStyle:
			theme?.windowControlsStyle === 'traffic-lights'
				? 'traffic-lights'
				: DEFAULT_THEME_CONFIG.windowControlsStyle,
		windowTransparency: theme?.windowTransparency === true
	};
}

/** 从旧版全局主题中提取背景字段，用于首启迁移与缺省值兜底。 */
export function workspaceBackgroundFromTheme(
	theme: Partial<ThemeConfig> | undefined
): WorkspaceBackground {
	return normalizeWorkspaceBackground(theme ?? DEFAULT_THEME_CONFIG);
}

/** 规范化持久化的背景配置，补齐旧数据缺失字段并限制透明度/磨砂范围。 */
export function normalizeWorkspaceBackground(
	background: Partial<WorkspaceBackground> | undefined
): WorkspaceBackground {
	const backgroundImage =
		typeof background?.backgroundImage === 'string' ? background.backgroundImage : '';
	return {
		backgroundImage,
		officialBackgroundId:
			typeof background?.officialBackgroundId === 'string'
				? background.officialBackgroundId
				: backgroundImage !== ''
					? ''
					: DEFAULT_WORKSPACE_BACKGROUND.officialBackgroundId,
		backgroundOpacity: clampOpacity(background?.backgroundOpacity ?? 1),
		backgroundBlur: clampBlur(background?.backgroundBlur ?? 0)
	};
}

/** 把工作区背景合并到全局主题颜色，供设置面板与页面渲染使用。 */
export function withWorkspaceBackground(
	theme: ThemeAppearance,
	background: Partial<WorkspaceBackground> | undefined
): ThemeConfig {
	return {
		...theme,
		colors: { ...theme.colors },
		...normalizeWorkspaceBackground(background)
	};
}

/** 将 OpenChamber 主题 token 映射为 CosBox 现有 CSS token。 */
export function themeDefinitionToColors(theme: ThemeDefinition): Record<ThemeColorKey, string> {
	const { primary, surface, interactive, status } = theme.colors;
	return {
		bg: surface.background,
		'bg-elevated': surface.elevated,
		panel: surface.elevated,
		'panel-2': surface.muted,
		border: interactive.border,
		'border-strong': interactive.borderHover ?? interactive.border,
		text: surface.foreground,
		'text-dim': surface.mutedForeground,
		'text-faint': `color-mix(in srgb, ${surface.mutedForeground} 72%, ${surface.background})`,
		accent: primary.base,
		'accent-dim': primary.muted ?? `color-mix(in srgb, ${primary.base} 14%, transparent)`,
		'accent-2': primary.hover ?? status.info,
		ok: status.success,
		warn: status.warning,
		err: status.error
	};
}

/** 查找 OpenChamber 内置主题定义。 */
export function findThemeDefinition(id: string): ThemeDefinition | undefined {
	return THEME_CATALOG.find((theme) => theme.metadata.id === id);
}

/** 按 id 查找预设；不存在返回 undefined。 */
export function findThemePreset(id: string): ThemePreset | undefined {
	const legacy = THEME_PRESETS.find((preset) => preset.id === id);
	if (legacy !== undefined) {
		return legacy;
	}
	const definition = findThemeDefinition(id);
	if (definition === undefined) {
		return undefined;
	}
	return {
		id: definition.metadata.id,
		label: definition.metadata.name,
		description: definition.metadata.description,
		colors: themeDefinitionToColors(definition)
	};
}

/** 用预设完整颜色构造主题配置（保留背景图设置）。 */
export function themeFromPreset(
	presetId: string,
	base: ThemeConfig = DEFAULT_THEME_CONFIG
): ThemeConfig {
	const preset = findThemePreset(presetId);
	return {
		...base,
		presetId,
		colors: preset ? { ...preset.colors } : {}
	};
}

export interface ResolvedTheme {
	id: string;
	label: string;
	variant: 'light' | 'dark';
	colors: Record<ThemeColorKey, string>;
	definition?: ThemeDefinition;
}

/** 解析当前生效的主题；旧预设与自定义颜色继续兼容。 */
export function resolveThemePalette(theme: ThemeConfig, prefersDark = false): ResolvedTheme {
	const preset = findThemePreset(theme.presetId);
	const hasCustomColors = Object.keys(theme.colors).length > 0;
	if (theme.presetId === 'custom' || (preset === undefined && hasCustomColors)) {
		const colors = { ...DEFAULT_THEME_COLORS, ...theme.colors };
		return {
			id: 'custom',
			label: '自定义',
			variant: isLightColor(colors.bg) ? 'light' : 'dark',
			colors
		};
	}

	const presetVariant = preset ? (isLightColor(preset.colors.bg) ? 'light' : 'dark') : undefined;
	const mode: ThemeMode = theme.themeMode ?? presetVariant ?? 'system';
	const selectedId =
		mode === 'system'
			? prefersDark
				? theme.darkThemeId
				: theme.lightThemeId
			: mode === 'dark'
				? theme.darkThemeId
				: theme.lightThemeId;
	const definition = findThemeDefinition(selectedId ?? theme.presetId);
	if (definition !== undefined) {
		return {
			id: definition.metadata.id,
			label: definition.metadata.name,
			variant: definition.metadata.variant,
			colors: { ...themeDefinitionToColors(definition), ...theme.colors },
			definition
		};
	}

	const fallback = findThemePreset(selectedId ?? theme.presetId) ?? preset ?? THEME_PRESETS[0]!;
	return {
		id: fallback.id,
		label: fallback.label,
		variant: isLightColor(fallback.colors.bg) ? 'light' : 'dark',
		colors: { ...fallback.colors, ...theme.colors }
	};
}

/** 计算主题对应的 CSS 变量映射（`--key` -> value，含背景图层变量）。 */
export function resolveThemeCss(theme: ThemeConfig, prefersDark = false): Record<string, string> {
	const resolved = resolveThemePalette(theme, prefersDark);
	const merged = resolved.colors;
	const vars: Record<string, string> = {};
	for (const [key, value] of Object.entries(merged)) {
		vars[`--${key}`] = value;
	}

	const definition = resolved.definition;
	if (definition !== undefined) {
		const { primary, surface, interactive, status, chat, markdown, syntax } = definition.colors;
		vars['--bg-hover'] =
			interactive.hover ?? `color-mix(in srgb, ${surface.foreground} 7%, transparent)`;
		vars['--overlay'] =
			surface.overlay ?? `color-mix(in srgb, ${surface.background} 62%, transparent)`;
		vars['--on-accent'] = isLightColor(primary.base) ? '#111111' : '#ffffff';
		vars['--info'] = status.info;
		vars['--info-soft'] = `color-mix(in srgb, ${status.info} 14%, transparent)`;
		vars['--danger-soft'] = `color-mix(in srgb, ${status.error} 16%, transparent)`;
		vars['--ok-soft'] = `color-mix(in srgb, ${status.success} 16%, transparent)`;
		vars['--warn-soft'] = `color-mix(in srgb, ${status.warning} 16%, transparent)`;
		vars['--border-1'] = `color-mix(in srgb, ${interactive.border} 62%, transparent)`;
		vars['--border-2'] = `color-mix(in srgb, ${interactive.border} 82%, transparent)`;
		vars['--bubble-user'] =
			chat?.userMessageBackground ?? `color-mix(in srgb, ${primary.base} 20%, ${surface.elevated})`;
		vars['--bubble-user-border'] = `color-mix(in srgb, ${primary.base} 38%, transparent)`;
		vars['--bubble-ai'] = surface.elevated;
		vars['--markdown-link'] = markdown?.link ?? primary.base;
		vars['--syntax-string'] = syntax.base.string;
	}

	if (getEffectiveBackgroundUrl(theme) !== '') {
		// 有背景图时结构面与内容面都保留主题底色，只让背景图部分透出，
		// 避免浅色主题的深色文字直接压在深色背景图上导致不可读。
		vars['--bg-app-header'] = hexToRgba(merged['bg-elevated'], STRUCTURE_SURFACE_ALPHA);
		vars['--bg-app-panel'] = hexToRgba(merged.bg, STRUCTURE_SURFACE_ALPHA);
		vars['--bg-app-surface'] = hexToRgba(merged.panel, CONTENT_SURFACE_ALPHA);
		vars['--bg-app-surface-2'] = hexToRgba(merged['panel-2'], CONTENT_SURFACE_ALPHA);
		vars['--bg-app-surface-3'] = hexToRgba(merged.bg, CONTENT_SURFACE_ALPHA);
	}
	return vars;
}

/** 把主题配置应用到文档（覆盖 :root CSS 变量 + 背景图层变量）。 */
export function applyThemeToDocument(
	theme: ThemeConfig,
	prefersDark = false
): ResolvedTheme | undefined {
	if (typeof document === 'undefined') {
		return undefined;
	}
	const resolved = resolveThemePalette(theme, prefersDark);
	const root = document.documentElement;
	for (const [key, value] of Object.entries(resolveThemeCss(theme, prefersDark))) {
		root.style.setProperty(key, value);
	}
	root.dataset.theme = resolved.variant;
	root.style.colorScheme = resolved.variant;
	// 背景图与透明度直接写到专用图层元素的内联样式：
	// 超长 data URL 存 CSS 变量在部分浏览器会解析失败（表现为背景变黑）。
	const backdrop = document.querySelector<HTMLElement>('.theme-backdrop');
	const bgUrl = getEffectiveBackgroundUrl(theme);
	if (bgUrl !== '') {
		backdrop?.style.setProperty('background-image', `url("${bgUrl}")`);
		backdrop?.style.setProperty('opacity', String(clampOpacity(theme.backgroundOpacity)));
		const blur = clampBlur(theme.backgroundBlur);
		// 模糊时轻微放大，避免磨砂边缘出现透明留白。
		backdrop?.style.setProperty('filter', blur > 0 ? `blur(${blur}px)` : '');
		backdrop?.style.setProperty('transform', blur > 0 ? 'scale(1.04)' : '');
	} else {
		backdrop?.style.removeProperty('background-image');
		backdrop?.style.removeProperty('opacity');
		backdrop?.style.removeProperty('filter');
		backdrop?.style.removeProperty('transform');
		root.style.removeProperty('--bg-app-header');
		root.style.removeProperty('--bg-app-panel');
		root.style.removeProperty('--bg-app-surface');
		root.style.removeProperty('--bg-app-surface-2');
		root.style.removeProperty('--bg-app-surface-3');
	}
	return resolved;
}

/** 判断颜色是否足够明亮（用于切换浅色外观 token）；非 hex 值保守视为深色。 */
function isLightColor(color: string | undefined): boolean {
	if (color === undefined) {
		return false;
	}
	const trimmed = color.trim();
	const full = trimmed.match(/^#([0-9a-f]{6})$/i);
	const short = trimmed.match(/^#([0-9a-f]{3})$/i);
	let value: number;
	if (full !== null) {
		value = parseInt(full[1]!, 16);
	} else if (short !== null) {
		value = parseInt(
			short[1]!
				.split('')
				.map((char) => char + char)
				.join(''),
			16
		);
	} else {
		return false;
	}
	const r = ((value >> 16) & 255) / 255;
	const g = ((value >> 8) & 255) / 255;
	const b = (value & 255) / 255;
	const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
	return luminance > 0.65;
}

/** 规范化背景图透明度（0-1，非法值回退 1）。 */
export function clampOpacity(value: number): number {
	if (!Number.isFinite(value)) {
		return 1;
	}
	return Math.min(1, Math.max(0, value));
}

/** 规范化背景图磨砂程度（0-50 px，非法值回退 0）。 */
export function clampBlur(value: number): number {
	if (!Number.isFinite(value)) {
		return 0;
	}
	return Math.min(50, Math.max(0, Math.round(value)));
}

/** 有背景图时结构面的底色不透明度：保留少量背景透出，同时稳定面板层次。 */
const STRUCTURE_SURFACE_ALPHA = 0.86;

/** 有背景图时内容面的底色不透明度：避免背景噪声影响正文与控件可读性。 */
const CONTENT_SURFACE_ALPHA = 0.92;

/** 把 #rrggbb / #rgb 转为半透明 rgba；非 hex（如自定义 rgba）退化为 transparent。 */
function hexToRgba(color: string, alpha: number): string {
	const trimmed = color.trim();
	const full = trimmed.match(/^#([0-9a-f]{6})$/i);
	if (full !== null) {
		const value = parseInt(full[1]!, 16);
		return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
	}
	const short = trimmed.match(/^#([0-9a-f]{3})$/i);
	if (short !== null) {
		const value = parseInt(short[1]!, 16);
		return `rgba(${((value >> 8) & 15) * 17}, ${((value >> 4) & 15) * 17}, ${(value & 15) * 17}, ${alpha})`;
	}
	return 'transparent';
}
