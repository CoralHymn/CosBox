<script lang="ts">
	import { onMount } from 'svelte';
	import {
		confirmNewBadgeAnchors,
		newBadges,
		registerNewBadgeAnchor,
		type NewBadgeAnchor
	} from '../settings/new-badges';

	interface Props {
		anchor: NewBadgeAnchor;
		/** 页级徽标随打开设置页确认消失，行内徽标本次加载保留。 */
		scope?: 'inline' | 'page';
	}

	let { anchor, scope = 'inline' }: Props = $props();

	const visible = $derived(
		$newBadges.initialized &&
			$newBadges.visible.has(anchor) &&
			(scope === 'page' ? $newBadges.pending.has(anchor) : $newBadges.load.has(anchor))
	);

	onMount(() => {
		const unregister = registerNewBadgeAnchor(anchor);
		if (scope === 'inline') {
			confirmNewBadgeAnchors([anchor]);
		}
		return unregister;
	});
</script>

{#if visible}
	<span class="new-badge" data-new-badge-anchor={anchor}>
		<span aria-hidden="true">New</span>
		<span class="sr-only">新增</span>
	</span>
{/if}

<style>
	.new-badge {
		display: inline-flex;
		flex: 0 0 auto;
		align-items: center;
		justify-content: center;
		min-height: 18px;
		padding: 1px 6px;
		border: 1px solid color-mix(in srgb, var(--accent) 34%, transparent);
		border-radius: 999px;
		background: var(--accent-soft);
		color: var(--accent);
		font-size: 10px;
		font-weight: 700;
		line-height: 1;
		letter-spacing: 0.02em;
		vertical-align: middle;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}
</style>
