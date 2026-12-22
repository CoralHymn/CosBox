<script lang="ts">
	import { Rewind, X } from '@lucide/svelte';
	import {
		DAY_NAMES,
		formatMinutesOfDay,
		formatWorldTime,
		sortScheduleEntries
	} from '../core/state';
	import type { ConfigPatch, ScheduleEntry, ScheduleState } from '../core/types';
	import type {
		GeneratedItem,
		GenerationRequest,
		GenerationResult,
		GeneratorKind
	} from '../llm/generator';
	import { newId } from '../utils/id';
	import { requestConfirmation } from '../stores/confirm.svelte';
	import AiGeneratorPanel from './AiGeneratorPanel.svelte';
	import PageHeader from './PageHeader.svelte';

	interface Props {
		schedule: ScheduleState;
		onAdvance: (minutes: number) => void;
		/** 日程条目属于世界配置：编辑不生成快照、不进版本历史。 */
		onConfig: (patch: ConfigPatch) => void;
		onAiGenerate: (request: GenerationRequest) => Promise<GenerationResult>;
		onAiImport: (kind: GeneratorKind, items: GeneratedItem[]) => Promise<void>;
		onExportConfig: (kind: GeneratorKind, items: GeneratedItem[]) => void;
		onImportConfig: (kind: GeneratorKind, raw: string) => Promise<void>;
	}

	let {
		schedule,
		onAdvance,
		onConfig,
		onAiGenerate,
		onAiImport,
		onExportConfig,
		onImportConfig
	}: Props = $props();

	let draftTitle = $state('');
	let draftDay = $state(0);
	let draftStart = $state('08:00');
	let draftEnd = $state('09:00');
	let draftLocation = $state('');
	let aiOpen = $state(false);
	let importInput = $state<HTMLInputElement | null>(null);

	/** 按时间自动排序的展示视图。 */
	const sortedEntries = $derived(sortScheduleEntries(schedule.entries));

	function timeToMinutes(value: string): number {
		const [hours, minutes] = value.split(':').map(Number);
		return (hours ?? 0) * 60 + (minutes ?? 0);
	}

	function addEntry(): void {
		const title = draftTitle.trim();
		if (title === '') {
			return;
		}
		const start = timeToMinutes(draftStart);
		const end = timeToMinutes(draftEnd);
		if (start >= end) {
			return;
		}
		const entry: ScheduleEntry = {
			id: newId(),
			day: draftDay,
			start,
			end,
			title,
			...(draftLocation.trim() !== '' ? { locationId: draftLocation.trim() } : {})
		};
		onConfig({ scheduleEntries: sortScheduleEntries([...schedule.entries, entry]) });
		draftTitle = '';
	}

	function updateEntry(id: string, patch: Partial<ScheduleEntry>): void {
		onConfig({
			scheduleEntries: sortScheduleEntries(
				schedule.entries.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry))
			)
		});
	}

	async function removeEntry(id: string): Promise<void> {
		const confirmed = await requestConfirmation({
			title: '删除日程',
			message: '确定删除该日程条目？此操作会立即保存，无法撤销。',
			confirmLabel: '删除'
		});
		if (!confirmed) {
			return;
		}
		onConfig({
			scheduleEntries: sortScheduleEntries(schedule.entries.filter((entry) => entry.id !== id))
		});
	}

	function exportConfig(): void {
		onExportConfig('schedule', schedule.entries);
	}

	async function onImportFile(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (file === undefined) {
			return;
		}
		try {
			await onImportConfig('schedule', await file.text());
		} finally {
			input.value = '';
		}
	}
</script>

