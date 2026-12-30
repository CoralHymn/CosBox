<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';

	onMount(() => {
		void goto(resolve('/?demo=guided'), { replaceState: true });
	});
</script>

<svelte:head>
	<title>CosBox 0.1.5 · 交互演示</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="demo-redirect" role="status">正在进入 CosBox 交互演示…</div>

<style>
	.demo-redirect {
		display: grid;
		place-items: center;
		min-height: 100dvh;
		color: var(--text-2);
		background: var(--bg);
		font-size: 13px;
	}
</style>
