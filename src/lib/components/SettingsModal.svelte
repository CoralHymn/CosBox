<script lang="ts">
	import { X } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import { SETTINGS_GROUPS, SETTINGS_SECTIONS, type SettingsSectionId } from '../nav';
	import Icon from './Icon.svelte';
	import SettingsPanel from './SettingsPanel.svelte';
	import type { AppProfile } from '../stores/settings.svelte';
	import type { LlmConfig } from '../llm/types';
	import type { SyncSettings } from '../sync/types';
	import type { SyncResult } from '../sync/sync-service';
	import type { ThemeConfig } from '../theme/theme';
	import type { FetchedModel } from '../llm/model-service';

	interface Props {
		section: SettingsSectionId;
		onSelectSection: (section: SettingsSectionId) => void;
		onClose: () => void;
		workspaceName: string;
		config: LlmConfig;
		profile: AppProfile;
		developerMode: boolean;
		syncSettings: SyncSettings;
		theme: ThemeConfig;
		onSaveConfig: (config: LlmConfig) => Promise<void>;
		onSaveProfile: (profile: AppProfile) => Promise<void>;
		onSaveDeveloperMode: (enabled: boolean) => Promise<void>;
		onSaveSync: (settings: SyncSettings) => Promise<void>;
		onSaveTheme: (theme: ThemeConfig) => Promise<void>;
		onAutoSaveConfig: (config: LlmConfig) => Promise<void>;
		onTestSync: (draft: SyncSettings) => Promise<SyncResult>;
		onSyncNow: () => Promise<SyncResult>;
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
		config,
		profile,
		developerMode,
		syncSettings,
		theme,
		onSaveConfig,
		onSaveProfile,
		onSaveDeveloperMode,
		onSaveSync,
		onSaveTheme,
		onAutoSaveConfig,
		onTestSync,
		onSyncNow,
		onFetchModels,
		onTestConnection,
		onExportWorkspace,
		onImportWorkspace,
		monitor
	}: Props = $props();

	const current = $derived(SETTINGS_SECTIONS.find((item) => item.id === section) ?? SETTINGS_SECTIONS[0]!);

	$effect(() => {
		const onKeydown = (event: KeyboardEvent): void => {
			if (event.key !== 'Escape') {
				return;
			}
			const target = event.target as HTMLElement | null;
			// 输入框/下拉候选里的 Esc 只关闭候选，不关闭整个设置浮层。
			if (
				target?.closest('input, textarea, select, [role="combobox"]') !== null &&
				target?.closest('input, textarea, select, [role="combobox"]') !== undefined
			) {
				return;
			}
			if (document.querySelector('.combobox-popup') !== null) {
				return;
			}
			onClose();
		};
		window.addEventListener('keydown', onKeydown);
		return () => window.removeEventListener('keydown', onKeydown);
	});
</script>

<div class="settings-overlay open" role="presentation" onclick={(event) => {
	if (event.target === event.currentTarget) {
		onClose();
	}
}}>
	<div class="settings-modal" role="dialog" aria-label="设置">
		<aside class="sm-sidebar">
			<div class="sm-sidebar-head">
				<span class="sm-sidebar-title">设置</span>
				<span class="sm-ws-chip" title="当前工作区">
					<Icon name="layers" size={13} />
					<span>{workspaceName}</span>
				</span>
			</div>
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
						</button>
					{/each}
				{/each}
			</div>
		</aside>
		<div class="sm-main">
			<div class="sm-topbar">
				<div class="sm-section-heading">
					<span class="sm-section-kicker">{current.label}</span>
					<span class="sm-section-desc">{current.desc}</span>
				</div>
				<button class="sm-close-btn" aria-label="关闭设置" title="关闭设置 (ESC)" onclick={onClose}>
					<X size={16} />
				</button>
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
						{theme}
						{onSaveConfig}
						{onSaveProfile}
						{onSaveDeveloperMode}
						{onSaveSync}
						{onSaveTheme}
						{onAutoSaveConfig}
						{onTestSync}
						{onSyncNow}
						{onFetchModels}
						{onTestConnection}
						{onExportWorkspace}
						{onImportWorkspace}
						section={section}
					/>
				{/if}
			</div>
		</div>
	</div>
</div>
