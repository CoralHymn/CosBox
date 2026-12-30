# 上下文与工作状态界面

`ContextPanel.svelte` 与 `MonitorPanel.svelte` 支持两套输入：

- 不传 `view`：保留原有估算面板 / 旧监控页；设置页已改用 `StatisticsPanel.svelte`。
- 传入 `view`：渲染 OpenChamber 式卡片，数据完全来自 props。

## 接线

```svelte
<ContextPanel
  view={contextView}
  onCompactNow={handleCompactNow}
  onRetry={reloadContext}
/>

<MonitorPanel variant="sidebar" view={workStatusView} onRetry={reloadMetrics} />
<StatisticsPanel {turns} {tools} {workspaces} onReset={resetStatistics} />
```

- `ContextPanelView`、`MonitorPanelView`、`ContextInputBreakdown` 定义在 `types.ts`。
- `model.ts` 提供百分比、构成归一化、阶段与停止原因的展示换算；`fixtures.ts` 提供各状态样例。
- 右侧栏 / 移动 Sheet 用 `MonitorPanel` 的 `variant="sidebar"`，只渲染工作状态卡片。
- 设置页「统计」用 `StatisticsPanel`，数据来自应用级 `metrics.v1`，所有工作区共享。
- 预览路由：`/demo/context-panel`，可切换场景与深浅主题。
