# CosBox 设计风格

本文记录 CosBox 当前 WebUI 的视觉体系与实现约定，供设计师和前端维护者使用。以源码为准；修改主题、组件或布局时应同步核对相关 token 和响应式规则。

## 产品气质与视觉优先级

CosBox 是「AI 角色、世界与故事工作台」。界面应安静、清晰、以内容为主，让角色、对话和世界状态成为视觉焦点。

优先级从高到低：

1. 当前任务与内容：对话、角色档案、世界配置、状态与版本。
2. 可操作控件：输入框、发送、保存、切换、删除等。
3. 导航与上下文：工作区、主导航、状态检视器、设置分组。
4. 装饰与状态反馈：背景图、光晕、动效、空态插画。

装饰不能覆盖正文、输入区或关键操作。工作台默认使用无边界面板、轻微阴影和半透明结构面，避免厚重边框和强对比色块。

## 固定规范与主题 token

### 固定规范

以下值不随主题颜色变化，维护时应沿用：

- 布局栅格与断点：桌面多栏工作台，`768px` 为移动端分界。
- 间距刻度：`4 / 8 / 12 / 16 / 24 / 32px`。
- 圆角刻度：`6 / 9 / 12 / 16 / 20 / 24px`。
- 字体族、字号、行高和字重。
- 控件高度、弹层结构、导航层级和交互状态。
- 动效时长、缓动和 reduced-motion 降级规则。

### 随主题变化的 token

颜色必须通过主题 token 取值，不能在组件中写死整套配色。核心颜色由 `ThemeConfig.colors` 写入 `:root`，派生 token 在 `shell.css` 中组合。

| 层级       | token                                                                                            | 用途                           |
| ---------- | ------------------------------------------------------------------------------------------------ | ------------------------------ |
| 基础色     | `--bg`、`--bg-elevated`、`--panel`、`--panel-2`                                                  | 画布、结构面、内容面           |
| 文字       | `--text`、`--text-dim`、`--text-faint`                                                           | 主文案、次级文案、弱化信息     |
| 边框       | `--border`、`--border-strong`                                                                    | 基础边框、强调边框             |
| 主色       | `--accent`、`--accent-dim`、`--accent-2`                                                         | 选中、CTA、焦点、辅助强调      |
| 状态       | `--ok`、`--warn`、`--err`                                                                        | 成功、警告、错误               |
| 派生文字   | `--text-1`、`--text-2`、`--text-3`                                                               | 分别映射基础文字 token         |
| 派生表面   | `--bg-0`、`--bg-1`、`--bg-2`、`--bg-3`                                                           | 工作台壳层统一入口             |
| 交互表面   | `--bg-hover`、`--bg-active`、`--accent-soft`、`--accent-hover`                                   | hover、选中、主色悬停          |
| 结构表面   | `--surface-canvas`、`--surface-sidebar`、`--surface-main`、`--surface-card`、`--surface-popover` | 背景、侧栏、主区、卡片、浮层   |
| 边框与焦点 | `--border-1`、`--border-2`、`--ring-light`                                                       | 低对比描边、焦点环             |
| 聊天气泡   | `--bubble-user`、`--bubble-user-border`、`--bubble-ai`                                           | 用户气泡、AI 气泡              |
| 阴影       | `--shadow-button`、`--shadow-raised`、`--shadow-floating`、`--shadow-lg`、`--shadow-sm`          | 控件、卡片、浮层、大型弹层     |
| 其他       | `--on-accent`、`--overlay`、`--danger`、`--info`、`--info-soft`                                  | 主色文字、遮罩、危险与信息状态 |

### 默认配色

`app.css` 的 CSS 回退配色来自 The Verge 预设：

| token             | 值                         |
| ----------------- | -------------------------- |
| `--bg`            | `#131313`                  |
| `--bg-elevated`   | `#1a1a1a`                  |
| `--panel`         | `#2d2d2d`                  |
| `--panel-2`       | `#232323`                  |
| `--border`        | `#313131`                  |
| `--border-strong` | `#4a4a4a`                  |
| `--text`          | `#ffffff`                  |
| `--text-dim`      | `#949494`                  |
| `--text-faint`    | `#6b6b6b`                  |
| `--accent`        | `#3cffd0`                  |
| `--accent-dim`    | `rgba(60, 255, 208, 0.12)` |
| `--accent-2`      | `#5200ff`                  |
| `--ok`            | `#3cffd0`                  |
| `--warn`          | `#f5c542`                  |
| `--err`           | `#ff5d5d`                  |

