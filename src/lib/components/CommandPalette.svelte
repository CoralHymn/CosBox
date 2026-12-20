<script lang="ts">
	import { onMount } from 'svelte';
	import type { CommandItem } from '../nav';
	import Icon from './Icon.svelte';
	import { pushOverlay, type OverlayHandle } from '../utils/overlay-stack';

	interface Props {
		items: CommandItem[];
		onClose: () => void;
	}

	let { items, onClose }: Props = $props();

	let query = $state('');
	let activeIndex = $state(0);
	let inputEl = $state<HTMLInputElement | null>(null);
	let listEl = $state<HTMLDivElement | null>(null);
	let modalEl = $state<HTMLDivElement | null>(null);
	let overlay: OverlayHandle | null = null;

	const filtered = $derived.by(() => {
		const q = query.trim().toLowerCase();
		if (q === '') {
			return items;
		}
		return items.filter((item) => {
			const haystack = `${item.label} ${item.hint ?? ''} ${item.group} ${item.keywords ?? ''}`.toLowerCase();
			return haystack.includes(q);
		});
	});

	$effect(() => {
		void filtered;
		activeIndex = 0;
	});

	$effect(() => {
		if (listEl !== null) {
			const active = listEl.querySelector<HTMLElement>('[aria-selected="true"]');
			active?.scrollIntoView({ block: 'nearest' });
		}
	});

	onMount(() => {
		overlay = pushOverlay();
		const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		inputEl?.focus();
		return () => {
			overlay?.dispose();
			overlay = null;
			if (previous !== null && previous.isConnected) {
				previous.focus();
			}
		};
	});

	function close(): void {
		onClose();
	}

	function execute(item: CommandItem): void {
		close();
		void item.run();
	}

	function onInputKeydown(event: KeyboardEvent): void {
		const count = filtered.length;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			if (count > 0) {
				activeIndex = (activeIndex + 1) % count;
			}
			return;
		}
		if (event.key === 'ArrowUp') {
			event.preventDefault();
			if (count > 0) {
				activeIndex = (activeIndex - 1 + count) % count;
			}
			return;
		}
		if (event.key === 'Home') {
			event.preventDefault();
			activeIndex = 0;
			return;
		}
		if (event.key === 'End') {
			event.preventDefault();
			activeIndex = Math.max(0, count - 1);
			return;
		}
		if (event.key === 'Enter') {
			event.preventDefault();
			const item = filtered[activeIndex];
			if (item !== undefined) {
				execute(item);
			}
			return;
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			if (query !== '') {
				query = '';
				inputEl?.focus();
			} else {
				close();
			}
		}
	}

	function trapFocus(event: KeyboardEvent): void {
		if (modalEl === null) {
			return;
		}
		const items = Array.from(
			modalEl.querySelectorAll<HTMLElement>(
				'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
			)
		).filter((el) => el.offsetParent !== null || el === document.activeElement);
		if (items.length === 0) {
			event.preventDefault();
			return;
		}
		const first = items[0]!;
		const last = items[items.length - 1]!;
		const active = document.activeElement;
		if (event.shiftKey) {
			if (active === first || !modalEl.contains(active)) {
				event.preventDefault();
				last.focus();
			}
		} else if (active === last || !modalEl.contains(active)) {
			event.preventDefault();
			first.focus();
		}
	}

	function onWindowKeydown(event: KeyboardEvent): void {
		if (overlay === null || !overlay.isTop()) {
			return;
		}
		if (event.key === 'Tab') {
			trapFocus(event);
			return;
		}
		if (event.key !== 'Escape') {
			return;
		}
		if (event.target === inputEl) {
			return;
		}
		event.preventDefault();
		close();
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

<div
	class="cmd-overlay open"
	role="presentation"
	onclick={(event) => {
		if (event.target === event.currentTarget) {
			close();
		}
	}}
>
	<div class="cmd-modal" role="dialog" aria-modal="true" aria-label="命令面板" bind:this={modalEl}>
		<div class="cmd-head">
			<Icon name="search" size={16} />
			<input
				class="cmd-input"
				bind:this={inputEl}
				bind:value={query}
				placeholder="搜索命令、工作区、页面或设置…"
				aria-label="搜索命令"
				autocomplete="off"
				spellcheck="false"
				onkeydown={onInputKeydown}
			/>
			<span class="kbd-chip">ESC</span>
		</div>
		<div class="cmd-list" role="listbox" aria-label="可用命令" bind:this={listEl}>
			{#if filtered.length === 0}
				<div class="cmd-empty" role="status">
					<span class="cmd-empty-title">没有匹配的命令</span>
					<span class="cmd-empty-sub">换个关键词试试，例如「工作区」「主题」「时间线」。</span>
				</div>
			{:else}
				{#each filtered as item, index (item.id)}
					<button
						type="button"
						class="cmd-item"
						class:active={index === activeIndex}
						role="option"
						aria-selected={index === activeIndex}
						data-cmd-id={item.id}
						onmouseenter={() => (activeIndex = index)}
						onclick={() => execute(item)}
					>
						<span class="cmd-item-main">
							{#if item.icon !== undefined}
								<span class="cmd-item-ico"><Icon name={item.icon} size={15} /></span>
							{/if}
							<span class="cmd-item-label">{item.label}</span>
						</span>
						<span class="cmd-item-hint">
							{#if item.hint !== undefined && item.hint !== ''}
								{item.hint}
							{:else}
								{item.group}
							{/if}
						</span>
					</button>
				{/each}
			{/if}
		</div>
		<div class="cmd-foot">
			<span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
			<span><kbd>Enter</kbd> 执行</span>
			<span><kbd>Esc</kbd> 关闭</span>
		</div>
	</div>
</div>
