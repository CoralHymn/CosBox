<script lang="ts">
	import { onMount } from 'svelte';
	import { isDesktopTauri } from '../platform/updater';
	import { updateController } from '../platform/update-controller.svelte';
	import UpdateDialog from './UpdateDialog.svelte';

	onMount(() => {
		if (!isDesktopTauri()) return;
		const timer = window.setTimeout(() => void updateController.check(true), 1200);
		return () => window.clearTimeout(timer);
	});
</script>

{#if updateController.dialogOpen}
	<UpdateDialog />
{/if}
