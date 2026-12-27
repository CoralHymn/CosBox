<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Option {
		value: string;
		label: string;
		content?: Snippet<[string]>;
		buttonClass?: string;
		activeClass?: string;
		data?: string;
	}

	interface Props {
		options: Option[];
		value: string;
		label: string;
		onChange: (value: string) => void;
		class?: string;
		equalWidth?: boolean;
		variant?: 'default' | 'cards' | 'search';
	}

	let {
		options,
		value,
		label,
		onChange,
		class: className = '',
		equalWidth = false,
		variant = 'default'
	}: Props = $props();

	let root = $state<HTMLDivElement>();
	let indicatorX = $state(0);
	let indicatorWidth = $state(0);
	let ready = $state(false);

	function syncIndicator(): void {
		if (!root) return;
		const selected = root.querySelector<HTMLElement>('[aria-checked="true"]');
		if (!selected) {
			ready = false;
			return;
		}
		indicatorX = selected.offsetLeft;
		indicatorWidth = selected.offsetWidth;
		ready = true;
	}

	$effect(() => {
		void value;
		void options;
		syncIndicator();
		const element = root;
		if (!element) return;
		const frame = requestAnimationFrame(syncIndicator);
		const observer = new ResizeObserver(syncIndicator);
		observer.observe(element);
		for (const child of element.children) {
			if (child instanceof HTMLElement && child.hasAttribute('aria-checked')) observer.observe(child);
		}
		void document.fonts?.ready.then(syncIndicator);
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
		};
	});

	function select(index: number, focus = false): void {
		const option = options[index];
		if (!option) return;
		onChange(option.value);
		if (focus) {
			root?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[index]?.focus();
		}
	}

	function onKeydown(event: KeyboardEvent, index: number): void {
		let next: number;
		switch (event.key) {
			case 'ArrowRight':
			case 'ArrowDown':
				next = (index + 1) % options.length;
				break;
			case 'ArrowLeft':
			case 'ArrowUp':
				next = (index - 1 + options.length) % options.length;
				break;
			case 'Home':
				next = 0;
				break;
			case 'End':
				next = options.length - 1;
				break;
			default:
				return;
		}
		event.preventDefault();
		select(next, true);
	}
</script>

<div
	bind:this={root}
	class="segmented-control {className}"
	class:equal-width={equalWidth}
	class:ready
	class:cards={variant === 'cards'}
	class:search={variant === 'search'}
	role="radiogroup"
	aria-label={label}
	style:--indicator-x="{indicatorX}px"
	style:--indicator-width="{indicatorWidth}px"
>
	<span class="segmented-indicator" aria-hidden="true"></span>
	{#each options as option, index (option.value)}
		{@const active = option.value === value}
		<button
			type="button"
			class={`segmented-option ${option.buttonClass ?? ''} ${active ? (option.activeClass ?? '') : ''}`}
			class:active={active}
			role="radio"
			aria-checked={option.value === value}
			data-itab={option.data}
			tabindex={option.value === value ? 0 : -1}
			onclick={() => select(index)}
			onkeydown={(event) => onKeydown(event, index)}
		>
			{#if option.content}
				{@render option.content(option.value)}
			{:else}
				{option.label}
			{/if}
		</button>
	{/each}
</div>

<style>
	.segmented-control {
		--segment-padding: 3px;
		--segment-radius: 9px;
		--segment-indicator-bg: var(--surface-popover, var(--bg-app-surface-2, var(--panel-2)));
		--segment-indicator-shadow: var(--shadow-button, 0 1px 2px rgba(0, 0, 0, 0.2));
		position: relative;
		isolation: isolate;
		display: inline-flex;
		gap: 2px;
		padding: var(--segment-padding);
		border-radius: var(--segment-radius);
		background: color-mix(in srgb, var(--text-1) 4%, transparent);
	}

	.segmented-control.equal-width {
		display: flex;
	}

	.segmented-control.equal-width .segmented-option {
		flex: 1 1 0;
	}

	.segmented-indicator {
		position: absolute;
		z-index: -1;
		top: var(--segment-padding);
		bottom: var(--segment-padding);
		left: 0;
		width: var(--indicator-width);
		border-radius: calc(var(--segment-radius) - var(--segment-padding));
		background: var(--segment-indicator-bg);
		box-shadow: var(--segment-indicator-shadow);
		opacity: 0;
		transform: translate3d(var(--indicator-x), 0, 0);
		transition:
			transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
			width 220ms cubic-bezier(0.22, 1, 0.36, 1),
			opacity 100ms ease;
		pointer-events: none;
	}

	.segmented-control.ready .segmented-indicator {
		opacity: 1;
	}

	.segmented-option {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		min-width: 0;
		min-height: 28px;
		padding: 4px 10px;
		border: none;
		border-radius: calc(var(--segment-radius) - var(--segment-padding));
		background: transparent;
		color: var(--text-3);
		font-size: 12px;
		white-space: nowrap;
		transition: color 120ms ease;
	}

	.segmented-option:hover {
		color: var(--text-1);
	}

	.segmented-option.active {
		background: transparent;
		color: var(--text-1);
		box-shadow: none;
	}

	.segmented-option:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}

	/* 保留接入前按钮类的布局，同时让选中反馈只来自滑动指示器。 */
	.segmented-control :global(.btn),
	.segmented-control :global(.btn-small) {
		min-height: 28px;
		padding: 4px 10px;
		border: none;
		background: transparent;
		color: var(--text-3);
		font-size: 12px;
		box-shadow: none;
	}

	.segmented-control :global(.btn.active),
	.segmented-control :global(.btn-primary) {
		border: none;
		background: transparent;
		color: var(--text-1);
		box-shadow: none;
	}

	.segmented-control.cards {
		--segment-padding: 4px;
		--segment-radius: 16px;
		--segment-indicator-bg: var(--bg-app-surface, var(--surface-card));
	}

	.segmented-control.cards,
	.segmented-control.cards .segmented-option {
		width: 100%;
	}

	.segmented-control.cards .segmented-option {
		display: block;
		padding: 6px;
	}

	.segmented-control.search {
		--segment-padding: 3px;
		--segment-radius: 10px;
		--segment-indicator-bg: var(--surface-popover);
		--segment-indicator-shadow:
			0 1px 3px rgba(0, 0, 0, 0.2), inset 0 0 0 0.5px var(--ring-light);
		background: var(--surface-canvas);
		box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.18);
	}

	.segmented-control.search .segmented-option {
		min-height: 30px;
		padding: 6px 16px;
		font-size: 12.5px;
	}

	.segmented-control.search .segmented-option.active {
		font-weight: 600;
	}

	@media (max-width: 640px) {
		.segmented-control.cards {
			gap: 4px;
			padding: 3px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.segmented-indicator {
			transition: none;
		}
	}
</style>
