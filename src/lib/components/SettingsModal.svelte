<script lang="ts">
	import { onMount } from 'svelte';
	import { X } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import { SETTINGS_GROUPS, SETTINGS_SECTIONS, type SettingsSectionId } from '../nav';
	import Icon from './Icon.svelte';
	import SettingsPanel from './SettingsPanel.svelte';
	import type { AppProfile } from '../stores/settings.svelte';
	import type { LlmConfig } from '../llm/types';
	import type { SyncSettings } from '../sync/types';
	import type { SyncConflictChoice, SyncResult } from '../sync/sync-service';
	import type { ThemeConfig } from '../theme/theme';
	import type { FetchedModel } from '../llm/model-service';
	import { pushOverlay, type OverlayHandle } from '../utils/overlay-stack';

	interface Props {
		section: SettingsSectionId;
		onSelectSection: (section: SettingsSectionId) => void;
		onClose: () => void;
		workspaceName: string;
		/** 设置浮层右上角的工作区入口：打开真实工作区管理弹层。 */
		onManageWorkspace: () => void;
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
		onAutoSaveConfig: (config: LlmConfig) => Promise<void>;
		onTestSync: (draft: SyncSettings) => Promise<SyncResult>;
		onSyncNow: () => Promise<SyncResult>;
		onResolveSyncConflict: (choice: SyncConflictChoice) => Promise<SyncResult>;
		onFetchModels: (draft: LlmConfig) => Promise<FetchedModel[]>;
		onTestConnection: (draft: LlmConfig) => Promise<void>;
		onExportWorkspace: () => void;
		onImportWorkspace: (file: File) => Promise<void>;
		/** 监控分组内容（真实指标面板）。 */
		monitor: Snippet;
	}

	let {
		section,
		onSelectSection,
		onClose,
		workspaceName,
		onManageWorkspace,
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
		monitor
	}: Props = $props();

	let query = $state('');
	let searchInput = $state<HTMLInputElement | null>(null);
	let dialogEl = $state<HTMLDivElement | null>(null);
	let overlay: OverlayHandle | null = null;

	const current = $derived(
		SETTINGS_SECTIONS.find((item) => item.id === section) ?? SETTINGS_SECTIONS[0]!
	);

	/** 按真实分组元信息（标题 / 描述 / 所属分组）过滤设置导航。 */
	const filteredGroups = $derived.by(() => {
		const q = query.trim().toLowerCase();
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

	const matchedCount = $derived(
		filteredGroups.reduce((count, group) => count + group.items.length, 0)
	);

	function focusableItems(): HTMLElement[] {
		if (dialogEl === null) {
			return [];
		}
		return Array.from(
			dialogEl.querySelectorAll<HTMLElement>(
				'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
			)
		).filter((el) => el.offsetParent !== null || el === document.activeElement);
	}

	function trapFocus(event: KeyboardEvent): void {
		if (dialogEl === null) {
			return;
		}
		const items = focusableItems();
		if (items.length === 0) {
			event.preventDefault();
			return;
		}
		const first = items[0]!;
		const last = items[items.length - 1]!;
		const active = document.activeElement;
		if (event.shiftKey) {
			if (active === first || !dialogEl.contains(active)) {
				event.preventDefault();
				last.focus();
			}
		} else if (active === last || !dialogEl.contains(active)) {
			event.preventDefault();
			first.focus();
		}
	}

	function onSearchKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			if (query !== '') {
				query = '';
				searchInput?.focus();
				return;
			}
			if (overlay === null || overlay.isTop()) {
				onClose();
			}
			return;
		}
		if (event.key === 'Enter') {
			const matches = filteredGroups.flatMap((group) => group.items);
			if (matches.length === 1) {
				event.preventDefault();
				onSelectSection(matches[0]!.id);
			}
		}
	}

	onMount(() => {
		const handle = pushOverlay();
		overlay = handle;
		const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		// 打开后聚焦搜索框；Tab 在弹窗内循环，ESC 只关闭最上层。
		searchInput?.focus();
		const onKeydown = (event: KeyboardEvent): void => {
			if (overlay === null || !overlay.isTop()) {
				return;
			}
			if (event.key === 'Tab') {
				trapFocus(event);
				return;
			}
			if (event.key !== 'Escape') {
				return;
			}
			const target = event.target as HTMLElement | null;
			// 输入框 / 下拉候选里的 Esc 由控件自行处理（例如关闭模型候选），不关闭整个设置浮层。
			if (target?.closest('input, textarea, select, [role="combobox"]')) {
				return;
			}
			if (document.querySelector('.combobox-popup') !== null) {
				return;
			}
			event.preventDefault();
			onClose();
		};
		window.addEventListener('keydown', onKeydown);
		return () => {
			window.removeEventListener('keydown', onKeydown);
			handle.dispose();
			if (overlay === handle) {
				overlay = null;
			}
			if (previousFocus !== null && previousFocus.isConnected) {
				previousFocus.focus();
			}
		};
	});
