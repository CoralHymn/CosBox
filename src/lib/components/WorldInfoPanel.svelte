<script lang="ts">
	import { X } from '@lucide/svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import Checkbox from './Checkbox.svelte';
	import type { WorldInfoEntry } from '../core/types';
	import type { WorldInfoEvaluation, WorldInfoOptions, WorldInfoSkip } from '../context/world-info';
	import { DEFAULT_WORLD_INFO_OPTIONS, resolveWorldInfoPosition } from '../context/world-info';
	import { newId } from '../utils/id';
	import PageHeader from './PageHeader.svelte';
	import NewBadge from './NewBadge.svelte';

	interface Props {
		entries: WorldInfoEntry[];
		evaluation?: WorldInfoEvaluation;
		options?: WorldInfoOptions;
		onOptions?: (options: WorldInfoOptions) => void | Promise<void>;
		onUpsert: (entry: WorldInfoEntry) => void | Promise<void>;
		onRemove: (id: string) => void;
	}

	let { entries, evaluation, options, onOptions, onUpsert, onRemove }: Props = $props();

	let draftKeys = $state('');
	let draftSecondaryKeys = $state('');
	let draftContent = $state('');
	let draftPriority = $state(50);
	let savingCount = $state(0);
	const pendingPatches = new SvelteMap<string, Partial<WorldInfoEntry>>();
	const saveChains = new SvelteMap<string, Promise<void>>();
	let pendingOptions: Partial<WorldInfoOptions> | undefined;
	let optionsChain: Promise<void> = Promise.resolve();

	function splitKeys(raw: string): string[] {
		return raw
			.split(/[,，\n]/)
			.map((key) => key.trim())
			.filter((key) => key !== '');
	}

	function positionValue(entry: WorldInfoEntry): string {
		const position = resolveWorldInfoPosition(entry);
		if (position === 'before_history') return '0';
		if (position === 'after_history') return '1';
		return 'system';
	}

	async function upsertEntry(id: string, patch: Partial<WorldInfoEntry>): Promise<void> {
		const entry = entries.find((item) => item.id === id);
		if (!entry) return;
		const merged = { ...pendingPatches.get(id), ...patch };
		pendingPatches.set(id, merged);
		const previous = saveChains.get(id) ?? Promise.resolve();
		const saving = previous
			.catch(() => undefined)
			.then(() => onUpsert(JSON.parse(JSON.stringify({ ...entry, ...merged })) as WorldInfoEntry));
		saveChains.set(id, saving);
		savingCount += 1;
		try {
			await saving;
		} finally {
			savingCount -= 1;
			if (saveChains.get(id) === saving) saveChains.delete(id);
			if (pendingPatches.get(id) === merged) pendingPatches.delete(id);
		}
	}

	function skipReason(reason: WorldInfoSkip['reason']): string {
		if (reason === 'disabled') return '已停用';
		if (reason === 'probability') return '概率未命中';
		if (reason === 'missing_secondary') return '缺少次级关键词';
		return '主关键词未命中或被排除';
	}

	async function saveOptions(next: Partial<WorldInfoOptions>): Promise<void> {
		if (!onOptions) return;
		const merged = { ...pendingOptions, ...next };
		pendingOptions = merged;
		const saving = optionsChain
			.catch(() => undefined)
			.then(() => onOptions({ ...options, ...merged }));
		optionsChain = saving;
		savingCount += 1;
		try {
			await saving;
		} finally {
			savingCount -= 1;
			if (pendingOptions === merged) pendingOptions = undefined;
		}
	}

	async function addEntry(): Promise<void> {
		const keys = splitKeys(draftKeys);
		if (keys.length === 0 || draftContent.trim() === '') return;
		onUpsert({
			id: newId(),
			keys,
			secondaryKeys: splitKeys(draftSecondaryKeys),
			selective: false,
			content: draftContent.trim(),
			enabled: true,
			priority: draftPriority,
			position: 'system'
		});
		draftKeys = '';
		draftSecondaryKeys = '';
		draftContent = '';
		draftPriority = 50;
	}
</script>

