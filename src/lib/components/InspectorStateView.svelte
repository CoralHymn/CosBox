<script lang="ts">
	import { describeCurrentActivity, formatWorldTime } from '../core/state';
	import type { CharacterState } from '../core/types';
	import { getEditionRules } from '../platform/edition';

	interface Props {
		characterState: CharacterState;
		/** 演示状态变化脉冲：每次状态变化递增，重播一次高亮。 */
		pulse?: number;
	}

	let { characterState, pulse = 0 }: Props = $props();

	const slots = getEditionRules().outfitSlots;

	function outfitValue(slot: keyof CharacterState['outfit']): string {
		const value = characterState.outfit[slot];
		return typeof value === 'string' && value.trim() !== '' ? value : '未穿';
	}

	const attributeEntries = $derived(Object.entries(characterState.attributes));

	function numericValue(value: unknown): number | null {
		return typeof value === 'number' && Number.isFinite(value) ? value : null;
	}

	function barWidth(value: number): string {
		const clamped = Math.min(100, Math.max(0, value));
		return `${clamped}%`;
	}
</script>

<div class="inspector-state-view" data-demo-tour="state" class:pulsing={pulse > 0}>
	{#key pulse}
		<span class="pulse-flash" aria-hidden="true"></span>
	{/key}
	<section class="insp-block insp-card">
		<div class="insp-card-head">
			<span>场景与时间</span>
			<span class="badge-pill">只读</span>
		</div>
		<div class="insp-slot-row">
			<span class="insp-slot-label">当前时间</span>
			<strong class="insp-mono">{formatWorldTime(characterState.schedule.time)}</strong>
		</div>
		<div class="insp-slot-row">
			<span class="insp-slot-label">当前活动</span>
			<span class="insp-slot-value">{describeCurrentActivity(characterState.schedule)}</span>
		</div>
		<div class="insp-slot-row">
			<span class="insp-slot-label">所在地</span>
			<span class="insp-slot-value">
				{characterState.location.category
					? `${characterState.location.category} > ${characterState.location.name}`
					: characterState.location.name}
			</span>
		</div>
	</section>

	<section class="insp-block insp-card">
		<div class="insp-card-head">
			<span>当前穿着</span>
		</div>
		{#each slots as slot (slot.key)}
			{@const value = outfitValue(slot.key)}
			<div class="insp-slot-row">
				<span class="insp-slot-label">{slot.label}</span>
				<span class="insp-slot-value" class:empty={value === '未穿'}>{value}</span>
			</div>
		{/each}
		<div class="insp-slot-row">
			<span class="insp-slot-label">配饰</span>
			<span
				class="insp-slot-value"
				class:empty={characterState.outfit.accessories.length === 0}
			>
				{characterState.outfit.accessories.length > 0
					? characterState.outfit.accessories.join('、')
					: '未佩戴'}
			</span>
		</div>
	</section>

	<section class="insp-block insp-card">
		<div class="insp-card-head">
			<span>关系与属性</span>
			<span class="muted">{attributeEntries.length} 项</span>
		</div>
		{#if attributeEntries.length === 0}
			<p class="empty-hint">暂无属性。</p>
		{:else}
			{#each attributeEntries as [key, value] (key)}
				{@const numeric = numericValue(value)}
				{#if numeric !== null}
					<div class="insp-attr-row">
						<div class="insp-attr-top">
							<span title={key}>{key}</span>
							<strong class="insp-mono">{numeric}</strong>
						</div>
						<div class="insp-attr-bar">
							<div class="insp-attr-fill" style={`width: ${barWidth(numeric)}`}></div>
						</div>
					</div>
				{:else}
					<div class="insp-slot-row">
						<span class="insp-slot-label">{key}</span>
						<span class="insp-slot-value">{String(value)}</span>
					</div>
				{/if}
			{/each}
		{/if}
	</section>

	<p class="insp-readonly-note">只读检视 · 编辑请前往主界面「角色 → 状态」</p>
</div>

<style>
	.inspector-state-view {
		position: relative;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.pulse-flash {
		position: absolute;
		inset: 0;
		border-radius: var(--radius-lg);
		pointer-events: none;
		animation: state-flash 900ms ease-out both;
	}

	@keyframes state-flash {
		0% {
			background: rgba(60, 255, 208, 0.16);
			box-shadow: 0 0 0 1px rgba(60, 255, 208, 0.55);
			opacity: 0;
		}
		22% {
			opacity: 1;
		}
		100% {
			background: transparent;
			box-shadow: 0 0 0 1px rgba(60, 255, 208, 0);
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.pulse-flash {
			animation: none;
		}
	}

	.insp-card {
		padding: 11px 12px;
	}

	.insp-card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 8px;
		font-size: 12px;
		font-weight: 650;
		color: var(--text-1);
	}

	.insp-slot-row {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 10px;
		padding: 6px 0;
		border-bottom: 1px solid var(--border-1);
		font-size: 12.5px;
	}

	.insp-slot-row:last-child {
		border-bottom: none;
		padding-bottom: 0;
	}

	.insp-slot-label {
		flex: none;
		max-width: 46%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text-3);
		font-size: 11.5px;
	}

	.insp-slot-value {
		min-width: 0;
		text-align: right;
		color: var(--text-1);
		word-break: break-word;
	}

	.insp-slot-value.empty {
		color: var(--text-3);
	}

	.insp-mono {
		font-family: var(--font-mono);
		font-size: 11.5px;
		color: var(--text-1);
	}

	.insp-attr-row {
		margin-bottom: 8px;
	}

	.insp-attr-row:last-child {
		margin-bottom: 0;
	}

	.insp-attr-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 4px;
		font-size: 12px;
		color: var(--text-1);
	}

	.insp-attr-top span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.insp-attr-bar {
		height: 6px;
		border-radius: 99px;
		background: var(--bg-1);
		overflow: hidden;
	}

	.insp-attr-fill {
		height: 100%;
		border-radius: 99px;
		background: var(--accent);
	}

	.insp-readonly-note {
		margin: 0;
		padding: 0 2px;
		font-size: 11.5px;
		line-height: 1.5;
		color: var(--text-3);
	}
</style>