</script>

<div
	class="settings-overlay open"
	role="presentation"
	onclick={(event) => {
		if (event.target === event.currentTarget) {
			onClose();
		}
	}}
>
	<div class="settings-modal" role="dialog" aria-modal="true" aria-label="设置" bind:this={dialogEl}>
		<aside class="sm-sidebar">
			<div class="sm-search">
				<Icon name="search" size={14} />
				<input
					bind:this={searchInput}
					bind:value={query}
					placeholder="搜索设置"
					aria-label="搜索设置"
					autocomplete="off"
					spellcheck="false"
					onkeydown={onSearchKeydown}
				/>
				{#if query !== ''}
					<span class="sm-search-count" aria-label={`${matchedCount} 个匹配分组`}>{matchedCount}</span>
				{/if}
			</div>
			<div class="sm-nav-scroll">
				{#if filteredGroups.length === 0}
					<div class="sm-empty" role="status">
						<strong>没有匹配的设置分组</strong>
						<span>试试「模型」「主题」「工作区」等关键词。</span>
					</div>
				{:else}
					{#each filteredGroups as group (group.label)}
						<div class="sm-group-label">{group.label}</div>
						{#each group.items as item (item.id)}
							<button
								class="settings-nav-btn"
								class:active={section === item.id}
								data-section={item.id}
								aria-current={section === item.id ? 'true' : undefined}
								onclick={() => onSelectSection(item.id)}
							>
								<Icon name={item.icon} size={15} />
								<span>{item.label}</span>
							</button>
						{/each}
					{/each}
				{/if}
			</div>
		</aside>
		<div class="sm-main">
			<div class="sm-topbar">
				<div class="sm-section-heading">
					<span class="sm-section-kicker">{current.label}</span>
					<span class="sm-section-desc">{current.desc}</span>
				</div>
				<div class="sm-topbar-actions">
					<button
						type="button"
						class="sm-ws-chip"
						title="管理工作区"
						aria-label="管理工作区"
						onclick={onManageWorkspace}
					>
						<Icon name="layers" size={13} />
						<span class="sm-ws-chip-name">{workspaceName || '工作区'}</span>
						<Icon name="chevron-down" size={12} />
					</button>
					<button
						class="sm-close-btn"
						aria-label="关闭设置"
						title="关闭设置 (ESC)"
						onclick={onClose}
					>
						<X size={16} />
					</button>
				</div>
			</div>
			<div class="sm-body">
				{#if section === 'monitor'}
					{@render monitor()}
				{:else}
					<SettingsPanel
						{config}
						{profile}
						{developerMode}
						{syncSettings}
						{syncConflict}
						{theme}
						{onSaveConfig}
						{onSaveProfile}
						{onSaveDeveloperMode}
						{onSaveSync}
						{onSaveTheme}
						{onAutoSaveConfig}
						{onTestSync}
						{onSyncNow}
						{onResolveSyncConflict}
						{onFetchModels}
						{onTestConnection}
						{onExportWorkspace}
						{onImportWorkspace}
						{section}
					/>
				{/if}
			</div>
		</div>
	</div>
</div>
