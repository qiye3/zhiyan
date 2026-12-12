<p align="center">
  <img src="src-tauri/icons/icon.png" width="76" alt="知研图标">
</p>

<h1 align="center">知研</h1>

<p align="center"><strong>让每一次阅读，都成为下一次思考的起点。</strong></p>
<p align="center">macOS 本地知识库 · 沉浸式 Markdown · 双文档工作区 · AI 研究助手</p>

<p align="center">
  <a href="docs/user-guide.md">使用指南</a> ·
  <a href="docs/ai.md">AI 工作区</a> ·
  <a href="docs/mcp.md">MCP 接口</a> ·
  <a href="CHANGELOG.md">更新记录</a>
</p>

知研把笔记、词条、研究资料和 AI 放在同一个桌面工作区。从一个问题出发，边读边写，把零散线索连接成自己的知识库。

正文、图片、历史和聊天记录保存在本机 SQLite，核心笔记功能可离线使用。从投资研究到数学、计算机与日常阅读，都可以按自己的方式建立目录。

![知研：正文、知识目录与可跳转大纲](docs/assets/workspace.png)

*截图来自应用实际界面的隔离演示环境，资料与对话均为演示内容。*

## 在正文里思考

不需要在左右两块编辑和预览之间来回切换。Markdown 实时编辑直接呈现公式、代码、表格与高亮，也可以随时切回源码。

- **沉浸读写**：无边框编辑，专注模式收起周围导航。
- **双文档并行**：一边阅读资料，一边写自己的推导；两栏独立滚动和编辑。
- **公式与代码**：KaTeX 公式、输入缩写、代码语法高亮，支持 NumPy、pandas、SciPy 与 PyTorch 的常见写法。
- **图片与流程图**：直接粘贴截图，或在可视化画布中拖动节点、连线，再插回文档。
- **自己的配色**：纯黑深色模式、可选主题色；深浅色高亮的背景与文字颜色分别设置。

![纯黑模式下的双文档读写](docs/assets/writing.png)

## 把知识连成网

输入 `[[`，按名称补全页面或词条；悬停查看概要，点击继续阅读。独立词典支持别名、缩写与字母导航，阅读时可以选中文字直接查词。

目录可以拖动排序和调整层级，快捷访问可以自己固定与排序。用收藏和彩色分类标记正在推进的研究，用最近访问接回上次的思路。

多关键词搜索会定位到正文命中处。右侧正文大纲可以点击跳转，阅读、实时编辑、源码编辑和双文档模式都能使用。

## 把问题带到 AI 旁边

选中文字，右键“问 AI”或按 `⌘ / Ctrl + J`，把问题和相关上下文一起带入对话。独立 AI 面板可与两篇文档同时打开。

支持 **Codex、DeepSeek、OpenAI 和兼容 API**，可切换模型与思考强度。回答实时生成，显示阶段和用时；每条提问保留当时的引用原文，会话可搜索并恢复阅读位置。

按需关联笔记、检索知识库或联网搜索，回答区分库内与网页来源。修改建议先预览，再选择替换、插入、追加或新建笔记。

![AI 面板中的引用原文、公式和修改入口](docs/assets/ai.png)

*图中使用预置演示对话展示面板交互。连接与资料范围见 [AI 工作区](docs/ai.md)。*

Codex 使用官方 App Server；API 密钥保存在 macOS 钥匙串。使用 AI 时，会按所选资料范围与对话上下文向对应服务发送内容。

## 每天打开，遇见一条新的线索

每日发现从已有内容中推荐研究页面与词条，最近研究和收藏帮助你继续上次的工作。点击 Logo 在首页与工作区之间切换，原来的页签和阅读位置继续保留。

![每日发现、最近研究与收藏](docs/assets/home.png)

## 让程序也能帮你整理

知研提供本机 **MCP 与命令行接口**：查找页面、创建目录、批量导入 Markdown、更新正文、更换图标、调整顺序，以及查看回收站、回收和恢复单页。

写入复用应用的保存队列；已有页面更新带版本号，支持预览、备份和历史保留。连接 MCP 时需保持知研打开。

[查看 MCP 接口](docs/mcp.md) · [导入规范](docs/import_guide.md) · [导入示例](docs/examples/)

## 本地运行

当前面向 **Apple Silicon Mac**，最低 **macOS 13**。源码构建需要 Node.js 22+、Rust stable 和 Xcode Command Line Tools。

```bash
git clone https://github.com/qiye3/zhiyan.git
cd zhiyan
npm ci
npm run desktop:build -- --ci -- --locked
```

应用与 DMG 输出在 `src-tauri/target/release/bundle/`，可从构建产物安装。当前构建使用本机临时签名。

开发时使用独立的开发数据目录：

```bash
npm run tauri -- dev --config tests/tauri.acceptance.conf.json
```

浏览器预览可运行 `npm run dev`，使用独立存储。完整桌面能力以原生应用为准。

## 数据与文档

正式数据位于 `~/Library/Application Support/local.zhiyan.knowledge/`。“设置与数据”提供 SQLite 完整备份与恢复；跨设备迁移图片和聊天记录时使用完整数据库备份。

本仓库包含源码、通用初始框架与人工测试样本。个人知识库、聊天记录、凭据和本机构建产物不随源码提交。

| 文档 | 内容 |
| --- | --- |
| [使用指南](docs/user-guide.md) | 阅读、写作、词典、目录与快捷操作 |
| [AI 工作区](docs/ai.md) | 连接、上下文、会话与修改预览 |
| [MCP 接口](docs/mcp.md) | 自动化调用、目录管理与批量导入 |
| [导入规范](docs/import_guide.md) | 支持的格式、字段与示例 |
| [数据模型](docs/data_model.md) | 存储结构与接口约定 |
| [更新记录](CHANGELOG.md) | 已交付功能与版本变化 |

桌面端使用 Tauri 2、Rust 与 SQLite；编辑器使用 CodeMirror 6，公式由 KaTeX 渲染，代码高亮使用 Shiki。

## 作者与版权

知研由 **Qiye** 创建与维护。Copyright © 2026 Qiye. All rights reserved.

官方源项目：[qiye3/zhiyan](https://github.com/qiye3/zhiyan)。应用、安装包与源码保留原创标识 `ZHIYAN-QIYE-ORIGINAL`，版权说明见 [COPYRIGHT](COPYRIGHT)；第三方组件适用各自许可证。
