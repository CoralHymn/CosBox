<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		subtitle?: string;
		/** 可选的真实计数/状态徽标。 */
		badge?: string;
		/** 右侧操作区（按钮由各页面提供，避免重复入口）。 */
		actions?: Snippet;
	}

	let { title, subtitle = '', badge = '', actions }: Props = $props();
</script>

<div class="page-head">
	<div class="page-head-text">
		<div class="page-title-row">
			<h2 class="panel-title">{title}</h2>
			{#if badge !== ''}
				<span class="badge-pill accent">{badge}</span>
			{/if}
		</div>
		{#if subtitle !== ''}
			<p class="panel-sub">{subtitle}</p>
		{/if}
	</div>
	{#if actions}
		<div class="page-head-actions">{@render actions()}</div>
	{/if}
</div>
