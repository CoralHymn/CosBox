<script lang="ts">
	import { Trash2 } from '@lucide/svelte';
	import SettingsPageLayout from './settings/SettingsPageLayout.svelte';
	import SettingsSection from './settings/SettingsSection.svelte';
	import SegmentedControl from './SegmentedControl.svelte';
	import Select from './Select.svelte';
	import type { ToolSample, TurnSample } from '../stores/metrics.svelte';
	import {
		STATS_RANGES,
		activityAxisScale,
		buildUsageReport,
		isPresetRange,
		isValidCustomRange,
		localDateKey,
		parseLocalDate,
		type StatsCustomRange,
		type StatsDimension,
		type StatsMetric,
		type StatsRange,
		type WorkspaceOption
	} from '../stats/usage-stats';

	interface Props {
		turns: TurnSample[];
		tools: ToolSample[];
		workspaces: WorkspaceOption[];
		onReset: () => void;
	}

	let { turns, tools, workspaces, onReset }: Props = $props();

	let range = $state<StatsRange>('30d');
	let workspaceId = $state<string | null>(null);
	let customDraft = $state<StatsCustomRange>({ start: '', end: '' });
	let dimension = $state<StatsDimension>('workspace');
	let activityMetric = $state<'turns' | 'tokens'>('turns');
	let modelMetric = $state<StatsMetric>('tokens');
	let activeActivityIndex = $state<number | null>(null);
	let activeHistoryIndex = $state<number | null>(null);

	const integer = new Intl.NumberFormat('zh-CN');
	const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 });
	const decimal = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
	const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 });
	const currency = new Intl.NumberFormat('zh-CN', {
		style: 'currency',
		currency: 'USD',
		maximumFractionDigits: 2
	});
	const dayFormat = new Intl.DateTimeFormat('zh-CN', {
		month: 'short',
		day: 'numeric',
		timeZone: 'UTC'
	});

	const report = $derived(
		buildUsageReport(turns, tools, range, workspaceId, workspaces, dimension)
	);
	const workspaceOptions = $derived.by(() => {
		const options: WorkspaceOption[] = [...workspaces];
		for (const turn of turns) {
			if (turn.workspaceId && !options.some((workspace) => workspace.id === turn.workspaceId)) {
				options.push({ id: turn.workspaceId, name: turn.workspaceName || turn.workspaceId });
			}
		}
		return options;
	});
	const rangeOptions = $derived([
		...STATS_RANGES.map((value) => ({
			value,
			label: { '1d': '今天', '7d': '7 天', '30d': '30 天', '90d': '90 天', all: '全部' }[value]
		})),
		{ value: 'custom', label: '自定义' }
	]);
	const scopeOptions = $derived([
		{ value: '__all__', label: '全部工作区' },
		...workspaceOptions.map((workspace) => ({ value: workspace.id, label: workspace.name })),
		...(turns.some((turn) => !turn.workspaceId)
			? [{ value: '__unknown_workspace__', label: '未归属工作区' }]
			: [])
	]);
	const selectedScope = $derived(workspaceId ?? '__all__');
	const customSelected = $derived(!isPresetRange(range));
	const customRange = $derived(customSelected ? (range as StatsCustomRange) : null);
	const activity = $derived(activityMetric === 'turns' ? report.activity : report.tokenActivity);
	const activityScale = $derived(activityAxisScale(activity.max, activityMetric === 'turns'));
	const historyScale = $derived(activityAxisScale(report.history.max, false));
	const historyKeys = $derived([...report.history.keys, '__other__']);
	const modelRanked = $derived(
		[...report.models].sort((a, b) => {
			if (modelMetric === 'cost') return b.cost - a.cost || b.totalTokens - a.totalTokens;
			if (modelMetric === 'turns') return b.turns - a.turns || b.totalTokens - a.totalTokens;
			return b.totalTokens - a.totalTokens || b.cost - a.cost;
		})
	);
	const modelMax = $derived(
		modelRanked.reduce(
			(max, model) =>
				Math.max(
					max,
					modelMetric === 'cost'
						? model.cost
						: modelMetric === 'turns'
							? model.turns
							: model.totalTokens
				),
			0
		)
	);
	const tokenSegments = $derived([
		{
			key: 'input',
			label: '输入（未缓存）',
			value: Math.max(0, report.totals.promptTokens - report.totals.cachedTokens),
			color: 'var(--accent)'
		},
		{
			key: 'output',
			label: '输出',
			value: report.totals.completionTokens,
			color: 'var(--accent-2)'
		},
		{
			key: 'cache',
			label: '缓存读取',
			value: report.totals.cachedTokens,
			color: 'var(--ok)'
		}
	]);
	const cacheHitRate = $derived(
		report.totals.promptTokens > 0 ? report.totals.cachedTokens / report.totals.promptTokens : null
	);
	const toolSuccessRate = $derived(
		report.toolTotals.calls > 0 ? report.toolTotals.succeeded / report.toolTotals.calls : null
	);
	const updatedLabel = $derived(
		customRange
			? `${dayFormat.format(parseLocalDate(customRange.start))} – ${dayFormat.format(parseLocalDate(customRange.end))}`
			: ''
	);
	const activeActivityBar = $derived(
		activeActivityIndex === null ? null : (activity.bars[activeActivityIndex] ?? null)
	);
	const activeHistoryBar = $derived(
		activeHistoryIndex === null ? null : (report.history.bars[activeHistoryIndex] ?? null)
	);
	const firstActivityBar = $derived(activity.bars[0] ?? null);
	const lastActivityBar = $derived(activity.bars[activity.bars.length - 1] ?? null);

	$effect(() => {
		activeActivityIndex = null;
		activeHistoryIndex = null;
	});

	function chooseRange(value: string): void {
		if (value === 'custom') {
			const today = localDateKey(new Date());
			customDraft = customRange ?? { start: today, end: today };
			range = { ...customDraft };
			return;
		}
		range = value as StatsRange;
	}

	function applyCustomRange(): void {
		if (!isValidCustomRange(customDraft)) return;
		range = { ...customDraft };
	}

	function formatDuration(ms: number): string {
		if (ms < 1000) return `${integer.format(Math.round(ms))} ms`;
		if (ms < 60_000) return `${decimal.format(ms / 1000)} 秒`;
		return `${integer.format(Math.floor(ms / 60_000))} 分 ${integer.format(Math.round((ms % 60_000) / 1000))} 秒`;
	}

	function formatDay(value: string): string {
		return dayFormat.format(parseLocalDate(value));
	}

	function historyLabel(key: string): string {
		if (key === '__other__') return '其他';
		return report.groups.find((group) => group.key === key)?.label ?? key;
	}

	function barLabel(start: string, end: string): string {
		return start === end ? formatDay(start) : `${formatDay(start)} – ${formatDay(end)}`;
	}
