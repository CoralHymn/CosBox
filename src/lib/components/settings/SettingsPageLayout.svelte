<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		description?: string;
		children: Snippet;
	}

	let { title, description = '', children }: Props = $props();
</script>

<div class="settings-page">
	<header class="settings-page-head">
		<h1 class="settings-page-title">{title}</h1>
		{#if description !== ''}
			<p class="settings-page-description">{description}</p>
		{/if}
	</header>
	{@render children()}
</div>

<style>
	.settings-page {
		width: min(840px, 100%);
		margin: 0 auto;
		padding: 30px 40px 48px;
	}

	.settings-page-head {
		margin-bottom: 26px;
	}

	.settings-page-title {
		margin: 0;
		color: var(--text-2);
		font-size: 17px;
		font-weight: 600;
		line-height: 1.25;
		letter-spacing: -0.01em;
	}

	.settings-page-description {
		margin: 6px 0 0;
		color: var(--text-3);
		font-size: 12.5px;
		line-height: 1.5;
	}

	@media (max-width: 768px) {
		.settings-page {
			padding: 22px 18px 40px;
		}
	}
</style>
