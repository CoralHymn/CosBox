<script lang="ts">
	import LineChart, { type ChartSeries } from './LineChart.svelte';
	import PageHeader from './PageHeader.svelte';
	import WorkStatusCard from './context-panel/WorkStatusCard.svelte';
	import type { MonitorPanelView } from './context-panel/types';
	import type { MetricEvent, TurnSample } from '../stores/metrics.svelte';

	interface Props {
		/** 新版工作状态视图；传入时在监控页顶部渲染工作状态卡片。 */
		view?: MonitorPanelView;
		/** page = 监控页；sidebar = 只渲染工作状态卡片，供右侧栏或移动 Sheet 嵌入。 */
		variant?: 'page' | 'sidebar';
		/** 新版失败态的重试回调。 */
		onRetry?: () => void;
		counters?: Record<string, number>;
		turns?: TurnSample[];
		events?: MetricEvent[];
		onReset?: () => void;
	}

	let {
		view,
		variant = 'page',
		onRetry,
		counters = {},
		turns = [],
		events = [],
		onReset
	}: Props = $props();

	const EMPTY_VIEW: MonitorPanelView = {
		status: 'empty',
		emptyHint: '还没有生成记录。发送一条消息后显示 token、延迟与速度。'
	};

	/** 指标事件名的中文标签；未收录的事件名原样展示。 */
	const METRIC_LABELS: Record<string, string> = {
		'tool_call.structured': '结构化工具调用（JSON）',
		'tool_call.structured_text': '文本解析产生的工具执行',
		'tool_call.text_fallback.main': '文本兜底 · 主循环解析',
		'tool_call.text_fallback.retry': '文本兜底 · 补调重试采纳',
		'tool_call.text_fallback.confirmation': '文本兜底 · 状态确认采纳',
		'tool_call.host_infer': '宿主推断调用（advance_time）',
		'tool.execution_error': '工具执行失败',
		'retry.planned.triggered': '补调（思考意图）触发',
		'retry.planned.adopted': '补调（思考意图）采纳',
		'retry.time_claim.triggered': '补调（时间描述）触发',
		'retry.time_claim.adopted': '补调（时间描述）采纳',
		'retry.malformed.triggered': '补发（无效调用）触发',
		'retry.malformed.adopted': '补发（无效调用）采纳',
		'retry.thinking_only.triggered': '只思考重试触发',
		'retry.thinking_only.adopted': '只思考重试采纳',
		'retry.thinking_loop.triggered': '思考循环重试触发',
		'retry.thinking_loop.adopted': '思考循环重试采纳',
		'retry.plain_text.triggered': '纯文本兜底重试触发',
		'retry.plain_text.adopted': '纯文本兜底重试采纳',
		'malformed.tool_call.detected': '检测到无效 tool_calls',
		'loop.thinking_aborted': '思考循环中断',
		'judge.triggered': '状态判断触发',
		'judge.needs_tool': '状态判断：需要同步',
		'judge.no_change': '状态判断：无需变更',
		'reply.empty': '空回复',
		'reply.finish_length': '正文被 Max Tokens 截断',
		'compaction.triggered': '上下文压缩触发',
		'memory.extract.attempted': '记忆提取请求',
		'memory.extract.succeeded': '记忆提取成功',
		'memory.extract.failed': '记忆提取失败',
		'memory.extract.candidates': '提取候选条数',
		'memory.extract.imported': '导入记忆条数',
		'memory.extract.duplicate': '跳过重复条数',
		'memory.extract.conflict': '发现记忆冲突',
		'memory.extract.undo': '撤销自动提取条数',
		'memory.inject.recalled': '记忆注入条数',
		'memory.inject.conflict_suppressed': '冲突记忆抑制',
		'memory.inject.expired_suppressed': '过期记忆抑制',
		'decision.confirmation_error': '状态补执行请求失败',
		'decision.confirmation_unsupported': '状态补执行不受支持',
		'decision.no_tool': '状态确认未发出调用',
		'decision.partial_error': '状态补执行部分失败'
	};

	function labelOf(name: string): string {
		return METRIC_LABELS[name] ?? name;
	}

	/** 计数卡按标签排序，文本兜底相关指标置顶（最需要盯的调试指标）。 */
	const counterList = $derived(
		Object.entries(counters).sort(([a], [b]) => {
			const aFallback = a.includes('text_fallback') ? 0 : 1;
			const bFallback = b.includes('text_fallback') ? 0 : 1;
			if (aFallback !== bFallback) {
				return aFallback - bFallback;
			}
			return labelOf(a).localeCompare(labelOf(b), 'zh');
		})
	);

	const tokenSeries = $derived<ChartSeries[]>([
		{
			label: '提示词 tokens',
			color: 'var(--accent)',
			points: turns.map((turn) => turn.promptTokens)
		},
		{
			label: '补全 tokens',
			color: 'var(--accent-2)',
			points: turns.map((turn) => turn.completionTokens)
		}
	]);

	const latencySeries = $derived<ChartSeries[]>([
		{
			label: '响应耗时（秒）',
			color: 'var(--warn)',
			points: turns.map((turn) => turn.latencyMs / 1000)
		}
	]);

	const toolSeries = $derived<ChartSeries[]>([
		{ label: '工具调用数', color: 'var(--ok)', points: turns.map((turn) => turn.toolCalls) },
		{ label: '补调/重试次数', color: 'var(--accent)', points: turns.map((turn) => turn.retries) },
		{
			label: '文本兜底采纳数',
			color: 'var(--err)',
			points: turns.map((turn) => turn.textFallbacks)
		}
	]);

	/** 事件流水倒序展示最近 60 条。 */
	const recentEvents = $derived([...events].reverse().slice(0, 60));

	function formatTime(t: number): string {
		const date = new Date(t);
		const pad = (value: number): string => `${value}`.padStart(2, '0');
		return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
	}
