<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		description?: string;
		id?: string;
		children: Snippet;
	}

	let { title, description = '', id, children }: Props = $props();
</script>

<section class="settings-section" data-settings-item={id}>
	<div class="settings-section-head">
		<h2 class="settings-section-title">{title}</h2>
		{#if description !== ''}
			<p class="settings-section-description">{description}</p>
		{/if}
	</div>
	{@render children()}
</section>

<style>
	.settings-section {
		padding-top: 34px;
		scroll-margin-top: 18px;
	}

	.settings-section:first-of-type {
		padding-top: 0;
	}

	.settings-section-head {
		margin-bottom: 16px;
	}

	.settings-section-title {
		margin: 0;
		font-size: 14px;
		font-weight: 600;
		line-height: 1.2;
	}

	.settings-section-description {
		margin: 5px 0 0;
		color: var(--text-3);
		font-size: 12.5px;
		line-height: 1.5;
	}
</style>
