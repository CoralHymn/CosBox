<p align="center">
  <img src="./static/cosbox-mark.svg" width="88" alt="CosBox Logo" />
</p>

<h1 align="center">CosBox</h1>

<p align="center">
  <strong>本地优先的 AI 角色扮演客户端与状态驱动互动叙事引擎</strong>
</p>

<p align="center">
  <a href="https://cosbox.dynia.cn">在线体验</a> ·
  <a href="https://github.com/CoralHymn/CosBox/releases/latest">下载客户端</a> ·
  <a href="./docs/ARCHITECTURE.md">架构文档</a> ·
  <a href="./docs/PACKAGING.md">打包指南</a>
</p>

<p align="center">
  <a href="https://github.com/CoralHymn/CosBox/releases/latest">
    <img src="https://img.shields.io/github/v/release/CoralHymn/CosBox?style=flat-square" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/Web-static-6C5CE7?style=flat-square" alt="Web" />
  <img src="https://img.shields.io/badge/Windows-x64-0078D6?style=flat-square&logo=windows&logoColor=white" alt="Windows x64" />
  <img src="https://img.shields.io/badge/Android-ARM64-3DDC84?style=flat-square&logo=android&logoColor=white" alt="Android ARM64" />
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/License-Apache--2.0-4F46E5?style=flat-square" alt="Apache License 2.0" />
  </a>
</p>

---

## CosBox 能做什么

CosBox 将时间、地点、穿着、日程与自由属性保存为结构化状态，通过 Agent 工具调用与对话同步推进。每条消息和状态变更都会进入快照版本图，可以随时分支、改写或回滚。

它适合希望长期经营角色关系、世界状态和剧情分支的创作者与玩家。内置离线剧本，无需 API Key 即可体验；接入自己的模型后即可开始私人叙事。

## 核心特性

- **状态驱动叙事**：时间、地点、衣柜、日程和属性由结构化工具调用更新，界面与模型上下文保持同步。
- **快照版本图**：对话与状态变更进入不可变快照链，支持分支切换、消息改写和检查点回滚。
- **分层记忆与上下文压缩**：长期记忆、World Info、状态摘要与历史摘要共同构成发送给模型的上下文。
- **多工作区**：不同角色与剧情独立存储，支持创建、复制、导入、导出和删除。
- **多模型接入**：内置 20 余家服务商预设，也支持任意 OpenAI 兼容端点。
- **跨平台**：统一代码库支持 Web 静态部署、Windows 桌面端与 Android 客户端。

## 快速开始

### 使用客户端