</script>

{#snippet pageHead()}
	<PageHeader title="监控" badge={`${turns.length} 轮样本`}>
		{#snippet actions()}
			{#if onReset}
				<button class="btn btn-small" onclick={() => onReset?.()}>清空数据</button>
			{/if}
		{/snippet}
	</PageHeader>
{/snippet}

{#snippet legacyStats()}
	<div class="card">
		<h3 class="card-title">累计计数</h3>
		{#if counterList.length > 0}
			<div class="counter-grid">
				{#each counterList as [name, value] (name)}
					<div class="counter-item" class:counter-alert={name.includes('text_fallback')}>
						<span class="counter-value">{value}</span>
						<span class="counter-label" title={name}>{labelOf(name)}</span>
					</div>
				{/each}
			</div>
		{/if}
	</div>

	<div class="card" data-settings-item="monitor.usage">
		<h3 class="card-title">Token 消耗（按轮次）</h3>
		<LineChart series={tokenSeries} />
	</div>

	<div class="card">
		<h3 class="card-title">响应耗时（按轮次）</h3>
		<LineChart series={latencySeries} format={(value) => `${value.toFixed(1)}s`} />
	</div>

	<div class="card">
		<h3 class="card-title">工具调用与兜底（按轮次）</h3>
		<LineChart series={toolSeries} />
	</div>

	<div class="card">
		<h3 class="card-title">最近事件</h3>
		{#if recentEvents.length > 0}
			<ul class="event-list">
				{#each recentEvents as event, i (`${event.t}-${i}`)}
					<li>
						<span class="event-time">{formatTime(event.t)}</span>
						<span class="event-name" class:event-alert={event.name.includes('text_fallback')}
							>{labelOf(event.name)}</span
						>
						<span class="muted event-key">{event.name}</span>
						{#if event.detail !== undefined && event.detail !== ''}
							<span class="event-detail">{event.detail}</span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</div>
{/snippet}

{#if variant === 'sidebar'}
	<WorkStatusCard view={view ?? EMPTY_VIEW} {onRetry} />
{:else}
	<div class="panel content-panel">
		{@render pageHead()}
		{#if view}
			<WorkStatusCard {view} {onRetry} variant="page" />
		{/if}
		{@render legacyStats()}
	</div>
{/if}

<style>
	.counter-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: 8px;
	}
	.counter-item {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 8px 10px;
		border-radius: 8px;
		background: var(--panel-2);
		border: 1px solid var(--border);
	}
	.counter-item.counter-alert {
		border-color: var(--accent);
	}
	.counter-value {
		font-size: 18px;
		font-weight: 600;
	}
	.counter-label {
		font-size: 12px;
		color: var(--text-dim);
	}
	.event-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 13px;
	}
	.event-list li {
		display: flex;
		align-items: baseline;
		gap: 8px;
	}
	.event-time {
		color: var(--text-faint);
		font-size: 12px;
		flex-shrink: 0;
	}
	.event-name.event-alert {
		color: var(--accent);
	}
	.event-key {
		font-size: 11px;
	}
	.event-detail {
		min-width: 0;
		color: var(--text-faint);
		font-size: 11px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
