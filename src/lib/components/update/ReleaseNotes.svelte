<script lang="ts">
	import { parseReleaseNotes } from '../../platform/release-notes';

	let { notes }: { notes: string } = $props();
	const groups = $derived(parseReleaseNotes(notes));
	const expanded = $state<Record<number, boolean>>({});
</script>

<div class="release-notes" aria-label="更新内容">
	{#each groups as group, groupIndex (group.title)}
		<details class="note-group" open={groupIndex === 0}>
			<summary>
				<span>{group.title}</span>
				<span class="note-count">{group.items.length}</span>
			</summary>
			<ul>
				{#each group.items.slice(0, expanded[groupIndex] ? group.items.length : 3) as item, index (index)}
					<li>{item}</li>
				{/each}
			</ul>
			{#if group.items.length > 3}
				<button
					class="note-more"
					type="button"
					onclick={() => (expanded[groupIndex] = !expanded[groupIndex])}
				>
					{expanded[groupIndex] ? '收起' : `显示全部 ${group.items.length} 条`}
				</button>
			{/if}
		</details>
	{/each}
</div>

<style>
	.release-notes {
		display: grid;
		gap: 8px;
	}

	.note-group {
		border: 1px solid var(--border-1);
		border-radius: var(--radius-sm);
		background: var(--bg-2);
		overflow: hidden;
	}

	.note-group summary {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 12px;
		cursor: pointer;
		list-style: none;
		color: var(--text-2);
		font-size: 12.5px;
		font-weight: 600;
	}

	.note-group summary::-webkit-details-marker {
		display: none;
	}

	.note-group summary::before {
		content: '';
		width: 6px;
		height: 6px;
		border-right: 1.5px solid currentColor;
		border-bottom: 1.5px solid currentColor;
		transform: rotate(-45deg);
		transition: transform 160ms ease;
	}

	.note-group[open] summary::before {
		transform: rotate(45deg);
	}

	.note-count {
		margin-left: auto;
		color: var(--text-3);
		font: 10.5px var(--font-mono);
	}

	.note-group ul {
		display: grid;
		gap: 7px;
		margin: 0;
		padding: 0 12px 10px 30px;
		color: var(--text-2);
		font-size: 12.5px;
		line-height: 1.55;
	}

	.note-group li::marker {
		color: var(--text-3);
	}

	.note-more {
		margin: 0 0 10px 30px;
		padding: 2px 0;
		border: 0;
		background: transparent;
		color: var(--accent);
		cursor: pointer;
		font: inherit;
		font-size: 11.5px;
	}

	.note-group summary:focus-visible,
	.note-more:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (prefers-reduced-motion: reduce) {
		.note-group summary::before {
			transition: none;
		}
	}
</style>
