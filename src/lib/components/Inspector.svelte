<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { BranchSummary, CharacterState, SnapshotNode } from '../core/types';
	import type { ContextBundle } from '../context/pipeline';
	import type { CompactionState } from '../llm/compaction';
	import type { LlmConfig, TokenUsage } from '../llm/types';
	import type { InspectorTab } from '../nav';
	import SegmentedControl from './SegmentedControl.svelte';
	import ContextPanel from './ContextPanel.svelte';
	import MonitorPanel from './MonitorPanel.svelte';
	import type { ContextPanelView, MonitorPanelView } from './context-panel/types';
	import InspectorStateView from './InspectorStateView.svelte';
	import VersionPanel from './VersionPanel.svelte';
	import WardrobeSchedulePanel from './WardrobeSchedulePanel.svelte';

	interface Props {
		active: InspectorTab;
		onSelect: (tab: InspectorTab) => void;
		/** 演示状态变化脉冲（StatePreview 高亮）。 */
		pulse?: number;
		characterState: CharacterState;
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
		/** 真实上下文用量视图；提供时上下文面板渲染新版卡片。 */
		contextView?: ContextPanelView;
		/** 真实生成指标视图；提供时右侧栏渲染新版工作状态卡片。 */
		monitorView?: MonitorPanelView;
		restored?: { keptRecent: number } | null;
		compaction: CompactionState | null;
		autoCompact: boolean;
		compactThreshold: number;
		compacting: boolean;
		onCompactNow: () => void;
		onRetryContext?: () => void;
		onRetryMonitor?: () => void;
		/** 版本页顶部的演示引导卡（仅 Web 示例工作区提供）。 */
		cue?: Snippet;
		/** 移动端底部 Sheet 使用更紧凑的分页名。 */
		mobile?: boolean;
	}

	let {
		active,
		onSelect,
		mobile = false,
		pulse = 0,
		characterState,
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
		contextView,
		monitorView,
		restored = null,
		compaction,
		autoCompact,
		compactThreshold,
		compacting,
		onCompactNow,
		onRetryContext,
		onRetryMonitor,
		cue
	}: Props = $props();

	const tabs = $derived<{ value: InspectorTab; label: string; data: string }[]>([
		{ value: 'state', label: '状态', data: 'state' },
		{ value: 'wardrobe', label: mobile ? '衣柜' : '衣柜日程', data: 'wardrobe' },
		{ value: 'timeline', label: '时间线', data: 'timeline' },
		{ value: 'context', label: '上下文', data: 'context' }
	]);
</script>

<SegmentedControl
	class="inspector-tabs"
	options={tabs}
	value={active}
	label="检视器分页"
	equalWidth
	onChange={(next) => onSelect(next as InspectorTab)}
/>
<div class="inspector-body">
	{#if active === 'state'}
		<InspectorStateView {characterState} {pulse} />
	{:else if active === 'wardrobe'}
		<WardrobeSchedulePanel {characterState} />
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
				view={contextView}
				{config}
				{context}
				{usage}
				{restored}
				{compaction}
				{autoCompact}
				{compactThreshold}
				{compacting}
				{onCompactNow}
				onRetry={onRetryContext}
			/>
		</div>
		<div class="insp-block">
			<MonitorPanel variant="sidebar" view={monitorView} onRetry={onRetryMonitor} />
		</div>
	{/if}
</div>
