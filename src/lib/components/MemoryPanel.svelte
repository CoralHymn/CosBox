<script lang="ts">
	import { X } from '@lucide/svelte';
	import { MEMORY_CATEGORIES, type ExtractedMemory, type MemoryEntry } from '../memory/types';
	import { findMemoryConflicts } from '../memory/conflicts';
	import { describeMemoryDeletionImpact, memoryStatus } from '../memory/status';
	import type { MetricEvent } from '../stores/metrics.svelte';
	import { requestConfirmation } from '../stores/confirm.svelte';
	import PageHeader from './PageHeader.svelte';
	import NewBadge from './NewBadge.svelte';
	import Select from './Select.svelte';
	import Checkbox from './Checkbox.svelte';

	interface Props {
		entries: MemoryEntry[];
		extracting: boolean;
		onAdd: (draft: {
			content: string;
			category: string;
			keywords: string[];
			importance: number;
			pinned: boolean;
		}) => Promise<void>;
		onUpdate: (id: string, patch: Partial<Omit<MemoryEntry, 'id'>>) => Promise<void>;
		onRemove: (id: string) => Promise<void>;
		/** 触发 LLM 从最近对话提取候选记忆；取消或失败返回 null。 */
		onExtract: () => Promise<ExtractedMemory[] | null>;
		/** 导入勾选的候选；返回导入/跳过数量供提示。 */
		onImportExtracted: (items: ExtractedMemory[]) => Promise<{
			imported: number;
			skipped: number;
			conflicts: Array<{ incomingId: string; existingId: string }>;
		}>;
		/** 最近一次自动提取可撤销。 */
		canUndoAutoExtract: boolean;
		onUndoAutoExtract: () => Promise<void>;
		/** 本地监控计数器与最近事件，用于提取质量和误注入诊断。 */
		counters: Record<string, number>;
		memoryEvents: MetricEvent[];
	}

	let {
		entries,
		extracting,
		onAdd,
		onUpdate,
		onRemove,
		onExtract,
		onImportExtracted,
		canUndoAutoExtract,
		onUndoAutoExtract,
		counters,
		memoryEvents
	}: Props = $props();

	let filter = $state('全部');
	let showAdd = $state(false);
	let addContent = $state('');
	let addCategory = $state('人物关系');
	let addKeywords = $state('');
	let addImportance = $state(3);
	let addPinned = $state(false);
	let adding = $state(false);
	let candidates = $state<ExtractedMemory[] | null>(null);
	let selected = $state<boolean[]>([]);
	let importing = $state(false);
	let importStatus = $state('');

	const categories = $derived(
		[...new Set([...MEMORY_CATEGORIES, ...entries.map((entry) => entry.category)])].sort()
	);
	const filtered = $derived(
		filter === '全部' ? entries : entries.filter((entry) => entry.category === filter)
	);
	const selectedCount = $derived(selected.filter(Boolean).length);
	const extractionRate = $derived.by(() => {
		const attempted = counters['memory.extract.attempted'] ?? 0;
		return attempted > 0
			? Math.round(((counters['memory.extract.succeeded'] ?? 0) / attempted) * 100)
			: null;
	});
	const duplicateRate = $derived.by(() => {
		const candidates = counters['memory.extract.candidates'] ?? 0;
		return candidates > 0
			? Math.round(((counters['memory.extract.duplicate'] ?? 0) / candidates) * 100)
			: null;
	});
	const recentMemoryEvents = $derived(
		memoryEvents
			.filter((event) => event.name.startsWith('memory.'))
			.slice(-6)
			.reverse()
	);

	function formatTime(value: number): string {
		return new Intl.DateTimeFormat('zh-CN', {
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit'
		}).format(value);
	}

	function formatExpiry(value: number | undefined): string {
		if (value === undefined) return '';
		const date = new Date(value);
		const pad = (part: number) => String(part).padStart(2, '0');
		return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
	}

	function expiryFromInput(value: string): number | undefined {
		if (value === '') return undefined;
		const timestamp = new Date(value).getTime();
		return Number.isFinite(timestamp) ? timestamp : undefined;
	}

	function splitKeywords(raw: string): string[] {
		return raw
			.split(/[,，、]/)
			.map((key) => key.trim())
			.filter((key) => key !== '');
	}

	async function addEntry(): Promise<void> {
		if (addContent.trim() === '' || adding) {
			return;
		}
		adding = true;
		try {
			await onAdd({
				content: addContent,
				category: addCategory,
				keywords: splitKeywords(addKeywords),
				importance: addImportance,
				pinned: addPinned
			});
			addContent = '';
			addKeywords = '';
			addImportance = 3;
			addPinned = false;
			showAdd = false;
		} finally {
			adding = false;
		}
	}

	async function removeEntry(entry: MemoryEntry): Promise<void> {
		const confirmed = await requestConfirmation({
			title: '删除记忆',
			message: `${describeMemoryDeletionImpact(entry, entries)}\n\n确定删除？`,
			confirmLabel: '删除'
		});
		if (!confirmed) {
			return;
		}
		await onRemove(entry.id);
	}

	async function undoAutoExtract(): Promise<void> {
		const confirmed = await requestConfirmation({
			title: '撤销自动提取',
			message: '删除最近一次自动提取加入的全部记忆？手动添加与更早批次会保留。',
			confirmLabel: '撤销'
		});
		if (confirmed) {
			await onUndoAutoExtract();
		}
	}

	async function runExtract(): Promise<void> {
		importStatus = '';
		const items = await onExtract();
		if (items === null) {
			return;
		}
		candidates = items;
		selected = items.map(() => true);
	}

	async function importSelected(): Promise<void> {
		if (candidates === null || importing) {
			return;
		}
		const picked = candidates.filter((_, index) => selected[index] === true);
		if (picked.length === 0) {
			importStatus = '未选择任何记忆';
			return;
		}
		importing = true;
		try {
			const result = await onImportExtracted(picked);
			importStatus =
				result.skipped > 0
					? `已导入 ${result.imported} 条，跳过重复 ${result.skipped} 条`
					: `已导入 ${result.imported} 条记忆`;
			candidates = null;
			selected = [];
		} finally {
			importing = false;
		}
	}

	function toggleAll(checked: boolean): void {
		selected = (candidates ?? []).map(() => checked);
	}
