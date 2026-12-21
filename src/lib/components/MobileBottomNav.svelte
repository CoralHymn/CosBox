<script lang="ts">
	import { PRIMARY_NAV, type PrimaryId } from '../nav';
	import Icon from './Icon.svelte';

	interface Props {
		active: PrimaryId;
		onSelect: (primary: PrimaryId) => void;
	}

	let { active, onSelect }: Props = $props();
</script>

<nav class="mp-tabbar" aria-label="主导航">
	{#each PRIMARY_NAV as item (item.id)}
		<button
			type="button"
			class="mp-tab"
			class:active={active === item.id}
			data-primary={item.id}
			aria-current={active === item.id ? 'page' : undefined}
			onclick={() => onSelect(item.id)}
		>
			<Icon name={item.icon} size={20} />
			<span>{item.label}</span>
		</button>
	{/each}
</nav>
