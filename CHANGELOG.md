# Changelog

本文件中文；英文全量在 [CHANGELOG.en.md](CHANGELOG.en.md)。0.3.0 起两边各写一份，0.2.1 及更早保留发布时的英文原文。

## 0.5.3 — 2026-12-24

**能装在 DSH 0.4 上**：支持区间扩到整个 0.4 线，`0.4.0-alpha.1` 已实测能加载并正常打开配置页；0.2.x / 0.3.x 继续支持，工具、参数、输出、错误码与配置键都没变。

- `package`: `engines.dsh` 与五个 DSH peer 依赖增加 `>=0.4.0-0 <0.5.0-0`，从 0.4.0-alpha.1 起的 0.4 预发布、rc 与正式版都落在同一条款内；本版实测的是 0.4.0-alpha.1。
- `package`: `@deepseek-ai/cordis`、`@deepseek-ai/schemastery` 的 peer 范围追加 `~4.2.2-alpha.3`、`~3.20.2-alpha.3`，收下预览宿主实际携带的运行库；旧的稳定版范围保留，干净安装不再因为 peer 冲突失败。
- `package`: 五个 DSH 开发依赖与锁文件升到 `0.4.0-alpha.1`，类型检查改按该版本的类型跑。
- `docs`: 两份 README 的 badge 与支持窗口跟到 `<0.5.0-0` / `0.2.1`–`0.4.x`，并写清预发布按 minor 线接纳，不是只认 alpha.1。
- `docs`: 根 CHANGELOG 只留最近五版，0.4.3 那节移入中英文归档；它的独立发布说明仍保留在原处。
- `test`: 区间断言跟到 0.4 线并守住三条 minor 线的窗口上限；新增 peer 预发布范围守卫，工具注册面守卫加入 0.4 移除的旧选择器包。
- `package`: 版本号抬到 0.5.3（patch：只扩兼容声明、预览依赖、文档与测试，工具和配置形状不变）。

## 0.5.2 — 2026-12-14

**在 DSH 0.3.0 上能加载了**：0.3 带的 cordis 把根上下文收进符号键，插件原先读 `ctx.root` 会抛 `cannot get property "root" without inject`，`apply` 中断、整行加载失败（dsh-market 报「启动时没能加载」）。现在按服务名取 loader；启动健康检查与首用自动配置照旧等宿主加载完再跑。

- `plugin`: 取 loader 改成 `ctx.get('loader')`——`ctx.root` 在 cordis 4.2 里只剩符号键，读字符串就抛错；loader 本身挂在根上下文上当服务，按名字取不用绕根上下文。
- `test`: 假 Context 的 `root` 换成会抛同样错误的 getter、loader 改由 `get` 供给；谁再读根上下文，用例当场失败。
- `dev`: `@typedef` 与注释删掉 `ctx.root`，写清「字符串属性一律按服务名解析」这条约束。
- `package`: 版本号抬到 0.5.2（patch：只改取 loader 的方式，工具名、参数、输出与配置键都不变）。

## 0.5.1 — 2026-12-14

**能装在 DSH 0.3 上**：安装区间扩到 `0.3.x`，工具接口按 0.3.0 逐项核过（React 19、Native/PTC 注册表、`host` 字段）；0.2.x 继续支持，窗口是「当前 minor 线加前两条」——DSH 发新 minor 时最老的那条随版本退场。工具名、参数、输出与错误码一个没改。

- `package`: `engines.dsh` 与五个 DSH peer 依赖加上 `>=0.3.0-0 <0.4.0-0`——0.3.0 的预发布（含 rc）与 0.3.x 正式版都能装，0.4 起的预发布仍拒装。
- `package`: 开发依赖的五个 `@deepseek-ai/dsh-*` 升到 `0.3.0-rc.1`，类型检查与测试从此按 0.3.0 的真实类型跑；`engines.node` 保持 `>=24.9.0`，0.2.1 / 0.2.2 的宿主照旧能装。
- `search`: 系统提示写明五个工具只读 DSH 宿主本机；会话选中远端执行主机时，宿主会拒绝调用（`HOST_UNSUPPORTED`），模型不再把它当成本机能用的检索。
- `docs`: 「只读本机」的边界改用 0.3 的说法——不声明 `ToolDefinition.host` 就是本机，目标为远端执行主机的调用以 `HOST_UNSUPPORTED` 拒绝（0.2.x 上是 `ENVIRONMENT_UNSUPPORTED`）；两份 README、`llms.txt`、`docs/architecture.md` 同步。
- `docs`: 支持窗口写进两份 README（当前线加前两条），badge 的上界跟着区间走到 `<0.4.0`。
- `test`: 客户端半边的 React 19 守卫：只 require `react`、只用 `createElement` / `useEffect` / `useState`、不碰移除的 API，manifest 不打包 React。
- `test`: 工具定义面的守卫改断言 `host` 未声明（五个工具都带 `output.schema` / `render` / `execute`）；区间检查新增「最多三条 minor 线、最新一条必须是插件跟上的线」的窗口断言。
- `dev`: 新增 `scripts/changelog-archive.mjs`——根 CHANGELOG 超过五个版本时，把最老的挪进 `docs/CHANGELOG-archive*.md`，相对链接钉到那一版的 tag；`--check` 只判断、不改盘。
- `dev`: 新增 `scripts/release-check.mjs`——本地核对 version / 发布说明 / CHANGELOG 日期 / 归档是否该跑 / 打包白名单，发布前跑一次。
- `docs`: 根 CHANGELOG 改为保留最近五个版本（minor / patch 一样算），0.4.1 及更早移进两份归档。
- `package`: 版本号抬到 0.5.1（patch：只改安装区间、提示与文档，对外形状不变）。

