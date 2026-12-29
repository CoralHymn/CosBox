<script lang="ts">
	import PageHeader from './PageHeader.svelte';
	import NewBadge from './NewBadge.svelte';
	import type { ImportImpactReport } from '../import-export/chara-card-v3';

	interface Props {
		onImport: (text: string) => Promise<void>;
		onImportFile: (file: File) => Promise<void>;
		onExport: () => void;
		onExportPng: () => void;
		/** 当前工作区角色名（仅用于展示导出对象）。 */
		profileName?: string;
		importReport?: ImportImpactReport | null;
	}

	let {
		onImport,
		onImportFile,
		onExport,
		onExportPng,
		profileName = '',
		importReport = null
	}: Props = $props();
	const reportKinds = ['converted', 'preserved', 'ignored'] as const;
	let importText = $state('');
	let importing = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);

	async function importCard(): Promise<void> {
		importing = true;
		try {
			await onImport(importText);
			importText = '';
		} finally {
			importing = false;
		}
	}

	async function importFile(file: File): Promise<void> {
		importing = true;
		try {
			await onImportFile(file);
			importText = '';
		} finally {
			importing = false;
		}
	}
</script>

<div class="panel content-panel">
	<PageHeader title="角色卡导入导出" badge={profileName.trim() || '当前角色'} />

	<div class="import-export-grid">
		<div class="card">
			<h3 class="card-title">导入角色卡</h3>
			<div class="field">
				<label for="import-text">粘贴角色卡 JSON</label>
				<textarea
					id="import-text"
					class="textarea"
					style="min-height: 200px;"
					bind:value={importText}
					placeholder="粘贴 chara_card_v3 规范的 JSON"></textarea>
			</div>
			<button
				class="btn btn-primary"
				onclick={importCard}
				disabled={importing || importText.trim() === ''}
			>
				{importing ? '导入中…' : '导入角色卡'}
			</button>
			<input
				bind:this={fileInput}
				type="file"
				accept=".png,.json,image/png,application/json"
				hidden
				onchange={async (event) => {
					const file = (event.currentTarget as HTMLInputElement).files?.[0];
					if (file) await importFile(file);
					if (fileInput) fileInput.value = '';
				}}
			/>
			<span class="import-file-action">
				<button class="btn" disabled={importing} onclick={() => fileInput?.click()}>
					选择 PNG 或 JSON 文件
				</button>
				<NewBadge anchor="character-card.v3-file-import" />
			</span>
		</div>

		<div class="card">
			<h3 class="card-title">导出角色卡</h3>
			<p class="muted" style="margin: 0 0 12px;">不含模型配置与 API Key。</p>
			<div class="import-export-actions">
				<button class="btn" onclick={onExport}>导出 .chara-v3.json</button>
				<button class="btn" onclick={onExportPng}>导出 PNG 角色卡</button>
			</div>
		</div>
	</div>

	{#if importReport}
		<div class="card import-impact" aria-live="polite">
			<strong>
				已转换 {importReport.converted.length} · 保留 {importReport.preserved.length} · 已忽略 {importReport
					.ignored.length}
			</strong>
			<details>
				<summary>查看导入影响</summary>
				{#each reportKinds as kind (kind)}
					{@const items = importReport[kind]}
					{#if items.length > 0}
						<section>
							<h4>{{ converted: '已转换', preserved: '保留但不执行', ignored: '已忽略' }[kind]}</h4>
							<ul>
								{#each items as item (item.path)}
									<li><code>{item.path}</code>{item.reason ? ` · ${item.reason}` : ''}</li>
								{/each}
							</ul>
						</section>
					{/if}
				{/each}
			</details>
		</div>
	{/if}
</div>

<style>
	.import-export-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.import-file-action {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		margin-top: 8px;
	}

	.import-impact {
		margin-top: 16px;
	}

	.import-impact details {
		margin-top: 8px;
	}

	.import-impact h4 {
		margin: 12px 0 4px;
		font-size: 13px;
	}

	.import-impact ul {
		margin: 0;
		padding-left: 20px;
	}
</style>
