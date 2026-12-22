<script lang="ts">
	import { Check } from '@lucide/svelte';

	interface Props {
		checked: boolean;
		onChange: (checked: boolean) => void;
		id?: string;
		label?: string;
		ariaLabel?: string;
		disabled?: boolean;
		className?: string;
	}

	let {
		checked,
		onChange,
		id,
		label,
		ariaLabel,
		disabled = false,
		className = ''
	}: Props = $props();
</script>

<label class="checkbox-control {className}" class:disabled>
	<input
		type="checkbox"
		{id}
		{checked}
		{disabled}
		aria-label={ariaLabel}
		onchange={(event) => onChange(event.currentTarget.checked)}
	/>
	<span class="checkbox-box" aria-hidden="true"><Check size={12} /></span>
	{#if label !== undefined}
		<span class="checkbox-label">{label}</span>
	{/if}
</label>

<style>
	.checkbox-control {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 7px;
		cursor: pointer;
		color: var(--text-2);
		font-size: 12.5px;
	}

	.checkbox-control.disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}

	.checkbox-control input {
		position: absolute;
		width: 18px;
		height: 18px;
		margin: 0;
		opacity: 0;
	}

	.checkbox-box {
		width: 18px;
		height: 18px;
		flex: none;
		display: grid;
		place-items: center;
		border: 1px solid var(--border-2);
		border-radius: 5px;
		background: var(--bg-2);
		color: transparent;
		transition:
			background 120ms,
			border-color 120ms,
			color 120ms;
	}

	.checkbox-control input:checked + .checkbox-box {
		border-color: var(--accent);
		background: var(--accent);
		color: var(--on-accent);
	}

	.checkbox-control input:focus-visible + .checkbox-box {
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 35%, transparent);
	}

	.checkbox-label {
		min-width: 0;
	}
</style>