## 0.5.0 — 2026-11-30

**结果能说清「一共多少条、抽检了几条」**：文件名结果不再只给一页上限，内容结果会说明索引还能不能为这次查询取到片段。

- `search`: 文件名结果带上总数。Everything 数得出全部命中时，首行写「N of M」并给出下一页要传的 `offset`；数不出来就只报本页，不把检索变成错误。
- `search`: `local_search_files` 新增可选参数 `offset`（从 0 起）用于翻页，`limit` 仍是每页条数；最深到第 10000 条，再深请收窄查询。不传就是第一页，旧调用不用改。
- `search`: 内容结果回读前 3 条命中，首行写 `verified 2/3`；回读失败或超时写 `not verified`，把「无法校验」和「索引里没有」分开。回读只读，不写索引。
- `search`: 内容检索 0 命中时写清口径：`No content matches (not every file is indexed).`——0 命中只说明索引里查不到，不代表文档里没有。
- `page`: 配置页不再借用宿主的界面控件，按钮、开关、后端选择器、弹窗与表单都由页面自己画，颜色仍只取主题 token；宿主没有那套控件的部署也照常能用。
- `page`: 弹窗补齐键盘与读屏：Esc 关闭，打开时焦点进第一个控件、关闭后还给触发它的按钮，Tab 只在弹窗内循环；正文说明会被读屏念出来，测试结果落地时也会自动播报。
- `page`: 切离配置页再回来，上一次没保存的草稿不会再冒出来。
- `docs`: README 补 `offset` / `nextOffset` / `verified` / `checked` 的用法；`docs/troubleshooting.md` 新增「结果可信度」一节；`docs/architecture.md` 写清返回面。
- `package`: 安装区间覆盖 DSH 0.2.1–0.2.3（含预发布），0.3 及以后拒装；`engines.node` 保持 `>=24.9.0`，低于 DSH 0.2.3 自己的下限，以便继续装在 0.2.1/0.2.2 宿主上；`llms.txt` 随包发布。
- `test`: 补结果可信度、分页（含排除目录与真机语义）、抽检预算、工具真实返回值、弹窗键盘与可访问性的用例；测试从 305 条增到 348 条。

## 0.4.4 — 2026-11-17

**「整盘搜索」不会再一言不合就失败**：如果配置的几个检索盘一个都不在（或只剩一个），内容检索会说明它退回了工作区继续搜，而不是整条调用报错——0.4.3 遇到这种盘符变化会直接失败。

- `search`: 整盘检索遇到「配置的盘都不在 / 只剩一部分」时，结果里会说明并退回工作区继续搜；0.4.3 这时的结果会多出两个本地不认识的字段，被输出校验整条拒收。
- `search`: 两个搜索引擎返回的数据先统一成一份格式再交给工具——日期、引用编号、有没有更多，只在一处说话；某个后端少给字段会当场报错，不再悄悄返回空列表。
- `engines`: 「哪个引擎好了、哪个挂了」改成查同一张表：状态工具、插件卡片、复制诊断和首次自动配置都读它，以后加后端不用四处改。
- `page`: 插件卡片按新的状态格式工作；每个后端的状态行和修法由它的名字自动拼出来，新后端补齐文案就有落点。
- `page`: 诊断文本的「读环境 + 探一次」收进单独文件，`diagnose.js` 只负责排版。
- `dev`: 五个工具各占一个文件（原来挤在一个 415 行的函数里）；时间转换也单独成文件。
- `package`: 安装要求的 Node 版本抬到 24.9（与 DSH 0.2.2 一致）；插件清单补上 `diagnose` / `locales` 两条路由；加锁文件，CI 改用 `npm ci`。
- `quality`: 开发时多一道类型检查（不进发布包）；每个工具的输出格式用执行器自己的校验器钉住。
- `test`: 新增结果格式、路由接线、错误码对照、配置 schema、时间转换的测试；测试从 286 条增到 305 条。
- `docs`: 补「开了安全模式后插件配置没了怎么找回」；扩展文档改成「后端只交原始数据」；README 补 Node 要求与开发依赖口径，中文启动检查段落与英文对齐。

更早的版本（0.4.3 及以前）在 [docs/CHANGELOG-archive.md](docs/CHANGELOG-archive.md)。
