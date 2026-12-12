# 知研 MCP 与程序接口

应用打开时，可通过 MCP 或命令行读取页面、导入 Markdown、管理页面图标和中栏顺序，无需逐页操作界面。导入复用应用内保存队列，更新后的页面和目录会同步显示。正文、页面 ID、公司归属、属性和手动关系分别维护，导入正文不会修改公司基础资料。

示例中的 `/Users/your-name` 请替换为实际用户目录。

## 连接

需要 Node.js 22 或以上。正式安装后的服务脚本位于：

`/Users/your-name/Applications/知研.app/Contents/Resources/mcp/mcp-server.mjs`

Codex 可使用以下配置；应用更新后这个路径不变：

```toml
[mcp_servers.zhiyan]
command = "node"
args = ["/Users/your-name/Applications/知研.app/Contents/Resources/mcp/mcp-server.mjs"]
```

也可通过官方 CLI 注册：

```bash
codex mcp add zhiyan -- node /Users/your-name/Applications/知研.app/Contents/Resources/mcp/mcp-server.mjs
```

其他 MCP 客户端的配置：

```json
{
  "mcpServers": {
    "zhiyan": {
      "command": "node",
      "args": ["/Users/your-name/Applications/知研.app/Contents/Resources/mcp/mcp-server.mjs"]
    }
  }
}
```

当前安装位置也可在知研“设置与数据 → 高级选项 → MCP / 程序接口”查看。升级后需重新打开知研以启动新版接口；新增的 MCP 连接由客户端重新加载后生效。

## 可用工具

| 工具 | 用途 |
| --- | --- |
| `search_pages` | 按名称、股票代码或页面 ID 检索，返回路径和版本；`parent_id` 限制直接子页 |
| `get_page` | 读取指定页的 Markdown、路径、当前版本和已有直接子页 |
| `list_icons` | 查询内置图标 ID |
| `set_page_icon` | 更换内置图标、Emoji，或恢复默认 |
| `import_page_icon` | 从本地文件导入页面／目录图标 |
| `reorder_pages` | 原子调整资料库中栏的同级显示顺序 |
| `create_directory` | 创建资料库顶级模块或子目录 |
| `import_markdown` | 新建、追加或替换一篇正文 |
| `import_markdown_batch` | 一次原子导入 1–50 篇正文 |
| `backup_library` | 创建完整 SQLite 一致备份 |

行业资料导入前先用 `get_page` 查看已有子页，或以 `search_pages(parent_id)` 列出研究分类，按分类规划多个目标。概览留在主页面，具体章节写入对应研究子页。

已有页更新先调用 `get_page`，再把返回的 `version` 作为 `expected_version`。`mode` 为 `append` 或 `replace`，`page_id` 指定原页面。`markdown` 与 `file_path` 二选一；文件需为本机 UTF-8 Markdown，使用绝对路径。

```json
{
  "page_id": "c002371",
  "mode": "replace",
  "expected_version": 2,
  "file_path": "/absolute/path/to/company_research.md",
  "dry_run": true
}
```

其中版本号以当次读取为准。`dry_run: true` 只预览，不创建备份或写入节点；预览确认目标正确后，移除该字段或设为 `false` 提交。返回值包含实际页面 ID、写入版本、是否发生变化、未解析的页面引用，以及备份路径。版本已变化或目标正在编辑时拒绝写入；应重新读取目标或结束编辑后再请求。

新建页使用 `mode: "create"`，提供 `parent_id`、`title` 和正文。可提供新 `page_id`，也可由应用生成永久 ID。新建默认类型为知识文章；`page_type: "module"` 创建目录，目录正文可省略。不通过正文导入创建证券档案。

批量调用将上述文档参数放进 `documents` 数组；`dry_run`、`backup` 放在数组外。同一批次不能重复指定同一个目标，任一目标或版本无效则整批拒绝。更新前保留旧正文历史，默认先创建一致备份；写入失败保留原库。

