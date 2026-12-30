<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { X } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import { SETTINGS_GROUPS, type SettingsSectionId } from '../nav';
	import Icon from './Icon.svelte';
	import NewBadge from './NewBadge.svelte';
	import SettingsPanel from './SettingsPanel.svelte';
	import SettingsSearch from './settings/SettingsSearch.svelte';
	import ProfileSettings from './settings/pages/ProfileSettings.svelte';
	import AboutSettings from './settings/pages/AboutSettings.svelte';
	import WebSearchSettings from './settings/pages/WebSearchSettings.svelte';
	import DataBankSettings from './settings/pages/DataBankSettings.svelte';
	import type { DataBankStore } from '../stores/data-bank.svelte';
	import AppearanceSettings from './settings/pages/AppearanceSettings.svelte';
	import type { SettingsSearchItem } from '../settings/search';
	import type { AppProfile } from '../stores/settings.svelte';
	import type { LlmConfig } from '../llm/types';
	import type { SyncSettings } from '../sync/types';
	import type { SyncConflictChoice, SyncResult } from '../sync/sync-service';
	import type { ThemeConfig } from '../theme/theme';
	import type { FetchedModel } from '../llm/model-service';
	import { pushOverlay, type OverlayHandle } from '../utils/overlay-stack';
	import { confirmNewBadgeSection, initializeNewBadges } from '../settings/new-badges';

	interface Props {
		section: SettingsSectionId;
		onSelectSection: (section: SettingsSectionId) => void;
		onClose: () => void;
		workspaceName: string;
		onManageWorkspace: () => void;
		config: LlmConfig;
		dataBank: DataBankStore;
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
		statistics: Snippet;
	}

	let {
		section,
		onSelectSection,
		onClose,
		workspaceName,
		onManageWorkspace,
		config,
		dataBank,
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
		statistics
	}: Props = $props();

	let search: SettingsSearch | null = $state(null);
	let dialogEl = $state<HTMLDivElement | null>(null);
	let overlay: OverlayHandle | null = null;

	$effect(() => {
		confirmNewBadgeSection(section);
	});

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

	async function highlightAnchor(id: string): Promise<void> {
		await tick();
		requestAnimationFrame(() => {
			const target = dialogEl?.querySelector<HTMLElement>(`[data-settings-item="${id}"]`);
			if (target === undefined || target === null) {
				return;
			}
			target.scrollIntoView({ behavior: 'smooth', block: 'center' });
			target.classList.remove('settings-highlight');
			void target.offsetWidth;
			target.classList.add('settings-highlight');
			window.setTimeout(() => target.classList.remove('settings-highlight'), 1700);
		});
	}

	async function handleSearchSelect(item: SettingsSearchItem): Promise<void> {
		onSelectSection(item.section);
		await highlightAnchor(item.id);
	}

	onMount(() => {
		initializeNewBadges();
		const handle = pushOverlay();
		overlay = handle;
		const previousFocus =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;
		search?.focus();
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
	<div
		class="settings-modal"
		role="dialog"
		aria-modal="true"
		aria-label="设置"
		bind:this={dialogEl}
	>
		<aside class="sm-sidebar">
			<SettingsSearch
				bind:this={search}
				onSelect={(item) => void handleSearchSelect(item)}
				onEscape={onClose}
			/>
			<div class="sm-nav-scroll">
				{#each SETTINGS_GROUPS as group (group.label)}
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
							{#if item.id === 'data-bank'}
								<NewBadge anchor="settings.data-bank" scope="page" />
							{/if}
						</button>
					{/each}
				{/each}
			</div>
		</aside>
		<div class="sm-main">
			<div class="sm-topbar">
				<div class="sm-topbar-spacer"></div>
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
				{#if section === 'profile'}
					<ProfileSettings {profile} {developerMode} {onSaveProfile} {onSaveDeveloperMode} />
				{:else if section === 'about'}
					<AboutSettings />
				{:else if section === 'websearch'}
					<WebSearchSettings {config} {onAutoSaveConfig} />
				{:else if section === 'data-bank'}
					<DataBankSettings store={dataBank} />
				{:else if section === 'theme'}
					<div class="appearance-settings-page">
						<AppearanceSettings {theme} {onSaveTheme} />
					</div>
				{:else if section === 'monitor'}
					<div class="legacy-settings-page">{@render statistics()}</div>
				{:else}
					<div class="legacy-settings-page">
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
					</div>
				{/if}
			</div>
		</div>
	</div>
</div>

<style>
	.settings-modal {
		width: min(1200px, 100%);
		height: min(900px, 100%);
	}

	.sm-sidebar {
		width: 280px;
		padding: 14px 12px;
	}

	.sm-nav-scroll {
		margin-top: 10px;
	}

	.sm-topbar-spacer {
		flex: 1;
	}

	.sm-body {
		padding: 0;
	}

	.legacy-settings-page {
		min-height: 100%;
		padding: 14px 22px 26px;
	}

	.appearance-settings-page {
		min-height: 100%;
	}

	:global(.settings-highlight) {
		animation: settings-flash 1.6s ease-out;
		border-radius: 8px;
	}

	@keyframes settings-flash {
		0%,
		32% {
			background: color-mix(in srgb, var(--accent) 16%, transparent);
			box-shadow: 0 0 0 6px color-mix(in srgb, var(--accent) 16%, transparent);
		}
		100% {
			background: transparent;
			box-shadow: 0 0 0 6px transparent;
		}
	}

	@media (max-width: 768px) {
		.settings-modal {
			width: 100%;
			height: 100dvh;
			border: 0;
			border-radius: 0;
		}

		.sm-sidebar {
			width: 100%;
			border-right: 0;
		}

		.legacy-settings-page {
			padding: 12px 16px 28px;
		}
	}
</style>
