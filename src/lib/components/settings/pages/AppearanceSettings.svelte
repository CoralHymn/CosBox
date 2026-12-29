<script lang="ts">
	import { untrack } from 'svelte';
	import { THEME_CATALOG, type ThemeDefinition } from '../../../theme/catalog';
	import {
		DEFAULT_THEME_CONFIG,
		OFFICIAL_BACKGROUNDS,
		THEME_PRESETS,
		isLightColor,
		type ThemeColorKey,
		type ThemeConfig,
		type ThemeMode,
		type ThemePreset,
		type WindowControlsPosition,
		type WindowControlsStyle
	} from '../../../theme/theme';
	import Icon from '../../Icon.svelte';
	import SegmentedControl from '../../SegmentedControl.svelte';
	import ThemePreview, { type ThemePreviewPalette } from '../ThemePreview.svelte';

	interface Props {
		theme: ThemeConfig;
		onSaveTheme: (theme: ThemeConfig) => Promise<void>;
	}

	let { theme, onSaveTheme }: Props = $props();

	interface ThemeOption {
		id: string;
		label: string;
		variant: 'light' | 'dark';
		colors: ThemePreviewPalette;
	}

	function legacyThemeOption(preset: ThemePreset): ThemeOption {
		const colors = preset.colors;
		return {
			id: preset.id,
			label: preset.label,
			variant: isLightColor(colors.bg) ? 'light' : 'dark',
			colors: {
				surface: {
					background: colors.bg,
					foreground: colors.text,
					muted: colors['panel-2'],
					mutedForeground: colors['text-dim'],
					elevated: colors['bg-elevated']
				},
				primary: { base: colors.accent },
				interactive: { border: colors.border },
				status: {
					success: colors.ok,
					info: colors['accent-2'],
					error: colors.err,
					warning: colors.warn
				},
				chat: { userMessageBackground: colors['panel-2'] }
			}
		};
	}

	function catalogThemeOption(definition: ThemeDefinition): ThemeOption {
		return {
			id: definition.metadata.id,
			label: themeLabel(definition),
			variant: definition.metadata.variant,
			colors: definition.colors
		};
	}

	const themeOptions = [
		...THEME_CATALOG.map(catalogThemeOption),
		...THEME_PRESETS.map(legacyThemeOption)
	];

	function themeLabel(item: ThemeDefinition): string {
		const suffix = item.metadata.variant === 'dark' ? ' Dark' : ' Light';
		return item.metadata.name.endsWith(suffix)
			? item.metadata.name.slice(0, -suffix.length)
			: item.metadata.name;
	}

	function storedThemeId(variant: 'light' | 'dark'): string {
		const stored = variant === 'light' ? theme.lightThemeId : theme.darkThemeId;
		if (stored !== undefined && stored.trim() !== '') return stored;
		const legacy = THEME_PRESETS.find((preset) => preset.id === theme.presetId);
		if (legacy !== undefined && (isLightColor(legacy.colors.bg) ? 'light' : 'dark') === variant) {
			return legacy.id;
		}
		return variant === 'light'
			? DEFAULT_THEME_CONFIG.lightThemeId!
			: DEFAULT_THEME_CONFIG.darkThemeId!;
	}

	const colorKeys: { key: ThemeColorKey; label: string; rgba?: boolean }[] = [
		{ key: 'bg', label: '页面背景' },
		{ key: 'bg-elevated', label: '顶栏 / 浮层背景' },
		{ key: 'panel', label: '卡片背景' },
		{ key: 'panel-2', label: '次级面板背景' },
		{ key: 'border', label: '边框' },
		{ key: 'border-strong', label: '强调边框' },
		{ key: 'text', label: '正文文字' },
		{ key: 'text-dim', label: '次级文字' },
		{ key: 'text-faint', label: '弱化文字' },
		{ key: 'accent', label: '主色' },
		{ key: 'accent-dim', label: '主色淡背景', rgba: true },
		{ key: 'accent-2', label: '辅助主色' },
		{ key: 'ok', label: '成功' },
		{ key: 'warn', label: '警告' },
		{ key: 'err', label: '错误' }
	];

	let mode = $state<ThemeMode>(untrack(() => theme.themeMode ?? 'system'));
	let lightThemeId = $state(untrack(() => storedThemeId('light')));
	let darkThemeId = $state(untrack(() => storedThemeId('dark')));
	let presetId = $state(untrack(() => theme.presetId));
	let colors = $state<Partial<Record<ThemeColorKey, string>>>(untrack(() => ({ ...theme.colors })));
	let backgroundImage = $state(untrack(() => theme.backgroundImage));
	let officialBackgroundId = $state(untrack(() => theme.officialBackgroundId));
	let backgroundOpacity = $state(untrack(() => theme.backgroundOpacity));
	let backgroundBlur = $state(untrack(() => theme.backgroundBlur));
	let controlsPosition = $state<WindowControlsPosition>(
		untrack(() => theme.windowControlsPosition ?? 'right')
	);
	let controlsStyle = $state<WindowControlsStyle>(
		untrack(() => theme.windowControlsStyle ?? 'classic')
	);
	let windowTransparency = $state(untrack(() => theme.windowTransparency === true));
	let variant = $state<'light' | 'dark'>(
		untrack(() =>
			mode === 'light'
				? 'light'
				: mode === 'dark'
					? 'dark'
					: (themeOptions.find((item) => item.id === presetId)?.variant ?? 'dark')
		)
	);
	let query = $state('');
	let busy = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);

	const positionOptions = [
		{ value: 'left', label: '左侧' },
		{ value: 'right', label: '右侧' }
	];
	const styleOptions = [
		{ value: 'classic', label: '经典' },
		{ value: 'traffic-lights', label: '红绿灯' }
	];

	const lightThemes = $derived(themeOptions.filter((item) => item.variant === 'light'));
	const darkThemes = $derived(themeOptions.filter((item) => item.variant === 'dark'));
	const selectedLight = $derived(
		lightThemes.find((item) => item.id === lightThemeId) ?? lightThemes[0]!
	);
	const selectedDark = $derived(
		darkThemes.find((item) => item.id === darkThemeId) ?? darkThemes[0]!
	);
	const filteredThemes = $derived.by(() => {
		const needle = query.trim().toLowerCase();
		const source = variant === 'light' ? lightThemes : darkThemes;
		if (needle === '') return source;
		const rank = (name: string) => {
			if (name.startsWith(needle)) return 0;
			if (name.split(/[\s()\-_]+/).some((word) => word.startsWith(needle))) return 1;
			return name.includes(needle) ? 2 : -1;
		};
		return source
			.map((item) => ({ item, rank: rank(item.label.toLowerCase()) }))
			.filter((entry) => entry.rank >= 0)
			.sort((a, b) => a.rank - b.rank)
			.map((entry) => entry.item);
	});

	$effect(() => {
		mode = theme.themeMode ?? 'system';
		lightThemeId = storedThemeId('light');
		darkThemeId = storedThemeId('dark');
		presetId = theme.presetId;
		colors = { ...theme.colors };
		backgroundImage = theme.backgroundImage;
		officialBackgroundId = theme.officialBackgroundId;
		backgroundOpacity = theme.backgroundOpacity;
		backgroundBlur = theme.backgroundBlur;
		controlsPosition = theme.windowControlsPosition ?? 'right';
		controlsStyle = theme.windowControlsStyle ?? 'classic';
		windowTransparency = theme.windowTransparency === true;
		if (mode !== 'system') variant = mode;
	});

	function buildDraft(): ThemeConfig {
		return {
			presetId,
			colors: { ...colors },
			themeMode: mode,
			lightThemeId,
			darkThemeId,
			windowControlsPosition: controlsPosition,
			windowControlsStyle: controlsStyle,
			windowTransparency,
			backgroundImage,
			officialBackgroundId,
			backgroundOpacity,
			backgroundBlur
		};
	}

	let saveChain = Promise.resolve();
	let pendingSaves = 0;
	function persist(): void {
		const draft = buildDraft();
		pendingSaves += 1;
		busy = true;
		saveChain = saveChain
			.then(() => onSaveTheme(draft))
			.catch(() => {})
			.finally(() => {
				pendingSaves -= 1;
				busy = pendingSaves > 0;
			});
	}

	function selectMode(next: ThemeMode): void {
		mode = next;
		if (next !== 'system') variant = next;
		persist();
	}

	function selectVariant(next: 'light' | 'dark'): void {
		variant = next;
	}

	function selectTheme(item: ThemeOption): void {
		presetId = item.id;
		colors = {};
		if (item.variant === 'light') lightThemeId = item.id;
		else darkThemeId = item.id;
		persist();
	}

	function setColor(key: ThemeColorKey, value: string): void {
		presetId = 'custom';
		colors = { ...colors, [key]: value.trim() };
		persist();
	}

	function selectOfficialBackground(id: string): void {
		officialBackgroundId = officialBackgroundId === id ? '' : id;
		backgroundImage = '';
		persist();
	}

	async function pickBackground(): Promise<void> {
		const file = fileInput?.files?.[0];
		if (file === undefined) return;
		const dataUrl = await new Promise<string>((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result));
			reader.onerror = reject;
			reader.readAsDataURL(file);
		});
		officialBackgroundId = '';
		backgroundImage = dataUrl;
		persist();
	}

	function removeBackground(): void {
		officialBackgroundId = '';
		backgroundImage = '';
		persist();
	}

	function resetTheme(): void {
		mode = DEFAULT_THEME_CONFIG.themeMode ?? 'system';
		lightThemeId = DEFAULT_THEME_CONFIG.lightThemeId!;
		darkThemeId = DEFAULT_THEME_CONFIG.darkThemeId!;
		presetId = DEFAULT_THEME_CONFIG.presetId;
		colors = {};
		backgroundImage = DEFAULT_THEME_CONFIG.backgroundImage;
		officialBackgroundId = DEFAULT_THEME_CONFIG.officialBackgroundId;
		backgroundOpacity = DEFAULT_THEME_CONFIG.backgroundOpacity;
		backgroundBlur = DEFAULT_THEME_CONFIG.backgroundBlur;
		controlsPosition = DEFAULT_THEME_CONFIG.windowControlsPosition ?? 'right';
		controlsStyle = DEFAULT_THEME_CONFIG.windowControlsStyle ?? 'classic';
		windowTransparency = DEFAULT_THEME_CONFIG.windowTransparency === true;
		persist();
	}

	function toHex(value: string | undefined): string {
		const match = value?.match(/^#([\da-f]{6})$/i);
		return match === null || match === undefined ? '#000000' : `#${match[1]}`;
	}
</script>

<div class="appearance-page">
	<section class="appearance-section" data-settings-item="appearance.color-mode">
		<h2 class="section-title">颜色模式</h2>
		<SegmentedControl
			class="mode-grid"
			value={mode}
			label="颜色模式"
			equalWidth
			variant="cards"
			options={[
				{
					value: 'system',
					label: '跟随系统',
					content: modeContent
				},
				{ value: 'light', label: '浅色', content: modeContent },
				{ value: 'dark', label: '深色', content: modeContent }
			]}
			onChange={(next) => selectMode(next as ThemeMode)}
		/>
	</section>

	<section class="appearance-section" data-settings-item="theme.preset">
		<div class="section-head">
			<h2 class="section-title">主题</h2>
			<div class="theme-tools">
				<SegmentedControl
					class="variant-tabs"
					value={variant}
					label="主题明暗"
					options={[
						{
							value: 'light',
							label: '浅色',
							content: variantContent
						},
						{
							value: 'dark',
							label: '深色',
							content: variantContent
						}
					]}
					onChange={(next) => selectVariant(next as 'light' | 'dark')}
				/>
				<label class="theme-search">
					<Icon name="search" size={14} />
					<input bind:value={query} placeholder="搜索主题" aria-label="搜索主题" />
				</label>
			</div>
		</div>
		<div class="theme-grid" role="listbox" aria-label="主题目录">
			{#each filteredThemes as item (item.id)}
				<button
					type="button"
					class="theme-row"
					class:selected={(variant === 'light' ? lightThemeId : darkThemeId) === item.id}
					role="option"
					aria-selected={(variant === 'light' ? lightThemeId : darkThemeId) === item.id}
					onclick={() => selectTheme(item)}
				>
					<span
						class="theme-swatch"
						style={`background:${item.colors.surface.background};--swatch-accent:${item.colors.primary.base}`}
					></span>
					<span class="theme-name">{item.label}</span>
					{#if (variant === 'light' ? lightThemeId : darkThemeId) === item.id}
						<span class="selected-dot" aria-hidden="true"></span>
					{/if}
				</button>
			{:else}
				<p class="empty-themes">没有匹配的主题</p>
			{/each}
		</div>
	</section>

	<section class="appearance-section" data-settings-item="appearance.window">
		<h2 class="section-title">窗口</h2>
		<div class="window-grid">
			<div class="setting-field">
				<div class="setting-label">窗口控制位置</div>
				<SegmentedControl
					class="chip-group"
					value={controlsPosition}
					label="窗口控制位置"
					options={positionOptions}
					onChange={(next) => {
						controlsPosition = next as WindowControlsPosition;
						persist();
					}}
				/>
			</div>
			<div class="setting-field">
				<div class="setting-label">窗口控制样式</div>
				<SegmentedControl
					class="chip-group"
					value={controlsStyle}
					label="窗口控制样式"
					options={styleOptions}
					onChange={(next) => {
						controlsStyle = next as WindowControlsStyle;
						persist();
					}}
				/>
			</div>
		</div>
		<label class="toggle-row">
			<span>窗口透明效果</span>
			<input
				type="checkbox"
				checked={windowTransparency}
				onchange={(event) => {
					windowTransparency = event.currentTarget.checked;
					persist();
				}}
			/>
		</label>
	</section>

	<section class="appearance-section" data-settings-item="theme.background">
		<h2 class="section-title">背景</h2>
		<div class="background-grid">
			{#each OFFICIAL_BACKGROUNDS as item (item.id)}
				<button
					type="button"
					class="background-card"
					class:selected={officialBackgroundId === item.id}
					aria-pressed={officialBackgroundId === item.id}
					onclick={() => selectOfficialBackground(item.id)}
				>
					<img src={item.thumbnailPath} alt="" loading="lazy" />
					<span>{item.label}</span>
				</button>
			{/each}
		</div>
		<div class="background-actions">
			<button class="quiet-button" type="button" onclick={() => fileInput?.click()}>
				{backgroundImage === '' ? '选择背景图' : '更换背景图'}
			</button>
			{#if backgroundImage !== '' || officialBackgroundId !== ''}
				<button class="quiet-button danger" type="button" onclick={removeBackground}>
					移除背景图
				</button>
			{/if}
			<input bind:this={fileInput} type="file" accept="image/*" hidden onchange={pickBackground} />
		</div>
		{#if backgroundImage !== '' || officialBackgroundId !== ''}
			<div class="range-grid">
				<label>
					<span>背景图透明度 {Math.round(backgroundOpacity * 100)}%</span>
					<input
						type="range"
						min="0"
						max="100"
						value={Math.round(backgroundOpacity * 100)}
						oninput={(event) => {
							backgroundOpacity = Number(event.currentTarget.value) / 100;
							persist();
						}}
					/>
				</label>
				<label>
					<span>磨砂程度 {backgroundBlur}px</span>
					<input
						type="range"
						min="0"
						max="50"
						value={backgroundBlur}
						oninput={(event) => {
							backgroundBlur = Number(event.currentTarget.value);
							persist();
						}}
					/>
				</label>
			</div>
		{/if}
	</section>

	<details class="advanced-colors" data-settings-item="theme.custom">
		<summary>高级颜色</summary>
		<div class="color-grid">
			{#each colorKeys as item (item.key)}
				<label class="color-field">
					<span>{item.label}</span>
					<span class="color-input-row">
						{#if !item.rgba}
							<input
								type="color"
								value={toHex(colors[item.key])}
								oninput={(event) => setColor(item.key, event.currentTarget.value)}
							/>
						{/if}
						<input
							class="text-input"
							value={colors[item.key] ?? ''}
							placeholder={item.rgba ? 'rgba(…)' : '#rrggbb'}
							onchange={(event) => setColor(item.key, event.currentTarget.value)}
						/>
					</span>
				</label>
			{/each}
		</div>
	</details>

	<div class="appearance-footer">
		<button class="quiet-button" type="button" onclick={resetTheme} disabled={busy}>
			恢复默认主题
		</button>
		{#if busy}<span class="muted">保存中…</span>{/if}
	</div>
</div>

{#snippet variantContent(value: string)}
	{#if value === 'light'}
		<Icon name="sun" size={13} />浅色
	{:else}
		<Icon name="moon" size={13} />深色
	{/if}
{/snippet}

{#snippet modeContent(value: string)}
	<span class="mode-card">
		<span class="mode-preview">
			{#if value === 'light'}
				<ThemePreview theme={selectedLight} />
			{:else if value === 'dark'}
				<ThemePreview theme={selectedDark} />
			{:else}
				<ThemePreview theme={selectedDark} splitWith={selectedLight} />
			{/if}
		</span>
		<span class="mode-label">
			{#if value === 'light'}
				<Icon name="sun" size={14} />浅色
			{:else if value === 'dark'}
				<Icon name="moon" size={14} />深色
			{:else}
				<Icon name="sliders" size={14} />跟随系统
			{/if}
		</span>
	</span>
{/snippet}

<style>
	.appearance-page {
		width: min(840px, 100%);
		margin: 0 auto;
		padding: 24px 40px 48px;
	}

	.appearance-section {
		padding-top: 40px;
	}

	.appearance-section:first-child {
		padding-top: 0;
	}

	.section-title {
		margin: 0 0 16px;
		color: var(--text-1);
		font-size: 14px;
		font-weight: 600;
	}

	.section-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 16px;
	}

	.section-head .section-title {
		margin-bottom: 0;
	}

	.mode-card {
		display: block;
		width: 100%;
		color: inherit;
		text-align: center;
	}

	.mode-preview {
		display: block;
		overflow: hidden;
		border-radius: 8px;
	}

	.mode-label {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		padding-top: 7px;
		font-size: 12px;
		font-weight: 500;
	}

	.theme-tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.theme-search {
		display: flex;
		align-items: center;
		gap: 7px;
		width: 224px;
		min-height: 34px;
		padding: 0 10px;
		border: 1px solid var(--border-1);
		border-radius: 9px;
		background: var(--bg-app-surface-2, var(--surface-popover));
		color: var(--text-3);
	}

	.theme-search:focus-within {
		border-color: var(--accent);
	}

	.theme-search input {
		width: 100%;
		min-width: 0;
		border: none;
		outline: none;
		background: transparent;
		color: var(--text-1);
		font-size: 12px;
	}

	.theme-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 2px 8px;
		max-height: 328px;
		overflow-y: auto;
		padding: 4px;
		border-radius: 12px;
		background: color-mix(in srgb, var(--text-1) 3%, transparent);
	}

	.theme-row {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
		height: 36px;
		padding: 0 8px;
		border: none;
		border-radius: 7px;
		background: transparent;
		color: var(--text-2);
		font-size: 12px;
		text-align: left;
	}

	.theme-row:hover {
		background: var(--bg-hover);
		color: var(--text-1);
	}

	.theme-row.selected {
		background: var(--accent-dim);
		color: var(--text-1);
	}

	.theme-swatch {
		position: relative;
		width: 20px;
		height: 20px;
		flex: none;
		border-radius: 6px;
		box-shadow: inset 0 0 0 1px rgba(127, 127, 127, 0.28);
	}

	.theme-swatch::after {
		content: '';
		position: absolute;
		right: 4px;
		bottom: 4px;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--swatch-accent);
	}

	.theme-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.selected-dot {
		width: 6px;
		height: 6px;
		flex: none;
		border-radius: 50%;
		background: var(--accent);
	}

	.empty-themes {
		grid-column: 1 / -1;
		margin: 0;
		padding: 28px 12px;
		color: var(--text-3);
		font-size: 12px;
		text-align: center;
	}

	.window-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 24px;
	}

	.setting-label {
		margin-bottom: 8px;
		color: var(--text-1);
		font-size: 12px;
		font-weight: 500;
	}

	.toggle-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		margin-top: 20px;
		color: var(--text-1);
		font-size: 12px;
	}

	.toggle-row input {
		width: 34px;
		height: 18px;
		accent-color: var(--accent);
	}

	.background-grid {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 8px;
	}

	.background-card {
		min-width: 0;
		padding: 0;
		overflow: hidden;
		border: 2px solid transparent;
		border-radius: 10px;
		background: var(--bg-app-surface-2, var(--surface-popover));
		color: var(--text-2);
		font-size: 11px;
		text-align: left;
	}

	.background-card.selected {
		border-color: var(--accent);
		color: var(--text-1);
	}

	.background-card img {
		display: block;
		width: 100%;
		aspect-ratio: 16 / 10;
		object-fit: cover;
	}

	.background-card span {
		display: block;
		padding: 6px 7px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.background-actions,
	.appearance-footer {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: 12px;
	}

	.quiet-button {
		min-height: 32px;
		padding: 5px 10px;
		border: 1px solid var(--border-1);
		border-radius: 8px;
		background: transparent;
		color: var(--text-2);
		font-size: 12px;
	}

	.quiet-button:hover {
		background: var(--bg-hover);
		color: var(--text-1);
	}

	.quiet-button.danger {
		color: var(--err);
	}

	.range-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 24px;
		margin-top: 16px;
	}

	.range-grid label {
		display: flex;
		flex-direction: column;
		gap: 8px;
		color: var(--text-2);
		font-size: 12px;
	}

	.range-grid input {
		width: 100%;
		accent-color: var(--accent);
	}

	.advanced-colors {
		margin-top: 40px;
		padding-top: 24px;
		border-top: 1px solid var(--border-1);
	}

	.advanced-colors summary {
		cursor: pointer;
		color: var(--text-1);
		font-size: 14px;
		font-weight: 600;
	}

	.color-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
		margin-top: 16px;
	}

	.color-field {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
		color: var(--text-2);
		font-size: 11px;
	}

	.color-input-row {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}

	.color-input-row input[type='color'] {
		width: 30px;
		height: 30px;
		flex: none;
		padding: 2px;
		border: 1px solid var(--border-1);
		border-radius: 7px;
		background: transparent;
	}

	.text-input {
		width: 100%;
		min-width: 0;
		height: 30px;
		padding: 0 8px;
		border: 1px solid var(--border-1);
		border-radius: 7px;
		outline: none;
		background: var(--bg-app-surface-2, var(--surface-popover));
		color: var(--text-1);
		font-size: 11px;
	}

	.text-input:focus {
		border-color: var(--accent);
	}

	.muted {
		color: var(--text-3);
		font-size: 12px;
	}

	@media (max-width: 900px) {
		.appearance-page {
			padding-inline: 24px;
		}

		.background-grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	@media (max-width: 640px) {
		.appearance-page {
			padding: 18px 16px 36px;
		}

		.mode-card {
			padding: 4px 4px 3px;
		}

		.mode-label {
			gap: 4px;
			font-size: 11px;
		}

		.theme-tools,
		.theme-search {
			width: 100%;
		}

		.theme-grid,
		.window-grid,
		.range-grid {
			grid-template-columns: 1fr;
		}

		.theme-grid {
			max-height: none;
		}

		.background-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.color-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