## 创建顶级模块和子目录

0.8.2 起，使用 `create_directory` 创建资料库目录。例如新增顶级“数学”：

```json
{
  "page_id": "library_mathematics",
  "title": "数学"
}
```

省略 `parent_id` 或传入 `null` 表示顶层目录；指定父级 ID 则建立子目录。目录沿用应用的 `module` 类型，自动出现在资料库，可改名、移动、隐藏和回收。`page_id` 可省略由应用生成；重复 ID 会拒绝，不覆盖原目录。创建前可用 `search_pages` 查重，传 `parent_id: null` 只查顶层页面。

也可在 `import_markdown_batch` 中混合目录与正文：

```json
{
  "documents": [
    {
      "mode": "create",
      "page_type": "module",
      "page_id": "library_mathematics",
      "title": "数学"
    },
    {
      "mode": "create",
      "page_type": "module",
      "page_id": "library_linear_algebra",
      "parent_id": "library_mathematics",
      "title": "线性代数"
    },
    {
      "mode": "create",
      "page_id": "linear_space_note",
      "parent_id": "library_linear_algebra",
      "title": "线性空间",
      "markdown": "## 定义\n\n在这里填写正文。"
    },
    {
      "mode": "create",
      "page_type": "module",
      "page_id": "library_computer_science",
      "title": "计算机科学"
    }
  ],
  "dry_run": true
}
```

这是独立的批量示例；如果已通过前面的单独调用创建了数学目录，应从本批移除重复的创建项。`parent_id` 可引用同批任意位置的新目录 ID，不要求父级排在子页前；缺失父级、已回收父级、目录循环或重复 ID 均整批拒绝。目录和正文合计每批最多 50 项；超过时先提交父目录所在批，再导入依赖它的后续批。`page_type` 只用于新建，不用于转换已有页面类型。

预览和写入结果包含 `type`、`parent_id` 和完整 `path`，可核对文章所在目录。`dry_run` 不占用 ID、不写入、不备份；未指定固定 ID 时，正式创建使用当次新生成的 ID。

## 一轮导入只备份一次

`create_directory`、`import_markdown`、`import_markdown_batch` 新增顶层参数 `backup`，默认 `true`，只有实际写入时才自动备份。需要多批导入只备份一次时：

1. 完成全部分批规划和可执行的 `dry_run` 预览。
2. 调用 `backup_library({})`，确认返回 `backup_path`。
3. 本轮后续目录创建和正文导入均设置 `backup: false`。

例如，先建立父目录，再多批追加页面：

```json
{
  "documents": [
    {
      "mode": "create",
      "page_id": "linear_map_note",
      "parent_id": "library_linear_algebra",
      "title": "线性映射",
      "file_path": "/absolute/path/linear-map.md"
    }
  ],
  "backup": false
}
```

`backup: false` 只跳过本次完整备份，版本检查、编辑保护、更新历史和单批事务仍然生效，返回 `backup_path: null`。每批独立提交，后续批失败时，之前成功的批次保留；可从未完成的批次继续。该参数只对当前请求有效，下次省略仍默认自动备份。无需提高单批上限，也不会因为分批而强制重复备份。

## 命令行

不经过 MCP 客户端也可调用同一服务。将工具参数写到 JSON 文件，再执行：

```bash
node /Users/your-name/Applications/知研.app/Contents/Resources/mcp/mcp-server.mjs \
  --call import_markdown_batch --arguments-file /absolute/path/import-manifest.json
```

结果以 JSON 输出。应用未打开或尚未完成加载时返回明确错误。接口只通过当前用户可访问的本机 Unix socket 工作，不开放网络端口，不直接写 SQLite。

源码开发可使用 `src/api/mcp-server.mjs`；`--socket /absolute/path/knowledge-api.sock` 可指定独立验收库接口。正式库无需设置此参数。

