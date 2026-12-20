<script lang="ts">
	import { PRIMARY_NAV, type PrimaryId } from '../nav';
	import Icon from './Icon.svelte';

	interface Props {
		active: PrimaryId;
		onSelect: (primary: PrimaryId) => void;
	}

	let { active, onSelect }: Props = $props();
</script>

<nav class="app-rail" aria-label="主导航" data-demo-tour="nav">
	<div class="rail-brand" title="CosBox">
		<span class="brand-mark" aria-hidden="true"></span>
	</div>
	{#each PRIMARY_NAV as item (item.id)}
		<button
			class="rail-btn"
			class:active={item.id === active}
			data-primary={item.id}
			title={item.label}
			aria-label={item.label}
			aria-current={item.id === active ? 'page' : undefined}
			onclick={() => onSelect(item.id)}
		>
			<span class="rail-ico"><Icon name={item.icon} size={18} /></span>
			<span class="rail-label">{item.label}</span>
		</button>
	{/each}
</nav>
