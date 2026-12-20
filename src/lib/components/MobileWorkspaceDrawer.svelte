<script lang="ts">
	import { X } from '@lucide/svelte';
	import type { WorkspaceMeta } from '../workspace/types';
	import WorkspaceAvatar from './WorkspaceAvatar.svelte';

	interface Props {
		workspaces: WorkspaceMeta[];
		currentId: string | null;
		busy?: boolean;
		onEnter: (id: string) => void;
		onManage: () => void;
		onClose: () => void;
	}

	let { workspaces, currentId, busy = false, onEnter, onManage, onClose }: Props = $props();

	let keyword = $state('');

	const filtered = $derived.by(() => {
		const q = keyword.trim().toLowerCase();
		if (q === '') {
			return workspaces;
		}
		return workspaces.filter(
			(meta) =>
				meta.name.toLowerCase().includes(q) ||
				(meta.lastMessagePreview ?? '').toLowerCase().includes(q)
		);
	});
</script>

<div class="drawer-backdrop open" role="presentation" onclick={onClose}></div>
<div class="mobile-ws-drawer" role="dialog" aria-label="工作区列表">
	<div class="mobile-ws-drawer-head">
		<span class="mobile-ws-drawer-title">工作区</span>
		<button class="feature-drawer-close" aria-label="关闭工作区列表" onclick={onClose}>
			<X size={16} />
		</button>
	</div>
	<div class="mobile-ws-drawer-search">
		<input
			class="input"
			placeholder="搜索工作区…"
			aria-label="搜索工作区"
			bind:value={keyword}
		/>
	</div>
	<div class="mobile-ws-drawer-list">
		{#each filtered as meta (meta.id)}
			<button
				class="ws-side-item"
				class:active={meta.id === currentId}
				disabled={busy}
				onclick={() => onEnter(meta.id)}
			>
				<WorkspaceAvatar {meta} size={34} />
				<span class="ws-side-meta">
					<span class="ws-side-title-row">
						<span class="ws-side-title">{meta.name}</span>
					</span>
					<span class="ws-side-preview">
						{meta.lastMessagePreview?.trim() ? meta.lastMessagePreview : '暂无消息预览'}
					</span>
				</span>
			</button>
		{:else}
			<p class="empty-hint">没有匹配的工作区</p>
		{/each}
	</div>
	<div class="mobile-ws-drawer-foot">
		<button class="btn" onclick={() => { onClose(); onManage(); }}>管理工作区</button>
	</div>
</div>
