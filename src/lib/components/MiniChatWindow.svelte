<script lang="ts">
	import { ArrowUpRight, MessageCircle, Minus, Plus, Square, X } from '@lucide/svelte';
	import { tick, type Snippet } from 'svelte';
	import type { WindowControlsPosition, WindowControlsStyle } from '../theme/theme';

	interface Props {
		children: Snippet;
		workspaceName: string;
		busy: boolean;
		ready?: boolean;
		onSelectConversation: () => void;
		onNewConversation: () => void;
		onOpenMain: () => void;
		controlsPosition?: WindowControlsPosition;
		controlsStyle?: WindowControlsStyle;
	}

	let {
		children,
		workspaceName,
		busy,
		ready = false,
		onSelectConversation,
		onNewConversation,
		onOpenMain,
		controlsPosition = 'right',
		controlsStyle = 'classic'
	}: Props = $props();

	let root = $state<HTMLDivElement | null>(null);
	$effect(() => {
		if (ready) {
			void tick().then(() => root?.querySelector<HTMLTextAreaElement>('textarea')?.focus());
		}
	});

	async function withWindow(
		action: (window: import('@tauri-apps/api/window').Window) => Promise<void>
	): Promise<void> {
		try {
			const { getCurrentWindow } = await import('@tauri-apps/api/window');
			await action(getCurrentWindow());
		} catch {
			// 忽略：仅影响窗口控制，不阻断应用。
		}
	}

	function minimize(): void {
		void withWindow((win) => win.minimize());
	}

	function toggleMaximize(): void {
		void withWindow((win) => win.toggleMaximize());
	}

	function close(): void {
		void withWindow((win) => win.close());
	}
</script>

<div bind:this={root} class="mini-window-app">
	<div class="theme-backdrop" aria-hidden="true"></div>
	<header
		class="mini-window-header titlebar"
		class:controls-left={controlsPosition === 'left'}
		class:traffic-lights={controlsStyle === 'traffic-lights'}
		data-tauri-drag-region="deep"
	>
		<span class="mini-window-mark" aria-hidden="true"><MessageCircle size={16} /></span>
		<button class="mini-window-title" type="button" title="切换对话" onclick={onSelectConversation}>
			<span>{workspaceName}</span>
			{#if busy}<span class="mini-window-busy">生成中</span>{/if}
		</button>
		<div class="mini-window-drag-spacer" aria-hidden="true" data-tauri-drag-region></div>
		<button
			class="mini-window-action"
			type="button"
			aria-label="新建对话"
			title="新建对话"
			onclick={onNewConversation}
		>
			<Plus size={17} aria-hidden="true" />
		</button>
		<button class="mini-window-action mini-window-main" type="button" onclick={onOpenMain}>
			<ArrowUpRight size={15} aria-hidden="true" />
			<span>主窗口</span>
		</button>
		<div class="titlebar-controls">
			<button
				class="titlebar-control titlebar-minimize"
				aria-label="最小化"
				title="最小化"
				onclick={minimize}
			>
				<Minus size={14} aria-hidden="true" />
			</button>
			<button
				class="titlebar-control titlebar-maximize"
				aria-label="最大化/还原"
				title="最大化/还原"
				onclick={toggleMaximize}
			>
				<Square size={13} aria-hidden="true" />
			</button>
			<button
				class="titlebar-control titlebar-close"
				aria-label="关闭"
				title="关闭"
				onclick={close}
			>
				<X size={15} aria-hidden="true" />
			</button>
		</div>
	</header>
	<main class="mini-window-content">
		{@render children()}
	</main>
</div>

<style>
	.mini-window-app {
		position: relative;
		z-index: 0;
		display: grid;
		grid-template-rows: 48px minmax(0, 1fr);
		width: 100%;
		height: 100dvh;
		overflow: hidden;
		background: var(--bg);
	}

	.mini-window-header {
		display: flex;
		align-items: center;
		gap: 4px;
		min-width: 0;
		padding: 0 10px 0 14px;
		border-bottom: 1px solid var(--border-1);
		background: var(--bg-app-header, var(--bg-1));
		cursor: grab;
	}

	.mini-window-mark {
		display: grid;
		place-items: center;
		color: var(--accent);
	}

	.mini-window-title {
		flex: 0 1 auto;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 7px 6px;
		border: 0;
		background: transparent;
		color: var(--text-1);
		font-size: 13px;
		font-weight: 600;
		text-align: left;
	}

	.mini-window-drag-spacer {
		flex: 1 1 24px;
		min-width: 24px;
		height: 100%;
		cursor: grab;
	}

	.mini-window-title > span:first-child {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.mini-window-busy {
		flex: none;
		color: var(--accent);
		font-size: 11px;
		font-weight: 400;
	}

	.mini-window-action {
		flex: none;
		height: 32px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		padding: 0 8px;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-2);
		font-size: 12px;
	}

	.mini-window-action:hover {
		background: var(--bg-hover);
		color: var(--text-1);
	}

	.mini-window-content {
		min-width: 0;
		min-height: 0;
		overflow: hidden;
	}

	.mini-window-content :global(.chat-layout),
	.mini-window-content :global(.chat-panel) {
		height: 100%;
		min-height: 0;
	}

	.mini-window-content :global(.body.landing) {
		height: 100%;
	}

	.mini-window-content :global(.messages-inner) {
		max-width: none;
		padding: 14px 14px 20px;
	}

	.mini-window-content :global(.composer-inner) {
		max-width: none;
		padding: 8px 12px 12px;
	}

	.mini-window-content :global(.composer-box) {
		padding: 8px;
	}

	.mini-window-content :global(.composer-textarea) {
		min-height: 38px;
		max-height: 96px;
		padding: 7px 8px;
		font-size: 16px;
	}

	.mini-window-content :global(.composer-toolbar) {
		padding-top: 4px;
	}

	.mini-window-content :global(.composer-hint) {
		display: none;
	}

	.mini-window-content :global(.message-row) {
		margin-bottom: 16px;
	}

	@media (max-width: 400px) {
		.mini-window-main {
			width: 32px;
			padding: 0;
		}

		.mini-window-main span,
		.mini-window-busy {
			display: none;
		}
	}
</style>
