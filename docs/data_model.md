# 2026-11-28 · 持久化模型 / schema 2

应用使用 SQLite 保存 Markdown 原文。迁移脚本为 `src-tauri/migrations/002_incremental.sql`；旧 schema 1 自动升级，页面 ID 不变。工作区 JSON 继续使用 `zhiyan-prototype-v1`，不要求用户重新导出数据。

## 写入与版本

`nodes` 的基础字段及 `payload_json`、`node_revisions`、`workspace_state.settings_json` 是兼容读写的权威记录。属性、标签、关系、证券和对比表是同一事务中生成的查询投影，业务写入统一经过存储服务，不能绕过服务单独修改投影。

前端保存队列对比上次成功提交的快照，只通过 IPC 发送变更节点和设置；失败后不推进基线，重试包含全部未提交改动。后端在 `BEGIN IMMEDIATE` 内检查工作区 epoch 和每个变更节点的 version，合并后验证目录、引用和字段，再写入变更节点。未修改的节点及历史不执行 UPDATE/DELETE；相同快照不产生新版本。一个多节点操作原子提交，任一写入失败全部回滚。

正文草稿通过自动保存提交；连续编辑首次变更前建立历史检查点，⌘S 划分下一段编辑。启动读取正文与目录供全文查找使用，历史只读取数量；活跃页面按需读取历史。常规保存按变更页面及相关引用、上级路径校验，不读取整库正文和历史；设置保存单独处理。完整 JSON 导出走独立读取。

0.8.0 新增可选设置 `colorCategories`（有序的 `{id,name,color}` 数组）、`pageCategories`（页面 ID 到分类 ID 数组）、`collectionView`（收藏中栏选择及收起状态）、`formulaSnippets`（触发词到 LaTeX 模板）和 `dailyDiscovery`（本地日期、研究页 ID 数组及词条 ID）。均进入 settings_json，分类修改不改正文，失败回滚设置。旧库首次打开提供默认分类与个人公式缩写；已有显式空配置保持为空。分类查询过滤回收站页面，恢复页面后原分类重新出现。启动首页只改变可见层，不丢弃恢复的工作区会话。

## 表与字段

所有 JSON 字段均有 `json_valid` 约束。除下表注明之外，字段均不为空。外键启用，节点的父引用延迟到事务提交检查。

| 表 | 字段与约束 | 用途与 V1 映射 |
|---|---|---|
| workspace_state | singleton PK 固定 1；epoch ≥0；initialized 0/1；settings_json | 收藏 fav、自定义属性 customAttrs、dark、可选 themeColor、highlightColor、highlightTextColor、uiZoom 和未知顶层设置原样保存 |
| nodes | id TEXT PK；parent_id 可空 FK nodes；type；title；body_md；status；payload_json；deleted 0/1；version >0 默认 1 | id、parent、type、title、body、status、deleted 直接映射；其余节点字段保留于 payload，不改 Markdown 换行 |
| node_revisions | node_id FK nodes CASCADE；ordinal；snapshot_json；PK(node_id,ordinal) | 历史显示顺序，0 为最近旧版本；快照对象原样保留，只有值变化的序号才更新 |
| node_types | id PK；definition_json | 现有十种节点类型；迁移注册现有类型，未来类型扩展仍需同步校验器 |
| templates | id PK；node_type FK node_types；title；body_md；defaults_json | 模板契约，本阶段不导入额外模板 |
| property_definitions | id PK；label；description；value_type（text/number/date/boolean） | customAttrs 提供名称和说明；已有 props 自动建立 text 定义，未注册字段保留原 ID |
| node_properties | node_id FK nodes CASCADE；property_id FK property_definitions；value_json；复合 PK | props 的文本值保存为 JSON 字符串；本阶段业务校验只开放文本属性 |
| securities | exchange（SSE/SZSE/BSE）；code（六位数字）；valid_from；valid_to 可空；company_id FK nodes CASCADE；board；source_json；PK(exchange,code,valid_from) | 从 company.code/exchange/board/masterSource/masterAsOf 映射；当前证券 exchange+code 唯一，company_id 独立引用企业页面 |
| industry_categories | scheme；scheme_version；code；title；parent_code 可空；PK(scheme,scheme_version,code)；父代码复合 FK | 正式行业契约；个人目录不能据此推断正式行业，V1 迁移保持空表 |
| industry_memberships | company_id FK nodes CASCADE；scheme；scheme_version；industry_code；valid_from；valid_to 可空；source；复合 PK 为前五列；分类复合 FK | 正式归属及有效期契约；不把个人研究目录填入本表 |
| relation_types | id PK；title | 现有类型 related，含义为知识关联 |
| node_relations | source_id FK nodes CASCADE；target_id FK nodes CASCADE 延迟检查；relation_type FK relation_types；三列复合 PK | relations 数组的有向记录；接口可查询入边和出边，保持前端双向展示方式 |
| tags | name PK | 保留标签原文；未再使用的词条可保留 |
| node_tags | node_id FK nodes CASCADE；tag FK tags；复合 PK | tags 数组的去重查询投影，原数组顺序保留于 payload |
| saved_views | node_id PK/FK nodes CASCADE；config_json | compare 配置完整保留，成员和字段由业务校验器检查 |
| import_batches | id PK；format；created_at 默认 UTC；workspace_epoch；summary_json | 批量导入审计契约；本阶段建立表，现有导入不生成额外审计记录 |

