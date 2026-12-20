<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { BranchSummary, CharacterState, SnapshotNode, StatePatch } from '../core/types';
	import type { ContextBundle } from '../context/pipeline';
	import type { CompactionState } from '../llm/compaction';
	import type { LlmConfig, TokenUsage } from '../llm/types';
	import type { InspectorTab } from '../nav';
	import ContextPanel from './ContextPanel.svelte';
	import StatePanel from './StatePanel.svelte';
	import StatePreview from './StatePreview.svelte';
	import VersionPanel from './VersionPanel.svelte';
	import WardrobeSchedulePanel from './WardrobeSchedulePanel.svelte';

	interface Props {
		active: InspectorTab;
		onSelect: (tab: InspectorTab) => void;
		/** 演示状态变化脉冲（StatePreview 高亮）。 */
		pulse?: number;
		characterState: CharacterState;
		onStateUpdate: (patch: StatePatch, desc: string) => void;
		snapshots: SnapshotNode[];
		headId: string | null;
		branches: BranchSummary[];
		onCheckout: (id: string) => void;
		onAddCheckpoint: (desc: string) => void;
		onDeleteBranch: (tipId: string) => void;
		onDeleteBranches: (tipIds: string[]) => void;
		config: LlmConfig;
		context: ContextBundle | null;
		usage: TokenUsage | null;
		restored?: { keptRecent: number } | null;
		compaction: CompactionState | null;
		autoCompact: boolean;
		compactThreshold: number;
		compacting: boolean;
		onCompactNow: () => void;
		/** 版本页顶部的演示引导卡（仅 Web 示例工作区提供）。 */
		cue?: Snippet;
	}

	let {
		active,
		onSelect,
		pulse = 0,
		characterState,
		onStateUpdate,
		snapshots,
		headId,
		branches,
		onCheckout,
		onAddCheckpoint,
		onDeleteBranch,
		onDeleteBranches,
		config,
		context,
		usage,
		restored = null,
		compaction,
		autoCompact,
		compactThreshold,
		compacting,
		onCompactNow,
		cue
	}: Props = $props();

	const tabs: { id: InspectorTab; label: string }[] = [
		{ id: 'state', label: '状态' },
		{ id: 'wardrobe', label: '衣柜日程' },
		{ id: 'timeline', label: '时间线' },
		{ id: 'context', label: '上下文' }
	];
</script>

<div class="inspector-tabs" aria-label="检视器分页">
	{#each tabs as tab (tab.id)}
		<button
			class="insp-tab"
			class:active={active === tab.id}
			data-itab={tab.id}
			aria-pressed={active === tab.id}
			onclick={() => onSelect(tab.id)}
		>
			{tab.label}
		</button>
	{/each}
</div>
<div class="inspector-body">
	{#if active === 'state'}
		<div class="insp-block">
			<StatePreview {characterState} {pulse} />
		</div>
		<StatePanel {characterState} onUpdate={onStateUpdate} />
	{:else if active === 'wardrobe'}
		<WardrobeSchedulePanel {characterState} onUpdate={onStateUpdate} />
	{:else if active === 'timeline'}
		{@render cue?.()}
		<VersionPanel
			{snapshots}
			{headId}
			{branches}
			{onCheckout}
			{onAddCheckpoint}
			{onDeleteBranch}
			{onDeleteBranches}
		/>
	{:else}
		<div class="insp-block">
			<ContextPanel
				{config}
				{context}
				{usage}
				{restored}
				{compaction}
				{autoCompact}
				{compactThreshold}
				{compacting}
				{onCompactNow}
			/>
		</div>
	{/if}
</div>
