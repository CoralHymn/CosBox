<script lang="ts">
	import { PRIMARY_NAV, type PrimaryId } from '../nav';
	import Icon from './Icon.svelte';

	interface Props {
		active: PrimaryId;
		onSelect: (primary: PrimaryId) => void;
	}

	let { active, onSelect }: Props = $props();

	const mainNav = PRIMARY_NAV.filter((item) => item.id !== 'settings');
	const settingsNav = PRIMARY_NAV.find((item) => item.id === 'settings');
</script>

<nav class="app-rail" aria-label="主导航" data-demo-tour="nav">
	{#each mainNav as item (item.id)}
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
	<div class="rail-spacer" aria-hidden="true"></div>
	{#if settingsNav}
		<button
			class="rail-btn rail-settings"
			class:active={settingsNav.id === active}
			data-primary={settingsNav.id}
			title={settingsNav.label}
			aria-label={settingsNav.label}
			aria-current={settingsNav.id === active ? 'page' : undefined}
			onclick={() => onSelect(settingsNav.id)}
		>
			<span class="rail-ico"><Icon name={settingsNav.icon} size={18} /></span>
			<span class="rail-label">{settingsNav.label}</span>
		</button>
	{/if}
</nav>