日期文本采用 ISO 日期约定，valid_to 为空表示当前有效，非空时不得早于 valid_from。V1 没有证券有效起日，迁移使用空字符串表示“未知”，source_json.validFromUnknown=true；不伪造上市日期。masterAsOf 是来源观察日，不是证券生效日。当前一个公司样本对应一条证券，不根据同名企业自动合并。

索引：nodes(parent_id/type/title)、securities(company_id)、当前证券唯一部分索引、node_relations(target_id)，以及各表主键索引。证券、关系和属性值在复合主键上唯一；目录循环、错误引用、重复证券/关联及非文本属性在后端提交边界拒绝。

## 迁移及备份

打开 schema 1 前先检查完整性与外键，使用 SQLite Backup API 写入 `upgrade-backups/before-schema-2-*.sqlite` 并校验。迁移 SQL 与投影回填位于同一事务；失败时回滚并显示启动错误，保留旧库和备份。schema 2 再打开不重复迁移；高于 2 的版本在设置 WAL 等参数前拒绝。

手动备份使用同一 Backup API，保存到应用数据目录的 `backups/knowledge-*.sqlite`。SQLite 主库与 WAL 通过 API 一致读取，文件同步落盘后才报告成功。恢复和重置前的备份在 `recovery/before-restore-*.sqlite` 或 `before-database-restore-*.sqlite`；旧版生成的 JSON 恢复文件继续由 JSON 导入支持。

原生恢复由系统面板选文件，后端将所选库复制为固定的临时预览并验证，前端不能传入任意文件路径。确认后先备份当前库，事务内重查 epoch，再替换 schema 2 的全部业务表；正文之外的模板和正式分类等记录也恢复。失败回滚全部业务表。恢复后的 epoch 和节点版本重置为高于当前值，防止旧窗口覆盖。临时副本在取消后下一次选择或退出时清理。

JSON 恢复保留兼容格式，预览页面数后先生成 SQLite 恢复备份，再执行同样的验证及事务写入。没有无法自动转换的 V1 字段；未知字段继续放在原 JSON 中。完整数据库备份覆盖所有表，JSON 仅承载兼容工作区字段，未来新增专用表应使用原生备份迁移。

## 本地接口

| IPC | 输入 | 输出与职责 |
|---|---|---|
| load_workspace | 无 | epoch、state、versions；首次未初始化 state=null |
| read_workspace | query={node:{id}} | 单页完整兼容对象（含 Markdown 和历史），不存在为 null |
| read_workspace | query={children:{parent,offset,limit}} | 未删除直接子节点摘要，按 title/id 排序，limit 最大 1000 |
| read_workspace | query={companies:{offset,limit}} | 未删除公司分页摘要；不读取正文和历史 |
| read_workspace | query={relations:{id}} | 关联入边/出边的 source/target/type 列表 |
| commit_workspace | expectedEpoch；patch={nodes,removed,settings,expectedVersions} | 返回 epoch、变更节点版本；新增节点预期版本 0；日常保存/移动/属性修改均通过此原子接口 |
| save_workspace | snapshot、expectedEpoch | 兼容全量导入接口，后端仍按差异写入；返回 epoch |
| backup_workspace | 无 | 一致备份文件路径；与前端保存共用串行队列 |
| preview_database_backup | 原生文件面板选择 | state 和后端登记的 token；取消返回 null |
| restore_database_backup | token、expectedEpoch | 恢复所有业务表，返回 epoch、backupPath |
| restore_workspace | snapshot、expectedEpoch | JSON 恢复/重置，返回 epoch、backupPath |