<div class="panel content-panel">
	<PageHeader
		title="日程与时间"
		subtitle="推进时间会自动生成状态快照；日程会注入 LLM 上下文。"
		badge={`${schedule.entries.length} 条日程`}
	/>

	<div class="card">
		<h3 class="card-title">当前世界时间</h3>
		<p style="font-size: 22px; font-weight: 700; margin: 0 0 12px; font-family: var(--font-mono);">
			{formatWorldTime(schedule.time)}
		</p>
		<div class="row-actions">
			<button class="btn" onclick={() => onAdvance(-60)}>
				<Rewind size={14} /> -1h
			</button>
			<button class="btn" onclick={() => onAdvance(15)}>+15m</button>
			<button class="btn" onclick={() => onAdvance(60)}>+1h</button>
			<button class="btn" onclick={() => onAdvance(1440)}>+1d</button>
		</div>
	</div>

	<div class="card">
		<h3 class="card-title">日程表</h3>
		{#if schedule.entries.length === 0}
			<p class="empty-hint">暂无日程条目</p>
		{:else}
			{#each sortedEntries as entry (entry.id)}
				<div class="list-row">
					<select
						class="select"
						style="width: 86px;"
						value={entry.day}
						onchange={(event) =>
							updateEntry(entry.id, {
								day: Number((event.currentTarget as HTMLSelectElement).value)
							})}
					>
						{#each DAY_NAMES as dayName, index (index)}
							<option value={index}>{dayName}</option>
						{/each}
					</select>
					<input
						class="input"
						style="width: 92px;"
						type="time"
						value={formatMinutesOfDay(entry.start)}
						onchange={(event) =>
							updateEntry(entry.id, {
								start: timeToMinutes((event.currentTarget as HTMLInputElement).value)
							})}
					/>
					<span class="muted">—</span>
					<input
						class="input"
						style="width: 92px;"
						type="time"
						value={formatMinutesOfDay(entry.end)}
						onchange={(event) =>
							updateEntry(entry.id, {
								end: timeToMinutes((event.currentTarget as HTMLInputElement).value)
							})}
					/>
					<input
						class="input"
						style="flex: 1;"
						value={entry.title}
						onchange={(event) =>
							updateEntry(entry.id, {
								title: (event.currentTarget as HTMLInputElement).value.trim()
							})}
					/>
					<button
						class="btn btn-danger btn-small"
						onclick={() => void removeEntry(entry.id)}
						aria-label="删除条目">
						<X size={13} />
					</button>
				</div>
			{/each}
		{/if}
		<hr class="section-divider" />
		<div class="grid-2">
			<div class="field">
				<label for="entry-title">标题</label>
				<input id="entry-title" class="input" bind:value={draftTitle} placeholder="如：国文课" />
			</div>
			<div class="field">
				<label for="entry-day">星期</label>
				<select id="entry-day" class="select" bind:value={draftDay}>
					{#each DAY_NAMES as dayName, index (index)}
						<option value={index}>{dayName}</option>
					{/each}
				</select>
			</div>
			<div class="field">
				<label for="entry-start">开始</label>
				<input id="entry-start" class="input" type="time" bind:value={draftStart} />
			</div>
			<div class="field">
				<label for="entry-end">结束</label>
				<input id="entry-end" class="input" type="time" bind:value={draftEnd} />
			</div>
		</div>
		<div class="field">
			<label for="entry-location">地点 id（可选）</label>
			<input
				id="entry-location"
				class="input"
				bind:value={draftLocation}
				placeholder="如：classroom"
			/>
		</div>
		<div class="row-actions">
			<button class="btn btn-primary" onclick={addEntry}>添加条目</button>
			<button class="btn" onclick={() => (aiOpen = true)}>AI条目</button>
			<button class="btn" onclick={exportConfig}>导出</button>
			<button class="btn" onclick={() => importInput?.click()}>导入</button>
			<input
				bind:this={importInput}
				type="file"
				accept="application/json,.json"
				style="display: none;"
				onchange={onImportFile}
			/>
		</div>
	</div>
</div>

{#if aiOpen}
	<AiGeneratorPanel
		kind="schedule"
		existing={schedule.entries}
		onClose={() => (aiOpen = false)}
		onGenerate={onAiGenerate}
		onImport={(items) => onAiImport('schedule', items)}
	/>
{/if}