运行时默认配置不是固定使用这组回退色：`DEFAULT_THEME_CONFIG` 使用 `system` 模式，浅色为 `openchamber-light`，深色为 `openchamber-dark`。默认工作区背景为 `lowpoly-planet`，透明度 `1`，模糊 `0`。

## 主题架构

- `ThemeConfig` 包含主题 id、颜色覆盖、明暗模式、浅色/深色主题 id、窗口控制和当前工作区背景。
- 应用级外观包括 `presetId`、`colors`、`themeMode`、`lightThemeId`、`darkThemeId` 与窗口选项；背景字段按工作区独立持久化。
- `resolveThemePalette()` 解析当前主题，支持旧预设、OpenChamber 目录主题和 `custom`。
- `resolveThemeCss()` 将主题映射为 CosBox token，并为目录主题补充 hover、overlay、聊天气泡和语法着色。
- `applyThemeToDocument()` 写入 `:root` 内联变量，设置 `data-theme` 和 `colorScheme`，并更新 `.theme-backdrop`。
- 自定义主题以 `DEFAULT_THEME_COLORS` 为底，未填字段回退；明暗由 `bg` 的亮度判断。
- 有背景图时，结构面不透明度为 `0.86`，内容面为 `0.92`，避免背景噪声影响阅读。
- 背景图使用专用图层元素的内联样式，不把长 data URL 放进 CSS 变量。

维护颜色时优先修改主题定义或 token 映射，不在单个组件内新增独立色板。

## 字体与排版

### 字体族

- 基础字体：`Inter`、`PingFang SC`、`Microsoft YaHei`、`system-ui`、`-apple-system`、`sans-serif`。
- 工作台别名 `--font-ui`：`-apple-system`、`BlinkMacSystemFont`、`Segoe UI`、`PingFang SC`、`Hiragino Sans GB`、`Microsoft YaHei`、`sans-serif`。
- 等宽字体 `--font-mono`：`ui-monospace`、`SFMono-Regular`、`JetBrains Mono`、`Menlo`、`monospace`。
- 项目不依赖 Web Font；中文使用系统字体回退。

### 当前字号与行高

项目没有单一全局 type scale，常见组件值如下：

| 场景           | 字号          | 行高 / 字重           |
| -------------- | ------------- | --------------------- |
| 页面标题       | `18px`        | `700`                 |
| 设置标题       | `15–16px`     | `700`                 |
| 移动端标题     | `15.5–16.5px` | `700`，单行省略       |
| 对话正文       | `14.5px`      | `1.7`                 |
| 输入框         | `13.5px`      | 继承控件行高          |
| 主按钮         | `13px`        | `600`                 |
| 次级说明       | `12.5px`      | `1.55–1.6`            |
| 元信息         | `10.5–11.5px` | 常用弱化文字色        |
| 导航标签       | `10.5px`      | `1.1`                 |
| 导演层章节标题 | `23px`        | `1.25`，移动端 `18px` |

排版约定：

- 中文正文优先使用系统无衬线字体，不额外引入字体资源。
- 时间、版本、协议和代码类元信息使用等宽字体；时间使用 `font-variant-numeric: tabular-nums`。
- 长对话使用 `word-break: break-word`，思考内容使用 `white-space: pre-wrap`。
- 单行导航、工作区名和模型名使用 `text-overflow: ellipsis`，避免撑破布局。
- 英文品牌名和协议名保留原始大小写；中文标签使用简短名词或动宾结构。

## 布局、间距、圆角、边框与阴影

### 桌面 Web

- 应用高度使用 `100dvh`，顶部 Web 状态栏高 `48px`。
- 主工作区由 `60px` 图标导航、工作区侧栏、主舞台和右侧检视器组成。
- 工作区侧栏默认 `268px`，可拖动范围 `220–420px`。
- 右侧检视器默认 `326px`，可拖动范围 `280–460px`。
- 主舞台、侧栏和检视器使用独立圆角表面，面板之间保留 `8px` 间距。

### 移动端

