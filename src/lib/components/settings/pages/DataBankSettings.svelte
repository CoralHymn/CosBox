<script lang="ts">
	import { Database, FileUp, RefreshCw, Trash2, X } from '@lucide/svelte';
	import type { DataBankStore } from '../../../stores/data-bank.svelte';
	import { requestConfirmation } from '../../../stores/confirm.svelte';
	import SettingsPageLayout from '../SettingsPageLayout.svelte';
	import SettingsSection from '../SettingsSection.svelte';
	import SettingsFieldRow from '../SettingsFieldRow.svelte';

	interface Props {
		store: DataBankStore;
	}

	let { store }: Props = $props();
	let sourceName = $state('');
	let pastedText = $state('');
	let adding = $state(false);
	let testing = $state(false);
	let notice = $state('');
	let fileInput = $state<HTMLInputElement | null>(null);
	let rebuildController = $state<AbortController | null>(null);

	const statusLabels: Record<string, string> = {
		empty: '未索引',
		stale: '需要重建',
		indexing: '索引中',
		ready: '已就绪',
		error: '失败',
		cancelled: '已取消'
	};

	async function persistModel(): Promise<void> {
		notice = '';
		await store.saveSettings(store.settings);
	}

	async function toggleEnabled(): Promise<void> {
		await store.saveSettings({ ...store.settings, enabled: !store.settings.enabled });
	}

	async function testModel(): Promise<void> {
		testing = true;
		notice = '';
		try {
			const result = await store.testConnection();
			notice = `连接成功，维度 ${result.dimensions}`;
		} catch (err) {
			notice = err instanceof Error ? err.message : '连接失败';
		} finally {
			testing = false;
		}
	}

	async function addText(): Promise<void> {
		if (pastedText.trim() === '' || adding) return;
		adding = true;
		try {
			await store.addText(sourceName.trim() || '粘贴文本', pastedText);
			sourceName = '';
			pastedText = '';
			notice = '文本已保存，重建索引后可检索';
		} catch (err) {
			notice = err instanceof Error ? err.message : '保存文本失败';
		} finally {
			adding = false;
		}
	}

	async function importFile(file: File | undefined): Promise<void> {
		if (file === undefined) return;
		adding = true;
		notice = '';
		try {
			const content = await file.text();
			await store.importText(file.name, content);
			notice = `${file.name} 已导入`;
		} catch (err) {
			notice = err instanceof Error ? err.message : '导入文件失败';
		} finally {
			adding = false;
			if (fileInput !== null) fileInput.value = '';
		}
	}

	async function rebuild(): Promise<void> {
		if (!store.available || store.busy) return;
		rebuildController = new AbortController();
		notice = '';
		try {
			const result = await store.rebuild(rebuildController.signal);
			notice = result.status === 'cancelled' ? '已取消重建' : '索引重建完成';
		} catch (err) {
			if (!(err instanceof Error && err.name === 'AbortError')) {
				notice = err instanceof Error ? err.message : '重建索引失败';
			}
		} finally {
			rebuildController = null;
		}
	}

	async function removeDocument(id: string): Promise<void> {
		const confirmed = await requestConfirmation({
			title: '删除 Data Bank 资料',
			message: '条目的文本与向量都会被删除。',
			confirmLabel: '删除'
		});
		if (confirmed) await store.deleteDocument(id);
	}

	async function removeAll(): Promise<void> {
		const confirmed = await requestConfirmation({
			title: '清空 Data Bank',
			message: '所有条目的文本与向量都会被删除。',
			confirmLabel: '全部删除'
		});
		if (confirmed) {
			await store.deleteAll();
			notice = 'Data Bank 已清空';
		}
	}

	function formatTime(value: string | null): string {
		return value === null ? '从未' : new Date(value).toLocaleString();
	}
</script>