</script>

{#snippet statTile(label: string, value: string, hint = '')}
	<div class="stat-tile">
		<span class="stat-label">{label}</span>
		<strong class="stat-value">{value}</strong>
		{#if hint}<span class="stat-hint" title={hint}>{hint}</span>{/if}
	</div>
{/snippet}

<SettingsPageLayout
	title="统计"
	description="所有工作区共用一份本地统计数据，可按时间与工作区查看用量、模型和工具表现。"
>
	<div class="stats-toolbar">
		<SegmentedControl
			options={rangeOptions}
			value={customSelected ? 'custom' : (range as string)}
			label="时间范围"
			onChange={chooseRange}
		/>
		<Select
			value={selectedScope}
			options={scopeOptions}
			onChange={(value) => (workspaceId = value === '__all__' ? null : value)}
			ariaLabel="工作区范围"
			className="scope-select"
		/>
		<button type="button" class="btn btn-small reset-button" onclick={onReset}>
			<Trash2 size={13} /> 清空数据
		</button>
	</div>

	{#if customSelected}
		<div class="custom-range">
			<label>
				<span>开始日期</span>
				<input type="date" bind:value={customDraft.start} />
			</label>
			<label>
				<span>结束日期</span>
				<input type="date" bind:value={customDraft.end} />
			</label>
			<button
				type="button"
				class="btn btn-small btn-primary"
				disabled={!isValidCustomRange(customDraft)}
				onclick={applyCustomRange}
			>
				应用
			</button>
		</div>
	{/if}

	<div class="stats-caption">
		<span>{updatedLabel || '当前时间范围'}</span>
		<span>{report.totals.turns} 轮生成 · {report.totals.requests} 次模型请求</span>
	</div>

	{#if report.turns.length === 0}
		<div class="stats-empty" role="status">
			<h2>这个时间范围还没有统计记录</h2>
			<p>发送消息后，这里会自动汇总所有工作区的 Token、费用与工具调用。</p>
		</div>
	{:else}
		<div class="summary-grid" data-settings-item="statistics.usage">
			{@render statTile('对话轮次', integer.format(report.totals.turns))}
			{@render statTile('模型请求', integer.format(report.totals.requests))}
			{@render statTile(
				'Tokens',
				compact.format(report.totals.totalTokens),
				`输入 ${compact.format(report.totals.promptTokens)} · 输出 ${compact.format(report.totals.completionTokens)}`
			)}
			{@render statTile(
				'估算费用',
				currency.format(report.totals.cost),
				report.unpricedTokens > 0
					? `${compact.format(report.unpricedTokens)} tokens 无可用价格`
					: '按本地模型价格目录估算'
			)}
			{@render statTile('活跃天数', integer.format(report.totals.activeDays))}
			{@render statTile('最长连续使用', `${integer.format(report.totals.streak)} 天`)}
		</div>

		<SettingsSection title="活动趋势" description="按本地日历天汇总，超过 92 天自动按周显示。">
			<div class="section-actions">
				<SegmentedControl
					options={[
						{ value: 'turns', label: '轮次' },
						{ value: 'tokens', label: 'Tokens' }
					]}
					value={activityMetric}
					label="活动指标"
					onChange={(value) => (activityMetric = value as 'turns' | 'tokens')}
				/>
			</div>
			<div class="chart-card">
				<div class="chart-heading">
					<strong>{activity.unit === 'week' ? '每周' : '每日'}活动</strong>
					<span>{activityMetric === 'turns' ? '生成轮次' : 'Token 用量'}</span>
				</div>
				<div class="bar-chart">
					<div class="chart-axis" aria-hidden="true">
						{#each activityScale.ticks as tick (tick)}
							<span>{activityMetric === 'turns' ? integer.format(tick) : compact.format(tick)}</span
							>
						{/each}
					</div>
					<div class="chart-plot" role="group" aria-label="活动趋势图">
						<div class="chart-grid" aria-hidden="true">
							{#each activityScale.ticks as tick (tick)}
								<i style="bottom: {activityScale.top > 0 ? (tick / activityScale.top) * 100 : 0}%"
								></i>
							{/each}
						</div>
						<div class="chart-bars">
							{#each activity.bars as bar, index (`${bar.start}-${bar.end}`)}
								<button
									type="button"
									class="chart-bar-slot"
									aria-label={`${barLabel(bar.start, bar.end)}：${activityMetric === 'turns' ? integer.format(bar.value) : compact.format(bar.value)}`}
									onmouseenter={() => (activeActivityIndex = index)}
									onfocus={() => (activeActivityIndex = index)}
									onclick={() => (activeActivityIndex = index)}
								>
									<span
										class="chart-bar"
										class:empty={bar.value === 0}
										style="height: {bar.value > 0
											? Math.max(2, (bar.value / activityScale.top) * 100)
											: 1}%"
									></span>
								</button>
							{/each}
						</div>
						{#if activeActivityBar !== null && activeActivityIndex !== null}
							<div
								class="chart-tooltip"
								style="left: {((activeActivityIndex + 0.5) / activity.bars.length) * 100}%"
							>
								<strong>{barLabel(activeActivityBar.start, activeActivityBar.end)}</strong>
								<span
									>{activityMetric === 'turns'
										? integer.format(activeActivityBar.value)
										: compact.format(activeActivityBar.value)}
									{activityMetric === 'turns' ? '轮' : 'tokens'}</span
								>
							</div>
						{/if}
					</div>
				</div>
				{#if firstActivityBar !== null && lastActivityBar !== null}
					<div class="chart-dates">
						<span>{formatDay(firstActivityBar.start)}</span>
						<span>{formatDay(lastActivityBar.end)}</span>
					</div>
				{/if}
			</div>
		</SettingsSection>

		<SettingsSection title="使用历史" description="按工作区、服务商或模型查看每日 Token 构成。">
			<div class="section-actions">
				<SegmentedControl
					options={[
						{ value: 'workspace', label: '工作区' },
						{ value: 'provider', label: '服务商' },
						{ value: 'model', label: '模型' }
					]}
					value={dimension}
					label="历史分组"
					onChange={(value) => (dimension = value as StatsDimension)}
				/>
			</div>
			<div class="chart-card history-card">
				<div class="bar-chart">
					<div class="chart-axis" aria-hidden="true">
						{#each historyScale.ticks as tick (tick)}<span>{compact.format(tick)}</span>{/each}
					</div>
					<div class="chart-plot" role="group" aria-label="使用历史图">
						<div class="chart-grid" aria-hidden="true">
							{#each historyScale.ticks as tick (tick)}
								<i style="bottom: {historyScale.top > 0 ? (tick / historyScale.top) * 100 : 0}%"
								></i>
							{/each}
						</div>
						<div class="chart-bars">
							{#each report.history.bars as bar, index (`${bar.start}-${bar.end}`)}
								<button
									type="button"
									class="chart-bar-slot"
									aria-label={`${barLabel(bar.start, bar.end)}：${compact.format(bar.total)} tokens`}
									onmouseenter={() => (activeHistoryIndex = index)}
									onfocus={() => (activeHistoryIndex = index)}
									onclick={() => (activeHistoryIndex = index)}
								>
									<span
										class="chart-bar stacked"
										class:empty={bar.total === 0}
										style="height: {bar.total > 0
											? Math.max(2, (bar.total / historyScale.top) * 100)
											: 1}%"
									>
										{#each bar.segments.filter((segment) => segment.value > 0) as segment, segmentIndex (segment.key)}
											<i
												class="segment-{segmentIndex % 6}"
												style="height: {(segment.value / bar.total) * 100}%"
											></i>
										{/each}
									</span>
								</button>
							{/each}
						</div>
						{#if activeHistoryBar !== null && activeHistoryIndex !== null}
							<div
								class="chart-tooltip"
								style="left: {((activeHistoryIndex + 0.5) / report.history.bars.length) * 100}%"
							>
								<strong
									>{barLabel(activeHistoryBar.start, activeHistoryBar.end)} · {compact.format(
										activeHistoryBar.total
									)}</strong
								>
								{#each activeHistoryBar.segments.filter((segment) => segment.value > 0) as segment (segment.key)}
									<span>{historyLabel(segment.key)}：{compact.format(segment.value)}</span>
								{/each}
							</div>
						{/if}
					</div>
				</div>
			</div>
			<div class="history-legend">
				{#each historyKeys as key, index (key)}
					<span><i class="segment-{index % 6}"></i>{historyLabel(key)}</span>
				{/each}
			</div>
			<div class="group-list">
				{#each report.groups as group, index (group.key)}
					<div class="group-row">
						<i class="segment-{index % 6}"></i>
						<span class="group-name" title={group.label}>{group.label}</span>
						<span>{integer.format(group.turns)} 轮</span>
						<span>{compact.format(group.tokens)} tokens</span>
						<span>{currency.format(group.cost)}</span>
					</div>
				{/each}
			</div>
		</SettingsSection>

		<SettingsSection title="Token 构成">
			<div class="chart-card">
				<div class="composition-bar" aria-hidden="true">
					{#each tokenSegments.filter((segment) => segment.value > 0) as segment (segment.key)}
						<i
							style="width: {(segment.value / report.totals.totalTokens) *
								100}%; background: {segment.color}"
						></i>
					{/each}
				</div>
				<div class="composition-grid">
					{#each tokenSegments as segment (segment.key)}
						<div>
							<i style="background: {segment.color}"></i>
							<span>{segment.label}</span>
							<strong>{compact.format(segment.value)}</strong>
							<small>{percent.format(segment.value / report.totals.totalTokens)}</small>
						</div>
					{/each}
				</div>
			</div>
		</SettingsSection>

		<SettingsSection title="效率">
			<div class="summary-grid efficiency-grid">
				{@render statTile('缓存命中率', cacheHitRate === null ? '—' : percent.format(cacheHitRate))}
				{@render statTile('费用 / 轮次', currency.format(report.totals.cost / report.totals.turns))}
				{@render statTile(
					'每百万 Token 费用',
					currency.format((report.totals.cost / report.totals.totalTokens) * 1_000_000)
				)}
				{@render statTile(
					'Tokens / 轮次',
					compact.format(report.totals.totalTokens / report.totals.turns)
				)}
				{@render statTile(
					'平均响应耗时',
					formatDuration(report.totals.latencyMs / report.totals.turns)
				)}
				{@render statTile(
					'工具成功率',
					toolSuccessRate === null ? '—' : percent.format(toolSuccessRate)
				)}
			</div>
		</SettingsSection>

		<SettingsSection title="模型用量">
			<div class="section-actions">
				<SegmentedControl
					options={[
						{ value: 'tokens', label: 'Tokens' },
						{ value: 'cost', label: '费用' },
						{ value: 'turns', label: '轮次' }
					]}
					value={modelMetric}
					label="模型排序"
					onChange={(value) => (modelMetric = value as StatsMetric)}
				/>
			</div>
			<div class="model-list">
				{#each modelRanked as model (model.key)}
					{@const value =
						modelMetric === 'cost'
							? model.cost
							: modelMetric === 'turns'
								? model.turns
								: model.totalTokens}
					<div class="model-row">
						<div class="model-heading">
							<span class="model-name" title={`${model.providerId} / ${model.model}`}
								>{model.model}</span
							>
							<span class="model-provider">{model.providerId}</span>
							<strong
								>{modelMetric === 'cost'
									? currency.format(value)
									: modelMetric === 'turns'
										? integer.format(value)
										: compact.format(value)}</strong
							>
						</div>
						<div class="model-bar">
							<i style="width: {modelMax > 0 ? (value / modelMax) * 100 : 0}%"></i>
						</div>
						<div class="model-meta">
							<span>{integer.format(model.turns)} 轮 · {integer.format(model.requests)} 次请求</span
							>
							<span>{compact.format(model.totalTokens)} tokens · {currency.format(model.cost)}</span
							>
						</div>
					</div>
				{/each}
			</div>
		</SettingsSection>

		<SettingsSection title="工具调用" description="只统计已结束的工具调用，保留最常用的 8 项。">
			<div class="summary-grid tool-summary">
				{@render statTile('调用次数', integer.format(report.toolTotals.calls))}
				{@render statTile('成功次数', integer.format(report.toolTotals.succeeded))}
				{@render statTile('失败次数', integer.format(report.toolTotals.failed))}
				{@render statTile(
					'平均耗时',
					report.toolTotals.calls > 0
						? formatDuration(report.toolTotals.durationMs / report.toolTotals.calls)
						: '—'
				)}
			</div>
			{#if report.tools.length > 0}
				<div class="tool-list">
					{#each report.tools as tool (tool.name)}
						<div class="tool-row">
							<div class="tool-heading">
								<code>{tool.name}</code>
								<span
									>{integer.format(tool.calls)} 次 · 平均 {formatDuration(
										tool.durationMs / tool.calls
									)}</span
								>
							</div>
							<div class="tool-bar">
								<i class="success" style="width: {(tool.succeeded / tool.calls) * 100}%"></i>
								<i class="failed" style="width: {(tool.failed / tool.calls) * 100}%"></i>
							</div>
						</div>
					{/each}
				</div>
			{:else}
				<p class="muted">这个时间范围还没有工具调用。</p>
			{/if}
		</SettingsSection>
	{/if}
</SettingsPageLayout>

<style>
	.stats-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}
	.scope-select {
		width: min(190px, 100%);
	}
	.reset-button {
		margin-inline-start: auto;
		color: var(--err);
	}
	.custom-range {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 10px;
		margin-top: 12px;
		padding: 12px;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--panel-2);
	}
	.custom-range label {
		display: flex;
		flex-direction: column;
		gap: 5px;
		color: var(--text-dim);
		font-size: 12px;
	}
	.custom-range input {
		min-height: 34px;
		padding: 5px 8px;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--panel);
		color: var(--text);
	}
	.stats-caption {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		margin: 14px 0 18px;
		color: var(--text-faint);
		font-size: 12px;
	}
	.stats-empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		padding: 72px 20px;
		text-align: center;
		border: 1px dashed var(--border);
		border-radius: var(--radius-sm);
	}
	.stats-empty h2 {
		margin: 0;
		font-size: 15px;
	}
	.stats-empty p {
		margin: 0;
		color: var(--text-faint);
		font-size: 13px;
	}
	.summary-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
	}
	.stat-tile {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 3px;
		padding: 12px;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--panel-2);
	}
	.stat-label,
	.stat-hint {
		overflow: hidden;
		color: var(--text-faint);
		font-size: 11.5px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.stat-value {
		font-size: 20px;
		font-variant-numeric: tabular-nums;
		letter-spacing: -0.02em;
	}
	.section-actions {
		display: flex;
		justify-content: flex-end;
		margin: -42px 0 12px;
	}
	.chart-card {
		padding: 14px;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--panel-2);
	}
	.chart-heading {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		margin-bottom: 14px;
		font-size: 12px;
	}
	.chart-heading span,
	.chart-dates {
		color: var(--text-faint);
		font-size: 11px;
	}
	.bar-chart {
		display: flex;
		gap: 8px;
		height: 150px;
	}
	.chart-axis {
		display: flex;
		width: 42px;
		flex-shrink: 0;
		flex-direction: column;
		justify-content: space-between;
		color: var(--text-faint);
		font-size: 10px;
		text-align: right;
	}
	.chart-plot {
		position: relative;
		min-width: 0;
		flex: 1;
		outline: none;
	}
	.chart-plot:focus-visible {
		border-radius: 4px;
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 30%, transparent);
	}
	.chart-grid {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}
	.chart-grid i {
		position: absolute;
		inset-inline: 0;
		border-top: 1px dashed var(--border);
	}
	.chart-bars {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: end;
		gap: 2px;
	}
	.chart-bar-slot {
		display: flex;
		height: 100%;
		min-width: 0;
		flex: 1;
		align-items: end;
		padding: 0;
		border: 0;
		background: transparent;
		cursor: pointer;
	}
	.chart-bar {
		display: flex;
		width: 100%;
		flex-direction: column-reverse;
		overflow: hidden;
		border-radius: 2px 2px 0 0;
		background: var(--accent);
	}
	.chart-bar.empty {
		background: var(--border-strong);
	}
	.chart-bar.stacked {
		background: transparent;
	}
	.chart-bar.stacked i {
		display: block;
		width: 100%;
		flex-shrink: 0;
	}
	.chart-tooltip {
		position: absolute;
		z-index: 5;
		bottom: calc(100% + 8px);
		display: flex;
		width: max-content;
		max-width: 240px;
		transform: translateX(-50%);
		flex-direction: column;
		gap: 2px;
		padding: 8px 10px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--panel);
		box-shadow: var(--shadow-floating);
		color: var(--text-dim);
		font-size: 11px;
		pointer-events: none;
	}
	.chart-tooltip strong {
		color: var(--text);
		font-weight: 600;
	}
	.chart-dates {
		display: flex;
		justify-content: space-between;
		margin: 8px 0 0 50px;
	}
	.history-legend,
	.group-list,
	.model-list,
	.tool-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin-top: 12px;
	}
	.history-legend {
		flex-direction: row;
		flex-wrap: wrap;
		gap: 6px 14px;
		color: var(--text-dim);
		font-size: 11px;
	}
	.history-legend span,
	.composition-grid > div {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.history-legend i,
	.group-row > i,
	.composition-grid i {
		width: 8px;
		height: 8px;
		flex-shrink: 0;
		border-radius: 50%;
	}
	.segment-0 {
		background: var(--accent);
	}
	.segment-1 {
		background: var(--accent-2);
	}
	.segment-2 {
		background: var(--ok);
	}
	.segment-3 {
		background: var(--warn);
	}
	.segment-4 {
		background: #8b7cf6;
	}
	.segment-5 {
		background: #4aa8ff;
	}
	.group-row {
		display: grid;
		grid-template-columns: 8px minmax(0, 1fr) auto auto auto;
		align-items: center;
		gap: 10px;
		padding: 8px 10px;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		color: var(--text-dim);
		font-size: 11.5px;
		font-variant-numeric: tabular-nums;
	}
	.group-name {
		overflow: hidden;
		color: var(--text);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.composition-bar {
		display: flex;
		height: 10px;
		overflow: hidden;
		border-radius: 999px;
		background: var(--border);
	}
	.composition-bar i {
		height: 100%;
	}
	.composition-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
		margin-top: 14px;
		font-size: 11.5px;
	}
	.composition-grid > div {
		flex-wrap: wrap;
	}
	.composition-grid span {
		color: var(--text-dim);
	}
	.composition-grid strong {
		margin-inline-start: auto;
		font-variant-numeric: tabular-nums;
	}
	.composition-grid small {
		width: 100%;
		padding-inline-start: 14px;
		color: var(--text-faint);
	}
	.model-row,
	.tool-row {
		padding: 10px 12px;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--panel-2);
	}
	.model-heading,
	.model-meta,
	.tool-heading {
		display: flex;
		align-items: baseline;
		gap: 8px;
		font-size: 11.5px;
	}
	.model-name {
		min-width: 0;
		overflow: hidden;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.model-provider {
		color: var(--text-faint);
	}
	.model-heading strong {
		margin-inline-start: auto;
		font-variant-numeric: tabular-nums;
	}
	.model-bar,
	.tool-bar {
		height: 5px;
		margin: 8px 0 6px;
		overflow: hidden;
		border-radius: 999px;
		background: var(--border);
	}
	.model-bar i {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: var(--accent);
	}
	.model-meta {
		justify-content: space-between;
		color: var(--text-faint);
		font-variant-numeric: tabular-nums;
	}
	.tool-heading {
		justify-content: space-between;
	}
	.tool-heading code {
		min-width: 0;
		overflow: hidden;
		font-size: 12px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.tool-heading span {
		flex-shrink: 0;
		color: var(--text-faint);
		font-variant-numeric: tabular-nums;
	}
	.tool-bar {
		display: flex;
		margin-bottom: 0;
	}
	.tool-bar i {
		display: block;
		height: 100%;
	}
	.tool-bar .success {
		background: var(--ok);
	}
	.tool-bar .failed {
		background: var(--err);
	}
	.muted {
		color: var(--text-faint);
		font-size: 12px;
	}
	@media (max-width: 720px) {
		.summary-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.section-actions {
			margin: 0 0 12px;
		}
		.stats-caption {
			flex-direction: column;
			gap: 3px;
		}
		.reset-button {
			margin-inline-start: 0;
		}
		.group-row {
			grid-template-columns: 8px minmax(0, 1fr) auto;
		}
		.group-row > span:nth-last-child(-n + 2) {
			display: none;
		}
		.composition-grid {
			grid-template-columns: 1fr;
		}
		.model-provider {
			display: none;
		}
		.model-meta {
			flex-direction: column;
			gap: 2px;
		}
	}
</style>
