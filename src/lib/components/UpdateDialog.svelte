<script lang="ts">
	import { onMount } from 'svelte';
	import {
		ArrowDownToLine,
		Check,
		CircleAlert,
		LoaderCircle,
		MonitorSmartphone,
		RotateCcw,
		X
	} from '@lucide/svelte';
	import { updateController as update } from '../platform/update-controller.svelte';
	import { formatBytes } from '../platform/release-notes';
	import { pushOverlay, type OverlayHandle } from '../utils/overlay-stack';
	import ReleaseNotes from './update/ReleaseNotes.svelte';

	let dialogEl = $state<HTMLDivElement | null>(null);
	let overlay: OverlayHandle | null = null;

	const locked = $derived(update.phase === 'installing' || update.phase === 'reloading');
	const title = $derived.by(() => {
		switch (update.phase) {
			case 'checking':
				return '检查更新';
			case 'available':
				return `CosBox v${update.info?.version ?? ''}`;
			case 'downloading':
				return '正在下载更新';
			case 'ready':
				return '更新已就绪';
			case 'installing':
				return '正在安装更新';
			case 'error':
				return '更新失败';
			case 'up_to_date':
				return '已是最新版本';
			case 'unsupported':
				return 'Web 版更新';
			case 'reloading':
				return '正在刷新';
			case 'permission_required':
				return '需要安装权限';
			case 'installer_opened':
				return '安装程序已打开';
			default:
				return '更新 CosBox';
		}
	});

	function focusableItems(): HTMLElement[] {
		if (dialogEl === null) return [];
		return Array.from(
			dialogEl.querySelectorAll<HTMLElement>(
				'button:not([disabled]), [href], summary, [tabindex]:not([tabindex="-1"])'
			)
		).filter((element) => element.offsetParent !== null);
	}

	onMount(() => {
		const handle = pushOverlay();
		overlay = handle;
		const previousFocus =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;
		focusableItems()[0]?.focus();
		const onKeydown = (event: KeyboardEvent): void => {
			if (overlay === null || !overlay.isTop()) return;
			if (event.key === 'Escape' && !locked) {
				event.preventDefault();
				update.dismiss();
				return;
			}
			if (event.key !== 'Tab') return;
			const items = focusableItems();
			if (items.length === 0) return;
			const first = items[0]!;
			const last = items[items.length - 1]!;
			if (event.shiftKey && document.activeElement === first) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first.focus();
			}
		};
		window.addEventListener('keydown', onKeydown);
		return () => {
			window.removeEventListener('keydown', onKeydown);
			handle.dispose();
			if (overlay === handle) overlay = null;
			if (previousFocus?.isConnected) previousFocus.focus();
		};
	});
</script>