<SettingsPageLayout title="Data Bank">
	<SettingsSection title="检索" id="data-bank.retrieval">
		<SettingsFieldRow label="启用 Data Bank">
			<button
				type="button"
				class="btn"
				class:btn-primary={store.settings.enabled}
				onclick={() => void toggleEnabled()}
				aria-pressed={store.settings.enabled}
			>
				{store.settings.enabled ? '已开启' : '已关闭'}
			</button>
		</SettingsFieldRow>
		<div class="privacy-note">
			<Database size={16} />
			<span>索引与检索会将文本发送到下方嵌入端点。内容与向量保存在本地。</span>
		</div>
		{#if !store.available}
			<div class="inline-status">验证嵌入模型后才能索引与检索。</div>
		{/if}
	</SettingsSection>

	<SettingsSection title="嵌入模型" id="data-bank.model">
		<SettingsFieldRow label="Base URL" help="OpenAI 兼容服务地址，不含 /embeddings。">
			<input
				class="input"
				type="url"
				value={store.settings.model.baseUrl}
				oninput={(event) => (store.settings.model.baseUrl = event.currentTarget.value)}
				placeholder="https://api.openai.com/v1"
				autocomplete="off"
				onchange={() => void persistModel()}
			/>
		</SettingsFieldRow>
		<SettingsFieldRow label="API Key">
			<input
				class="input"
				type="password"
				value={store.settings.model.apiKey}
				oninput={(event) => (store.settings.model.apiKey = event.currentTarget.value)}
				placeholder="嵌入服务 API Key"
				autocomplete="new-password"
				onchange={() => void persistModel()}
			/>
		</SettingsFieldRow>
		<SettingsFieldRow label="模型名">
			<input
				class="input"
				value={store.settings.model.model}
				oninput={(event) => (store.settings.model.model = event.currentTarget.value)}
				placeholder="text-embedding-3-small"
				autocomplete="off"
				onchange={() => void persistModel()}
			/>
		</SettingsFieldRow>
		<SettingsFieldRow label="维度" help="留空则从测试响应中获取。">
			<input
				class="input"
				type="number"
				min="1"
				max="8192"
				value={store.settings.model.dimensions ?? ''}
				placeholder="自动检测"
				onchange={(event) => {
					const value = event.currentTarget.value;
					void store.saveSettings({
						...store.settings,
						model: {
							...store.settings.model,
							dimensions: value === '' ? undefined : Number(value)
						}
					});
				}}
			/>
		</SettingsFieldRow>
		<div class="actions-row">
			<button
				type="button"
				class="btn btn-primary"
				disabled={!store.settings.enabled || testing || store.busy}
				onclick={() => void testModel()}
			>
				{testing ? '测试中…' : '测试连接'}
			</button>
			{#if store.available}
				<span class="inline-status">已验证 · {store.settings.verifiedDimensions} 维</span>
			{/if}
		</div>
	</SettingsSection>

	<SettingsSection title="检索设置">
		<SettingsFieldRow label="Top-k" help="每次最多注入的条目数。">
			<input
				class="input"
				type="number"
				min="1"
				max="20"
				value={store.settings.topK}
				onchange={(event) =>
					void store.saveSettings({
						...store.settings,
						topK: Math.min(20, Math.max(1, Number(event.currentTarget.value)))
					})}
			/>
		</SettingsFieldRow>
		<SettingsFieldRow label="相似度阈值" help="范围 0–1。">
			<input
				class="input"
				type="number"
				min="0"
				max="1"
				step="0.05"
				value={store.settings.threshold}
				onchange={(event) =>
					void store.saveSettings({
						...store.settings,
						threshold: Math.min(1, Math.max(0, Number(event.currentTarget.value)))
					})}
			/>
		</SettingsFieldRow>
		<SettingsFieldRow label="Token 预算" help="单次 Data Bank 注入上限。">
			<input
				class="input"
				type="number"
				min="128"
				max="8192"
				step="128"
				value={store.settings.tokenBudget}
				onchange={(event) =>
					void store.saveSettings({
						...store.settings,
						tokenBudget: Math.min(8192, Math.max(128, Number(event.currentTarget.value)))
					})}
			/>
		</SettingsFieldRow>
	</SettingsSection>

	<SettingsSection title="添加资料" id="data-bank.content">
		<div class="compose-grid">
			<input class="input" bind:value={sourceName} placeholder="来源名称" aria-label="来源名称" />
			<textarea
				class="input textarea"
				bind:value={pastedText}
				placeholder="粘贴文本"
				aria-label="粘贴文本"></textarea>
		</div>
		<div class="actions-row">
			<button
				type="button"
				class="btn"
				disabled={adding || pastedText.trim() === ''}
				onclick={() => void addText()}
			>
				保存文本
			</button>
			<button type="button" class="btn" disabled={adding} onclick={() => fileInput?.click()}>
				<FileUp size={14} /> 导入 TXT / Markdown
			</button>
			<input
				bind:this={fileInput}
				type="file"
				accept=".txt,.md,.markdown,text/plain,text/markdown"
				hidden
				onchange={(event) => void importFile(event.currentTarget.files?.[0])}
			/>
		</div>
	</SettingsSection>

	<SettingsSection title={`资料 · ${store.documents.length}`}>
		<div class="actions-row section-actions">
			<span class="inline-status">{store.readyCount} 条可检索</span>
			{#if store.busy}
				<button type="button" class="btn" onclick={() => store.cancel()}>
					<X size={14} /> 取消
				</button>
			{:else}
				<button
					type="button"
					class="btn btn-primary"
					disabled={!store.available || store.documents.length === 0}
					onclick={() => void rebuild()}
				>
					<RefreshCw size={14} /> 重建索引
				</button>
			{/if}
			<button
				type="button"
				class="btn btn-danger"
				disabled={store.documents.length === 0 || store.busy}
				onclick={() => void removeAll()}
			>
				<Trash2 size={14} /> 清空
			</button>
		</div>
		{#if notice !== ''}
			<div class="notice" role="status">{notice}</div>
		{/if}
		<div class="document-list">
			{#each store.documents as document (document.id)}
				<article class="document-card">
					<div class="document-head">
						<label class="document-toggle">
							<input
								type="checkbox"
								checked={document.enabled}
								onchange={(event) =>
									void store.setDocumentEnabled(document.id, event.currentTarget.checked)}
							/>
							<span>{document.sourceName}</span>
						</label>
						<span class="status-pill" class:ready={document.status === 'ready'}
							>{statusLabels[document.status] ?? document.status}</span
						>
					</div>
					<dl class="document-meta">
						<div>
							<dt>分块</dt>
							<dd>{document.chunkCount}</dd>
						</div>
						<div>
							<dt>模型</dt>
							<dd>{document.modelIdentity || '未索引'}</dd>
						</div>
						<div>
							<dt>最后索引</dt>
							<dd>{formatTime(document.lastIndexedAt)}</dd>
						</div>
					</dl>
					{#if document.error !== null}
						<p class="document-error">{document.error}</p>
					{/if}
					<button
						type="button"
						class="text-button danger"
						onclick={() => void removeDocument(document.id)}
					>
						删除条目
					</button>
				</article>
			{/each}
		</div>
	</SettingsSection>
</SettingsPageLayout>

<style>
	.privacy-note {
		display: flex;
		gap: 9px;
		align-items: flex-start;
		padding: 12px 14px;
		border-radius: 10px;
		background: var(--surface-card);
		color: var(--text-2);
		font-size: 12px;
		line-height: 1.55;
	}

	.privacy-note :global(svg) {
		flex: 0 0 auto;
		margin-top: 1px;
		color: var(--accent);
	}
	.inline-status {
		color: var(--text-3);
		font-size: 12px;
	}
	.actions-row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 9px;
		margin-top: 14px;
	}
	.section-actions {
		justify-content: flex-end;
		margin-top: 0;
		margin-bottom: 14px;
	}
	.section-actions .inline-status {
		margin-right: auto;
	}
	.compose-grid {
		display: grid;
		gap: 10px;
	}
	.textarea {
		min-height: 150px;
		padding: 10px 12px;
		resize: vertical;
		line-height: 1.6;
	}
	.notice {
		margin-bottom: 12px;
		color: var(--text-2);
		font-size: 12px;
	}
	.document-list {
		display: grid;
		gap: 10px;
	}
	.document-card {
		padding: 14px;
		border-radius: 12px;
		background: var(--surface-card);
		box-shadow: inset 0 0 0 0.5px var(--ring-light);
	}
	.document-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.document-toggle {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		font-size: 13px;
		font-weight: 600;
	}
	.document-toggle span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.status-pill {
		flex: 0 0 auto;
		padding: 3px 7px;
		border-radius: 999px;
		background: var(--surface-popover);
		color: var(--text-3);
		font-size: 10.5px;
	}
	.status-pill.ready {
		color: var(--accent);
	}
	.document-meta {
		display: grid;
		grid-template-columns: 0.5fr 1.5fr 1fr;
		gap: 10px;
		margin: 13px 0 8px;
	}
	.document-meta div {
		min-width: 0;
	}
	.document-meta dt {
		color: var(--text-3);
		font-size: 10.5px;
	}
	.document-meta dd {
		margin: 3px 0 0;
		overflow: hidden;
		color: var(--text-2);
		font-size: 11.5px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.document-error {
		color: var(--danger, #c85c5c);
		font-size: 11.5px;
	}
	.text-button {
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--text-3);
		font-size: 11.5px;
		cursor: pointer;
	}
	.text-button.danger:hover {
		color: var(--danger, #c85c5c);
	}
	@media (max-width: 620px) {
		.document-meta {
			grid-template-columns: 1fr 1fr;
		}
		.document-meta div:last-child {
			grid-column: 1 / -1;
		}
	}
</style>
