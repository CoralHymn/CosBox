<script lang="ts">
	import Icon from '../Icon.svelte';
	import { resolveWorkStatusDisplay } from './model';
	import type { MonitorPanelView } from './types';

	interface Props {
		view: MonitorPanelView;
		onRetry?: () => void;
		variant?: 'sidebar' | 'page';
	}

	let { view, onRetry, variant = 'sidebar' }: Props = $props();

	const display = $derived(resolveWorkStatusDisplay(view));
	const isError = $derived(view.status === 'error');
	const errorText = $derived(view.error?.trim() || '请稍后重试。');
</script>

<section
	class="wsp"
	class:wsp--page={variant === 'page'}
	aria-label="工作状态"
	data-status={view.status}
	data-phase={display.phase.key}
	aria-busy={view.status === 'loading' ? 'true' : undefined}
>
	<header class="wsp-head">
		<div class="wsp-title-wrap">
			<span class="wsp-glyph" aria-hidden="true">
				<Icon name="activity" size={15} />
			</span>
			<div class="wsp-heading">
				<h3 class="wsp-title">工作状态</h3>
				<p class="wsp-sub" title={display.modelText}>{display.modelText}</p>
			</div>
		</div>
		<span
			class="wsp-badge"
			data-tone={display.badgeTone}
			data-active={display.active ? 'true' : 'false'}
		>
			<span class="wsp-dot" aria-hidden="true"></span>
			{display.badgeLabel}
		</span>
	</header>

	{#if view.status === 'loading'}
		<div class="wsp-skeleton" aria-hidden="true">
			<div class="cp-skel cp-skel--bar"></div>
			<div class="wsp-skeleton-grid">
				<div class="cp-skel cp-skel--tile"></div>
				<div class="cp-skel cp-skel--tile"></div>
				<div class="cp-skel cp-skel--tile"></div>
				<div class="cp-skel cp-skel--tile"></div>
			</div>
			<div class="cp-skel cp-skel--sm"></div>
		</div>
		<p class="cp-sr-only">{view.loadingLabel ?? '正在汇总本轮生成指标…'}</p>
	{:else if view.status === 'empty'}
		<div class="wsp-state">
			<span class="wsp-state-icon" aria-hidden="true"><Icon name="activity" size={16} /></span>
			<p class="wsp-state-title">还没有生成记录</p>
			<p class="wsp-state-text">
				{view.emptyHint ?? '发送一条消息后，这里会显示模型、token、延迟与速度。'}
			</p>
		</div>
	{:else if isError}
		<div class="wsp-alert" role="alert">
			<span class="wsp-alert-icon" aria-hidden="true"><Icon name="x" size={15} /></span>
			<div class="wsp-alert-body">
				<span class="wsp-alert-title">生成失败</span>
				<p class="wsp-alert-text">{errorText}</p>
				{#if onRetry}
					<button type="button" class="cp-btn wsp-retry" onclick={() => onRetry?.()}>重试</button>
				{/if}
			</div>
		</div>
	{:else}
		<div class="wsp-model">
			<span class="wsp-model-label">模型</span>
			<span class="wsp-model-value" title={display.modelText}>{display.modelText}</span>
		</div>

		<div class="wsp-metrics">
			<div class="wsp-metric">
				<span class="wsp-metric-label">输入 token</span>
				<strong
					class="wsp-metric-value"
					title={view.inputTokens === null || view.inputTokens === undefined
						? undefined
						: display.inputText}
				>
					{display.inputText}
				</strong>
			</div>
			<div class="wsp-metric">
				<span class="wsp-metric-label">输出 token</span>
				<strong
					class="wsp-metric-value"
					title={view.outputTokens === null || view.outputTokens === undefined
						? undefined
						: display.outputText}
				>
					{display.outputText}
				</strong>
			</div>
			<div class="wsp-metric">
				<span class="wsp-metric-label">TTFT 首字延迟</span>
				<strong class="wsp-metric-value">{display.ttftText}</strong>
			</div>
			<div class="wsp-metric">
				<span class="wsp-metric-label">TPS 生成速度</span>
				<strong class="wsp-metric-value">{display.tpsText}</strong>
			</div>
		</div>

		<div class="wsp-rows">
			<div class="wsp-row">
				<span class="wsp-row-label">耗时</span>
				<span class="wsp-row-value">{display.elapsedText}</span>
			</div>
			<div class="wsp-row">
				<span class="wsp-row-label">阶段</span>
				<span class="wsp-row-value">{display.phase.label}</span>
			</div>
			<div class="wsp-row">
				<span class="wsp-row-label">停止原因</span>
				<span
					class="wsp-row-value"
					class:wsp-row-value--muted={display.stopReasonText === '—' ||
						display.stopReasonText === '进行中'}
					title={display.stopReasonText}
				>
					{display.stopReasonText}
				</span>
			</div>
		</div>

		{#if view.error}
			<div class="wsp-alert" role="alert">
				<span class="wsp-alert-icon" aria-hidden="true"><Icon name="x" size={15} /></span>
				<div class="wsp-alert-body">
					<span class="wsp-alert-title">生成过程中出现错误</span>
					<p class="wsp-alert-text">{errorText}</p>
					{#if onRetry}
						<button type="button" class="cp-btn wsp-retry" onclick={() => onRetry?.()}>重试</button>
					{/if}
				</div>
			</div>
		{/if}
	{/if}
</section>
