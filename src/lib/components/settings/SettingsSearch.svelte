<script lang="ts">
	import { onMount } from 'svelte';
	import { searchSettings, type SettingsSearchItem } from '../../settings/search';
	import { getSettingsSection } from '../../settings/metadata';
	import Icon from '../Icon.svelte';

	interface Props {
		onSelect: (item: SettingsSearchItem) => void;
		onEscape: () => void;
	}

	let { onSelect, onEscape }: Props = $props();

	let query = $state('');
	let open = $state(false);
	let activeIndex = $state(0);
	let inputEl = $state<HTMLInputElement | null>(null);
	let rootEl = $state<HTMLDivElement | null>(null);

	const results = $derived(searchSettings(query));

	export function focus(): void {
		inputEl?.focus();
	}

	export function clear(): void {
		query = '';
		open = false;
	}

	function updateQuery(value: string): void {
		query = value;
		activeIndex = 0;
		open = value.trim() !== '';
	}

	function choose(item: SettingsSearchItem): void {
		query = '';
		open = false;
		onSelect(item);
		inputEl?.focus();
	}

	function onKeydown(event: KeyboardEvent): void {
		if (event.key === 'ArrowDown' && results.length > 0) {
			event.preventDefault();
			activeIndex = (activeIndex + 1) % results.length;
			return;
		}
		if (event.key === 'ArrowUp' && results.length > 0) {
			event.preventDefault();
			activeIndex = (activeIndex - 1 + results.length) % results.length;
			return;
		}
		if (event.key === 'Enter') {
			const selected = results[activeIndex];
			if (selected !== undefined) {
				event.preventDefault();
				choose(selected);
			}
			return;
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			if (query !== '') {
				clear();
				inputEl?.focus();
			} else {
				open = false;
				onEscape();
			}
		}
	}

	onMount(() => {
		const onDocumentClick = (event: MouseEvent): void => {
			if (rootEl !== null && !rootEl.contains(event.target as Node)) {
				open = false;
			}
		};
		document.addEventListener('click', onDocumentClick);
		return () => document.removeEventListener('click', onDocumentClick);
	});
</script>

<div class="settings-search" bind:this={rootEl}>
	<div class="settings-search-box">
		<Icon name="search" size={14} />
		<input
			bind:this={inputEl}
			value={query}
			oninput={(event) => updateQuery(event.currentTarget.value)}
			onkeydown={onKeydown}
			placeholder="搜索设置"
			aria-label="搜索设置"
			autocomplete="off"
			spellcheck="false"
			role="combobox"
			aria-expanded={open}
			aria-controls="settings-search-results"
			aria-autocomplete="list"
		/>
		{#if query !== ''}
			<button
				type="button"
				class="settings-search-clear"
				onclick={() => {
					clear();
					inputEl?.focus();
				}}
				aria-label="清空搜索"
			>
				<Icon name="x" size={12} />
			</button>
		{:else}
			<kbd>⌘K</kbd>
		{/if}
	</div>
	{#if open}
		<div
			class="settings-search-results"
			id="settings-search-results"
			role="listbox"
			aria-label="搜索结果"
		>
			{#if results.length === 0}
				<div class="settings-search-empty" role="status">没有匹配的设置项</div>
			{:else}
				{#each results as item, index (item.id)}
					{@const page = getSettingsSection(item.section)}
					<button
						type="button"
						class="settings-search-result"
						class:active={index === activeIndex}
						role="option"
						aria-selected={index === activeIndex}
						onmouseenter={() => (activeIndex = index)}
						onclick={() => choose(item)}
					>
						<span class="settings-search-result-copy">
							<strong>{item.title}</strong>
							<small>{page?.label ?? ''} · {item.description}</small>
						</span>
						{#if page}
							<Icon name={page.icon} size={14} />
						{/if}
					</button>
				{/each}
			{/if}
		</div>
	{/if}
</div>

<style>
	.settings-search {
		position: relative;
		z-index: 20;
	}

	.settings-search-box {
		height: 36px;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 10px;
		border: none;
		border-radius: 9px;
		background: var(--bg-1);
		box-shadow: inset 0 0 0 1px var(--border-2);
		color: var(--text-3);
		transition: box-shadow 0.14s;
	}

	.settings-search-box:focus-within {
		box-shadow: inset 0 0 0 1px var(--accent);
		color: var(--text-1);
	}

	.settings-search-box input {
		width: 100%;
		min-width: 0;
		border: 0;
		outline: none;
		box-shadow: none;
		background: transparent;
		color: var(--text-1);
		font-size: 13px;
	}

	.settings-search-box input::placeholder {
		color: var(--text-3);
	}

	.settings-search-box kbd {
		flex: none;
		padding: 1px 5px;
		border: 1px solid var(--border-2);
		border-radius: 4px;
		color: var(--text-3);
		background: var(--bg-2);
		font: 10px var(--font-mono);
	}

	.settings-search-clear {
		width: 20px;
		height: 20px;
		flex: none;
		display: grid;
		place-items: center;
		padding: 0;
		border: 0;
		border-radius: 5px;
		background: transparent;
		color: var(--text-3);
	}

	.settings-search-clear:hover {
		background: var(--bg-hover);
		color: var(--text-1);
	}

	.settings-search-results {
		position: absolute;
		top: calc(100% + 6px);
		left: 0;
		right: 0;
		max-height: 420px;
		overflow-y: auto;
		padding: 6px;
		background: var(--bg-2);
		border: 1px solid var(--border-2);
		border-radius: 11px;
		box-shadow: var(--shadow-lg);
	}

	.settings-search-result {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 8px 9px;
		border: 0;
		border-radius: 7px;
		background: transparent;
		color: var(--text-2);
		text-align: left;
	}

	.settings-search-result:hover,
	.settings-search-result.active {
		background: var(--accent-soft);
		color: var(--text-1);
	}

	.settings-search-result-copy {
		min-width: 0;
	}

	.settings-search-result strong {
		display: block;
		font-size: 12.5px;
		font-weight: 550;
	}

	.settings-search-result small {
		display: block;
		margin-top: 1px;
		color: var(--text-3);
		font-size: 11px;
	}

	.settings-search-empty {
		padding: 14px 10px;
		color: var(--text-3);
		font-size: 12px;
		text-align: center;
	}
</style>