<div class="panel content-panel" data-saving={savingCount > 0}>
	<PageHeader title="世界书" badge={`${entries.length} 条设定`} />

	{#if options && onOptions}
		<div class="card wi-options">
			<label class="field">
				<span>递归扫描深度</span>
				<input
					class="input"
					type="number"
					min="0"
					value={options.scanDepth ?? DEFAULT_WORLD_INFO_OPTIONS.scanDepth}
					onchange={(event) =>
						saveOptions({
							scanDepth: Math.max(0, Number((event.currentTarget as HTMLInputElement).value))
						})}
				/>
			</label>
			<label class="field">
				<span>总 token 预算</span>
				<input
					class="input"
					type="number"
					min="0"
					value={options.tokenBudget ?? DEFAULT_WORLD_INFO_OPTIONS.tokenBudget}
					onchange={(event) =>
						saveOptions({
							tokenBudget: Math.max(0, Number((event.currentTarget as HTMLInputElement).value))
						})}
				/>
			</label>
			<Checkbox
				checked={options.recursive !== false}
				label="递归触发"
				ariaLabel="递归触发"
				onChange={(checked) => saveOptions({ recursive: checked })}
			/>
		</div>
	{/if}

	{#each entries as entry (entry.id)}
		<div class="card wi-entry" data-entry-id={entry.id}>
			<div class="wi-entry-head row-actions">
				<span class="badge-pill" class:ok={entry.enabled} class:warn={!entry.enabled}>
					{entry.enabled ? '启用中' : '已停用'}
				</span>
				<input
					class="input wi-keys-input"
					value={entry.keys.join('，')}
					placeholder="触发关键词（逗号分隔，! 为排除）"
					aria-label="触发关键词"
					onchange={(event) =>
						upsertEntry(entry.id, {
							keys: splitKeys((event.currentTarget as HTMLInputElement).value)
						})}
				/>
				<label class="wi-priority-field">
					<span class="muted">优先级</span>
					<input
						class="input wi-priority-input"
						type="number"
						value={entry.insertionOrder ?? entry.order ?? entry.priority}
						aria-label="优先级"
						onchange={(event) =>
							upsertEntry(entry.id, {
								insertionOrder: Number((event.currentTarget as HTMLInputElement).value)
							})}
					/>
				</label>
				<Checkbox
					checked={entry.enabled}
					label="启用"
					ariaLabel="启用"
					onChange={(checked) => void upsertEntry(entry.id, { enabled: checked })}
				/>
				<button
					class="btn btn-danger btn-small"
					onclick={() => onRemove(entry.id)}
					aria-label="删除条目"
				>
					<X size={13} />
				</button>
			</div>
			<textarea
				class="textarea"
				value={entry.content}
				placeholder="设定内容"
				aria-label="设定内容"
				onchange={(event) =>
					upsertEntry(entry.id, { content: (event.currentTarget as HTMLTextAreaElement).value })}
			></textarea>
			<div class="wi-entry-head row-actions">
				<input
					class="input wi-keys-input"
					value={(entry.secondaryKeys ?? []).join('，')}
					placeholder="次级关键词（逗号分隔）"
					aria-label="次级关键词"
					onchange={(event) =>
						upsertEntry(entry.id, {
							secondaryKeys: splitKeys((event.currentTarget as HTMLInputElement).value)
						})}
				/>
				<Checkbox
					checked={entry.selective === true}
					label="次级关键词必须全部命中"
					ariaLabel="次级关键词必须全部命中"
					onChange={(checked) => upsertEntry(entry.id, { selective: checked })}
				/>
				<Checkbox
					checked={entry.constant === true}
					label="常驻"
					ariaLabel="常驻"
					onChange={(checked) => upsertEntry(entry.id, { constant: checked })}
				/>
				<label class="row-actions">
					<span class="muted">注入位置</span>
					<select
						class="input"
						value={positionValue(entry)}
						aria-label="注入位置"
						onchange={(event) =>
							upsertEntry(entry.id, {
								insertionPosition:
									(event.currentTarget as HTMLSelectElement).value === '0'
										? 0
										: (event.currentTarget as HTMLSelectElement).value === '1'
											? 1
											: 'system'
							})}
					>
						<option value="system">系统提示</option>
						<option value="0">历史前</option>
						<option value="1">历史后</option>
					</select>
				</label>
				<Checkbox
					checked={entry.caseSensitive === true}
					label="区分大小写"
					ariaLabel="区分大小写"
					onChange={(checked) => upsertEntry(entry.id, { caseSensitive: checked })}
				/>
				<Checkbox
					checked={entry.matchWholeWords === true}
					label="英文全词匹配"
					ariaLabel="英文全词匹配"
					onChange={(checked) => upsertEntry(entry.id, { matchWholeWords: checked })}
				/>
			</div>
		</div>
	{/each}

	<div class="card wi-compose-card">
		<h3 class="card-title">新增条目</h3>
		<div class="grid-2">
			<div class="field">
				<label for="wi-keys">触发关键词</label>
				<input id="wi-keys" class="input" bind:value={draftKeys} placeholder="如：图书馆，!禁区" />
			</div>
			<div class="field">
				<label for="wi-priority">优先级</label>
				<input id="wi-priority" class="input" type="number" bind:value={draftPriority} />
			</div>
		</div>
		<div class="field">
			<div class="wi-new-label">
				<label for="wi-secondary">次级关键词</label>
				<NewBadge anchor="world-info.semantics" />
			</div>
			<input
				id="wi-secondary"
				class="input"
				bind:value={draftSecondaryKeys}
				placeholder="如：开放，安静"
			/>
		</div>
		<div class="field">
			<label for="wi-content">设定内容</label>
			<textarea
				id="wi-content"
				class="textarea"
				bind:value={draftContent}
				placeholder="命中时注入上下文的内容"></textarea>
		</div>
		<button class="btn btn-primary" onclick={addEntry}>添加条目</button>
	</div>

	{#if evaluation}
		<div class="card wi-debug" aria-label="世界书命中调试">
			<h3 class="card-title wi-new-title">
				命中调试
				<NewBadge anchor="world-info.match-debug" />
			</h3>
			<p class="muted">已注入 {evaluation.estimatedTokens} / {evaluation.tokenBudget} token</p>
			{#each evaluation.hits as hit (hit.entryId)}
				<div class="wi-hit">
					<strong
						>{entries.find((entry) => entry.id === hit.entryId)?.comment || hit.entryId}</strong
					>
					<span>{hit.reason}{hit.truncated ? ' · 已截断' : ''}</span>
					{#if hit.matchedKeys.length > 0}<span>关键词：{hit.matchedKeys.join('、')}</span>{/if}
				</div>
			{:else}
				<p class="muted">本次没有激活条目</p>
			{/each}
			{#each evaluation.skipped as skip (skip.entryId)}
				<div class="wi-skip">
					{entries.find((entry) => entry.id === skip.entryId)?.comment ||
						skip.entryId}：{skipReason(skip.reason)}
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.wi-new-title,
	.wi-new-label {
		display: flex;
		align-items: center;
		gap: 8px;
	}
</style>
