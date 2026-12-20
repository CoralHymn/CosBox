<script lang="ts">
	import type { WorkspaceMeta } from '../workspace/types';
	import Icon from './Icon.svelte';
	import WorkspaceAvatar from './WorkspaceAvatar.svelte';

	interface Props {
		workspaces: WorkspaceMeta[];
		currentId: string | null;
		currentName: string;
		/** 侧栏展开状态（桌面折叠由宽度动画控制）。 */
		open?: boolean;
		busy?: boolean;
		/** Tauri 桌面版：切换入口在标题栏，侧栏只保留工作区列表。 */
		hideSwitcher?: boolean;
		hideExit?: boolean;
		onEnter: (id: string) => void;
		onManage: () => void;
		onExit: () => void;
	}

	let {
		workspaces,
		currentId,
		currentName,
		open = true,
		busy = false,
		hideSwitcher = false,
		hideExit = false,
		onEnter,
		onManage,
		onExit
	}: Props = $props();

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

	function whenText(ts: number | undefined): string {
		if (ts === undefined) {
			return '';
		}
		const date = new Date(ts);
		const now = new Date();
		const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
		if (ts >= startOfToday) {
			const pad = (value: number): string => `${value}`.padStart(2, '0');
			return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
		}
		if (ts >= startOfToday - 86400000) {
			return '昨天';
		}
		const pad = (value: number): string => `${value}`.padStart(2, '0');
		return `${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
	}
</script>

<aside class="workspace-sidebar" class:collapsed={!open} aria-label="工作区">
	<div class="ws-side-inner">
		<div class="ws-side-head">
			{#if hideSwitcher}
				<div class="world-switcher static" title={currentName}>
					<span class="world-switcher-left">
						<span class="world-dot"></span>
						<span class="nav-workspace-name">{currentName || '未选择工作区'}</span>
					</span>
				</div>
			{:else}
				<button
					class="world-switcher nav-workspace-switch"
					title="管理工作区"
					aria-label="管理工作区"
					onclick={onManage}
				>
					<span class="world-switcher-left">
						<span class="world-dot"></span>
						<span class="nav-workspace-name">{currentName || '未选择工作区'}</span>
					</span>
					<span class="world-switcher-caret"><Icon name="chevron-down" size={12} /></span>
				</button>
			{/if}
			<div class="session-search-row">
				<div class="search-box">
					<Icon name="search" size={14} />
					<input
						placeholder="搜索工作区…"
						aria-label="搜索工作区"
						bind:value={keyword}
					/>
				</div>
			</div>
		</div>
		<div class="ws-side-list">
			<div class="list-group-label">
				<span>工作区</span>
				<span>{filtered.length}</span>
			</div>
			{#each filtered as meta (meta.id)}
				<button
					class="ws-side-item"
					class:active={meta.id === currentId}
					disabled={busy}
					title={meta.lastMessagePreview ?? meta.name}
					onclick={() => onEnter(meta.id)}
				>
					<WorkspaceAvatar {meta} size={34} />
					<span class="ws-side-meta">
						<span class="ws-side-title-row">
							<span class="ws-side-title">{meta.name}</span>
							{#if meta.lastMessageAt !== undefined}
								<span class="ws-side-time">{whenText(meta.lastMessageAt)}</span>
							{/if}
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
		{#if !hideExit}
			<button
				class="ws-side-exit"
				title="退出到工作区选择"
				aria-label="退出到工作区选择"
				onclick={onExit}
			>
				<Icon name="log-out" size={14} />
				<span>退出到工作区选择</span>
			</button>
		{/if}
	</div>
</aside>
