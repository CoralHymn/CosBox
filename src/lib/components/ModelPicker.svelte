<script lang="ts">
	import { Check, ChevronDown, Layers, Search } from '@lucide/svelte';
	import { SvelteMap } from 'svelte/reactivity';

	export interface ModelPickerOption {
		value: string;
		providerId: string;
		providerLabel: string;
		accountLabel: string;
		model: string;
		contextWindow?: number;
		maxTokens?: number;
	}

	interface Props {
		options: ModelPickerOption[];
		value: string;
		onSelect: (value: string) => void;
		disabled?: boolean;
		mobile?: boolean;
		triggerLabel?: string;
		menuMode?: boolean;
	}

	let { options, value, onSelect, disabled = false, mobile = false, triggerLabel, menuMode = false }: Props = $props();

	let open = $state(false);
	let query = $state('');
	let rootEl = $state<HTMLDivElement | null>(null);
	let searchEl = $state<HTMLInputElement | null>(null);

	const current = $derived(options.find((option) => option.value === value) ?? options[0] ?? null);
	const filtered = $derived.by(() => {
		const q = query.trim().toLowerCase();
		if (q === '') return options;
		return options.filter((option) =>
			`${option.providerLabel} ${option.accountLabel} ${option.model}`.toLowerCase().includes(q)
		);
	});
	const groups = $derived.by(() => {
		const map = new SvelteMap<string, ModelPickerOption[]>();
		for (const option of filtered) {
			const key = `${option.providerLabel}\u0000${option.accountLabel}`;
			const list = map.get(key) ?? [];
			list.push(option);
			map.set(key, list);
		}
		return [...map.entries()].map(([key, items]) => {
			const [providerLabel, accountLabel] = key.split('\u0000');
			return { providerLabel: providerLabel ?? '', accountLabel: accountLabel ?? '', items };
		});
	});

	function toggle(): void {
		if (disabled) return;
		open = !open;
		if (open) {
			query = '';
			requestAnimationFrame(() => searchEl?.focus({ preventScroll: true }));
		}
	}

	function choose(next: string): void {
		onSelect(next);
		open = false;
		query = '';
	}

	function onKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			open = false;
		}
	}

	$effect(() => {
		if (!open) return;
		const onPointerDown = (event: PointerEvent): void => {
			if (rootEl !== null && !rootEl.contains(event.target as Node)) {
				open = false;
			}
		};
		window.addEventListener('pointerdown', onPointerDown);
		return () => window.removeEventListener('pointerdown', onPointerDown);
	});
</script>

