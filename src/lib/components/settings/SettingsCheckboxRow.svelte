<script lang="ts">
	import { Check } from '@lucide/svelte';

	interface Props {
		checked: boolean;
		label: string;
		description?: string;
		id?: string;
		inputId?: string;
		disabled?: boolean;
		onchange: (checked: boolean) => void;
	}

	let {
		checked,
		label,
		description = '',
		id,
		inputId,
		disabled = false,
		onchange
	}: Props = $props();
</script>

<label class="settings-check-row" data-settings-item={id} class:disabled>
	<input
		type="checkbox"
		id={inputId}
		{checked}
		{disabled}
		onchange={(event) => onchange(event.currentTarget.checked)}
	/>
	<span class="settings-check-box" aria-hidden="true"><Check size={12} /></span>
	<span class="settings-check-copy">
		<span class="settings-check-title">{label}</span>
		{#if description !== ''}
			<span class="settings-check-description">{description}</span>
		{/if}
	</span>
</label>

<style>
	.settings-check-row {
		position: relative;
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 9px 0;
		cursor: pointer;
		scroll-margin-top: 18px;
	}

	.settings-check-row.disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}

	.settings-check-row input {
		position: absolute;
		top: 1px;
		left: 0;
		width: 18px;
		height: 18px;
		margin: 0;
		opacity: 0;
		cursor: pointer;
		z-index: 1;
	}

	.settings-check-box {
		width: 18px;
		height: 18px;
		flex: none;
		display: grid;
		place-items: center;
		margin-top: 1px;
		border: 1px solid var(--border-2);
		border-radius: 5px;
		background: var(--bg-2);
		color: transparent;
		transition:
			background 0.12s,
			border-color 0.12s,
			color 0.12s;
	}

	.settings-check-row input:checked + .settings-check-box {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--on-accent);
	}

	.settings-check-row input:focus-visible + .settings-check-box {
		box-shadow: 0 0 0 2px var(--accent);
	}

	.settings-check-copy {
		min-width: 0;
	}

	.settings-check-title {
		display: block;
		color: var(--text-1);
		font-size: 13.5px;
	}

	.settings-check-description {
		display: block;
		margin-top: 2px;
		color: var(--text-3);
		font-size: 12px;
		line-height: 1.45;
	}
</style>