摘要包括 id、parent、type、title、status、version、metadata（payload_json 文本）。前端 `nativeStore` 对应提供 readNode/listChildren/listCompanies/getRelations 方法。移动页面是带 parent 改动的节点补丁；设置属性是带 props 改动的节点补丁，均与正文保存使用同一校验及版本检查。

## 0.4.0 写作与会话

schema 仍为 2。自动保存直接提交 Markdown 正文及研究状态，不另设内容权威副本；输入停止约 650 ms 后落盘，切页和原生退出前等待最新输入保存。历史在连续编辑首次变更前创建，显式保存划分下一段编辑，避免按键级历史。重开恢复的是已成功落盘的内容。

`workspace_state.settings_json` 新增 `session`（current、recent、openTabs、expanded、navHidden、treeHidden、inspectorOpen、sub、scroll、editing）与 `archivedModules`。editing 记录页面 ID、模式及当前连续编辑是否已有检查点；内容仍在 nodes.body_md。隐藏根目录保留节点 ID 和全部内容；普通预置页通过 deleted 软删除。恢复库后重置为首页会话，其他研究数据保留。

新增 `read_workspace` 查询 `companyPage={offset,limit,query,industry,context,status}`，返回 `{ids,total}`。公司列表按实际数据库记录过滤和分页，每页 50 条；查询为字面子串，不把 % 等输入视为通配符；行业和所在页面范围分别按节点祖先约束。启动保持正文与目录读取，历史改为按页面读取。

正文引用索引由 Lezer 解析正文后在前端按内容缓存；排除代码及 HTML 字面区域，保存正文时不改写手动 relations。系统打开接口 `open_external` 仅接收 http/https/mailto 链接；`open_backups` 只打开应用管理的备份目录。

## 0.4.1 编辑布局与标签

schema 仍为 2。`session.focusMode` 为可选布尔值，旧数据默认 false，仅在编辑时启用专注布局；退出专注不改变原有面板可见性。`current=home` 且 `openTabs=[]` 表示用户已关闭全部标签，恢复时保留空栏。

重命名和移动通过目标页面 ID 提交，保留 Markdown、证券代码与永久引用；回收节点及其子页使用 deleted 软删除。原生 `workspace-close-tab` 事件与前端标签菜单共用关闭流程，关闭当前页前等待自动保存，失败时保留标签和编辑内容。

## 0.5.0 首页与公司浏览

schema 仍为 2。`session.homeVisible` 记录首页是否覆盖工作区；current、editing 和 scroll 继续描述后台文档。旧会话中的 home 标签会移除，首页不占文档标签。进入首页前提交待保存内容，隐藏工作区保留编辑器，返回恢复滚动位置。

`session.companyView` 保存 industry、q、status、page 和 scroll。industry 使用已有个人行业页面 ID，包含其后代公司的浏览范围；无效或已回收的行业恢复为 all。切换行业清空旧搜索/状态并回到第一页，返回公司列表恢复上次范围和位置。勾选的对比对象仅保留于当前运行会话，跨行业选择不会隐式清空；保存为对比页面后仍使用已有 compare 配置。

行业数量按每家公司实际的 industry 向行业祖先累计，排除已回收公司，不推断正式行业分类。名单显示使用原生 companyPage 查询；导出依据相同的范围、字面搜索和研究状态覆盖全部匹配记录，不受当前分页限制。

focusMode 同时适用于文档正文阅读和编辑；其他页面不强制进入专注。仅切换显示布局，不改写 Markdown 内容或历史。

## 0.5.2 产业链结构

schema 仍为 2。节点可选 `valueChain` 为按显示顺序排列的数组，环节包含 `title`、`description` 和 `links`。links 存现有页面 ID，重命名无需重写结构；回收目标保留引用并禁用跳转，恢复后重新启用。前后端提交和导入均检查环节字段、目标存在及同一环节内去重。

字段缺省时，半导体、设备及原半导体产业链页使用原版初始结构；其他页面显示建立入口。显式空数组表示用户清空结构，重开不补回默认环节。保存后独立维护当前页面的配置，各节点通过已有 payload_json 保存。

