<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		label: string;
		help?: string;
		id?: string;
		children: Snippet;
	}

	let { label, help = '', id, children }: Props = $props();
</script>

<div class="settings-field-row" data-settings-item={id}>
	<div class="settings-field-copy">
		<div class="settings-field-label">{label}</div>
		{#if help !== ''}
			<div class="settings-field-help">{help}</div>
		{/if}
	</div>
	<div class="settings-field-control">{@render children()}</div>
</div>

<style>
	.settings-field-row {
		display: grid;
		grid-template-columns: minmax(180px, 0.9fr) minmax(260px, 1.1fr);
		gap: 28px;
		align-items: center;
		padding: 9px 0;
		scroll-margin-top: 18px;
	}

	.settings-field-copy {
		min-width: 0;
	}

	.settings-field-label {
		color: var(--text-1);
		font-size: 13.5px;
	}

	.settings-field-help {
		margin-top: 3px;
		color: var(--text-3);
		font-size: 12px;
		line-height: 1.45;
	}

	.settings-field-control {
		min-width: 0;
		display: flex;
		justify-content: flex-end;
	}

	.settings-field-control > :global(*) {
		width: min(100%, 384px);
	}

	@media (max-width: 820px) {
		.settings-field-row {
			grid-template-columns: 1fr;
			gap: 8px;
		}

		.settings-field-control {
			justify-content: flex-start;
		}
	}
</style>
