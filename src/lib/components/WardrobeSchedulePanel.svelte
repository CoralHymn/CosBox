<script lang="ts">
	import {
		DAY_NAMES,
		describeCurrentActivity,
		formatMinutesOfDay,
		formatWorldTime,
		sortScheduleEntries
	} from '../core/state';
	import type { CharacterState, OutfitSlot, StatePatch } from '../core/types';
	import { wardrobeItemsForSlot } from '../context/state-summary';
	import { getEditionRules, isWardrobeItemHidden } from '../platform/edition';

	interface Props {
		characterState: CharacterState;
		onUpdate: (patch: StatePatch, desc: string) => void;
	}

	let { characterState, onUpdate }: Props = $props();

	const rules = getEditionRules();
	const slots = rules.outfitSlots;

	const wardrobe = $derived(characterState.outfit.wardrobe);
	const visibleWardrobe = $derived(wardrobe.filter((item) => !isWardrobeItemHidden(item, rules)));

	/** 每个槽位的真实衣柜候选（按版本可见性过滤）。 */
	const slotGroups = $derived(
		slots.map((slot) => ({
			...slot,
			items: wardrobeItemsForSlot(visibleWardrobe, slot.key)
		}))
	);

	const accessoryItems = $derived(wardrobeItemsForSlot(visibleWardrobe, 'accessory'));

	const sortedEntries = $derived(sortScheduleEntries(characterState.schedule.entries));
	const todayEntries = $derived(
		sortedEntries.filter((entry) => entry.day === characterState.schedule.time.day)
	);
	/** 当前星期没有条目时回退展示整张周日程表，保证真实数据始终可见。 */
	const shownEntries = $derived(todayEntries.length > 0 ? todayEntries : sortedEntries);
	const usingFallbackSchedule = $derived(todayEntries.length === 0 && sortedEntries.length > 0);

	function currentOutfitText(slot: OutfitSlot): string {
		const value = characterState.outfit[slot];
		return value !== null && value.trim() !== '' ? value : '未穿';
	}

	function wearSlot(slot: OutfitSlot, item: string): void {
		const patch: Partial<CharacterState['outfit']> = {};
		patch[slot] = item;
		onUpdate({ outfit: patch }, '更新穿着');
	}

	function toggleAccessory(name: string): void {
		const current = characterState.outfit.accessories;
		const next = current.includes(name)
			? current.filter((item) => item !== name)
			: [...current, name];
		onUpdate({ outfit: { accessories: next } }, '更新穿着');
	}

	function placeName(locationId: string | undefined): string {
		if (locationId === undefined || locationId === '') {
			return '';
		}
		const place = characterState.places.find((item) => item.id === locationId);
		if (place === undefined) {
			return locationId;
		}
		return place.category === '' ? place.name : `${place.category} > ${place.name}`;
	}
</script>

