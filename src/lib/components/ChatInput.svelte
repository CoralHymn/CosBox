<script lang="ts">
	import {
		Activity,
		Globe,
		LoaderCircle,
		Plus,
		Search,
		Send,
		SlidersHorizontal,
		Square
	} from '@lucide/svelte';
	import type { ClothingItem, LocationDef } from '../core/types';
	import { getEditionRules } from '../platform/edition';
	import { buildAutocompleteSuggestions } from '../utils/autocomplete';
	import ModelPicker, { type ModelPickerOption } from './ModelPicker.svelte';

	interface Props {
		disabled: boolean;
		/** 正在生成：发送按钮变为「停止」，点击打断 AI 思考/输出。 */
		busy: boolean;
		searchSupported: boolean;
		searching: boolean;
		/** 地点库：/goto 补全数据源。 */
		places: LocationDef[];
		/** 衣柜：/wear 补全数据源。 */
		wardrobe: ClothingItem[];
		/** 输入框内容变化回调（供开发者预览使用）。 */
		onTextChange?: (text: string) => void;
		onSend: (content: string, options: { search: boolean }) => void;
		onStop: () => void;
		/** 移动端原生输入条：左侧「+」菜单、仅「输入消息…」占位、Enter 换行。 */
		mobile?: boolean;
		onOpenStateSheet?: () => void;
		onAdvanceTime?: (minutes: number) => void | Promise<void>;
		onNotify?: (message: string) => void;
		/** 输入框模型切换。 */
		modelOptions?: ModelPickerOption[];
		modelValue?: string;
		onSelectModel?: (value: string) => void;
	}

	let {
		disabled,
		busy,
		searchSupported,
		searching,
		places,
		wardrobe,
		onTextChange,
		onSend,
		onStop,
		mobile = false,
		onOpenStateSheet,
		onAdvanceTime,
		onNotify,
		modelOptions = [],
		modelValue = '',
		onSelectModel
	}: Props = $props();
	let text = $state('');
	let search = $state(false);
	let activeIndex = $state(0);
	let dismissed = $state(false);
	let menuOpen = $state(false);
	let inputEl = $state<HTMLTextAreaElement | null>(null);
	let composerEl = $state<HTMLDivElement | null>(null);

	const suggestions = $derived(
		buildAutocompleteSuggestions(text, places, wardrobe, getEditionRules())
	);
	const popupVisible = $derived(suggestions.length > 0 && !dismissed);

	/** 建议列表变化时把选中项复位到第一项。 */
	$effect(() => {
		void suggestions;
		activeIndex = 0;
	});

	/** 移动端「+」菜单：点击输入条外部收起。 */
	$effect(() => {
		if (!menuOpen) {
			return;
		}
		const onPointerDown = (event: PointerEvent): void => {
			if (composerEl !== null && !composerEl.contains(event.target as Node)) {
				menuOpen = false;
			}
		};
		window.addEventListener('pointerdown', onPointerDown);
		return () => window.removeEventListener('pointerdown', onPointerDown);
	});

	/** 输入框随内容自动增高（移动端换行多行可见）。 */
	function autoResize(): void {
		if (inputEl === null) {
			return;
		}
		const maxHeight = mobile ? 96 : 150;
		inputEl.style.height = 'auto';
		const next = Math.min(inputEl.scrollHeight, maxHeight);
		inputEl.style.height = `${next}px`;
		inputEl.style.overflowY = inputEl.scrollHeight > maxHeight ? 'auto' : 'hidden';
	}

	$effect(() => {
		void text;
		if (inputEl !== null) {
			autoResize();
		}
	});

	function acceptSuggestion(index: number): void {
		const suggestion = suggestions[index];
		if (suggestion === undefined) {
			return;
		}
		const lastSpace = text.lastIndexOf(' ');
		const prefix = lastSpace === -1 ? '' : text.slice(0, lastSpace + 1);
		text = prefix + suggestion.insert;
		if (suggestion.keepOpen !== true) {
			dismissed = true;
		}
		activeIndex = 0;
		inputEl?.focus();
	}

	function submit(): void {
		const value = text.trim();
		if (value === '' || disabled) {
			return;
		}
		onSend(value, { search });
		text = '';
		search = false;
		menuOpen = false;
	}

	function onKeydown(event: KeyboardEvent): void {
		// 移动端：Enter 始终用于换行，不触发发送（只保留 Esc 关闭补全）。
		if (mobile) {
			if (popupVisible && event.key === 'Escape') {
				event.preventDefault();
				dismissed = true;
			}
			return;
		}
		if (popupVisible) {
			if (event.key === 'ArrowDown') {
				event.preventDefault();
				activeIndex = (activeIndex + 1) % suggestions.length;
				return;
			}
			if (event.key === 'ArrowUp') {
				event.preventDefault();
				activeIndex = (activeIndex - 1 + suggestions.length) % suggestions.length;
				return;
			}
			if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)) {
				event.preventDefault();
				acceptSuggestion(activeIndex);
				return;
			}
			if (event.key === 'Escape') {
				event.preventDefault();
				dismissed = true;
				return;
			}
		}
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			submit();
		}
	}

	function toggleSearch(): void {
		if (searchSupported) {
			search = !search;
		}
	}

	/** 移动端「+」菜单动作。 */
	function openStateFromMenu(): void {
		menuOpen = false;
		onOpenStateSheet?.();
	}

	function advanceFromMenu(): void {
		menuOpen = false;
		void onAdvanceTime?.(30);
	}

	function toggleMobileSearch(): void {
		if (!searchSupported) {
			return;
		}
		search = !search;
		menuOpen = false;
		onNotify?.(search ? '已开启联网增强' : '已关闭联网增强');
	}

	/** 快捷命令按钮：聚焦输入框并弹出 / 命令补全。 */
	function startCommand(): void {
		if (disabled) {
			return;
		}
		if (text.trim() === '') {
			text = '/';
		} else if (!text.startsWith('/')) {
			text = `/${text}`;
		}
		dismissed = false;
		activeIndex = 0;
		inputEl?.focus();
	}