| 平台    | 获取方式                                                                                                                                 | 说明                                 |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Web     | [在线体验](https://cosbox.dynia.cn)                                                                                                      | 浏览器直接运行，数据保存在 IndexedDB |
| Windows | [GitHub Releases](https://github.com/CoralHymn/CosBox/releases/latest) · [CNB Releases](https://cnb.cool/dynia/CosBox/-/releases/latest) | x64 NSIS 安装包或 MSI                |
| Android | [GitHub Releases](https://github.com/CoralHymn/CosBox/releases/latest) · [CNB Releases](https://cnb.cool/dynia/CosBox/-/releases/latest) | ARM64 APK                            |

首次打开会加载内置离线剧本：

1. 进入「示例：校庆前夜」工作区。
2. 点击「去食堂」「换件卫衣」「半小时后」等操作，观察右侧实时状态变化。
3. 打开「版本」，查看状态变更快照并尝试回滚。

### 接入大模型

1. 打开「设置 → 模型服务」。
2. 选择服务商预设，或选择「自定义」并填写 Base URL、API Key、API 协议和模型名。
3. 保存后返回对话，即可使用所选模型继续叙事。

浏览器 Web 环境可能受到 CORS 限制：开发模式可使用 Vite 内置转发，部署环境需要配置反向代理。Windows 与 Android 客户端使用原生 HTTP 请求，不受 WebView 跨域限制。

## 本地开发

### 环境要求

- Node.js 22.13+（推荐 Node.js 24 LTS）
- npm
- 桌面端开发另需 Rust 与平台构建工具，详见 [打包指南](./docs/PACKAGING.md)

```bash
git clone https://github.com/CoralHymn/CosBox.git
cd CosBox
npm ci
npm run dev
```

访问 <http://127.0.0.1:5199>。开发服务器固定使用该端口；端口被占用时会直接报错，避免误连其他项目。

启动 Tauri 桌面开发壳：

```bash
npm run tauri dev
```

## 常用命令

| 命令                                                        | 说明                                |
| ----------------------------------------------------------- | ----------------------------------- |
| `npm run dev` / `npm run preview`                           | 启动开发服务器 / 预览生产构建       |
| `npm run build`                                             | 构建 Web 静态产物到 `build/`        |
| `npm run deploy`                                            | 构建并部署到 Cloudflare             |
| `npm run check`                                             | SvelteKit 同步与类型、模板诊断      |
| `npm run lint` / `npm run format:check`                     | ESLint 检查 / Prettier 格式检查     |
| `npm run format`                                            | Prettier 格式化                     |
| `npm test` / `npm run test:watch` / `npm run test:coverage` | Vitest 单元测试 / 监听模式 / 覆盖率 |
| `npm run test:server`                                       | 同步服务器测试                      |
| `npm run test:e2e`                                          | Playwright 端到端测试               |
| `npm run tauri dev` / `npm run tauri build`                 | 桌面端开发 / 构建 Windows 安装包    |
| `npm run tauri android build`                               | 构建 Android APK / AAB              |

## 技术栈

| 层级         | 技术                                        |
| ------------ | ------------------------------------------- |
| 前端         | SvelteKit、Svelte 5 Runes、TypeScript、Vite |
| Web 存储     | Dexie.js、IndexedDB                         |
| 原生存储     | SQLite、`tauri-plugin-sql`                  |
| 应用壳       | Tauri 2                                     |
| 可选同步服务 | Node.js，零第三方运行时依赖                 |
| 质量工具     | Vitest、Playwright、ESLint、Prettier        |

模块边界与数据流详见 [架构文档](./docs/ARCHITECTURE.md)。

## 数据与隐私

- 数据默认保存在本地：Web 使用 IndexedDB，Windows 与 Android 使用 SQLite。
- 模型请求从当前设备直接发送到用户配置的服务商。
- API Key 仅保存在本地设置中，不包含在工作区 `.cbox` 导出或同步载荷里。
- 跨设备同步为可选项，需单独部署同步服务；未启用时不会向同步服务器发送数据。

同步服务部署与 API 说明见 [server/README.md](./server/README.md)。

## Web 与客户端差异

| 能力     | Web                      | Windows        | Android        |
| -------- | ------------------------ | -------------- | -------------- |
| 本地存储 | IndexedDB                | SQLite         | SQLite         |
| 服饰槽位 | 全年龄显示               | 完整槽位       | 完整槽位       |
| 模型请求 | 浏览器网络，受 CORS 限制 | 原生 HTTP      | 原生 HTTP      |
| 更新     | 刷新页面                 | 应用内签名更新 | 下载并安装 APK |

三者使用相同的快照数据格式，工作区导出文件可跨平台导入。

## 文档

- [架构文档](./docs/ARCHITECTURE.md)
- [打包与发布指南](./docs/PACKAGING.md)
- [同步服务器](./server/README.md)
- [Android 签名说明](./docs/ANDROID_SIGNING.md)
- [Apple 构建说明](./docs/APPLE_BUILD.md)
- [开发记录](./docs/DAILY_LOG.md)
- [决策记录](./docs/DECISIONS.md)

## 参与贡献

欢迎提交 Issue 和 Pull Request。新功能或较大改动建议先创建 Issue 讨论方向。

提交 Pull Request 前请运行：

```bash
npm ci
npm run check
npm run lint
npm test
npm run build
```

行为变更请同时补充或更新测试。

## 许可协议

本项目采用 [Apache License Version 2.0](./LICENSE)。