新历史记录增加 valueChain：数组保存当时配置，null 表示当时未建立自有配置；恢复 null 删除该字段以恢复初始状态。更早的历史不包含该字段，恢复时保留当前产业链。结构与历史均包含在 JSON、SQLite 备份及恢复中，正文保持原样。

## 0.5.3 公司研究分组与目录会话

schema 仍为 2。八大研究分组是前端导航元数据，包含既有 31 个一级行业的永久 ID 与标准名称映射；不新增行业节点，不改写 parent 或 company.industry，也不作为申万正式分类层级。原一级行业改名后仍按 ID 归组，导入的同名行业按名称归组；其他顶层行业显示在自建分类。

`companyLibrary` 为单一虚拟目录标签，`session.companyFolder` 保存 root、研究分组 ID 或行业页面 ID，`companyExpanded` 保存目录树展开位置，`companyFolderScroll` 保存目录滚动位置。无此字段的旧会话若停在 allstocks，首次改为公司目录；已保存新目录状态后，仍可恢复 allstocks 名单标签。失效或已回收的目录恢复为 root，恢复知识库时清空目录会话。

运行时前进后退保存页面、子视图、目录、滚动位置与名单条件，文件夹切换不增加文档标签。行业内名单复用已有 companyPage 查询并传入 context；对比候选限定该行业后代公司。目录内新建或导入研究沿用该行业 ID 为 parent。

0.5.4 将行业研究与公司目录首页的八大类改为标题分区，行业文件夹直接显示在标题下。分组元数据、页面 ID 和会话字段继续沿用；已保存的分组目录位置仍可打开。

## 0.5.5 快捷访问与标签上限

schema 仍为 2。工作区设置新增 `shortcuts`（有序页面 ID 数组）及 `tabLimit`（正整数，默认 3），通过现有 settings_json 保存和备份。shortcuts 缺省时初始化知识体系及收藏、最近访问入口；显式空数组保留为空。固定项引用原页面 ID，回收时隐藏、恢复后重现，不修改研究页面。

恢复会话时按上限裁剪最早打开的标签并保留当前页。打开新页前先提交当前编辑，成功后按相同顺序限制 openTabs；单一目录标签内切换文件夹不新增标签。旧虚拟 compare 页面回到公司目录，旧 comparison 子视图恢复为 overview；已有 comparison 类型记录按普通正文展示，原 compare 配置和数据继续保留。

0.5.6 将收藏与最近访问设为固定主导航，初始化及恢复 shortcuts 时排除这两个旧快捷 ID，保留其他固定项顺序。快捷列表取消悬停删除按钮，已有固定项在添加窗口中不可单击取消；持久化格式保持不变。

## 0.5.7 标签目录根

schema 仍为 2。`session.treeRoots` 按打开的标签 ID 保存目录根页面 ID，null 表示普通全库或公司目录。快捷入口显式设置根，根内子页沿用同一范围；主导航资料库清空当前范围。标签激活与普通页面链接使用不同导航动作，前进后退记录 treeRoot。

恢复时只保留现有标签及未回收、仍是目标祖先的目录根；关闭标签、自动关闭、移动和回收会清理对应状态。设置元数据不改写 parent、行业归属、正文、历史及知识链接。


## 0.5.8 Markdown 高亮

schema 仍为 2。`highlightColor` 是可选的六位 HEX 色值（`#rrggbb`），缺省使用 `#ffe082`，通过 settings_json 保存并纳入备份；前后端导入与提交均验证颜色格式。它与 themeColor 独立，不调整纯黑表面色，显示时按背景亮度选择黑色或白色正文。

高亮直接保存在 body_md 的 `==文字==` 标记中。阅读视图维护临时的 DOM 与源码位置映射，右键操作据此修改原文；转义、实体和知识链接保持完整，格式及换行不经 HTML 往返转换。部分取消拆分已有高亮，相邻高亮合并。每次修改保存历史，写入失败恢复本次内存修改和检查点。


## 0.6.0 程序接口

schema 仍为 2。应用在数据目录创建仅当前用户可访问的 `knowledge-api.sock`，stdio MCP 转发请求到已打开的工作区，前端复用自动保存和 nativeStore 保存队列。接口不另开写入连接，也不维护第二份节点状态。