MCP stdio 服务支持 `initialize`、`ping`、`tools/list`、`tools/call`，支持 2025-11-25 及更早的常用协议版本。协议定义参见 [MCP 生命周期](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)；Codex 连接格式参见 [官方 MCP 配置说明](https://developers.openai.com/codex/mcp)。


## 批量补充词条

0.7.1 起，import_markdown 与 import_markdown_batch 的每篇文档可携带 `term`：

```json
{
  "mode": "create",
  "page_id": "term_wfe",
  "title": "晶圆制造设备",
  "markdown": "## 覆盖范围\n\n晶圆制造及相关过程控制设备。",
  "term": {
    "aliases": ["WFE", "Wafer Fab Equipment"],
    "definition": "用于晶圆制造及相关过程控制的设备集合。",
    "domain": "半导体技术",
    "related_ids": ["equipment"]
  }
}
```

创建根词条可省略 parent_id，普通知识页仍要求父级，可引用同批新建目录。更新已有页须带 expected_version；未提供的词条字段保留原值，related_ids 只新增关联。公司、行业、产业链及模块不能通过此字段转换为词条。批量文档可引用同批新建的页面 ID，全部验证通过后按 backup 参数备份并原子保存。


## 页面与目录图标（0.8.11）

`list_icons({})` 返回内置图标 ID。先用 `get_page` 取得页面版本，再调用 `set_page_icon`：

```json
{
  "page_id": "personal",
  "expected_version": 3,
  "icon": { "type": "builtin", "name": "brain" }
}
```

`icon` 也可传 `{ "type": "emoji", "text": "📚" }`；传 `null` 移除自定义图标，恢复该页面原有的类型／学科图标。图标同步显示于快捷访问、中栏、页签、资料库目录卡片和页面列表。页面正文、标题和层级保持原值。

导入本地图标使用 `import_page_icon`：

```json
{
  "page_id": "personal",
  "expected_version": 3,
  "file_path": "/absolute/path/research.svg",
  "dry_run": true
}
```

支持 SVG、PNG、JPEG、GIF、WebP 和 ICO，单个文件最大 512 KB，按文件内容识别格式。图标内容嵌入节点数据，原文件移动后仍可显示，SQLite 备份和 JSON 导出均包含它。SVG 以图片方式显示，不作为页面 HTML 插入。`get_page.icon` 返回完整图标；搜索和子页列表仅返回图片类型摘要，避免重复传输图片数据。

以上写入都要求 `expected_version`，支持 `dry_run`、`backup`。正式提交后返回新版本；后续修改使用新版本。目标正在编辑、版本不匹配或文件无效时拒绝写入。恢复默认和重复设置同样遵守版本检查；无实际变化时不写入、不备份。

## 调整中栏同级顺序（0.8.11）

使用 `get_page({ "page_id": "父页ID" })` 读取按当前显示顺序排列的 `children`。顶层模块使用 `search_pages({ "parent_id": null, "limit": 100 })`。无关键词且提供 `parent_id` 时，搜索结果沿用目录顺序；若 `next_offset` 非 `null`，将其作为下一次请求的 `offset`，读完全部分页。

取 `reorderable: true` 的全部同级项，按希望显示的顺序构造 `reorder_pages.pages`：

```json
{
  "parent_id": "父页ID",
  "pages": [
    { "page_id": "希望排第一的子页ID", "expected_version": 4 },
    { "page_id": "希望排第二的子页ID", "expected_version": 2 },
    { "page_id": "希望排第三的子页ID", "expected_version": 6 }
  ],
  "dry_run": true
}
```

示例假设该父页恰有三个可排序子页，实际必须包含全部同级项。`parent_id: null` 调整资料库顶层模块；包括已隐藏的模块，排除公司入口和根词条。此接口只改同级显示顺序，不移动层级，不改变快捷访问的固定顺序，词典的字母索引继续按原规则排列。

预览后设 `dry_run: false` 提交，支持 `backup: false` 复用本轮已有备份。重复、遗漏、跨目录、回收、编辑中、版本过期或备份期间同级集合变化，整次请求均拒绝；不会先保存其中一部分。写入结果返回各页的新 `version` 和 `sort_order`，界面立即同步，重启后保留。顺序未变化时不写入、不备份。

更新知研后，重新连接 MCP 客户端以刷新工具列表；连接脚本路径保持不变。

## 回收站

- `list_trash` 按 ID、标题和词条别名查询已回收页。可用 `query`、`offset` 和 `limit`（默认 30，最多 100）分页。返回 `pages`、`total` 和 `next_offset`。页面摘要包含原路径、父页 ID 和当前版本。
- `trash_page` 只移入指定页面。先用 `get_page` 核对永久 ID、内容和版本。内置目录不可回收。存在有效子页、其他页面的正文链接、简释链接、手动关联或公司行业归属时，先处理这些依赖。
- `restore_page` 从 `list_trash` 取版本，恢复指定页面，保留原位置和历史。父页已回收时先恢复父页，子页须分别恢复。没有永久删除接口。

例如先用以下参数调用 `trash_page` 预览。版本号请换成实读值。

```json
{ "page_id": "sample_term", "expected_version": 3, "dry_run": true }
```

两项写操作都默认预览。`pages[0].deleted` 表示计划执行后的状态。核对 `can_apply`、`blocker_count` 和 `blockers`（前 100 个阻塞页）后，明确传入 `dry_run: false` 提交。默认备份，已有本轮整库备份时可用 `backup: false`。备份后再次检查版本和依赖。编辑中或在右侧分栏打开的页面须先关闭编辑或分栏。操作成功返回更新后的版本和备份路径。

## 知识库健康检查

- 调用 `scan_library` 启动全库扫描，使用 `get_scan_status` 查询进度。状态为 idle、running、complete 或 stale。已有扫描运行时返回其进度。
- 完成后用 `list_health_issues` 读取结果。state 默认为 open，可选 planned 或 ignored。可按 category（content、math、links、terms、sources、structure）、level（error、review、tip）及 page_id 筛选。offset 从 0 开始，limit 默认 30，最大 100，next_offset 为空表示结束。
- 用 `get_health_issue` 传入 issue_id 获取详情。报告刷新或分类调整后请重新获取 ID。
- `check_page` 按 page_id 独立检查单页。`recheck_issues` 复查上次有问题的页及受更改影响的页，没有报告时执行全库扫描。

以上操作与检查中心共享本次会话的扫描结果，不写入正文或分类。编辑后会自动增量复查，重启后需重新扫描。

`scan_library` 和 `list_health_issues` 均支持 `directory_id`（包含目录自身和后代）及 `domain`（词条学科及其子领域，如“数学 / 概率论”），同时提供时取交集。扫描与界面共用报告，状态中的 scope 表示当前范围，untracked 表示未记录的来源关系数。列表过滤只在当前报告内生效。复查沿用当前范围，再次调用无参数的 scan_library 可恢复全库范围。

可用 rule 指定 sourceChanged、unsourced、emptyFolder、isolated 或 concept。来源更新详情包含 source（当前来源页面、章节及版本）和 previous（上次记录的内容指纹、版本及时间）。初次记录和核对通过应用“来源”分类完成。

## 提交正文修改建议

用 get_page 读取正文和 version，再调用 propose_health_edit。original 必须是正文中只出现一次的连续 Markdown 原文。若有多处匹配，请增加上下文并在 replacement 里保留相应上下文。

```json
{
  "page_id": "example_note",
  "expected_version": 3,
  "original": "原文中的完整句子。",
  "replacement": "修订后的完整句子。",
  "reason": "补充适用条件。"
}
```

返回 state 为 pending 表示建议已送达检查中心。该接口不修改正文，不调用模型。用户在知研中预览后自行决定是否应用。队列仅当前会话有效，上限 50 条。页面版本变化会让旧建议失效，同页多处修改可合并为一个连续片段或在应用后重新读取页面。
