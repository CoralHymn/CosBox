<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import ContextPanel from '$lib/components/ContextPanel.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import MonitorPanel from '$lib/components/MonitorPanel.svelte';
	import type { ContextPanelView, MonitorPanelView } from '$lib/components/context-panel/types';
	import {
		PREVIEW_SCENARIOS,
		previewScenarioViews,
		type PreviewScenario
	} from '$lib/components/context-panel/fixtures';
	import { DEFAULT_THEME_CONFIG, applyThemeToDocument } from '$lib/theme/theme';

	type PreviewTheme = 'dark' | 'light';

	let scenario = $state<PreviewScenario>('loaded');
	let theme = $state<PreviewTheme>('dark');
	let sheetOpen = $state(true);
	let compacting = $state(false);
	let compactTimer: ReturnType<typeof setTimeout> | null = null;

	const baseViews = $derived(previewScenarioViews(scenario));
	const contextView = $derived.by<ContextPanelView>(() => {
		const view = baseViews.context;
		if (!compacting || view.status !== 'ready' || !view.compaction) {
			return view;
		}
		return {
			...view,
			compaction: { ...view.compaction, compacting: true }
		};
	});
	const monitorView = $derived<MonitorPanelView>(baseViews.monitor);

	function applyTheme(next: PreviewTheme): void {
		applyThemeToDocument({
			...DEFAULT_THEME_CONFIG,
			presetId: next === 'dark' ? 'openchamber-dark' : 'openchamber-light',
			themeMode: next,
			officialBackgroundId: '',
			backgroundImage: '',
			backgroundOpacity: 1,
			backgroundBlur: 0
		});
	}

	function toggleTheme(): void {
		theme = theme === 'dark' ? 'light' : 'dark';
		applyTheme(theme);
	}

	function clearCompactTimer(): void {
		if (compactTimer !== null) {
			clearTimeout(compactTimer);
			compactTimer = null;
		}
	}

	function selectScenario(next: PreviewScenario): void {
		clearCompactTimer();
		compacting = false;
		scenario = next;
	}

	function handleCompact(): void {
		if (compacting) {
			return;
		}
		clearCompactTimer();
		compacting = true;
		compactTimer = setTimeout(() => {
			compactTimer = null;
			compacting = false;
			if (scenario === 'loaded' || scenario === 'high') {
				scenario = 'compacted';
			}
		}, 800);
	}

	function retry(): void {
		selectScenario('loaded');
	}

	onMount(() => {
		applyTheme(theme);
	});

	onDestroy(() => {
		clearCompactTimer();
	});
</script>

