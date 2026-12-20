<script lang="ts">
	import { Layers, X } from '@lucide/svelte';
	import type { WorkspaceMeta } from '../workspace/types';
	import type { TabId } from '../stores/ui.svelte';
	import { MOBILE_FEATURE_GROUPS } from '../nav';
	import Icon from './Icon.svelte';
	import WorkspaceAvatar from './WorkspaceAvatar.svelte';

	interface Props {
		/** 当前激活的功能标签（高亮用）。 */
		active: TabId;
		/** 当前工作区（抽屉头部展示）。 */
		workspace: Pick<WorkspaceMeta, 'name' | 'avatar'>;
		onSelect: (tab: TabId) => void;
		/** 打开工作区抽屉（真实 WorkspaceRegistry 列表）。 */
		onOpenWorkspaces?: () => void;
		onClose: () => void;
	}

	let { active, workspace, onSelect, onOpenWorkspaces, onClose }: Props = $props();

	$effect(() => {
		const onKeydown = (event: KeyboardEvent): void => {
			if (event.key === 'Escape') {
				onClose();
			}
		};
		window.addEventListener('keydown', onKeydown);
		return () => window.removeEventListener('keydown', onKeydown);
	});
</script>

<div class="feature-mask" role="presentation" onclick={onClose}></div>
<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
<aside class="feature-drawer" role="dialog" aria-label="功能菜单">
	<div class="feature-drawer-head">
		<WorkspaceAvatar meta={workspace} size={30} />
		<span class="feature-drawer-name">{workspace.name}</span>
		{#if onOpenWorkspaces}
			<button
				class="feature-drawer-close"
				aria-label="切换工作区"
				title="切换工作区"
				onclick={onOpenWorkspaces}
			>
				<Layers size={16} />
			</button>
		{/if}
		<button class="feature-drawer-close" aria-label="关闭功能菜单" onclick={onClose}>
			<X size={16} />
		</button>
	</div>
	<div class="feature-drawer-body">
		{#each MOBILE_FEATURE_GROUPS as group (group.label)}
			<div class="feature-group">{group.label}</div>
			{#if group.label === '角色与世界'}
				<div class="feature-group-hint">版本与上下文在聊天页点「实时状态」只读查看；状态编辑在这里</div>
			{/if}
			{#each group.items as item (item.id)}
				<button
					class="feature-item"
					class:active={item.id === active}
					onclick={() => onSelect(item.id)}
				>
					<span class="feature-item-ico"><Icon name={item.icon} size={14} /></span>
					<span>{item.label}</span>
				</button>
			{/each}
		{/each}
	</div>
</aside>

<style>
	.feature-mask {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.5);
		z-index: 75;
	}
	.feature-drawer {
		position: fixed;
		top: 0;
		bottom: 0;
		right: 0;
		width: min(280px, calc(100vw - 48px));
		background: var(--bg-1);
		border-left: 1px solid var(--border-2);
		box-shadow: var(--shadow-lg);
		z-index: 80;
		display: flex;
		flex-direction: column;
		padding-top: env(safe-area-inset-top, 0px);
		padding-bottom: env(safe-area-inset-bottom, 0px);
	}
	.feature-drawer-head {
		display: flex;
		align-items: center;
		gap: 9px;
		padding: 13px 12px;
		border-bottom: 1px solid var(--border-1);
	}
	.feature-drawer-name {
		flex: 1;
		min-width: 0;
		font-size: 13.5px;
		font-weight: 700;
		color: var(--text-1);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.feature-drawer-close {
		border: none;
		background: none;
		color: var(--text-2);
		cursor: pointer;
		padding: 4px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}
	.feature-drawer-close:hover {
		color: var(--text-1);
	}
	.feature-drawer-body {
		flex: 1;
		overflow-y: auto;
		padding: 8px 10px;
		-webkit-overflow-scrolling: touch;
	}
	.feature-group {
		font-size: 11px;
		font-weight: 600;
		color: var(--text-3);
		padding: 10px 8px 4px;
	}
	.feature-group-hint {
		padding: 0 8px 4px;
		font-size: 11px;
		color: var(--text-3);
	}
	.feature-item {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 10px;
		border-radius: 10px;
		border: none;
		background: none;
		color: var(--text-1);
		font-size: 13.5px;
		cursor: pointer;
		text-align: left;
	}
	.feature-item.active {
		background: var(--accent-soft);
		color: var(--accent);
	}
	.feature-item:hover {
		background: var(--bg-hover);
	}
	.feature-item-ico {
		width: 28px;
		height: 28px;
		flex: none;
		border-radius: 8px;
		background: var(--bg-2);
		border: 1px solid var(--border-1);
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--text-2);
	}
</style>