<div class="panel wardrobe-schedule-panel">
	<h2 class="panel-title">衣柜日程</h2>
	<p class="panel-sub">
		当前穿着、真实衣柜快速换装与日程安排；完整维护仍在「世界」中的衣柜与日程页。
	</p>

	<div class="card">
		<div class="ws-card-head">
			<h3 class="card-title">当前时间与穿着</h3>
			<span class="badge-pill accent"
				>{formatWorldTime(characterState.schedule.time)} · {describeCurrentActivity(
					characterState.schedule
				)}</span
			>
		</div>
		<div class="ws-outfit-summary">
			{#each slots as slot (slot.key)}
				<span class="ws-outfit-row">
					<span class="ws-outfit-key">{slot.label}</span>
					<span class="ws-outfit-value" class:empty={currentOutfitText(slot.key) === '未穿'}>
						{currentOutfitText(slot.key)}
					</span>
				</span>
			{/each}
			<span class="ws-outfit-row">
				<span class="ws-outfit-key">配饰</span>
				<span
					class="ws-outfit-value"
					class:empty={characterState.outfit.accessories.length === 0}
				>
					{characterState.outfit.accessories.length > 0
						? characterState.outfit.accessories.join('、')
						: '未佩戴'}
				</span>
			</span>
		</div>
	</div>

	<div class="card">
		<h3 class="card-title">快速换装</h3>
		{#if visibleWardrobe.length === 0}
			<p class="empty-hint">衣柜里还没有可用衣物，可在「世界 → 衣柜」添加。</p>
		{:else}
			{#each slotGroups as group (group.key)}
				{#if group.items.length > 0}
					<div class="ws-quick-group">
						<div class="ws-quick-label">{group.label}</div>
						<div class="ws-quick-chips">
							{#each group.items as item (item.id)}
								{@const active = characterState.outfit[group.key] === item.name}
								<button
									type="button"
									class="quick-wear-chip"
									class:active
									aria-pressed={active}
									aria-label={`${group.label}：${item.name}`}
									title={item.description}
									onclick={() => wearSlot(group.key, item.name)}
								>
									{item.name}
								</button>
							{/each}
						</div>
					</div>
				{/if}
			{/each}
			{#if accessoryItems.length > 0}
				<div class="ws-quick-group">
					<div class="ws-quick-label">配饰</div>
					<div class="ws-quick-chips">
						{#each accessoryItems as item (item.id)}
							{@const active = characterState.outfit.accessories.includes(item.name)}
							<button
								type="button"
								class="quick-wear-chip"
								class:active
								aria-pressed={active}
								aria-label={`配饰：${item.name}`}
								title={item.description}
								onclick={() => toggleAccessory(item.name)}
							>
								{item.name}
							</button>
						{/each}
					</div>
				</div>
			{/if}
		{/if}
	</div>

	<div class="card">
		<div class="ws-card-head">
			<h3 class="card-title">
				{usingFallbackSchedule ? '日程安排' : '今日日程'}
			</h3>
			<span class="muted">{shownEntries.length} 项</span>
		</div>
		{#if shownEntries.length === 0}
			<p class="empty-hint">暂无日程安排。</p>
		{:else}
			{#if usingFallbackSchedule}
				<p class="muted ws-schedule-note">今日暂无安排，展示完整日程表。</p>
			{/if}
			<div class="ws-schedule-list">
				{#each shownEntries as entry (entry.id)}
					{@const loc = placeName(entry.locationId)}
					<div class="ws-schedule-row">
						<span class="ws-schedule-time"
							>{formatMinutesOfDay(entry.start)}–{formatMinutesOfDay(entry.end)}</span
						>
						<span class="ws-schedule-main">
							<span class="ws-schedule-title">{entry.title}</span>
							<span class="ws-schedule-meta">
								{#if usingFallbackSchedule}{DAY_NAMES[entry.day] ?? ''} · {/if}{loc ||
									'未指定地点'}
							</span>
						</span>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</div>

<style>
	.ws-card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 10px;
	}

	.ws-card-head .card-title {
		margin: 0;
	}

	.ws-card-head .badge-pill {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		max-width: 62%;
	}

	.ws-outfit-summary {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.ws-outfit-row {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 10px;
		padding-bottom: 6px;
		border-bottom: 1px solid var(--border-1);
		font-size: 12.5px;
	}

	.ws-outfit-row:last-child {
		padding-bottom: 0;
		border-bottom: none;
	}

	.ws-outfit-key {
		flex: none;
		color: var(--text-3);
		font-size: 11.5px;
	}

	.ws-outfit-value {
		min-width: 0;
		text-align: right;
		color: var(--text-1);
		word-break: break-word;
	}

	.ws-outfit-value.empty {
		color: var(--text-3);
	}

	.ws-quick-group + .ws-quick-group {
		margin-top: 10px;
		padding-top: 10px;
		border-top: 1px solid var(--border-1);
	}

	.ws-quick-label {
		margin-bottom: 6px;
		font-size: 11.5px;
		color: var(--text-3);
	}

	.ws-quick-chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.quick-wear-chip {
		padding: 5px 9px;
		border: 1px solid var(--border-1);
		border-radius: 999px;
		background: var(--bg-app-surface-2, var(--bg-2));
		color: var(--text-2);
		font-size: 12px;
		line-height: 1.3;
		transition:
			border-color 0.12s,
			background 0.12s,
			color 0.12s;
	}

	.quick-wear-chip:hover {
		border-color: var(--accent);
		color: var(--text-1);
	}

	.quick-wear-chip.active {
		background: var(--accent-soft);
		border-color: var(--accent);
		color: var(--accent);
		font-weight: 600;
	}

	.ws-schedule-note {
		margin: -4px 0 8px;
		font-size: 11.5px;
	}

	.ws-schedule-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.ws-schedule-row {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		font-size: 12.5px;
	}

	.ws-schedule-time {
		flex: none;
		min-width: 82px;
		color: var(--accent);
		font-family: var(--font-mono, ui-monospace, monospace);
		font-size: 11.5px;
		padding-top: 1px;
	}

	.ws-schedule-main {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.ws-schedule-title {
		color: var(--text-1);
		font-weight: 600;
		word-break: break-word;
	}

	.ws-schedule-meta {
		color: var(--text-3);
		font-size: 11.5px;
		word-break: break-word;
	}
</style>