- `≤768px` 使用原生分层外壳：根 Tab 页、推送页、底部 Sheet。
- 底部导航高 `60px + safe-area-inset-bottom`。
- 顶部导航最小高度 `50px + safe-area-inset-top`。
- 状态 Sheet 默认高度 `76dvh`，最大 `100dvh - 48px`，顶部圆角 `24px`。

### 间距与圆角

| token          | 值     | 常见用途               |
| -------------- | ------ | ---------------------- |
| `--space-1`    | `4px`  | 图标与文字、紧凑间隙   |
| `--space-2`    | `8px`  | 控件间距、面板间隙     |
| `--space-3`    | `12px` | 卡片内边距、动作组     |
| `--space-4`    | `16px` | 内容区块、弹层内边距   |
| `--space-6`    | `24px` | 页面级留白             |
| `--space-8`    | `32px` | 大区块分隔             |
| `--radius-xs`  | `6px`  | 小图标按钮、分支标签   |
| `--radius-sm`  | `9px`  | 输入框、普通按钮       |
| `--radius-md`  | `12px` | 中等控件、系统消息     |
| `--radius-lg`  | `16px` | 卡片、侧栏、Sheet 内部 |
| `--radius-xl`  | `20px` | 主舞台、输入区         |
| `--radius-2xl` | `24px` | 大型设置弹层           |

胶囊控件使用 `999px`；聊天气泡使用 `18px` 圆角，用户气泡右上角收为 `5px`。

### 边框与阴影

- 卡片和外层表面主要使用无边框设计，以 `--ring-light` 的 `0.5px` 内描边建立层次。
- 输入框使用内阴影和细内描边；聚焦时改为 `1px` 主色内描边。
- `--shadow-raised` 用于侧栏和卡片，`--shadow-floating` 用于下拉、Toast 和浮层，`--shadow-lg` 用于设置与大型弹层。
- 浅色主题会重算 hover、主色文字、边框和阴影，不能直接复用深色阴影。

## 主要组件与交互状态

### 按钮

- 普通按钮：`--surface-popover` 背景、`--radius-sm`、`13px/600`，配合 `--shadow-button`。
- 主按钮：`--accent` 背景、`--on-accent` 文字；hover 使用 `--accent-hover`。
- 危险按钮：`--danger` 文字或背景，删除操作进入确认流程。
- 停止按钮：生成中发送按钮切换为 `--danger`，用于打断当前请求。
- 禁用状态统一 `opacity: 0.55` 与 `cursor: not-allowed`。
- 图标按钮默认透明，hover 使用 `--bg-hover`；焦点必须可见。

### 输入、选择与复选

- `.input`、`.textarea`、`.select` 使用 `--surface-popover`、`--radius-sm`、`13.5px`。
- 聚焦使用主色内描边，不依赖浏览器默认 outline。
- 自定义 `Select` 触发器最小高度 `35px`，弹出层使用 `--surface-popover` 和 `--shadow-floating`。
- 复选框为 `18px` 方形、`5px` 圆角；选中使用主色背景和 `--on-accent` 勾选色。
- `SegmentedControl` 使用 `220ms cubic-bezier(0.22, 1, 0.36, 1)` 滑动指示器，选项最小高度 `28px`。

### 卡片与面板

- 卡片使用 `--surface-card`、`--radius-lg`、`16px` 内边距和 `--ring-light` 内描边。
- 面板背景默认透明，让工作区背景透出；内容仍保持可读。
- 设置内容区使用独立滚动容器，弹层本体不滚动。

### 导航

- 桌面左侧为 `60px` 图标导航，选中使用 `--accent-soft` 与 `--accent`。
- 工作区侧栏只承载工作区列表和搜索；当前工作区同步显示在顶部。
- 设置左侧为分组导航，选中使用主色浅底。
- 移动端底部导航选中使用主色，根页二级导航使用胶囊标签。

### 弹层、Sheet 与 Toast

- 设置弹层最大 `1200×900`，圆角 `--radius-2xl`，遮罩使用 `--overlay`。
- 弹层应提供明确 `role="dialog"`、`aria-label`、关闭按钮和 Esc 行为。
- 移动端 Sheet 使用顶部圆角、遮罩和拖动把手，打开时 `translateY(0)`。
- Toast 使用浮层表面与状态色，提供独立关闭按钮。