<svelte:head>
	<title>上下文与工作状态预览 · CosBox</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="cp-preview" data-theme={theme} data-scenario={scenario}>
	<header class="cp-toolbar">
		<div class="cp-toolbar-brand">
			<img class="cp-toolbar-mark" src="/cosbox-mark.svg" alt="" width="24" height="24" />
			<span>CosBox</span>
			<span class="cp-toolbar-tag">界面预览</span>
		</div>
		<div class="cp-scenarios" role="group" aria-label="预览场景">
			{#each PREVIEW_SCENARIOS as item (item.id)}
				<button
					type="button"
					class="cp-scenario-btn"
					class:active={scenario === item.id}
					aria-pressed={scenario === item.id}
					onclick={() => selectScenario(item.id)}
				>
					{item.label}
				</button>
			{/each}
		</div>
		<span class="cp-toolbar-spacer"></span>
		<button
			type="button"
			class="cp-theme-btn"
			aria-label={`切换到${theme === 'dark' ? '浅色' : '深色'}主题`}
			onclick={toggleTheme}
		>
			<Icon name={theme === 'dark' ? 'sun' : 'moon'} size={14} />
			<span>{theme === 'dark' ? '浅色' : '深色'}</span>
		</button>
	</header>

	<div class="cp-preview-body">
		<nav class="cp-mock-rail" aria-hidden="true">
			<span class="cp-mock-rail-item active"><Icon name="message-circle" size={17} /></span>
			<span class="cp-mock-rail-item"><Icon name="user" size={17} /></span>
			<span class="cp-mock-rail-item"><Icon name="globe" size={17} /></span>
			<span class="cp-mock-rail-item"><Icon name="brain" size={17} /></span>
			<span class="cp-mock-rail-spacer"></span>
			<span class="cp-mock-rail-item"><Icon name="settings" size={17} /></span>
		</nav>

		<aside class="cp-mock-sidebar" aria-hidden="true">
			<div class="cp-mock-sidebar-head">
				<span class="cp-mock-sidebar-title">工作区</span>
				<span class="cp-mock-sidebar-badge">3</span>
			</div>
			<div class="cp-mock-ws active">
				<span class="cp-mock-ws-avatar">默</span>
				<span class="cp-mock-ws-body">
					<strong>默认工作区</strong>
					<small>刚刚 · 周一 08:00</small>
				</span>
			</div>
			<div class="cp-mock-ws">
				<span class="cp-mock-ws-avatar alt">雨</span>
				<span class="cp-mock-ws-body">
					<strong>雨夜便利店</strong>
					<small>昨天 · 22:40</small>
				</span>
			</div>
			<div class="cp-mock-ws">
				<span class="cp-mock-ws-avatar alt2">天</span>
				<span class="cp-mock-ws-body">
					<strong>天台社团</strong>
					<small>周一 · 18:00</small>
				</span>
			</div>
		</aside>

		<main class="cp-mock-chat">
			<header class="cp-mock-chat-head">
				<div>
					<h2>默认工作区</h2>
					<p>周一 08:00 · 教室 · 12 条快照</p>
				</div>
				<span class="cp-mock-chip">对话</span>
			</header>
			<div class="cp-mock-messages">
				<div class="cp-mock-msg user">
					<span>今天傍晚的社团活动，帮我记一下。</span>
				</div>
				<div class="cp-mock-msg assistant">
					<span class="cp-mock-msg-name">角色</span>
					<p>已经记在今天的日程里了。傍晚六点，旧校舍天台，别忘了带外套。</p>
					<div class="cp-mock-tools">
						<span>已更新日程</span>
						<span>advance_time +120</span>
					</div>
				</div>
				<div class="cp-mock-msg user">
					<span>顺便看看现在教学楼那边天气怎么样。</span>
				</div>
				<div class="cp-mock-msg assistant">
					<span class="cp-mock-msg-name">角色</span>
					<p>风有点大，云层压得很低，像是要下雨。要不要把活动地点改到室内？</p>
				</div>
			</div>
			<div class="cp-mock-composer">
				<span class="cp-mock-composer-input">发送消息…</span>
				<span class="cp-mock-composer-send">发送</span>
			</div>
		</main>

		<aside class="cp-preview-sidebar" aria-label="桌面右侧栏预览">
			<div class="cp-sidebar-head">
				<div>
					<h1>会话</h1>
					<p>右侧栏 · 实时状态</p>
				</div>
				<span class="cp-sidebar-chip">OpenChamber 式</span>
			</div>
			<ContextPanel view={contextView} onCompactNow={handleCompact} onRetry={retry} />
			<MonitorPanel variant="sidebar" view={monitorView} onRetry={retry} />
		</aside>
	</div>

	<div class="cp-mobile">
		<header class="cp-mobile-head">
			<span class="cp-mobile-back" aria-hidden="true">‹ 对话</span>
			<div class="cp-mobile-head-center">
				<strong>默认工作区</strong>
				<span>角色 · 周一 08:00</span>
			</div>
			<button
				type="button"
				class="cp-mobile-status-btn"
				aria-label="打开状态面板"
				onclick={() => (sheetOpen = true)}
			>
				状态
			</button>
		</header>
		<div class="cp-mobile-messages" aria-hidden="true">
			<div class="cp-mock-msg user">
				<span>今天傍晚的社团活动，帮我记一下。</span>
			</div>
			<div class="cp-mock-msg assistant">
				<span class="cp-mock-msg-name">角色</span>
				<p>已经记在今天的日程里了。傍晚六点，旧校舍天台，别忘了带外套。</p>
			</div>
		</div>
		<div class="cp-mobile-composer" aria-hidden="true">
			<span class="cp-mock-composer-input">发送消息…</span>
			<span class="cp-mock-composer-send">发送</span>
		</div>
		<nav class="cp-mobile-nav" aria-label="底部导航">
			<span class="active">对话</span>
			<span>角色</span>
			<span>世界</span>
			<span>记忆</span>
			<span>设置</span>
		</nav>

		{#if sheetOpen}
			<div
				class="mp-sheet-backdrop open"
				role="presentation"
				onclick={() => (sheetOpen = false)}
			></div>
			<div
				class="mp-sheet open cp-sheet"
				role="dialog"
				aria-modal="true"
				aria-label="状态与工作状态"
			>
				<button
					type="button"
					class="mp-sheet-grab"
					aria-label="关闭状态面板"
					onclick={() => (sheetOpen = false)}
				></button>
				<div class="cp-sheet-head">
					<div>
						<h2>状态</h2>
						<p>上下文与工作状态</p>
					</div>
					<div class="cp-sheet-actions">
						<button
							type="button"
							class="cp-sheet-icon-btn"
							aria-label={`切换到${theme === 'dark' ? '浅色' : '深色'}主题`}
							onclick={toggleTheme}
						>
							<Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15} />
						</button>
						<button
							type="button"
							class="cp-sheet-icon-btn"
							aria-label="关闭状态面板"
							onclick={() => (sheetOpen = false)}
						>
							<Icon name="x" size={16} />
						</button>
					</div>
				</div>
				<div class="cp-sheet-scenarios" role="group" aria-label="预览场景">
					{#each PREVIEW_SCENARIOS as item (item.id)}
						<button
							type="button"
							class="cp-scenario-btn"
							class:active={scenario === item.id}
							aria-pressed={scenario === item.id}
							onclick={() => selectScenario(item.id)}
						>
							{item.label}
						</button>
					{/each}
				</div>
				<div class="cp-sheet-body">
					<ContextPanel view={contextView} onCompactNow={handleCompact} onRetry={retry} />
					<MonitorPanel variant="sidebar" view={monitorView} onRetry={retry} />
				</div>
			</div>
		{/if}
	</div>
</div>

<style>
	.cp-preview {
		height: 100dvh;
		min-height: 0;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		background: var(--bg);
		color: var(--text-1);
		font-family: var(--font-ui);
	}

	.cp-toolbar {
		flex: none;
		display: flex;
		align-items: center;
		gap: 14px;
		min-height: 52px;
		padding: 8px 14px;
		background: var(--bg-elevated);
		border-bottom: 1px solid var(--border-1);
	}

	.cp-toolbar-brand {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 13.5px;
		font-weight: 700;
		letter-spacing: 0.01em;
	}

	.cp-toolbar-mark {
		display: block;
		width: 24px;
		height: 24px;
		object-fit: contain;
	}

	.cp-toolbar-tag {
		padding: 2px 7px;
		border-radius: 999px;
		background: var(--accent-soft);
		color: var(--accent);
		font-size: 10.5px;
		font-weight: 650;
	}

	.cp-scenarios,
	.cp-sheet-scenarios {
		display: flex;
		align-items: center;
		gap: 2px;
		min-width: 0;
		overflow-x: auto;
		scrollbar-width: none;
	}

	.cp-scenarios::-webkit-scrollbar,
	.cp-sheet-scenarios::-webkit-scrollbar {
		display: none;
	}

	.cp-scenarios {
		padding: 3px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--text-1) 5%, transparent);
	}

	.cp-scenario-btn {
		height: 28px;
		flex: none;
		padding: 0 11px;
		border: none;
		border-radius: 999px;
		background: transparent;
		color: var(--text-2);
		font-size: 12px;
		font-weight: 600;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background 140ms ease,
			color 140ms ease;
	}

	.cp-scenario-btn:hover {
		background: var(--bg-hover);
		color: var(--text-1);
	}

	.cp-scenario-btn.active {
		background: var(--accent-soft);
		color: var(--accent);
	}

	.cp-scenario-btn:focus-visible,
	.cp-theme-btn:focus-visible,
	.cp-mobile-status-btn:focus-visible,
	.cp-sheet-icon-btn:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.cp-toolbar-spacer {
		flex: 1;
	}

	.cp-theme-btn {
		height: 30px;
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 0 10px;
		border: none;
		border-radius: 999px;
		background: var(--surface-popover);
		box-shadow: inset 0 0 0 0.5px var(--ring-light);
		color: var(--text-2);
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
	}

	.cp-theme-btn:hover {
		color: var(--text-1);
	}

	.cp-preview-body {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: 56px 220px minmax(0, 1fr) 360px;
		gap: var(--space-2);
		padding: var(--space-2);
		background: var(--bg);
	}

	.cp-mock-rail,
	.cp-mock-sidebar,
	.cp-mock-chat,
	.cp-preview-sidebar {
		min-width: 0;
		min-height: 0;
		border-radius: var(--radius-xl);
		background: var(--surface-sidebar);
		box-shadow: inset 0 0 0 0.5px var(--ring-light);
	}

	.cp-mock-rail {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		padding: 10px 0;
	}

	.cp-mock-rail-item {
		width: 36px;
		height: 36px;
		display: grid;
		place-items: center;
		border-radius: 11px;
		color: var(--text-3);
	}

	.cp-mock-rail-item.active {
		background: var(--accent-soft);
		color: var(--accent);
	}

	.cp-mock-rail-spacer {
		flex: 1;
	}

	.cp-mock-sidebar {
		padding: 12px 10px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.cp-mock-sidebar-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 2px 4px 6px;
	}

	.cp-mock-sidebar-title {
		font-size: 11.5px;
		font-weight: 650;
		color: var(--text-3);
		letter-spacing: 0.03em;
	}

	.cp-mock-sidebar-badge {
		font-size: 10.5px;
		color: var(--text-3);
	}

	.cp-mock-ws {
		display: flex;
		align-items: center;
		gap: 9px;
		padding: 8px;
		border-radius: var(--radius-md);
	}

	.cp-mock-ws.active {
		background: color-mix(in srgb, var(--text-1) 6%, transparent);
		box-shadow: inset 0 0 0 0.5px var(--ring-light);
	}

	.cp-mock-ws-avatar {
		width: 30px;
		height: 30px;
		flex: none;
		display: grid;
		place-items: center;
		border-radius: 10px;
		background: var(--accent-soft);
		color: var(--accent);
		font-size: 12px;
		font-weight: 700;
	}

	.cp-mock-ws-avatar.alt {
		background: color-mix(in srgb, var(--accent-2) 16%, transparent);
		color: var(--accent-2);
	}

	.cp-mock-ws-avatar.alt2 {
		background: color-mix(in srgb, var(--info) 16%, transparent);
		color: var(--info);
	}

	.cp-mock-ws-body {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.cp-mock-ws-body strong {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 12.5px;
		font-weight: 600;
		color: var(--text-1);
	}

	.cp-mock-ws-body small {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 10.5px;
		color: var(--text-3);
	}

	.cp-mock-chat {
		display: flex;
		flex-direction: column;
		overflow: hidden;
		background: var(--surface-main);
	}

	.cp-mock-chat-head {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 16px 20px 12px;
		border-bottom: 1px solid var(--border-1);
	}

	.cp-mock-chat-head h2 {
		margin: 0;
		font-size: 16px;
		font-weight: 700;
		color: var(--text-1);
	}

	.cp-mock-chat-head p {
		margin: 3px 0 0;
		font-size: 11.5px;
		color: var(--text-3);
	}

	.cp-mock-chip {
		height: 24px;
		display: inline-flex;
		align-items: center;
		padding: 0 9px;
		border-radius: 999px;
		background: var(--accent-soft);
		color: var(--accent);
		font-size: 11px;
		font-weight: 650;
	}

	.cp-mock-messages {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 20px;
		overflow: hidden;
	}

	.cp-mock-msg {
		max-width: min(74%, 460px);
		padding: 10px 13px;
		border-radius: 16px;
		font-size: 13.5px;
		line-height: 1.6;
		word-break: break-word;
	}

	.cp-mock-msg.user {
		align-self: flex-end;
		border-top-right-radius: 5px;
		background: var(--bubble-user);
		box-shadow: inset 0 0 0 0.5px var(--bubble-user-border);
		color: var(--text-1);
	}

	.cp-mock-msg.assistant {
		align-self: flex-start;
		border-top-left-radius: 5px;
		background: var(--bubble-ai);
		box-shadow: inset 0 0 0 0.5px var(--border-1);
	}

	.cp-mock-msg.assistant p {
		margin: 3px 0 0;
	}

	.cp-mock-msg-name {
		font-size: 10.5px;
		font-weight: 650;
		color: var(--text-3);
	}

	.cp-mock-tools {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 8px;
	}

	.cp-mock-tools span {
		padding: 3px 7px;
		border-radius: 6px;
		background: color-mix(in srgb, var(--text-1) 5%, transparent);
		color: var(--text-3);
		font-family: var(--font-mono);
		font-size: 10.5px;
	}

	.cp-mock-composer,
	.cp-mobile-composer {
		flex: none;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 12px 16px;
		border-top: 1px solid var(--border-1);
		background: var(--bg-elevated);
	}

	.cp-mock-composer-input {
		flex: 1;
		min-width: 0;
		height: 38px;
		display: flex;
		align-items: center;
		padding: 0 12px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--text-1) 5%, transparent);
		box-shadow: inset 0 0 0 0.5px var(--ring-light);
		color: var(--text-3);
		font-size: 12.5px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.cp-mock-composer-send {
		height: 34px;
		flex: none;
		display: inline-flex;
		align-items: center;
		padding: 0 14px;
		border-radius: 999px;
		background: var(--accent);
		color: var(--on-accent);
		font-size: 12px;
		font-weight: 650;
	}

	.cp-preview-sidebar {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px;
		overflow-y: auto;
		background: var(--bg-elevated);
		box-shadow: var(--shadow-raised);
	}

	.cp-sidebar-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 10px;
		padding: 2px 2px 4px;
	}

	.cp-sidebar-head h1 {
		margin: 0;
		font-size: 15px;
		font-weight: 700;
		line-height: 1.25;
		color: var(--text-1);
	}

	.cp-sidebar-head p {
		margin: 2px 0 0;
		font-size: 11px;
		color: var(--text-3);
	}

	.cp-sidebar-chip {
		flex: none;
		padding: 3px 7px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--text-1) 5%, transparent);
		color: var(--text-3);
		font-size: 10px;
		font-weight: 600;
		white-space: nowrap;
	}

	.cp-mobile {
		display: none;
	}

	/* ---------- mobile status sheet preview ---------- */

	.cp-mobile-head {
		flex: none;
		min-height: calc(50px + env(safe-area-inset-top, 0px));
		padding: env(safe-area-inset-top, 0px) 12px 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		background: var(--bg-elevated);
		border-bottom: 1px solid var(--border-1);
	}

	.cp-mobile-back {
		flex: none;
		font-size: 13px;
		font-weight: 600;
		color: var(--accent);
	}

	.cp-mobile-head-center {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 1px;
	}

	.cp-mobile-head-center strong {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 15px;
		font-weight: 700;
	}

	.cp-mobile-head-center span {
		font-size: 10.5px;
		color: var(--text-3);
	}

	.cp-mobile-status-btn {
		height: 30px;
		flex: none;
		padding: 0 10px;
		border: none;
		border-radius: 999px;
		background: var(--accent-soft);
		color: var(--accent);
		font-size: 12px;
		font-weight: 650;
		cursor: pointer;
	}

	.cp-mobile-messages {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 14px 12px 10px;
		overflow: hidden;
	}

	.cp-mobile-messages .cp-mock-msg {
		max-width: 88%;
		font-size: 14px;
	}

	.cp-mobile-composer {
		padding: 8px 10px;
	}

	.cp-mobile-nav {
		flex: none;
		height: calc(60px + env(safe-area-inset-bottom, 0px));
		padding-bottom: env(safe-area-inset-bottom, 0px);
		display: flex;
		align-items: center;
		background: var(--bg-elevated);
		border-top: 1px solid var(--border-1);
	}

	.cp-mobile-nav span {
		flex: 1;
		text-align: center;
		font-size: 11px;
		font-weight: 600;
		color: var(--text-3);
	}

	.cp-mobile-nav span.active {
		color: var(--accent);
	}

	.cp-sheet {
		height: min(92dvh, calc(100dvh - 48px));
	}

	.cp-sheet-head {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 2px 14px 8px;
	}

	.cp-sheet-head h2 {
		margin: 0;
		font-size: 16px;
		font-weight: 700;
		color: var(--text-1);
	}

	.cp-sheet-head p {
		margin: 2px 0 0;
		font-size: 11px;
		color: var(--text-3);
	}

	.cp-sheet-actions {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.cp-sheet-icon-btn {
		width: 32px;
		height: 32px;
		display: grid;
		place-items: center;
		border: none;
		border-radius: 999px;
		background: color-mix(in srgb, var(--text-1) 6%, transparent);
		color: var(--text-2);
		cursor: pointer;
	}

	.cp-sheet-icon-btn:hover {
		color: var(--text-1);
	}

	.cp-sheet-scenarios {
		flex: none;
		padding: 0 14px 8px;
		gap: 4px;
	}

	.cp-sheet-scenarios .cp-scenario-btn {
		height: 30px;
		padding: 0 12px;
		background: color-mix(in srgb, var(--text-1) 5%, transparent);
	}

	.cp-sheet-scenarios .cp-scenario-btn.active {
		background: var(--accent-soft);
	}

	.cp-sheet-body {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 2px 12px calc(18px + env(safe-area-inset-bottom, 0px));
		overflow-y: auto;
		overscroll-behavior: contain;
		-webkit-overflow-scrolling: touch;
	}

	.cp-sheet-body :global(.ctxp),
	.cp-sheet-body :global(.wsp) {
		gap: 10px;
		padding: 12px;
	}

	.cp-sheet-body :global(.ctxp-legend-row) {
		min-height: 20px;
	}

	.cp-sheet-body :global(.wsp-metric) {
		padding: 7px 9px;
	}

	.cp-sheet-body :global(.wsp-row) {
		min-height: 26px;
	}

	@media (max-width: 1159px) {
		.cp-preview-body {
			grid-template-columns: minmax(0, 1fr) 360px;
		}

		.cp-mock-rail,
		.cp-mock-sidebar {
			display: none;
		}
	}

	@media (max-width: 960px) {
		.cp-preview-body {
			grid-template-columns: minmax(0, 1fr) 340px;
		}

		.cp-mock-chat {
			display: none;
		}

		.cp-preview-body {
			grid-template-columns: minmax(0, 360px);
			justify-content: center;
		}
	}

	@media (max-width: 768px) {
		.cp-toolbar,
		.cp-preview-body {
			display: none;
		}

		.cp-preview {
			display: block;
		}

		.cp-mobile {
			height: 100dvh;
			min-height: 0;
			display: flex;
			flex-direction: column;
			overflow: hidden;
			background: var(--bg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.cp-scenario-btn {
			transition: none;
		}
	}
</style>
