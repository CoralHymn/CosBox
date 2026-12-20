<script lang="ts">
	import { onMount } from 'svelte';
	import type { WorkspaceMeta } from '../workspace/types';
	import WorkspaceManager from './WorkspaceManager.svelte';
	import { pushOverlay, type OverlayHandle } from '../utils/overlay-stack';

	interface Props {
		workspaces: WorkspaceMeta[];
		currentId: string | null;
		busy?: boolean;
		/** 从命令面板「新建工作区」进入时聚焦新建输入框。 */
		focusCreate?: boolean;
		onClose: () => void;
		onEnter: (id: string) => void;
		onCreate: (name: string) => Promise<void>;
		onRename: (id: string, name: string) => Promise<void>;
		onDuplicate: (id: string) => Promise<void>;
		onDelete: (id: string) => Promise<void>;
		onExport: (id: string) => Promise<void>;
		onImportFile: (file: File) => Promise<void>;
		onEditAvatar?: (meta: WorkspaceMeta) => void;
	}

	let {
		workspaces,
		currentId,
		busy = false,
		focusCreate = false,
		onClose,
		onEnter,
		onCreate,
		onRename,
		onDuplicate,
		onDelete,
		onExport,
		onImportFile,
		onEditAvatar
	}: Props = $props();

	let overlay: OverlayHandle | null = null;

	onMount(() => {
		const handle = pushOverlay();
		overlay = handle;
		const onKeydown = (event: KeyboardEvent): void => {
			if (event.key === 'Escape' && overlay !== null && overlay.isTop()) {
				event.preventDefault();
				onClose();
			}
		};
		window.addEventListener('keydown', onKeydown);
		return () => {
			window.removeEventListener('keydown', onKeydown);
			handle.dispose();
			if (overlay === handle) {
				overlay = null;
			}
		};
	});
</script>

<div
	class="ws-modal-backdrop"
	role="presentation"
	onclick={onClose}
	onkeydown={(event) => {
		if (event.key === 'Enter' || event.key === ' ') {
			onClose();
		}
	}}
>
	<div
		class="ws-modal"
		role="dialog"
		tabindex="-1"
		aria-label="管理工作区"
		onclick={(event) => event.stopPropagation()}
		onkeydown={(event) => {
			if (event.key === 'Escape' && (overlay === null || overlay.isTop())) {
				event.preventDefault();
				onClose();
			}
			event.stopPropagation();
		}}
	>
		<div class="ws-modal-head">
			<h3>管理工作区</h3>
			<button class="btn btn-small" aria-label="关闭" onclick={onClose}>关闭</button>
		</div>
		<WorkspaceManager
			{workspaces}
			{currentId}
			{busy}
			{focusCreate}
			onEnter={(id) => {
				onEnter(id);
			}}
			{onCreate}
			{onRename}
			{onDuplicate}
			{onDelete}
			{onExport}
			{onImportFile}
			{onEditAvatar}
		/>
	</div>
</div>