### 聊天气泡与消息操作

- 用户气泡右对齐，使用 `--bubble-user` 与 `--bubble-user-border`。
- AI 消息默认透明，保持阅读区域干净；系统消息使用卡片表面。
- 消息操作位于气泡下方，默认 `opacity: 0.55`，hover、focus-within 或强制显示时变为 `1`。
- 思考区使用可折叠 `details`，工具调用使用独立段落和状态反馈。
- 流式生成中显示思考、工具或后处理状态，不使用无说明的等待动画。

## 图标与控件风格

- 图标统一来自 `@lucide/svelte`，基础视图框为 `24×24` 描边风格。
- `Icon.svelte` 默认尺寸 `16px`，颜色继承 `currentColor`。
- 图标名称集中在 `src/lib/components/icons.ts`，新增图标应进入该映射。
- 图标按钮必须提供 `aria-label`；可见文字按钮优先使用中文动词或动宾结构。
- 窗口控制、导航、设置和消息操作使用线性图标，不混用位图图标或 emoji 作为功能图标。

## 动效

### 原则

- 动效用于解释状态变化：选中、聚焦、展开、推送、流式生成、工具执行和场景切换。
- 控件反馈保持短促，场景转场允许更长，但不得阻断输入。
- 不使用持续运动替代加载状态，也不让装饰动画抢夺正文注意力。

### 当前时长与缓动

| 场景                      | 时长        | 缓动                                                               |
| ------------------------- | ----------- | ------------------------------------------------------------------ |
| 按钮、导航、颜色反馈      | `120–160ms` | `ease` / `ease-out`                                                |
| 分段控件指示器            | `220ms`     | `cubic-bezier(0.22, 1, 0.36, 1)`                                   |
| 移动端页面推送            | `260ms`     | `cubic-bezier(0.22, 1, 0.36, 1)`                                   |
| 侧栏、检视器、Sheet       | `240–300ms` | `cubic-bezier(0.22, 1, 0.36, 1)`                                   |
| 设置高亮、Toast、消息操作 | `120–520ms` | `ease-out` / `cubic-bezier(0.16, 1, 0.3, 1)`                       |
| 导演层镜头与标题          | `520–900ms` | `cubic-bezier(0.16, 1, 0.3, 1)` / `cubic-bezier(0.22, 1, 0.36, 1)` |
| 环境光晕                  | `15–20s`    | `ease-in-out infinite alternate`                                   |

### reduced-motion

- 移动端推送页、分段控件、状态预览、检视器、演示导演层和工作台镜头均提供 reduced-motion 降级。
- `prefers-reduced-motion: reduce` 下关闭非必要动画和过渡；流式内容仍逐块更新，信息不丢失。
- 新增动效应同时提供静态或瞬时状态，不能只依赖动画表达结果。

## 平台适配

### Web 桌面

- 使用 Web 顶部状态栏，显示世界时间、模型、快照数和生成状态。
- 多栏工作台支持侧栏与检视器拖动调整。
- 演示开场、导演层、Dock 和 Cue 只在非 Tauri 的浏览器环境启用。

### Web 移动端

- 使用 `MobileSessionsPage`、`MobileBottomNav`、推送页和底部 Sheet。
- 设置使用分组列表进入独立详情页，不复用桌面侧栏布局。
- 安全区通过 `env(safe-area-inset-top/bottom)` 处理。

### Tauri 桌面

- `tauriDesktop` 仅由 Tauri 标识与非 Android UA 决定。
- 使用 `Titlebar` 自定义无边界标题栏，高度 `48px`，支持拖动区域。
- 窗口控制可配置左右位置与经典/红绿灯样式。
- 透明窗口使用 Tauri Acrylic 效果；深色 tint 为 `0.68`，浅色为 `0.9`。
- 所有 Tauri 环境均关闭首访示例播种和浏览器演示导演层。

### Tauri Android

- 不渲染桌面标题栏，按移动端视口使用移动外壳。
- 不播种首访示例、不启动导演层、不展示演示 Dock/Cue。
- 已有示例工作区仍作为普通工作区保留，可正常打开和编辑。

## Web 演示导演层

`DemoDirector` 是浏览器 WebUI 的产品导览覆盖层，不是独立幻灯片。

