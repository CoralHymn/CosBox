<script lang="ts">
	import Icon from '../Icon.svelte';
	import {
		formatCompactTokens,
		formatExactCount,
		formatSharePercent,
		resolveContextDisplay
	} from './model';
	import type { ContextPanelView } from './types';

	interface Props {
		view: ContextPanelView;
		onCompactNow?: () => void;
		onRetry?: () => void;
	}

	let { view, onCompactNow, onRetry }: Props = $props();

	const display = $derived(resolveContextDisplay(view));
	const modelLabel = $derived(view.model?.trim() || '最近一次请求');
	const compactionSummary = $derived.by(() => {
		const compaction = view.compaction;
		if (!compaction) {
			return '手动压缩';
		}
		if (display.compacted) {
			return compaction.keptRecent && compaction.keptRecent > 0
				? `已压缩 · 保留最近 ${compaction.keptRecent} 条`
				: '已压缩 · 占比待重新测量';
		}
		if (compaction.autoCompact === false) {
			return '自动压缩已关闭';
		}
		if (display.thresholdPercent !== null) {
			return `自动压缩阈值 ${display.thresholdPercent}%`;
		}
		return '自动压缩已开启';
	});
	const compactLabel = $derived(
		display.compacting ? '压缩中…' : display.compacted ? '再次压缩' : '立即压缩'
	);
	const hasMeta = $derived(display.cacheHitPercent !== null || display.costText !== null);
	const showCompaction = $derived(Boolean(view.compaction || onCompactNow));
</script>

<section
	class="ctxp"
	aria-label="上下文用量"
	data-status={view.status}
	data-tone={display.tone}
	data-compacted={display.compacted ? 'true' : 'false'}
	aria-busy={view.status === 'loading' ? 'true' : undefined}
