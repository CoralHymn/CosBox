<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		id?: string;
		children: Snippet;
	}

	let { id, children }: Props = $props();
</script>

<div class="settings-card" data-settings-item={id}>
	{@render children()}
</div>

<style>
	.settings-card {
		padding: 18px;
		border: 1px solid var(--border-1);
		border-radius: 12px;
		background: var(--bg-2);
		scroll-margin-top: 18px;
	}
</style>