现有页按 ID 和 expected_version 追加或替换；页面正在编辑、版本不符或备份期间内容变化时拒绝提交。单篇或批量先规划全部目标，通过验证后创建一致备份，并在一次 persist 中提交变更节点。失败恢复本次内存改动，已有 SQLite 事务保证整批回滚；修改前正文进入原历史结构。dry_run 不创建备份或写入节点。

网址、脚注及数字参考资料的跳转信息仅存在于渲染视图，body_md 原文不作迁移。


## 0.6.1 阅读撤销与首次正文提示

schema 仍为 2。阅读高亮的撤销和重做按页面 ID 保留在当前会话内存中，记录变更前后 Markdown；保存成功后才移动操作记录，失败不推进。操作前要求当前正文与对应记录一致；编辑或程序导入改变正文后清理失效记录。每次操作继续通过原 persist 队列保存并纳入页面历史。

首次正文提示从当前正文及既有历史初始化已出现内容的页面集合，成功保存首次非空正文时显示短暂标记，不新增持久化字段。MCP get_page 返回 children 摘要（id、title、type、version），不改变页面父级和已有存储约定。


## 0.6.3 增量提交与历史读取

schema 仍为 2。load_workspace 返回正文、目录与 historyTotal、hasContentHistory 临时字段，history 为尚未加载的空数组；这些临时字段不写入节点 payload。read_workspace 的 history={id} 按原序号读取完整历史；export_workspace 返回包含所有历史的完整快照。

WorkspacePatch 可带 historyPrepend，列出 history 仅包含新增检查点的页面。事务内先平移旧序号再插入新增记录，不重新编码旧历史正文，提交后仍是从零开始的原序号格式。未指定的页面继续使用完整历史语义。

前端保存范围可通过 nodeIds 指定；失败页面保留在待提交集合中，后续设置保存也会携带重试。队列成功后才推进 epoch、页面版本和基线。只修改设置时不访问正文、历史；普通页面更新只读取变更页与所需引用、上级路径。物理删除和页面类型变更继续使用完整快照校验。

正文字符串按不可变值复用，界面持有独立的可变属性和数组。页面进入、历史页及标签关闭切换接入历史读取；离开活跃页面后释放完整历史缓存。备份、恢复和完整导出保留全部内容。


## 0.6.4 外观设置

schema 仍为 2。`highlightTextColor` 缺省为 `auto`，按高亮背景选择黑字或白字；也可设为六位 HEX 色值，直接用于阅读与编辑的高亮文字。`uiZoom` 缺省为 100，允许 70–200 的整十百分比。二者均通过 settings_json 保存并纳入备份，导入与原生提交验证格式。


## 0.6.5 分栏会话

schema 仍为 2。`session.sidePane` 可选，保存右栏的 `id`、`editing`、`mode`、`columns`、`width`（右栏占比，25–70）、`scroll` 及 `checkpointCreated`；页面不存在或已删除时忽略。`session.readingColumns` 控制主栏正文的双栏阅读排版。草稿正文沿用各页面 body_md，两个编辑器通过同一队列提交变更页，避免额外存储整份知识库。


## 0.6.6 窗口缩放

缩放只保存在本次窗口内存中。初始化及恢复备份均使用 100%，settings_json 和导出中的 `uiZoom` 固定为 100，旧备份里的合法比例继续兼容读取，但不用于窗口初始化。schema 不变。


## 0.7.0 词条

词条沿用页面记录（新建时 type=article、parent=null），`props.term_entry="1"` 表示加入词典，`term_aliases` 为换行分隔的别名，`term_definition` 为简释，`term_domain` 为可选领域。全部为字符串，遵循已有属性校验。详细说明使用 body_md，关联使用 relations；已有页面转为词条不更改类型、ID、父级或正文，历史保留转换前属性。`dictionaryRecent` 为最近查看的词条 ID 列表。原有 SQLite、JSON 备份及增量提交完整保留这些字段，schema 仍为 2。


## 0.9.0 · AI 会话（schema 4）

新增 `ai_settings(singleton, payload_json)` 和 `ai_conversations(id, title, updated_at, payload_json)`。会话保留消息、来源、上下文、关联页面与草稿，与页面自动保存队列分离；启动仅加载会话标题索引，打开会话时读取正文。

API 密钥保存在 macOS 钥匙串，不进入以上表。SQLite 整库备份和恢复包含 AI 表；原有工作区 JSON 结构不变，仍只导出笔记与原工作区设置。schema 1–3 升级前创建备份，schema 4 不重复升级。