>
	<header class="ctxp-head">
		<div class="ctxp-title-wrap">
			<span class="ctxp-glyph" aria-hidden="true">
				<Icon name="layers" size={15} />
			</span>
			<div class="ctxp-heading">
				<h3 class="ctxp-title">上下文用量</h3>
				<p class="ctxp-sub" title={modelLabel}>{modelLabel}</p>
			</div>
		</div>
		<span class="ctxp-badge" data-tone={display.badgeTone}>{display.badgeLabel}</span>
	</header>

	{#if view.status === 'loading'}
		<div class="ctxp-skeleton" aria-hidden="true">
			<div class="cp-skel cp-skel--lg"></div>
			<div class="cp-skel cp-skel--bar"></div>
			<div class="cp-skel cp-skel--sm"></div>
			<div class="cp-skel cp-skel--bar"></div>
			<div class="cp-skel cp-skel--sm"></div>
		</div>
		<p class="cp-sr-only">{view.loadingLabel ?? '正在读取上下文用量…'}</p>
	{:else if view.status === 'error'}
		<div class="ctxp-state ctxp-state-error" role="alert">
			<span class="ctxp-state-icon" aria-hidden="true"><Icon name="x" size={16} /></span>
			<p class="ctxp-state-title">无法读取上下文用量</p>
			<p class="ctxp-state-text">{view.error?.trim() || '请稍后重试。'}</p>
			{#if onRetry}
				<button type="button" class="cp-btn" onclick={() => onRetry?.()}>重试</button>
			{/if}
		</div>
	{:else if view.status === 'empty'}
		<div class="ctxp-state ctxp-state-empty">
			<span class="ctxp-state-icon" aria-hidden="true"><Icon name="database" size={16} /></span>
			<p class="ctxp-state-title">还没有上下文数据</p>
			<p class="ctxp-state-text">
				{view.emptyHint ?? '发送一条消息后，这里会显示上下文占比与输入构成。'}
			</p>
		</div>
	{:else}
		<div class="ctxp-summary">
			<div class="ctxp-used">
				<span class="ctxp-used-label">已用</span>
				<strong
					class="ctxp-used-value"
					title={display.usedTokens === null ? undefined : formatExactCount(display.usedTokens)}
				>
					{display.usedText}
				</strong>
				<span class="ctxp-used-total">/ 窗口 {display.windowText}</span>
			</div>
			<span class="ctxp-percent" data-tone={display.tone}>{display.percentText}</span>
		</div>

		<div class="ctxp-track">
			<div
				class="ctxp-bar"
				role="progressbar"
				aria-label="上下文占比"
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={display.percent === null ? undefined : Math.round(display.barWidth)}
				aria-valuetext={display.percent === null ? '未知' : display.percentText}
			>
				<span class="ctxp-bar-fill" data-tone={display.tone} style={`width: ${display.barWidth}%`}
				></span>
			</div>
			{#if display.thresholdPercent !== null}
				<span
					class="ctxp-threshold"
					style={`left: ${display.thresholdPercent}%`}
					title={`自动压缩阈值 ${display.thresholdPercent}%`}
					aria-hidden="true"
				></span>
			{/if}
		</div>

		<div class="ctxp-caption">
			<span>
				{#if display.percent === null}
					{display.compacted ? '已压缩，占比待下一轮回复后重新测量' : '占比未知'}
				{:else}
					已用 <strong>{display.percentText}</strong>
				{/if}
			</span>
			{#if display.remainingTokens !== null}
				<span>剩余 {formatCompactTokens(display.remainingTokens)}</span>
			{/if}
		</div>

		{#if display.breakdown}
			<div class="ctxp-breakdown">
				<div class="ctxp-section-head">
					<span>输入构成</span>
					<span class="ctxp-section-total" title={formatExactCount(display.breakdown.total)}>
						{formatCompactTokens(display.breakdown.total)} tokens
					</span>
				</div>
				<div
					class="ctxp-stack"
					role="img"
					aria-label={display.breakdown.segments
						.map((segment) => `${segment.label} ${formatSharePercent(segment.percent)}`)
						.join('，')}
				>
					{#each display.breakdown.segments as segment (segment.kind)}
						{#if segment.value > 0}
							<span
								class="ctxp-stack-seg"
								data-kind={segment.kind}
								style={`width: ${segment.percent}%`}
							></span>
						{/if}
					{/each}
				</div>
				<ul class="ctxp-legend" aria-label="输入类型图例">
					{#each display.breakdown.segments as segment (segment.kind)}
						<li class="ctxp-legend-row" class:is-zero={segment.value === 0}>
							<span class="ctxp-legend-dot" data-kind={segment.kind} aria-hidden="true"></span>
							<span class="ctxp-legend-label">{segment.label}</span>
							<span class="ctxp-legend-pct">{formatSharePercent(segment.percent)}</span>
							<span class="ctxp-legend-tokens" title={`${formatExactCount(segment.value)} tokens`}>
								{formatCompactTokens(segment.value)}
							</span>
						</li>
					{/each}
				</ul>
			</div>
		{:else}
			<p class="ctxp-breakdown-empty">输入构成暂不可用</p>
		{/if}

		{#if hasMeta}
			<div class="ctxp-meta">
				{#if display.cacheHitPercent !== null}
					<span class="ctxp-chip">
						缓存命中 <strong>{display.cacheHitPercent.toFixed(1)}%</strong>
					</span>
				{/if}
				{#if display.costText !== null}
					<span class="ctxp-chip">费用 <strong>{display.costText}</strong></span>
				{/if}
			</div>
		{/if}

		{#if showCompaction}
			<footer class="ctxp-foot">
				<div class="ctxp-compaction">
					<p class="ctxp-compaction-text">{compactionSummary}</p>
					{#if display.compacted}
						<p class="ctxp-compaction-note">压缩摘要已生效，下一轮回复后重新测量占比。</p>
					{/if}
				</div>
				{#if onCompactNow}
					<button
						type="button"
						class="cp-btn"
						onclick={() => onCompactNow?.()}
						disabled={display.compacting}
						aria-busy={display.compacting ? 'true' : undefined}
					>
						{compactLabel}
					</button>
				{/if}
			</footer>
		{/if}
	{/if}
</section>
