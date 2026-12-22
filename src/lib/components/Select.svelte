<script lang="ts">
	import { Check, ChevronDown } from '@lucide/svelte';
	import { newId } from '../utils/id';

	export interface SelectOption {
		value: string;
		label: string;
		disabled?: boolean;
	}

	interface Props {
		value: string;
		options: SelectOption[];
		onChange: (value: string) => void;
		id?: string;
		disabled?: boolean;
		ariaLabel?: string;
		className?: string;
		style?: string;
	}

	let {
		value,
		options,
		onChange,
		id,
		disabled = false,
		ariaLabel,
		className = '',
		style
	}: Props = $props();

	let open = $state(false);
	let activeIndex = $state(0);
	let rootEl = $state<HTMLDivElement | null>(null);
	let triggerEl = $state<HTMLButtonElement | null>(null);
	const listId = `select-${newId()}`;
	const optionId = (index: number): string => `${listId}-${index}`;

	const selectedIndex = $derived(options.findIndex((option) => option.value === value));
	const selected = $derived(options[selectedIndex] ?? null);

	function openList(): void {
		if (disabled) return;
		open = true;
		activeIndex = selectedIndex >= 0 ? selectedIndex : 0;
	}

	function toggle(): void {
		if (disabled) return;
		if (open) {
			open = false;
		} else {
			openList();
		}
	}

	function choose(index: number): void {
		const option = options[index];
		if (option === undefined || option.disabled) return;
		onChange(option.value);
		open = false;
		triggerEl?.focus({ preventScroll: true });
	}

	function onKeydown(event: KeyboardEvent): void {
		if (disabled) return;
		if (!open) {
			if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				openList();
				if (event.key === 'ArrowUp') {
					activeIndex = selectedIndex >= 0 ? selectedIndex : options.length - 1;
				}
			}
			return;
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			open = false;
		} else if (event.key === 'ArrowDown') {
			event.preventDefault();
			activeIndex = (activeIndex + 1) % options.length;
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			activeIndex = (activeIndex - 1 + options.length) % options.length;
		} else if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			choose(activeIndex);
		} else if (event.key === 'Tab') {
			open = false;
		}
	}

	$effect(() => {
		if (!open) return;
		const onPointerDown = (event: PointerEvent): void => {
			if (rootEl !== null && !rootEl.contains(event.target as Node)) open = false;
		};
		window.addEventListener('pointerdown', onPointerDown);
		return () => window.removeEventListener('pointerdown', onPointerDown);
	});
</script>

<div class="custom-select {className}" bind:this={rootEl} {style}>
	<button
		type="button"
		class="select-trigger"
		{id}
		{disabled}
		aria-label={ariaLabel}
		aria-haspopup="listbox"
		aria-expanded={open}
		aria-controls={listId}
		onclick={toggle}
		onkeydown={onKeydown}
		bind:this={triggerEl}
	>
		<span class="select-value">{selected?.label ?? '请选择'}</span>
		<ChevronDown size={13} aria-hidden="true" />
	</button>
	{#if open}
		<div class="select-popup" id={listId} role="listbox" aria-label={ariaLabel}>
			{#each options as option, index (option.value)}
				<button
					type="button"
					class="select-option"
					class:active={index === activeIndex}
					class:selected={option.value === value}
					id={optionId(index)}
					role="option"
					aria-selected={option.value === value}
					disabled={option.disabled}
					tabindex="-1"
					onmouseenter={() => (activeIndex = index)}
					onclick={() => choose(index)}
				>
					<span>{option.label}</span>
					{#if option.value === value}<Check size={13} aria-hidden="true" />{/if}
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.custom-select {
		position: relative;
		width: 100%;
		min-width: 0;
	}

	.select-trigger {
		width: 100%;
		min-height: 35px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 8px 10px;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--bg-app-surface-2, var(--panel-2));
		color: var(--text);
		font-size: 13.5px;
		text-align: left;
	}

	.select-trigger:focus-visible {
		border-color: var(--accent);
		outline: none;
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 25%, transparent);
	}

	.select-trigger:disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}

	.select-value {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.select-popup {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		right: 0;
		z-index: 120;
		max-height: 240px;
		overflow-y: auto;
		padding: 4px;
		border-radius: 10px;
		background: var(--surface-popover);
		box-shadow: var(--shadow-floating), inset 0 0 0 0.5px var(--ring-light);
	}

	.select-option {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 7px 8px;
		border: none;
		border-radius: 7px;
		background: transparent;
		color: var(--text-2);
		font-size: 12.5px;
		text-align: left;
	}

	.select-option:hover,
	.select-option.active {
		background: var(--accent-soft);
		color: var(--text-1);
	}

	.select-option.selected {
		color: var(--accent);
	}

	.select-option:disabled {
		cursor: not-allowed;
		opacity: 0.45;
	}

	@media (max-width: 768px) {
		.select-trigger {
			font-size: 16px;
		}
	}
</style>