</script>

{#if mobile}
	<div class="mp-composer" bind:this={composerEl}>
		{#if menuOpen}
			<div class="mp-comp-menu" role="menu" aria-label="更多操作">
				<button type="button" class="mp-menu-tile" role="menuitem" onclick={openStateFromMenu}>
					<span class="ico-wrap"><SlidersHorizontal size={18} /></span>
					<span>改状态</span>
				</button>
				<button type="button" class="mp-menu-tile" role="menuitem" onclick={advanceFromMenu}>
					<span class="ico-wrap"><Activity size={18} /></span>
					<span>+30分钟</span>
				</button>
				<button
					type="button"
					class="mp-menu-tile"
					class:active={search}
					role="menuitem"
					disabled={!searchSupported}
					title={searchSupported ? '联网增强' : '需先在设置中配置网络搜索'}
					onclick={toggleMobileSearch}
				>
					<span class="ico-wrap"><Globe size={18} /></span>
					<span>联网增强</span>
				</button>
			</div>
		{/if}
		{#if popupVisible}
			<div class="suggest-popup" role="listbox" aria-label="快捷命令补全">
				{#each suggestions as suggestion, i (suggestion.insert + suggestion.label)}
					<button
						type="button"
						class="suggest-item"
						class:active={i === activeIndex}
						role="option"
						aria-selected={i === activeIndex}
						onmousedown={(event) => {
							event.preventDefault();
							acceptSuggestion(i);
						}}
					>
						<span class="suggest-label">{suggestion.label}</span>
						{#if suggestion.detail !== undefined}
							<span class="muted suggest-detail">{suggestion.detail}</span>
						{/if}
					</button>
				{/each}
			</div>
		{/if}
		{#if modelOptions.length > 0}
			<div class="mp-model-row">
				<ModelPicker
					options={modelOptions}
					value={modelValue}
					onSelect={(value) => onSelectModel?.(value)}
					disabled={disabled || busy}
					mobile
				/>
			</div>
		{/if}
		<div class="mp-comp-row">
			<button
				type="button"
				class="mp-comp-plus"
				data-demo-tour="mobile-menu"
				title="更多操作"
				aria-label="更多操作"
				aria-expanded={menuOpen}
				onclick={() => (menuOpen = !menuOpen)}
			>
				<Plus size={20} />
			</button>
			<textarea
				class="mp-comp-input"
				rows="1"
				enterkeyhint="enter"
				bind:this={inputEl}
				placeholder="输入消息…"
				aria-label="输入消息"
				bind:value={text}
				onkeydown={onKeydown}
				oninput={(event) => {
					dismissed = false;
					onTextChange?.((event.currentTarget as HTMLTextAreaElement).value);
				}}
				onblur={() => {
					dismissed = true;
				}}></textarea>
			{#if busy}
				<button
					type="button"
					class="mp-comp-send"
					onclick={onStop}
					aria-label="停止生成"
					title="停止生成"
				>
					<Square size={13} fill="currentColor" strokeWidth={0} aria-hidden="true" />
				</button>
			{:else}
				<button
					type="button"
					class="mp-comp-send"
					onclick={submit}
					disabled={disabled || text.trim() === ''}
					aria-label="发送"
					title="发送"
				>
					<Send size={17} aria-hidden="true" />
				</button>
			{/if}
		</div>
	</div>
{:else}
	<div class="composer composer-box">
		{#if popupVisible}
			<div class="suggest-popup" role="listbox" aria-label="快捷命令补全">
				{#each suggestions as suggestion, i (suggestion.insert + suggestion.label)}
					<button
						type="button"
						class="suggest-item"
						class:active={i === activeIndex}
						role="option"
						aria-selected={i === activeIndex}
						onmousedown={(event) => {
							event.preventDefault();
							acceptSuggestion(i);
						}}
					>
						<span class="suggest-label">{suggestion.label}</span>
						{#if suggestion.detail !== undefined}
							<span class="muted suggest-detail">{suggestion.detail}</span>
						{/if}
					</button>
				{/each}
			</div>
		{/if}
		<textarea
			class="textarea composer-textarea"
			rows="2"
			bind:this={inputEl}
			placeholder="输入消息…"
			bind:value={text}
			onkeydown={onKeydown}
			oninput={(event) => {
				dismissed = false;
				onTextChange?.((event.currentTarget as HTMLTextAreaElement).value);
			}}
			onblur={() => {
				dismissed = true;
			}}></textarea>
		<div class="composer-toolbar">
			<div class="composer-tools-left">
				{#if modelOptions.length > 0}
					<ModelPicker
						options={modelOptions}
						value={modelValue}
						onSelect={(value) => onSelectModel?.(value)}
						disabled={disabled || busy}
					/>
				{/if}
				<button
					type="button"
					class="composer-tool-btn"
					title="快捷命令（输入 /）"
					aria-label="快捷命令"
					onclick={startCommand}
				>
					<svg
						width="12"
						height="12"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2.2"
						stroke-linecap="round"
						aria-hidden="true"
					>
						<path d="M15 4 9 20" />
					</svg>
					<span>命令</span>
				</button>
				{#if searchSupported}
					<button
						type="button"
						class="composer-tool-btn"
						class:active={search}
						title="发送时附带网络搜索"
						onclick={toggleSearch}
						disabled={searching}
						aria-pressed={search}
						aria-label="网络搜索"
					>
						{#if searching}
							<span class="spin"><LoaderCircle size={15} /></span>
						{:else}
							<Search size={15} />
						{/if}
						<span>网络搜索</span>
					</button>
				{/if}
				<span class="composer-hint">Enter 发送 · Shift+Enter 换行</span>
			</div>
			<div class="composer-actions">
				{#if busy}
					<button
						type="button"
						class="btn btn-primary btn-stop"
						onclick={onStop}
						aria-label="停止生成"
						title="停止生成"
					>
						<Square size={12} fill="currentColor" strokeWidth={0} aria-hidden="true" />
					</button>
				{:else}
					<button
						type="button"
						class="btn btn-primary btn-send"
						onclick={submit}
						disabled={disabled || text.trim() === ''}
						aria-label="发送"
					>
						<Send size={14} aria-hidden="true" />
					</button>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.mp-model-row {
		display: flex;
		align-items: center;
		justify-content: flex-start;
		margin: -2px 0 4px;
	}

	.spin {
		display: inline-flex;
		animation: spin 1s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
