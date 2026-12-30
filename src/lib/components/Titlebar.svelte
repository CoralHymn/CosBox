<script lang="ts">
	import type { WorkspaceMeta } from '../workspace/types';
	import Icon from './Icon.svelte';
	import WorkspaceAvatar from './WorkspaceAvatar.svelte';

	interface Props {
		/** 当前工作区元信息（仅展示，不承载切换入口）。 */
		workspaces: WorkspaceMeta[];
		currentWorkspaceId: string | null;
		/** 顶栏状态信息（时间 / 模型 / 快照 / 思考中）。 */
		timeText: string;
		providerLabel: string;
		snapshotCount: number;
		busy?: boolean;
		sidebarOpen?: boolean;
		onToggleSidebar?: () => void;
		inspectorOpen?: boolean;
		showInspectorToggle?: boolean;
		onToggleInspector?: () => void;
		onOpenMiniChat?: () => void;
		controlsPosition?: 'left' | 'right';
		controlsStyle?: 'classic' | 'traffic-lights';
	}

	let {
		workspaces,
		currentWorkspaceId,
		timeText,
		providerLabel,
		snapshotCount,
		busy = false,
		sidebarOpen = true,
		onToggleSidebar,
		inspectorOpen = true,
		showInspectorToggle = false,
		onToggleInspector,
		onOpenMiniChat,
		controlsPosition = 'right',
		controlsStyle = 'classic'
	}: Props = $props();

	const currentMeta = $derived(workspaces.find((meta) => meta.id === currentWorkspaceId) ?? null);
	const workspaceName = $derived(currentMeta?.name ?? '未选择工作区');

	/** 窗口控制经 Tauri 动态引入；非 Tauri 环境下本组件不会被渲染，兜底静默失败。 */
	async function withWindow(
		action: (window: import('@tauri-apps/api/window').Window) => Promise<void>
	): Promise<void> {
		try {
			const { getCurrentWindow } = await import('@tauri-apps/api/window');
			await action(getCurrentWindow());
		} catch {
			// 忽略：仅影响窗口控制，不阻断应用。
		}
	}

	function minimize(): void {
		void withWindow((win) => win.minimize());
	}

	function toggleMaximize(): void {
		void withWindow((win) => win.toggleMaximize());
	}

	function close(): void {
		void withWindow((win) => win.close());
	}
</script>

<!-- 自定义标题栏（仅 Tauri 桌面版渲染）：与页面共享背景的无边界窗口栏。
     工作区切换唯一位于左侧工作区侧栏；这里只展示当前工作区，不提供下拉或切换。 -->
<div
	class="titlebar"
	class:controls-left={controlsPosition === 'left'}
	class:traffic-lights={controlsStyle === 'traffic-lights'}
	data-tauri-drag-region
>
	<div class="titlebar-brand" data-tauri-drag-region>
		<img class="brand-mark" src="/cosbox-mark.svg" alt="" width="32" height="32" />
		<span>CosBox</span>
	</div>
	{#if onToggleSidebar}
		<button
			class="titlebar-toggle"
			class:active={sidebarOpen}
			type="button"
			title="展开/收起左侧工作区侧栏"
			aria-label="切换工作区侧栏"
			aria-pressed={sidebarOpen}
			onclick={onToggleSidebar}
		>
			<Icon name="sidebar-left" size={16} />
		</button>
	{/if}
	<div class="titlebar-ws" title="当前工作区" data-tauri-drag-region>
		{#if currentMeta !== null}
			<WorkspaceAvatar meta={currentMeta} size={16} />
		{:else}
			<span class="titlebar-ws-icon"><Icon name="layers" size={15} /></span>
		{/if}
		<span class="titlebar-ws-name">{workspaceName}</span>
	</div>
	<div class="titlebar-spacer" data-tauri-drag-region></div>
	<span class="chip titlebar-chip"><span class="dot"></span>{timeText}</span>
	<span class="chip ok titlebar-chip"><span class="dot"></span>{providerLabel}</span>
	<span class="chip titlebar-chip"><span class="dot"></span>{snapshotCount} 快照</span>
	{#if busy}
		<span class="chip busy titlebar-chip"><span class="dot"></span>思考中…</span>
	{/if}
	{#if showInspectorToggle && onToggleInspector}
		<button
			class="titlebar-toggle"
			class:active={inspectorOpen}
			type="button"
			title="切换右侧状态检视器"
			aria-label="切换检视器"
			aria-pressed={inspectorOpen}
			onclick={onToggleInspector}
		>
			<Icon name="sidebar" size={16} />
		</button>
	{/if}
	{#if onOpenMiniChat}
		<button
			class="titlebar-toggle"
			type="button"
			title="打开 Mini chat 小窗口 · Ctrl/⌘+Alt+M"
			aria-label="打开 Mini chat 小窗口"
			onclick={onOpenMiniChat}
		>
			<Icon name="message-circle" size={16} />
		</button>
	{/if}
	<div class="titlebar-controls">
		<button
			class="titlebar-control titlebar-minimize"
			aria-label="最小化"
			title="最小化"
			onclick={minimize}
		>
			<Icon name="minus" size={14} />
		</button>
		<button
			class="titlebar-control titlebar-maximize"
			aria-label="最大化/还原"
			title="最大化/还原"
			onclick={toggleMaximize}
		>
			<Icon name="square" size={13} />
		</button>
		<button class="titlebar-control titlebar-close" aria-label="关闭" title="关闭" onclick={close}>
			<Icon name="x" size={15} />
		</button>
	</div>
</div>