</script>

<div class="panel content-panel memory-panel">
	<PageHeader title="长期记忆" badge={`${entries.length} 条记忆`}>
		{#snippet actions()}
			<button class="btn" onclick={runExtract} disabled={extracting}>
				{extracting ? '提取中…' : '从对话提取'}
			</button>
			<button class="btn" onclick={undoAutoExtract} disabled={!canUndoAutoExtract || extracting}>
				撤销上次自动提取
			</button>
			<button class="btn btn-primary" onclick={() => (showAdd = !showAdd)}>
				{showAdd ? '收起添加' : '添加记忆'}
			</button>
		{/snippet}
	</PageHeader>

	<div class="memory-scope-note">记忆在工作区内共享，不随对话分支回滚。</div>

	<div class="card memory-diagnostics">
		<div class="row-actions memory-diagnostic-head">
			<h3 class="card-title memory-new-title" style="margin: 0;">
				本地诊断
				<NewBadge anchor="memory.diagnostics" />
			</h3>
			<span class="muted">仅保存在此设备</span>
		</div>
		<div class="memory-diagnostic-grid">
			<div>
				<strong>{extractionRate === null ? '—' : `${extractionRate}%`}</strong><span
					>提取成功率</span
				>
			</div>
			<div>
				<strong>{duplicateRate === null ? '—' : `${duplicateRate}%`}</strong><span>候选重复率</span>
			</div>
			<div><strong>{counters['memory.inject.recalled'] ?? 0}</strong><span>累计注入条数</span></div>
			<div>
				<strong>{counters['memory.inject.conflict_suppressed'] ?? 0}</strong><span>冲突抑制</span>
			</div>
			<div>
				<strong>{counters['memory.inject.expired_suppressed'] ?? 0}</strong><span>过期抑制</span>
			</div>
		</div>
		{#if recentMemoryEvents.length > 0}
			<ul class="memory-event-list">
				{#each recentMemoryEvents as event, index (`${event.t}-${index}`)}
					<li>
						<span>{formatTime(event.t)}</span>
						<code>{event.name}</code>
						{#if event.detail !== undefined && event.detail !== ''}<span class="memory-event-detail"
								>{event.detail}</span
							>{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	<div class="memory-toolbar">
		<div class="row-actions memory-filters" style="flex-wrap: wrap; gap: 6px;">
			<button
				class="chip-btn"
				class:chip-active={filter === '全部'}
				onclick={() => (filter = '全部')}>全部</button
			>
			{#each categories as category (category)}
				<button
					class="chip-btn"
					class:chip-active={filter === category}
					onclick={() => (filter = category)}>{category}</button
				>
			{/each}
		</div>
		<span class="muted memory-count">
			显示 {filtered.length} / {entries.length} 条
			{#if importStatus !== ''}
				· {importStatus}{/if}
		</span>
	</div>

	{#if showAdd}
		<div class="card memory-compose-card">
			<h3 class="card-title">新记忆</h3>
			<div class="field">
				<label for="mem-content">事实内容</label>
				<textarea
					id="mem-content"
					class="textarea"
					bind:value={addContent}
					placeholder="例如：绫音怕打雷，打雷时会躲进主角怀里"></textarea>
			</div>
			<div class="field">
				<label for="mem-category">分类</label>
				<Select
					id="mem-category"
					value={addCategory}
					options={categories.map((category) => ({ value: category, label: category }))}
					onChange={(value) => (addCategory = value)}
				/>
			</div>
			<div class="field">
				<label for="mem-keywords">触发关键词（逗号分隔）</label>
				<input
					id="mem-keywords"
					class="input"
					bind:value={addKeywords}
					placeholder="例如：打雷，怕雷"
				/>
			</div>
			<div class="row-actions" style="gap: 12px;">
				<div class="field" style="flex: 1;">
					<label for="mem-importance">重要度 1-5</label>
					<input
						id="mem-importance"
						class="input"
						type="number"
						min="1"
						max="5"
						bind:value={addImportance}
					/>
				</div>
				<Checkbox
					checked={addPinned}
					label="置顶"
					ariaLabel="置顶"
					onChange={(checked) => (addPinned = checked)}
				/>
				<button
					class="btn btn-small"
					onclick={addEntry}
					disabled={adding || addContent.trim() === ''}
				>
					保存
				</button>
			</div>
		</div>
	{/if}

	{#if candidates !== null}
		<div class="card memory-candidate-card" style="border-color: var(--accent);">
			<div class="row-actions" style="margin-bottom: 8px;">
				<h3 class="card-title" style="margin: 0;">提取候选（{candidates.length} 条）</h3>
				<div class="row-actions" style="margin-left: auto; gap: 6px;">
					<Checkbox
						checked={selectedCount === candidates.length}
						label="全选"
						onChange={(checked) => toggleAll(checked)}
					/>
					<button
						class="btn btn-small"
						onclick={importSelected}
						disabled={importing || selectedCount === 0}
					>
						{importing ? '导入中…' : `导入所选（${selectedCount}）`}
					</button>
					<button class="btn btn-small" onclick={() => (candidates = null)}>取消</button>
				</div>
			</div>
			{#each candidates as candidate, index (index)}
				<div class="memory-candidate">
					<Checkbox
						checked={selected[index] === true}
						ariaLabel={`选择候选 ${index + 1}`}
						onChange={(checked) => {
							selected = selected.map((value, i) => (i === index ? checked : value));
						}}
					/>
					<div style="flex: 1; min-width: 0;">
						<p style="margin: 0 0 4px;">{candidate.content}</p>
						<p class="muted" style="margin: 0; font-size: 12px;">
							[{candidate.category}] 重要度 {candidate.importance}
							{#if candidate.keywords.length > 0}
								· 关键词：{candidate.keywords.join('、')}{/if}
						</p>
					</div>
				</div>
			{/each}
		</div>
	{/if}

	{#each filtered as entry (entry.id)}
		{@const status = memoryStatus(entry)}
		{@const conflicts = findMemoryConflicts(entry, entries)}
		<div
			class="card memory-card"
			class:memory-card-muted={status !== '' || entry.enabled === false}
		>
			<div
				class="row-actions memory-card-head"
				style="margin-bottom: 8px; gap: 6px; flex-wrap: wrap;"
			>
				<Select
					style="width: auto;"
					ariaLabel="记忆分类"
					value={entry.category}
					options={categories.map((category) => ({ value: category, label: category }))}
					onChange={(value) => void onUpdate(entry.id, { category: value })}
				/>
				<input
					class="input"
					style="width: 90px;"
					type="number"
					min="1"
					max="5"
					value={entry.importance}
					onchange={(event) =>
						onUpdate(entry.id, {
							importance: Number((event.currentTarget as HTMLInputElement).value)
						})}
					aria-label="重要度"
				/>
				<Checkbox
					checked={entry.pinned}
					label="置顶"
					ariaLabel="置顶"
					onChange={(checked) => void onUpdate(entry.id, { pinned: checked })}
				/>
				{#if status !== ''}<span class="memory-status">{status}</span>{/if}
				<span class="muted" style="margin-left: auto; font-size: 12px;">
					召回 {entry.useCount} 次
					{#if entry.source === 'extract'}
						· AI 提取{/if}
				</span>
				<button
					class="btn btn-danger btn-small"
					onclick={() => void removeEntry(entry)}
					aria-label="删除记忆"
				>
					<X size={13} />
				</button>
			</div>
			<textarea
				class="textarea"
				value={entry.content}
				placeholder="记忆事实"
				onchange={(event) =>
					onUpdate(entry.id, {
						content: (event.currentTarget as HTMLTextAreaElement).value
					})}
				aria-label="记忆内容"></textarea>
			{#if entry.source === 'extract'}
				<div class="memory-provenance">
					{#if entry.sourceMessageAt !== undefined}<span
							>来源时间 {formatTime(entry.sourceMessageAt)}</span
						>{/if}
					{#if entry.sourceMessageIds !== undefined && entry.sourceMessageIds.length > 0}
						<span>消息 {entry.sourceMessageIds.join('、')}</span>
					{/if}
					{#if entry.extractionId !== undefined}<span>批次 {entry.extractionId.slice(0, 8)}</span
						>{/if}
					{#if entry.sourceExcerpt !== undefined && entry.sourceExcerpt !== ''}
						<blockquote>{entry.sourceExcerpt}</blockquote>
					{/if}
				</div>
			{/if}
			{#if conflicts.length > 0}
				<div class="memory-conflict" role="status">
					与 {conflicts.length} 条记忆冲突，召回时仅注入优先条目：
					{conflicts.map((conflict) => conflict.content).join('；')}
				</div>
			{/if}
			<div class="row-actions memory-entry-controls">
				<Checkbox
					checked={entry.enabled !== false}
					label="注入"
					ariaLabel="允许注入"
					onChange={(checked) => void onUpdate(entry.id, { enabled: checked })}
				/>
				<label class="memory-expiry">
					到期时间
					<input
						class="input"
						type="datetime-local"
						value={formatExpiry(entry.expiresAt)}
						onchange={(event) =>
							onUpdate(entry.id, {
								expiresAt: expiryFromInput((event.currentTarget as HTMLInputElement).value)
							})}
					/>
				</label>
			</div>
			<input
				class="input"
				style="margin-top: 8px;"
				value={entry.keywords.join('、')}
				placeholder="触发关键词（逗号分隔）"
				onchange={(event) =>
					onUpdate(entry.id, {
						keywords: splitKeywords((event.currentTarget as HTMLInputElement).value)
					})}
				aria-label="触发关键词"
			/>
		</div>
	{/each}
</div>

<style>
	.chip-btn {
		border: 1px solid var(--border);
		background: var(--panel-2);
		color: var(--text-faint);
		border-radius: 999px;
		padding: 3px 12px;
		font-size: 12px;
		cursor: pointer;
	}
	.chip-btn:hover {
		color: var(--text);
	}
	.chip-active {
		border-color: var(--accent);
		color: var(--accent);
		background: color-mix(in srgb, var(--accent) 12%, transparent);
	}
	.memory-candidate {
		display: flex;
		gap: 10px;
		align-items: flex-start;
		padding: 8px 0;
		border-top: 1px solid var(--border);
	}
	.memory-candidate:first-of-type {
		border-top: none;
	}
	.memory-scope-note {
		margin-bottom: 10px;
		color: var(--text-faint);
		font-size: 12px;
	}
	.memory-diagnostics {
		margin-bottom: 12px;
	}
	.memory-diagnostic-head {
		justify-content: space-between;
		margin-bottom: 10px;
	}

	.memory-new-title {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.memory-diagnostic-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
		gap: 8px;
	}
	.memory-diagnostic-grid > div {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 8px 10px;
		border: 1px solid var(--border);
		border-radius: 8px;
		background: var(--panel-2);
	}
	.memory-diagnostic-grid strong {
		font-size: 18px;
	}
	.memory-diagnostic-grid span {
		color: var(--text-faint);
		font-size: 11px;
	}
	.memory-event-list {
		display: grid;
		gap: 5px;
		margin: 10px 0 0;
		padding: 0;
		list-style: none;
		color: var(--text-faint);
		font-size: 11px;
	}
	.memory-event-list li {
		display: flex;
		gap: 8px;
		min-width: 0;
	}
	.memory-event-list code {
		flex: none;
	}
	.memory-event-detail {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.memory-card-muted {
		opacity: 0.72;
	}
	.memory-status {
		padding: 2px 7px;
		border-radius: 999px;
		background: var(--warn-soft, rgba(240, 180, 80, 0.14));
		color: var(--warn, #c58b2b);
		font-size: 11px;
	}
	.memory-provenance {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 12px;
		margin-top: 8px;
		color: var(--text-faint);
		font-size: 11px;
		overflow-wrap: anywhere;
	}
	.memory-provenance blockquote {
		width: 100%;
		margin: 2px 0 0;
		padding-left: 8px;
		border-left: 2px solid var(--border);
		color: var(--text-dim);
		white-space: pre-wrap;
	}
	.memory-conflict {
		margin-top: 8px;
		padding: 7px 9px;
		border: 1px solid color-mix(in srgb, var(--warn, #c58b2b) 35%, var(--border));
		border-radius: 8px;
		color: var(--warn, #c58b2b);
		font-size: 12px;
	}
	.memory-entry-controls {
		margin-top: 8px;
		gap: 12px;
	}
	.memory-expiry {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--text-faint);
		font-size: 11px;
	}
	.memory-expiry .input {
		width: auto;
	}
</style>
