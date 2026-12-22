<script lang="ts">
	import { getPendingConfirmation, resolveConfirmation } from '../stores/confirm.svelte';
	import { pushOverlay, type OverlayHandle } from '../utils/overlay-stack';

	let dialogEl = $state<HTMLDivElement | null>(null);
	let cancelEl = $state<HTMLButtonElement | null>(null);
	let overlay: OverlayHandle | null = null;

	const pending = $derived(getPendingConfirmation());

	function focusableItems(): HTMLElement[] {
		if (dialogEl === null) return [];
		return Array.from(
			dialogEl.querySelectorAll<HTMLElement>(
				'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
			)
		).filter((el) => el.offsetParent !== null || el === document.activeElement);
	}

	function trapFocus(event: KeyboardEvent): void {
		if (dialogEl === null) return;
		const items = focusableItems();
		if (items.length === 0) {
			event.preventDefault();
			return;
		}
		const first = items[0];
		const last = items[items.length - 1];
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last?.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first?.focus();
		}
	}

	$effect(() => {
		if (pending === null) return;
		const handle = pushOverlay();
		overlay = handle;
		const onKeydown = (event: KeyboardEvent): void => {
			if (!handle.isTop()) return;
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				resolveConfirmation(false);
				return;
			}
			if (event.key === 'Tab') trapFocus(event);
		};
		window.addEventListener('keydown', onKeydown, true);
		requestAnimationFrame(() => cancelEl?.focus());
		return () => {
			window.removeEventListener('keydown', onKeydown, true);
			handle.dispose();
			if (overlay === handle) overlay = null;
		};
	});
</script>

{#if pending !== null}
	<div
		class="confirm-backdrop"
		role="presentation"
		onclick={(event) => {
			if (event.target === event.currentTarget) resolveConfirmation(false);
		}}
	>
		<div
			class="confirm-modal"
			role="alertdialog"
			aria-modal="true"
			aria-label={pending.title}
			aria-describedby="confirm-dialog-description"
			bind:this={dialogEl}
			tabindex="-1"
		>
			<div class="confirm-copy">
				<h3>{pending.title}</h3>
				<p id="confirm-dialog-description">{pending.message}</p>
			</div>
			<div class="confirm-actions">
				<button
					type="button"
					class="btn"
					bind:this={cancelEl}
					onclick={() => resolveConfirmation(false)}
				>
					{pending.cancelLabel ?? '取消'}
				</button>
				<button
					type="button"
					class={pending.tone === 'primary' ? 'btn btn-primary' : 'btn btn-danger'}
					onclick={() => resolveConfirmation(true)}
				>
					{pending.confirmLabel ?? '确认'}
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.confirm-backdrop {
		position: fixed;
		inset: 0;
		z-index: 160;
		display: grid;
		place-items: center;
		padding: 20px;
		background: rgba(6, 10, 9, 0.58);
		backdrop-filter: blur(6px);
	}

	.confirm-modal {
		width: min(420px, 100%);
		padding: 18px;
		border-radius: 16px;
		background: var(--surface-popover);
		box-shadow: var(--shadow-floating), inset 0 0 0 0.5px var(--ring-light);
	}

	.confirm-copy h3 {
		margin: 0;
		font-size: 15px;
		font-weight: 650;
	}

	.confirm-copy p {
		margin: 7px 0 0;
		color: var(--text-2);
		font-size: 12.5px;
		line-height: 1.55;
		white-space: pre-line;
	}

	.confirm-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		margin-top: 18px;
	}
</style>
