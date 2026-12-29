<script lang="ts">
	import { onDestroy } from 'svelte';
	import type { ChatMessageView, MessageSegment } from '../core/types';
	import { formatWorldTime } from '../core/state';
	import { formatTimestamp } from '../utils/format';
	import Icon from './Icon.svelte';
	import MarkdownContent from './MarkdownContent.svelte';

	interface Props {
		message: ChatMessageView;
		/** 角色发送者显示名（来自角色档案 / 状态属性）。 */
		assistantName?: string;
		/** 提供时该消息可编辑（user/assistant）；保存后由父级落库。 */
		onEdit?: (id: string, content: string) => Promise<void>;
		/** 生成中禁用编辑，避免与流式草稿冲突。 */
		disabled?: boolean;
		/** 提供时显示「重新生成」按钮（assistant 消息）：回溯到该回复之前重新生成。 */
		onRetry?: (id: string) => void;
		/** 提供时显示「状态补执行」按钮（assistant 消息）：由决策模型判断并补执行工具。 */
		onConfirmState?: (id: string) => void;
		/** 提供时在气泡下方显示分支切换 < >（存在与当前分支在该消息处岔开的备选分支）。 */
		branchNav?: {
			canPrev: boolean;
			canNext: boolean;
			onPrev: () => void;
			onNext: () => void;
		} | null;
	}

	let {
		message,
		assistantName = '角色',
		onEdit,
		disabled = false,
		onRetry,
		onConfirmState,
		branchNav = null
	}: Props = $props();

	const roleLabel: Record<ChatMessageView['role'], string> = {
		user: '你',
		assistant: '角色',
		system: '系统'
	};

	/** 发送者名：用户固定「你」，AI 使用真实角色名，系统保持「系统」。 */
	const senderLabel = $derived(
		message.role === 'assistant' ? assistantName.trim() || '角色' : roleLabel[message.role]
	);

	/**
	 * 双层展示（对齐主流 agent 的「活动流 + 最终答案」）：
	 * - 工作过程区：最后一次工具调用及之前的所有分段（思考 / 工具 / 中间叙事正文），可折叠；
	 * - 最终答案：最后一次工具调用之后的正文段。
	 * 没有工具段时思考全部归入工作过程区、正文全部归入最终答案；
	 * 拆不出最终正文（消息以工具段收尾等）时回退为「全部正文都是最终答案」，不丢内容。
	 */
	const display = $derived.by((): { process: MessageSegment[]; finals: MessageSegment[] } => {
		const segments = message.segments ?? [];
		const nonEmptyText = segments.filter(
			(segment) => segment.kind === 'text' && segment.content.trim() !== ''
		);
		let lastToolIndex = -1;
		segments.forEach((segment, index) => {
			if (segment.kind === 'tool') {
				lastToolIndex = index;
			}
		});
		let finals =
			lastToolIndex >= 0
				? segments
						.slice(lastToolIndex + 1)
						.filter((segment) => segment.kind === 'text' && segment.content.trim() !== '')
				: nonEmptyText;
		if (finals.length === 0) {
			finals = nonEmptyText;
		}
		const finalSet = new Set<MessageSegment>(finals);
		const process = segments.filter((segment) => !finalSet.has(segment));
		return { process, finals };
	});

	/** 工作过程区标题：只有思考时沿用「思考过程」，含工具/叙事时用「工作过程（N 步）」。 */
	const processLabel = $derived(
		display.process.some((segment) => segment.kind !== 'thinking')
			? `工作过程（${display.process.length} 步）`
			: '思考过程'
	);

	/** 流式阶段最终正文尚未产生时的等待文案：正在执行工具 or 正在思考。 */
	const streamWaiting = $derived.by(() => {
		const segments = message.segments ?? [];
		const last = segments[segments.length - 1];
		return last !== undefined && last.kind === 'tool' && last.status === 'running'
			? '正在执行工具…'
			: '思考中…';
	});

	const editable = $derived(
		onEdit !== undefined &&
			!disabled &&
			message.id !== 'stream-draft' &&
			(message.role === 'user' || message.role === 'assistant')
	);
	/** 消息重试挂在用户气泡：回溯到该条用户消息并重新生成其回复。 */
	const canRetry = $derived(
		!disabled && message.id !== 'stream-draft' && message.role === 'user' && onRetry !== undefined
	);
	/** 手动状态确认挂在 AI 气泡。 */
	const canConfirm = $derived(
		!disabled &&
			message.id !== 'stream-draft' &&
			message.role === 'assistant' &&
			onConfirmState !== undefined
	);
	const canCopy = $derived(
		!disabled &&
			message.id !== 'stream-draft' &&
			(message.role === 'user' || message.role === 'assistant') &&
			message.content.trim() !== ''
	);
	const showControls = $derived(
		!disabled &&
			message.id !== 'stream-draft' &&
			(editable || branchNav !== null || canRetry || canConfirm || canCopy)
	);
	let copied = $state(false);
	let copyTimer: ReturnType<typeof setTimeout> | null = null;
	let editing = $state(false);
	let draft = $state('');
	let saving = $state(false);
	let editEl = $state<HTMLTextAreaElement | null>(null);

	onDestroy(() => {
		if (copyTimer !== null) clearTimeout(copyTimer);
	});

	async function copyMessage(): Promise<void> {
		try {
			await navigator.clipboard.writeText(message.content);
			copied = true;
			if (copyTimer !== null) clearTimeout(copyTimer);
			copyTimer = setTimeout(() => {
				copied = false;
			}, 1500);
		} catch {
			copied = false;
		}
	}

	/** 进入编辑态，草稿预填当前正文。 */
	function startEdit(): void {
		draft = message.content;
		editing = true;
	}

	/** 编辑态聚焦并让 textarea 高度跟随内容（draft 由 bind:value 双向绑定维护）。 */
	$effect(() => {
		if (editing && editEl !== null) {
			editEl.focus();
			autoResize();
		}
	});

	/** 输入时自动撑高编辑区，让多行正文可见。 */
	function onEditInput(): void {
		autoResize();
	}

	/** 高度跟随内容：先复位再取 scrollHeight。 */
	function autoResize(): void {
		if (editEl === null) {
			return;
		}
		editEl.style.height = 'auto';
		editEl.style.height = `${editEl.scrollHeight}px`;
	}

	/** Esc 取消；Ctrl/Cmd+Enter 保存。 */
	function onEditKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			editing = false;
		} else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
			event.preventDefault();
			void saveEdit();
		}
	}

	/** 保存编辑：交给父级落库；失败时保持编辑态供用户修正。 */
	async function saveEdit(): Promise<void> {
		if (onEdit === undefined || saving) {
			return;
		}
		saving = true;
		try {
			// draft 由 bind:value 维护，读 JS 变量即可，无 DOM 时序问题。
			const next = draft.trim();
			if (next === '') {
				return;
			}
			await onEdit(message.id, next);
			editing = false;
		} catch {
			// 父级已弹出错误提示，这里保持编辑态。
		} finally {
			saving = false;
		}
	}