{#if update.dialogOpen}
	<div
		class="update-overlay"
		role="presentation"
		onclick={(event) => {
			if (event.target === event.currentTarget && !locked) update.dismiss();
		}}
	>
		<div
			class="update-dialog"
			role="dialog"
			aria-modal="true"
			aria-label="更新 CosBox"
			bind:this={dialogEl}
		>
			<header class="update-head">
				<div class="update-mark" class:busy={update.busy} class:ready={update.phase === 'ready'}>
					{#if update.busy}
						<LoaderCircle size={22} />
					{:else if update.phase === 'ready'}
						<Check size={22} />
					{:else if update.phase === 'error' || update.phase === 'permission_required'}
						<CircleAlert size={22} />
					{:else}
						<ArrowDownToLine size={22} />
					{/if}
				</div>
				<div class="update-heading">
					<h2>{title}</h2>
					{#if update.info !== null && update.phase !== 'error'}
						<p>v{update.currentVersion}<span>→</span>v{update.info.version}</p>
					{:else if update.phase === 'unsupported'}
						<p>v{update.currentVersion}</p>
					{/if}
				</div>
				<button
					class="update-close"
					type="button"
					aria-label="关闭更新"
					disabled={locked}
					onclick={() => update.dismiss()}
				>
					<X size={17} />
				</button>
			</header>

			<div class="update-body">
				{#if update.phase === 'checking'}
					<p class="update-message" role="status">正在检查最新版本…</p>
				{:else if update.phase === 'downloading'}
					<div class="download-status" role="status">
						<div class="download-copy">
							<span>正在下载更新包</span>
							<strong>{update.percent === null ? '' : `${update.percent}%`}</strong>
						</div>
						<progress max="100" value={update.percent ?? undefined} aria-label="更新下载进度"
						></progress>
						<p class="download-bytes">
							{formatBytes(update.progress.downloaded)}
							{#if update.progress.total !== null}<span>
									/ {formatBytes(update.progress.total)}</span
								>{/if}
						</p>
					</div>
				{:else if update.phase === 'ready'}
					<div class="ready-state" role="status">
						<Check size={17} />
						<div>
							<strong>更新包已下载</strong>
							<p>重启后完成安装</p>
						</div>
					</div>
				{:else if update.phase === 'installing'}
					<p class="update-message" role="status">正在安装，应用即将重启…</p>
				{:else if update.phase === 'error'}
					<div class="update-error" role="alert">
						<CircleAlert size={17} />
						<div>
							<strong>更新未完成</strong>
							<p>{update.error}</p>
						</div>
					</div>
				{:else if update.phase === 'permission_required'}
					<p class="update-message" role="status">允许 CosBox 安装未知应用后，重新下载并安装。</p>
				{:else if update.phase === 'installer_opened'}
					<p class="update-message" role="status">在系统安装程序中完成安装，然后返回 CosBox。</p>
				{:else if update.phase === 'up_to_date'}
					<p class="update-message" role="status">当前已是最新版本。</p>
				{:else if update.phase === 'unsupported'}
					<div class="web-state">
						<MonitorSmartphone size={20} />
						<p>刷新页面以加载最新版本。</p>
					</div>
				{:else if update.phase === 'reloading'}
					<p class="update-message" role="status">正在刷新页面…</p>
				{/if}

				{#if update.info?.notes}
					<ReleaseNotes notes={update.info.notes} />
				{/if}
			</div>

			<footer class="update-actions">
				{#if update.phase === 'available'}
					<button class="btn" type="button" onclick={() => update.dismiss()}>稍后</button>
					<button class="btn btn-primary" type="button" onclick={() => void update.download()}>
						<ArrowDownToLine size={14} />
						{update.platform === 'android' ? '下载并安装' : '下载更新'}
					</button>
				{:else if update.phase === 'downloading'}
					<button class="btn btn-primary" type="button" onclick={() => update.dismiss()}
						>后台下载</button
					>
				{:else if update.phase === 'ready'}
					<button class="btn" type="button" onclick={() => update.dismiss()}>稍后</button>
					<button class="btn btn-primary" type="button" onclick={() => void update.install()}>
						<RotateCcw size={14} />立即重启
					</button>
				{:else if update.phase === 'installing'}
					<button class="btn btn-primary" type="button" disabled
						><LoaderCircle size={14} class="spin" />正在安装…</button
					>
				{:else if update.phase === 'error'}
					<button class="btn" type="button" onclick={() => update.dismiss()}>稍后</button>
					<button class="btn btn-primary" type="button" onclick={() => void update.retry()}
						><RotateCcw size={14} />重试</button
					>
				{:else if update.phase === 'permission_required'}
					<button class="btn" type="button" onclick={() => update.dismiss()}>稍后</button>
					<button class="btn btn-primary" type="button" onclick={() => void update.download()}
						>重新下载并安装</button
					>
				{:else if update.phase === 'unsupported'}
					<button class="btn btn-primary" type="button" onclick={() => void update.reload()}
						>刷新页面</button
					>
				{:else if update.phase === 'reloading'}
					<button class="btn btn-primary" type="button" disabled
						><LoaderCircle size={14} class="spin" />正在刷新…</button
					>
				{:else}
					<button class="btn btn-primary" type="button" onclick={() => update.dismiss()}>
						{update.phase === 'installer_opened' ? '完成' : '关闭'}
					</button>
				{/if}
			</footer>
		</div>
	</div>
{/if}

<style>
	.update-overlay {
		position: fixed;
		inset: 0;
		z-index: 1200;
		display: grid;
		place-items: center;
		padding: 24px;
		background: var(--overlay);
		animation: update-fade 180ms ease-out;
	}

	.update-dialog {
		width: min(480px, 100%);
		max-height: min(760px, calc(100dvh - 48px));
		display: flex;
		flex-direction: column;
		border: 1px solid var(--border-1);
		border-radius: var(--radius-2xl);
		background: var(--surface-popover);
		box-shadow:
			var(--shadow-lg),
			inset 0 0 0 0.5px var(--ring-light);
		color: var(--text-1);
		overflow: hidden;
		animation: update-enter 240ms cubic-bezier(0.16, 1, 0.3, 1);
	}

	.update-head {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 20px 20px 16px;
		border-bottom: 1px solid var(--border-1);
	}

	.update-mark {
		width: 42px;
		height: 42px;
		flex: none;
		display: grid;
		place-items: center;
		border-radius: var(--radius-md);
		background: var(--accent-soft);
		color: var(--accent);
	}

	.update-mark.ready {
		background: var(--ok-soft);
		color: var(--ok);
	}

	.update-mark.busy :global(svg),
	.update-dialog :global(.spin) {
		animation: spin 0.9s linear infinite;
	}

	.update-heading {
		min-width: 0;
		flex: 1;
	}

	.update-heading h2 {
		margin: 0;
		font-size: 16px;
		font-weight: 650;
		line-height: 1.3;
	}

	.update-heading p {
		display: flex;
		gap: 7px;
		margin: 4px 0 0;
		color: var(--text-3);
		font: 11.5px var(--font-mono);
	}

	.update-close {
		width: 32px;
		height: 32px;
		flex: none;
		display: grid;
		place-items: center;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-3);
		cursor: pointer;
	}

	.update-close:hover:not(:disabled) {
		background: var(--bg-hover);
		color: var(--text-1);
	}

	.update-body {
		display: grid;
		gap: 14px;
		min-height: 0;
		padding: 18px 20px;
		overflow: auto;
	}

	.update-message {
		margin: 0;
		color: var(--text-2);
		font-size: 13px;
		line-height: 1.6;
	}

	.download-status {
		display: grid;
		gap: 8px;
		padding: 14px;
		border-radius: var(--radius-md);
		background: var(--bg-2);
	}

	.download-copy {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		color: var(--text-2);
		font-size: 12.5px;
	}

	.download-copy strong {
		color: var(--accent);
		font: 600 12px var(--font-mono);
	}

	progress {
		width: 100%;
		height: 6px;
		border: 0;
		border-radius: 999px;
		overflow: hidden;
		background: var(--bg-3);
		accent-color: var(--accent);
	}

	progress::-webkit-progress-bar {
		border-radius: 999px;
		background: var(--bg-3);
	}

	progress::-webkit-progress-value {
		border-radius: 999px;
		background: var(--accent);
		transition: width 160ms ease;
	}

	progress::-moz-progress-bar {
		border-radius: 999px;
		background: var(--accent);
	}

	.download-bytes {
		margin: 0;
		color: var(--text-2);
		font: 11px var(--font-mono);
	}

	.download-bytes span {
		color: var(--text-3);
	}

	.ready-state,
	.update-error,
	.web-state {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 13px 14px;
		border-radius: var(--radius-md);
		background: var(--bg-2);
		color: var(--text-2);
		font-size: 12.5px;
		line-height: 1.5;
	}

	.ready-state {
		color: var(--ok);
	}

	.update-error {
		background: var(--danger-soft);
		color: var(--danger);
	}

	.ready-state p,
	.update-error p {
		margin: 3px 0 0;
		color: var(--text-3);
		font-size: 12px;
	}

	.update-error p {
		color: var(--danger);
		overflow-wrap: anywhere;
	}

	.web-state {
		align-items: center;
	}

	.web-state p {
		margin: 0;
	}

	.update-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		padding: 14px 20px calc(14px + env(safe-area-inset-bottom));
		border-top: 1px solid var(--border-1);
		background: var(--bg-1);
	}

	.update-actions .btn {
		min-height: 36px;
	}

	button:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	@keyframes update-fade {
		from {
			opacity: 0;
		}
	}

	@keyframes update-enter {
		from {
			opacity: 0;
			transform: translateY(8px) scale(0.985);
		}
	}

	@media (max-width: 768px) {
		.update-overlay {
			align-items: end;
			padding: 0;
		}

		.update-dialog {
			width: 100%;
			max-height: 88dvh;
			border-right: 0;
			border-bottom: 0;
			border-left: 0;
			border-radius: var(--radius-2xl) var(--radius-2xl) 0 0;
			animation-name: update-sheet;
		}

		.update-head {
			padding: calc(18px + env(safe-area-inset-top)) 16px 14px;
		}

		.update-body {
			padding: 16px;
		}

		.update-actions {
			flex-direction: column-reverse;
			padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
		}

		.update-actions .btn {
			width: 100%;
			min-height: 44px;
		}
	}

	@keyframes update-sheet {
		from {
			transform: translateY(100%);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.update-overlay,
		.update-dialog,
		.update-mark.busy :global(svg),
		.update-dialog :global(.spin) {
			animation: none;
		}
	}
</style>
