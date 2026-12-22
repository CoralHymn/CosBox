<script lang="ts">
	import { Globe, KeyRound } from '@lucide/svelte';
	import type { LlmConfig } from '../../../llm/types';
	import {
		WEB_SEARCH_PROVIDER_PRESETS,
		type WebSearchProviderPreset
	} from '../../../search/providers';
	import SettingsPageLayout from '../SettingsPageLayout.svelte';
	import SettingsSection from '../SettingsSection.svelte';
	import SettingsFieldRow from '../SettingsFieldRow.svelte';

	interface Props {
		config: LlmConfig;
		onAutoSaveConfig: (config: LlmConfig) => Promise<void>;
	}

	let { config, onAutoSaveConfig }: Props = $props();

	let keyDrafts = $state<Record<string, string>>({});
	let editingKeyId = $state<string | null>(null);
	let saving = $state(false);

	async function persist(patch: Partial<LlmConfig['webSearch']>): Promise<void> {
		if (saving) return;
		saving = true;
		try {
			await onAutoSaveConfig({
				...config,
				webSearch: { ...config.webSearch, ...patch }
			});
		} finally {
			saving = false;
		}
	}

	function chooseProvider(provider: WebSearchProviderPreset): void {
		if (provider.requiresApiKey && (keyDrafts[provider.id] ?? '').trim() === '') {
			return;
		}
		void persist({
			enabled: true,
			provider: provider.id,
			apiKey: provider.requiresApiKey ? (keyDrafts[provider.id] ?? '').trim() : ''
		});
	}

	async function saveKey(provider: WebSearchProviderPreset): Promise<void> {
		const apiKey = (keyDrafts[provider.id] ?? '').trim();
		if (apiKey === '') return;
		await persist({ apiKey, enabled: true, provider: provider.id });
		editingKeyId = null;
	}
</script>

<SettingsPageLayout title="网页搜索">
	<SettingsSection title="搜索提供商" description="选择搜索来源。免密钥提供商可直接使用。">
		<div class="web-search-mode">
			<div class="segmented" role="group" aria-label="网页搜索开关">
				<button
					type="button"
					class="seg-btn"
					class:active={!config.webSearch.enabled}
					onclick={() => void persist({ enabled: false })}
				>
					关闭
				</button>
				<button
					type="button"
					class="seg-btn"
					class:active={config.webSearch.enabled}
					onclick={() => void persist({ enabled: true })}
				>
					开启
				</button>
			</div>
			<span class="web-search-status">
				{config.webSearch.enabled ? '已开启' : '已关闭'}
			</span>
		</div>

		<div class="web-search-grid">
			{#each WEB_SEARCH_PROVIDER_PRESETS as provider (provider.id)}
				{@const selected = config.webSearch.provider === provider.id && config.webSearch.enabled}
				<div class="web-search-card" class:selected>
					<div class="web-search-card-head">
						<span class="web-search-icon"><Globe size={18} /></span>
						{#if selected}
							<span class="badge-pill ok">使用中</span>
						{/if}
					</div>
					<h3>{provider.label}</h3>
					<p>{provider.description}</p>
					<div class="web-search-card-foot">
						{#if provider.keyless}
							<span class="web-search-key-state">无需密钥即可使用</span>
						{:else if editingKeyId === provider.id}
							<div class="web-search-key-inline">
								<input
									class="input"
									type="password"
									value={keyDrafts[provider.id] ?? ''}
									placeholder="API Key"
									aria-label={`${provider.label} API Key`}
									oninput={(event) => (keyDrafts[provider.id] = event.currentTarget.value)}
									onkeydown={(event) => {
										if (event.key === 'Enter') void saveKey(provider);
									}}
								/>
								<button type="button" class="btn btn-small" onclick={() => void saveKey(provider)}>保存</button>
							</div>
						{:else}
							<button type="button" class="web-search-key-trigger" onclick={() => (editingKeyId = provider.id)}>
								<KeyRound size={12} /> {config.webSearch.provider === provider.id && config.webSearch.apiKey ? 'API Key 已保存' : '需要 API Key'}
							</button>
						{/if}
						{#if !selected}
							<button
								type="button"
								class="btn btn-small"
								disabled={saving || (provider.requiresApiKey && (keyDrafts[provider.id] ?? '').trim() === '' && !(config.webSearch.provider === provider.id && config.webSearch.apiKey))}
								onclick={() => chooseProvider(provider)}
							>
								使用
							</button>
						{/if}
					</div>
				</div>
			{/each}
		</div>
	</SettingsSection>

	<SettingsSection title="结果数量">
		<SettingsFieldRow label="每次返回结果数" help="范围 1–10 条。">
			<input
				class="input"
				type="number"
				min="1"
				max="10"
				value={config.webSearch.maxResults}
				aria-label="每次返回结果数"
				onchange={(event) => {
					const value = Number(event.currentTarget.value);
					if (Number.isFinite(value)) {
						void persist({ maxResults: Math.min(10, Math.max(1, Math.floor(value))) });
					}
				}}
			/>
		</SettingsFieldRow>
	</SettingsSection>
</SettingsPageLayout>

<style>
	.web-search-mode {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 16px;
	}

	.web-search-status {
		color: var(--text-3);
		font-size: 12px;
	}

	.segmented {
		display: inline-flex;
		padding: 3px;
		border-radius: 10px;
		background: var(--surface-canvas);
		box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.18);
	}

	.seg-btn {
		padding: 6px 16px;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--text-3);
		font-size: 12.5px;
		cursor: pointer;
	}

	.seg-btn.active {
		background: var(--surface-popover);
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2), inset 0 0 0 0.5px var(--ring-light);
		color: var(--text-1);
		font-weight: 600;
	}

	.web-search-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
	}

	.web-search-card {
		min-height: 170px;
		display: flex;
		flex-direction: column;
		padding: 15px;
		border-radius: 14px;
		background: var(--surface-card);
		box-shadow: inset 0 0 0 0.5px var(--ring-light);
	}

	.web-search-card.selected {
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 50%, transparent);
	}

	.web-search-card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 12px;
	}

	.web-search-icon {
		width: 36px;
		height: 36px;
		display: grid;
		place-items: center;
		border-radius: 10px;
		background: var(--surface-popover);
		color: var(--accent);
	}

	.web-search-card h3 {
		margin: 0;
		font-size: 14px;
		font-weight: 600;
	}

	.web-search-card p {
		margin: 5px 0 12px;
		color: var(--text-3);
		font-size: 11.5px;
		line-height: 1.5;
	}

	.web-search-card-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-top: auto;
	}

	.web-search-key-state {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: var(--text-3);
		font-size: 10.5px;
	}

	.web-search-key-trigger {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 0;
		border: none;
		background: transparent;
		color: var(--text-3);
		font-size: 10.5px;
		cursor: pointer;
	}

	.web-search-key-trigger:hover {
		color: var(--accent);
	}

	.web-search-key-inline {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		flex: 1;
	}

	.web-search-key-inline .input {
		min-width: 0;
		height: 30px;
	}

	@media (max-width: 900px) {
		.web-search-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (max-width: 620px) {
		.web-search-grid {
			grid-template-columns: 1fr;
		}
	}
</style>