<div class="model-picker" class:mobile class:menu-mode={menuMode} bind:this={rootEl}>
	<button
		type="button"
		class="model-picker-trigger"
		aria-label="切换模型"
		aria-expanded={open}
		disabled={disabled}
		onclick={toggle}
	>
		<Layers size={mobile ? 15 : 13} />
		<span class="model-picker-label">{triggerLabel ?? current?.model ?? '选择模型'}</span>
		<ChevronDown size={12} />
	</button>
	{#if open}
		<div class="model-picker-popup" role="dialog" aria-label="切换模型" tabindex="-1" onkeydown={onKeydown}>
			<div class="model-picker-search">
				<Search size={13} />
				<input
					bind:this={searchEl}
					value={query}
					oninput={(event) => (query = event.currentTarget.value)}
					placeholder="搜索模型…"
					aria-label="搜索模型"
				/>
			</div>
			<div class="model-picker-list" role="listbox" aria-label="可用模型">
				{#if groups.length === 0}
					<div class="model-picker-empty">没有匹配的模型</div>
				{:else}
					{#each groups as group (group.providerLabel + '\u0000' + group.accountLabel)}
						<div class="model-picker-group-label">
							<span>{group.providerLabel}</span>
							{#if group.accountLabel !== group.providerLabel}
								<small>{group.accountLabel}</small>
							{/if}
						</div>
						{#each group.items as option (option.value)}
							<button
								type="button"
								class="model-picker-option"
								class:active={option.value === value}
								role="option"
								aria-selected={option.value === value}
								onclick={() => choose(option.value)}
							>
								<span class="model-picker-option-copy">
									<strong>{option.model}</strong>
									{#if option.contextWindow !== undefined}
										<small>{Math.round(option.contextWindow / 1000)}K 上下文</small>
									{/if}
								</span>
								{#if option.value === value}
									<Check size={14} />
								{/if}
							</button>
						{/each}
					{/each}
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	.model-picker {
		position: relative;
		min-width: 0;
	}

	.model-picker-trigger {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		max-width: 220px;
		height: 30px;
		padding: 0 9px;
		border: none;
		border-radius: 8px;
		background: var(--surface-popover);
		box-shadow: inset 0 0 0 0.5px var(--ring-light);
		color: var(--text-2);
		font-size: 11.5px;
		cursor: pointer;
	}

	.model-picker-trigger:hover {
		color: var(--text-1);
		background: color-mix(in srgb, var(--text-1) 9%, var(--bg-1));
	}

	.model-picker-trigger:disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}

	.model-picker-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.model-picker-popup {
		position: absolute;
		right: 0;
		bottom: calc(100% + 6px);
		z-index: 80;
		width: min(360px, 86vw);
		max-height: 360px;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		border-radius: 14px;
		background: var(--surface-popover);
		box-shadow: var(--shadow-floating), inset 0 0 0 0.5px var(--ring-light);
	}

	.model-picker-search {
		flex: none;
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 9px 10px;
		color: var(--text-3);
		border-bottom: 1px solid var(--border-1);
	}

	.model-picker-search input {
		width: 100%;
		min-width: 0;
		border: none;
		outline: none;
		background: transparent;
		color: var(--text-1);
		font-size: 12.5px;
	}

	.model-picker-search input::placeholder {
		color: var(--text-3);
	}

	.model-picker-list {
		min-height: 0;
		overflow-y: auto;
		padding: 6px;
	}

	.model-picker-group-label {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
		padding: 7px 8px 4px;
		color: var(--text-3);
		font-size: 10.5px;
		font-weight: 650;
		letter-spacing: 0.03em;
		text-transform: uppercase;
	}

	.model-picker-group-label small {
		overflow: hidden;
		color: var(--text-3);
		font-size: 10px;
		font-weight: 400;
		text-overflow: ellipsis;
		white-space: nowrap;
		text-transform: none;
	}

	.model-picker-option {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 8px;
		border: none;
		border-radius: 9px;
		background: transparent;
		color: var(--text-2);
		text-align: left;
		cursor: pointer;
	}

	.model-picker-option:hover,
	.model-picker-option.active {
		background: var(--accent-soft);
		color: var(--text-1);
	}

	.model-picker-option-copy {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.model-picker-option strong {
		overflow: hidden;
		font-size: 12.5px;
		font-weight: 550;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.model-picker-option small {
		color: var(--text-3);
		font-size: 10.5px;
	}

	.model-picker-empty {
		padding: 20px 10px;
		color: var(--text-3);
		font-size: 12px;
		text-align: center;
	}

	.model-picker.mobile .model-picker-trigger {
		max-width: 180px;
		height: 28px;
		background: transparent;
		box-shadow: none;
		color: var(--text-3);
	}

	.model-picker.mobile .model-picker-popup {
		left: 0;
		right: auto;
		bottom: calc(100% + 6px);
		width: min(360px, calc(100vw - 24px));
	}

	.model-picker.menu-mode {
		width: 100%;
	}

	.model-picker.menu-mode .model-picker-trigger {
		width: 100%;
		max-width: none;
		height: auto;
		min-height: 58px;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 4px;
		padding: 8px;
		border-radius: 10px;
		background: transparent;
		box-shadow: none;
		color: var(--text-2);
		font-size: 11px;
	}

	:global(.model-picker.menu-mode .model-picker-trigger svg:first-child) {
		width: 18px;
		height: 18px;
	}

	.model-picker.menu-mode .model-picker-popup {
		left: 0;
		right: 0;
		width: 100%;
	}
</style>
