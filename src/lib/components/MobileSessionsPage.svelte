<script lang="ts">
	import type { WorkspaceMeta } from '../workspace/types';
	import Icon from './Icon.svelte';
	import WorkspaceAvatar from './WorkspaceAvatar.svelte';

	interface Props {
		workspaces: WorkspaceMeta[];
		currentId: string | null;
		busy?: boolean;
		onOpen: (id: string) => void;
		onManage: () => void;
		onNew: () => void;
	}

	let { workspaces, currentId, busy = false, onOpen, onManage, onNew }: Props = $props();

	let keyword = $state('');

	const currentName = $derived(
		workspaces.find((meta) => meta.id === currentId)?.name ?? workspaces[0]?.name ?? '工作区'
	);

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

<div class="mp-root-page" data-mobile-page="sessions">
	<header class="mp-header">
		<button
			type="button"
			class="mp-world-pill"
			title="管理工作区"
			aria-label="管理工作区"
			onclick={onManage}
		>
			<span class="world-dot"></span>
			<span class="mp-world-pill-name">{currentName}</span>
			<Icon name="chevron-down" size={12} />
		</button>
		<button
			type="button"
			class="mp-icon-btn"
			title="新建工作区"
			aria-label="新建工作区"
			onclick={onNew}
		>
			<Icon name="plus" size={20} />
		</button>
	</header>
	<div class="mp-scroll">
		<div class="mp-search">
			<Icon name="search" size={16} />
			<input
				type="search"
				placeholder="搜索对话或工作区…"
				aria-label="搜索对话"
				autocomplete="off"
				spellcheck="false"
				bind:value={keyword}
			/>
		</div>
		{#if filtered.length === 0}
			<p class="mp-empty">没有匹配的工作区</p>
		{:else}
			<div class="mp-sess-list">
				{#each filtered as meta (meta.id)}
					<button
						type="button"
						class="mp-sess-row"
						class:active={meta.id === currentId}
						disabled={busy}
						onclick={() => onOpen(meta.id)}
					>
						<WorkspaceAvatar {meta} size={48} />
						<span class="mp-sess-body">
							<span class="mp-sess-top">
								<span class="mp-sess-title">{meta.name}</span>
								<span class="mp-sess-time">{whenText(meta.lastMessageAt)}</span>
							</span>
							<span class="mp-sess-prev">
								{meta.lastMessagePreview?.trim() ? meta.lastMessagePreview : '暂无消息'}
							</span>
						</span>
					</button>
				{/each}
			</div>
		{/if}
	</div>
</div>