</script>

<div class="message-row {message.role}">
	<div class="msg-col">
		{#if message.role !== 'system'}
			<div class="msg-head">
				<span class="msg-sender">{senderLabel}</span>
				{#if message.worldTime !== undefined}
					<span class="world-time" title="该消息发生时的剧情时间"
						>{formatWorldTime(message.worldTime)}</span
					>
				{/if}
				<span class="msg-time">{formatTimestamp(message.timestamp)}</span>
			</div>
		{/if}
		<div
			class="message {message.role}"
			class:tool-note={message.role === 'system' && message.content.startsWith('【工具调用】')}
		>
			{#if message.role === 'system'}
				<div class="message-meta">
					<span>{roleLabel[message.role]}</span>
					{#if message.worldTime !== undefined}
						<span class="world-time" title="该消息发生时的剧情时间"
							>{formatWorldTime(message.worldTime)}</span
						>
					{/if}
					<span>{formatTimestamp(message.timestamp)}</span>
				</div>
			{/if}
			{#if editing}
				<!-- 用 textarea + bind:value 双向绑定，draft 始终与输入同步，
				     保存直接读 JS 变量，不受 DOM/输入事件时序影响。 -->
				<textarea
					class="inline-edit"
					bind:value={draft}
					bind:this={editEl}
					aria-label="编辑消息正文"
					oninput={onEditInput}
					onkeydown={onEditKeydown}></textarea>
			{/if}
			{#if message.segments !== undefined && message.segments.length > 0}
				<!-- 双层布局：可折叠「工作过程区」（思考/工具/中间叙事）+ 下方最终答案。 -->
				{#if display.process.length > 0}
					<details class="thinking work-process" open={message.id === 'stream-draft'}>
						<summary>{processLabel}</summary>
						{#each display.process as segment, i (i)}
							{#if segment.kind === 'thinking'}
								<pre>{segment.content}</pre>
							{:else if segment.kind === 'tool'}
								<div
									class="tool-segment"
									class:tool-running={segment.status === 'running'}
									class:tool-error={segment.status === 'error'}
								>
									<span class="tool-output"
										>【工具调用】{segment.toolName ??
											''}{#if segment.toolArgs !== undefined && segment.toolArgs !== ''}({segment.toolArgs}){/if}：{segment.status ===
										'running'
											? '调用中…'
											: segment.content}</span
									>
								</div>
							{:else if segment.content !== ''}
								<div class="segment-text"><MarkdownContent text={segment.content} /></div>
							{/if}
						{/each}
					</details>
				{/if}
				{#if display.finals.length > 0}
					{#each display.finals as segment, i (i)}
						<div class="segment-text"><MarkdownContent text={segment.content} /></div>
					{/each}
				{:else if message.id === 'stream-draft'}
					<span class="stream-wait" aria-label="AI 正在工作">
						<span class="dot"></span>{streamWaiting}
					</span>
				{:else if message.role === 'assistant'}
					<span class="muted">（无正文，仅思考过程）</span>
				{/if}
			{:else if !editing}
				{#if message.role === 'assistant' && message.thinking !== undefined && message.thinking.trim() !== ''}
					<details class="thinking" open={message.id === 'stream-draft'}>
						<summary>思考过程</summary>
						<pre>{message.thinking}</pre>
					</details>
				{/if}
				{#if message.content !== ''}
					{#if message.role === 'assistant'}
						<MarkdownContent text={message.content} />
					{:else}
						{message.content}
					{/if}
				{:else if message.id === 'stream-draft'}
					<span class="stream-wait" aria-label="AI 正在思考">
						<span class="dot"></span>思考中…
					</span>
				{:else if message.role === 'assistant'}
					<span class="muted">（无正文，仅思考过程）</span>
				{/if}
			{/if}
		</div>
		{#if showControls}
			<!-- 操作条位于气泡下方：分支切换 / 编辑 / 重试（用户）/ 状态补执行（AI）。 -->
			<div class="message-controls" class:show={editing}>
				{#if branchNav !== null && !editing}
					<div class="branch-nav" aria-label="切换分支">
						<button
							class="icon-btn"
							title="切换为更早的分支"
							aria-label="切换为更早的分支"
							disabled={!branchNav.canPrev}
							onclick={branchNav.onPrev}
						>
							<svg
								width="14"
								height="14"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
							>
								<path d="m15 18-6-6 6-6" />
							</svg>
						</button>
						<button
							class="icon-btn"
							title="切换为更新的分支"
							aria-label="切换为更新的分支"
							disabled={!branchNav.canNext}
							onclick={branchNav.onNext}
						>
							<svg
								width="14"
								height="14"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
							>
								<path d="m9 18 6-6-6-6" />
							</svg>
						</button>
					</div>
				{/if}
				<span class="controls-spacer"></span>
				{#if editing}
					<button
						class="icon-btn"
						title="保存"
						aria-label="保存"
						onclick={saveEdit}
						disabled={saving || draft.trim() === ''}
					>
						<svg
							width="14"
							height="14"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M20 6 9 17l-5-5" />
						</svg>
					</button>
					<button class="icon-btn" title="取消" aria-label="取消" onclick={() => (editing = false)}>
						<svg
							width="14"
							height="14"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M18 6 6 18" />
							<path d="m6 6 12 12" />
						</svg>
					</button>
				{:else}
					<button class="icon-btn" title="编辑消息" aria-label="编辑消息" onclick={startEdit}>
						<svg
							width="14"
							height="14"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
						</svg>
					</button>
					{#if canCopy}
						<button
							class="icon-btn"
							title={copied ? '已复制' : '复制消息'}
							aria-label="复制消息"
							onclick={copyMessage}
						>
							<Icon name="copy" size={14} />
						</button>
					{/if}
					{#if canRetry && onRetry !== undefined}
						<button
							class="icon-btn"
							title="重新生成"
							aria-label="重新生成"
							onclick={() => onRetry(message.id)}
						>
							<svg
								width="14"
								height="14"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
							>
								<path d="M21 12a9 9 0 1 1-2.64-6.36" />
								<path d="M21 3v6h-6" />
							</svg>
						</button>
					{/if}
					{#if canConfirm && onConfirmState !== undefined}
						<button
							class="icon-btn"
							title="补执行状态"
							aria-label="决策模型状态补执行"
							onclick={() => onConfirmState(message.id)}
						>
							<svg
								width="14"
								height="14"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
							>
								<path d="M9 18h6" />
								<path d="M10 22h4" />
								<path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2h6c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z" />
							</svg>
						</button>
					{/if}
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.message-row {
		position: relative;
		display: flex;
		align-items: flex-start;
		width: 100%;
		max-width: min(780px, 90%);
	}
	.message-row.user {
		flex-direction: row-reverse;
		align-self: flex-end;
	}
	.message-row.assistant {
		align-self: flex-start;
	}
	.message-row.system {
		align-self: center;
		justify-content: center;
		max-width: 92%;
	}
	.msg-col {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		min-width: 0;
		max-width: 100%;
	}
	.message-row.user .msg-col {
		align-items: flex-end;
	}
	.message-row.system .msg-col {
		align-items: center;
		max-width: 100%;
	}
	.msg-head {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: 4px;
		font-size: 11.5px;
		color: var(--text-3);
	}
	.msg-sender {
		font-weight: 650;
		color: var(--text-2);
	}
	.msg-time {
		font-variant-numeric: tabular-nums;
	}
	.message-row .message {
		max-width: 100%;
	}
	.message-controls {
		display: flex;
		align-items: center;
		gap: 3px;
		width: 100%;
		margin-top: 4px;
		min-height: 24px;
		opacity: 0.55;
		transition: opacity 0.12s ease;
	}
	.message-row:hover .message-controls,
	.message-row:focus-within .message-controls,
	.message-controls.show {
		opacity: 1;
	}
	.controls-spacer {
		flex: 1;
	}
	.branch-nav {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding: 1px 3px;
		border: 1px solid var(--border-1);
		border-radius: 6px;
		background: var(--bg-2);
	}
	.icon-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		height: 24px;
		width: 24px;
		border-radius: 6px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--text-3);
		cursor: pointer;
		transition:
			background 0.12s,
			color 0.12s;
	}
	.icon-btn:hover {
		background: var(--bg-hover);
		color: var(--text-1);
	}
	.icon-btn:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.inline-edit {
		width: 100%;
		font: inherit;
		line-height: 1.6;
		color: inherit;
		white-space: pre-wrap;
		word-break: break-word;
		min-height: 1.6em;
		outline: none;
		caret-color: var(--accent);
		background: transparent;
		border: none;
		padding: 0;
		margin: 0;
		resize: none;
		overflow: hidden;
	}
	.inline-edit:focus {
		outline: 1px solid var(--accent);
		outline-offset: 3px;
		border-radius: 6px;
	}
	.stream-wait {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		color: var(--text-3);
		font-size: 13px;
	}
	.stream-wait .dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--accent);
		animation: stream-pulse 1.1s ease-in-out infinite;
	}
	.segment-text {
		white-space: pre-wrap;
		word-break: break-word;
	}
	.segment-text + .segment-text {
		margin-top: 10px;
	}
	.work-process pre + pre,
	.work-process pre + .tool-segment,
	.work-process pre + .segment-text,
	.work-process .tool-segment + pre,
	.work-process .segment-text + pre,
	.work-process .segment-text + .tool-segment {
		margin-top: 8px;
	}
	.tool-segment {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin-top: 8px;
		padding: 6px 10px;
		border-radius: 8px;
		background: var(--bg-app-surface-2, var(--bg-2));
		border: 1px solid var(--border-1);
		font-size: 12.5px;
		line-height: 1.5;
	}
	.tool-segment:first-child {
		margin-top: 0;
	}
	.tool-segment.tool-running {
		border-color: var(--accent);
	}
	.tool-segment.tool-running .tool-output {
		color: var(--accent);
	}
	.tool-segment.tool-error .tool-output {
		color: var(--err);
	}
	.tool-segment .tool-output {
		color: var(--text-faint);
		white-space: pre-wrap;
		word-break: break-word;
		flex-basis: 100%;
	}
	@keyframes stream-pulse {
		0%,
		100% {
			opacity: 0.25;
			transform: scale(0.85);
		}
		50% {
			opacity: 1;
			transform: scale(1);
		}
	}
</style>
