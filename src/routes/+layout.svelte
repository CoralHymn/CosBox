<script lang="ts">
	import '../app.css';
	import '../lib/styles/shell.css';
	import '../lib/styles/mobile.css';
	import '../lib/styles/context-panel.css';

	let { children }: { children: import('svelte').Snippet } = $props();
</script>

{@render children()}