- 开场使用发布式构图，但真实工作台仍在背景中可见。
- 工作台在开场时 `translateX(2.5vw) scale(0.965)`；进入导览后恢复，故事章节使用 `1.008` 微缩放。
- 聚光框测量真实控件位置，使用主色边框、暗角和光晕；覆盖层背景不拦截点击，只有按钮接收指针事件。
- 桌面播放器位于顶部，避免遮挡底部输入区；移动端使用顶部紧凑章节卡和独立播放按钮。
- 六章自动运镜，每章 `26s`；用户操作产品时自动暂停。
- 所有颜色来自 `--accent`、`--accent-2`、`--bg`、`--surface-card`、`--text-*` 等 token，随主题切换。
- 实时上下文显示当前世界时间、地点和生成状态，不维护假数据。

## 可访问性与 UI 文案

### 可访问性

- 图标按钮提供 `aria-label`，弹层提供 `role="dialog"` 与明确名称。
- 键盘焦点使用主色 outline 或 focus-within 状态，不移除唯一焦点提示。
- 自定义 Select、SegmentedControl、Checkbox 保留 `:focus-visible` 样式。
- 状态不能只靠颜色表达，同时使用文字、图标或形状。
- 长文本可换行，单行标签可省略；弹层和 Sheet 内容可滚动。
- 触屏操作保留安全区，拖动把手支持 `touch-action`。

### UI 文案

- 使用用户熟悉的词：工作区、角色、世界、记忆、版本、模型服务。
- 按钮使用明确动作：保存、发送、停止、重新开始、跳过导览。
- 设置标签直接说明对象，辅助文案只保留执行所需信息。
- 错误提示说明失败结果和下一步，不暴露内部实现细节。
- 不在界面重复已经可见的状态；例如绿色状态点旁不再添加同义“正常”标签。
- 删除、回滚和不可逆操作使用确认弹层，按钮文案写清动作对象。

## 关键源码索引

| 文件                                                          | 职责                                                               |
| ------------------------------------------------------------- | ------------------------------------------------------------------ |
| `src/app.css`                                                 | 基础变量、回退配色、根布局、旧面板基础样式                         |
| `src/lib/styles/shell.css`                                    | 工作台 token、桌面外壳、导航、设置、控件、聊天气泡、阴影与镜头样式 |
| `src/lib/styles/mobile.css`                                   | 移动端根页、推送页、底部导航、安全区、Sheet                        |
| `src/lib/theme/theme.ts`                                      | 主题配置、预设解析、CSS token 映射、背景与文档应用                 |
| `src/lib/theme/catalog.ts`                                    | OpenChamber 主题目录                                               |
| `src/lib/stores/settings.svelte.ts`                           | 应用级外观与工作区背景持久化                                       |
| `src/lib/platform/window-appearance.ts`                       | Tauri 桌面透明窗口与 Acrylic 效果                                  |
| `src/lib/components/Icon.svelte`                              | 图标渲染入口                                                       |
| `src/lib/components/icons.ts`                                 | Lucide 图标映射                                                    |
| `src/lib/components/SegmentedControl.svelte`                  | 分段控件、滑动指示器与键盘行为                                     |
| `src/lib/components/Select.svelte`                            | 自定义下拉与焦点样式                                               |
| `src/lib/components/Checkbox.svelte`                          | 复选控件与焦点样式                                                 |
| `src/lib/components/SettingsModal.svelte`                     | 桌面设置弹层与焦点管理                                             |
| `src/lib/components/settings/pages/AppearanceSettings.svelte` | 明暗、主题、背景与窗口外观                                         |
| `src/lib/components/ChatPanel.svelte`                         | 对话布局与流式状态                                                 |
| `src/lib/components/ChatInput.svelte`                         | 桌面/移动输入框、发送与停止                                        |
| `src/lib/components/MessageBubble.svelte`                     | 气泡、思考、工具段与消息操作                                       |
| `src/lib/components/Titlebar.svelte`                          | Tauri 桌面标题栏与窗口控制                                         |
| `src/lib/components/DemoDirector.svelte`                      | Web 演示开场、聚光、章节卡与播放器                                 |
| `src/routes/+page.svelte`                                     | 应用外壳、主题应用、平台判断与演示运行时开关                       |
