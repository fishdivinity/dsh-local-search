# Changelog

本文件中文；英文全量在 [CHANGELOG.en.md](CHANGELOG.en.md)。0.2.1 及更早的条目在归档里（保留发布时的英文原文），0.3.0 起两边各写一份。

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

## 0.4.3 — 2026-11-06

**误报的故障不再一直显示**：引擎比 DSH 起得晚时，右下角的提示卡会在引擎恢复后自己消失；超时就说超时，不再说成「不可达」；关闭过的提示卡刷新后不再出现。

- `page`: 启动检查等宿主把插件加载完再探测，且只对超时/连不上重试一次；没装、地址被拒这类不会自己变好的失败直接上报。
- `page`: 系统提示补一句：纯取正文优先用本地检索，`python-docx` 只用于表格、样式、编辑、刚改过的文件或索引未命中。
- `page`: 页面最多等 60 秒（按真实时间，不再按轮询次数截断）；`describe` 请求失败或返回错误状态时继续重试，单次请求加 10 秒上限。
- `page`: 显示提示卡前先查一次 `/api/status`；卡片显示期间每 20 秒再查一次——两个引擎都好就移除卡片，只恢复一个就更新卡片里的行；查询失败也继续重试，卡片不会一直留在屏幕上。
- `page`: 关闭过的提示卡按标签页记住（`sessionStorage` 一个键、值只有 `1`），刷新与热重载都不再出现；新标签页与手机各算各的。
- `route`: `/api/status` 不带草稿地址时把结果写回 `describe.health`，`health` 不再是启动那一刻的旧结果。
- `page`: 超时文案精简，不再建议调对探测无效的 `timeoutMs`；`EVERYTHING_TIMEOUT` 不再被诊断归成「没在运行」。
- `page`: 声明自带配置页（`settings.configure({ auto: false })`），防止宿主将来按 schema 再生成一套表单。
- `docs`: README 与 `docs/architecture.md` 的提示卡行为改成「引擎恢复后自己消失；关闭按标签页记住」；0.2.1 及以前的条目移进 `docs/CHANGELOG-archive.md`。
- `package`: `engines.dsh` 上界改成 `<0.3.0-0`，挡住 0.3 的预发布。
- `test`: 新增用例覆盖：只重试可能自己恢复的失败、第二个客户端不会显示过时的提示卡、关闭后重载仍然记住、接口报 500 时提示卡不会永久停留、提示卡随引擎状态更新。
- `package`: 版本号抬到 0.4.3（patch：只修误报与文案，没有新增能力）。

## 0.4.2 — 2026-11-05

**译文再长也各归其位**：默认检索范围的四个选项不再互相压字，窗口够宽就排成一行。**诊断先问 AI**：弹窗改成先复制给 AI 排查，解决不了再提 issue。

- `page`: 选项字段（默认检索范围、`es.exe` 编码）换成自绘的 `radiogroup`：每个选项按内容定宽，放不下时换行，不再借用 primitives 的 `SegmentedControl`——后者等宽分段加 `nowrap`，俄语的「Текущее рабочее пространство」（28 字符约 240px）在约 200px 的一段里会压到相邻选项与选中的高亮块上，控件本身还会撑出字段格子。
- `page`: 横跨整行的字段（默认检索范围）不再套 560px 上限，改用整行；四个选项在常见窗口下回到一行，不再是「一整块灰底、第二行只剩一个选项」。
- `page`: 选中态跟着各自选项的宽度走，不再用等分宽度的滑动指示牌，列宽不等时也不会对错格子；键盘 ←/→/↑/↓/Home/End 跳过禁用项。
- `page`: 诊断弹窗的提示改成「先复制给 AI 排查；确认解决不了，再提 issue。」，其中 `issue` 是指向仓库 issue 列表的链接；「家目录已换成 ~」从提示语里去掉（脱敏本身没变）。
- `i18n`: 六个语言包补上 `diagnose.issue`，`diagnose.hint` 按新口径重译；`{issue}` 占位符让每种语言自己决定链接摆在哪。
- `docs`: `docs/architecture.md` 记下这个控件为什么自绘；`docs/troubleshooting.md` 与两份 README 的「贴进 issue」改成「先给 AI，解决不了再开 issue」。
- `test`: 钉住整行字段不被 560px 卡住、单选组的换行与方向键、诊断提示里那个链接的落点。
- `package`: 版本号抬到 0.4.2（patch：只修用户可见的问题，没有新增能力）。

## 0.4.1 — 2026-11-04

**在市场里能被搜到了**：目录条目的中文一句话改成「本机文件搜索与文档全文检索」。插件市场的搜索是字面匹配，旧写法只有「检索」，搜「搜索」「文件搜索」「docx」都看不到这个插件。

- `docs`: 目录条目文案（`awesome-dsh-plugin` 的 YAML）补上「文件搜索 / 全文搜索 / 全文检索」与 PDF/DOCX/XLSX/PPTX/EPUB 这组扩展名——旧句里只有「检索」，于是 `搜索`/`文件搜索`/`本地搜索`/`全文检索`/`docx` 在插件市场里全是 0 命中。
- `package`: `description` 改成开门见山的中英双句，npm 页与第三方目录抓到的是同一句。
- `page`: 插件列表的标题一句话（`locale/zh.json` / `locale/en.json`）与配置卡片的描述同步同一口径；六种语言包的页面文案保持原译文。
- `docs`: `llms.txt` 的中文摘要改成「本机文件搜索与文档全文检索」，扩展名统一写 `PDF / DOCX / XLSX / PPTX / EPUB`。
- `docs`: README 的「Related plugins」收成「How this compares」三行对比表，链接指向各自的 GitHub 仓库，不再把读者送到竞品的目录安装页。
- `icon`: 图标重画成「纸 + 挖空放大镜」——文档是主体，放大镜从纸上挖出来，纸上三行内容；同时导出 `icon.png` 供目录站使用。
- `package`: 版本号抬到 0.4.1（patch：对外行为不变）。

## 0.4.0 — 2026-11-03

**认识环境**：平台识别、四态探测、路径语义。**能排查**：可复制诊断与错误码文档。**少打扰**：启动检查与右下角提示卡。**多语言**：按语言拆文件。

- `platform`: 新增 `lib/platform.js`——`detect()` 给出 `os` / `pathStyle` / `caseInsensitive` / `home` / 默认根（Windows 扫 A:–Z: 的现有盘根），三平台单测；平台默认值只从这一处出，别的模块不再读 `process.platform` 或 `process.env.SystemDrive`。
- `search`: `~/x` 在使用点展开成家目录（页面保存时写回解析后的绝对路径；手写 profile 里的 `~/x` 仍然有效）；绝对路径按目标平台的写法判，Windows 上也接受 `/Users/x`；`allRoots` 仍是分号分隔。
- `page`: 路径改写按 describe 给的 `platform` 走——Windows 上 `D:/alpha` 写成 `D:\alpha`，POSIX 写法原样保留；保存、失焦校验、测试连接共用同一套改写，并与 Host 的实现逐例比对。
- `engines`: 探测收进各后端（`probe()` → `ready` / `missing-tool` / `missing-index` / `down`）；`lib/probe.js` 只汇总归一，不再认识任何引擎；`sc.exe` 的安装判断留在 `everything.js`。
- `search`: 两条输出面各加一层过滤——`formatStatus` 只出 `ok` / `code` / `message`（加正在用的后端与几组根），模型拿不到四态、修法、插件版本；系统提示补一句「不要安装、启动或改配置这些引擎，说清哪个后端挂了、去插件卡里修」；`test/format.test.js` 钉住 `state` / `detail` / `hint` 不进输出。
- `config`: 新键 `checkEnginesOnStart`（默认开，配置页用开关渲染）；开着就每次启动探一次，结果只进 `describe.health`（`pending` / `failures` / `checkedAt` / `disabled`），不写配置；`autoconfig.failures` 删掉，首用那一次只负责写值，且不受开关影响。
- `page`: 右下角提示卡改为自绘（`shell.overlay`）：只在有失败时出现，颜色只走 `--dsw-*` token，一行一个后端挂自己的修法；卡不自动重探、也不自动消失，由用户关闭；关闭只记组件 state，不写 `sessionStorage`，跨会话的「别再提醒」由 `checkEnginesOnStart` 负责。缺 primitives 时关闭按钮退回原生 `button`。
- `route`: 新增只读 `GET /dsh-local-search/api/diagnose`，回 `{ text }`：插件与 DSH 版本、`profile` / `shell` / `remote`、平台与 node、每个后端的状态与 code、四个 scope、探测时刻；`os.homedir()` 与 `DSH_HOME` 在 Host 侧换成 `~`。每次现算，`no-store`，与其它路由共用同一道跨站门。
- `page`: 描述下面新增「复制诊断」——弹窗里是可全选的 `textarea` 加复制按钮；剪贴板被拒时退回手动全选，不只弹一句失败；没有 `Modal` 的部署不显示这个按钮。Host 在另一台机器上（页面不是 loopback）时，页面多一行说明「检索的是那台机器的盘」。
- `docs`: 新增 `docs/troubleshooting.md`（code → 谁产生 → 现象 → 修法，32 个 code）；README 里的错误码表删掉，只留一句回退建议与指向它的链接。
- `i18n`: 字典改成点号键名（`field.esPath.label`、`section.files`、`dialog.reset.title`），`FIELD_COPY` 并进基线同一棵树；新增 `GET /dsh-local-search/api/locales`（一次回全部语言包，按内容算 ETag / 304）与 `lib/locale-packs.js`；页面只给壳子 `getSnapshot().locales` 里已有的语言注册，不 `addLanguage`；zh / en 仍留在 bundle 里当同步基线。README 写清「加一种语言」两步。
- `i18n`: 附带 `de` / `es` / `fr` / `ja` / `pt`（巴西葡语）/ `ru` 六门初译，id 对齐 DSH 0.2.2 新增的语言；已按英文基线做过一轮审校，母语复核仍欢迎（整份替换）。没有对应包或 id 不匹配时回退英文，不影响页面。
- `test`: 新增 `test/platform.test.js`、`test/diagnose.test.js`、`test/locale-packs.test.js`；`test/everything.test.js` / `test/anytxt.test.js` / `test/probe.test.js` / `test/engines.test.js` 改到四态与 `probe`；`test/describe.test.js`、`test/route.test.js`、`test/bootstrap.test.js`、`test/format.test.js`、`test/client.test.js` 跟着新契约更新。
- `search`: `scope=all` 的根不再写死 `C:\` + `D:\`：Windows 上默认扫本机所有存在的盘符，插新盘下次调用就纳入；`scopes.allRoots` 有值时仍以配置为准。
- `search`: Anytxt 多根合并改成按各根名次轮转，`limit` 小时后面的根不再被第一个根挤掉；查询与文件名完全一致时置顶。
- `search`: 空结果不再把本次命中数写成「索引总数」；`query` 说明点明 `OR`/`AND` 是字面量，或、与要写成 `|`/`&`。
- `search`: 内容结果未到 100 条时只保留标题行的 `N of M`；到 100 条才补 `max 100`，不再在 5 条时就说上限。
- `search`: 默认检索范围改为 `all`（整台电脑）；新增 `scopes.defaultScope`（`all` / `workspace` / `work` / `personal`），`scope` 只用于收窄。
- `search`: 默认 `all` 的配置根全部不存在时退回 workspace，结果里带一行说明；配置为空仍按平台默认根。
- `probe`: 两个后端并行探测，最坏约 5 秒（原来串行、各吃一份 5 秒上限）；状态工具与复制诊断不再等两次超时。
- `status`: `local_search_status` 的 `all=` 按真实可用的根输出：回退 workspace 时带 `allFallback=workspace`，部分根缺失时带 `allMissing=…`；内容结果里同样写明。
- `status`: 「跳过/取消不算故障」的判据收进 `lib/status.js`，模型输出、诊断文本、启动提示卡三处共用。
- `diagnose`: 文本补上默认检索范围、`maxResults` / `readMaxChars`、配置的后端，以及首启的 `deferred` / 错误；`config:` 的键由 `lib/diagnose.js` 的 `CONFIG_FACTS` 单一导出，装配点照它组装。
- `config`: `limits.maxResults` 明确为「调用不传 `limit` 时的默认条数」，硬上限 100 不随配置变化。
- `page`: 中文/英文文案把“个人根/工作根/全局检索根”统一为“个人目录/工作目录/整台电脑的目录”，并新增“默认检索范围”选择。
- `page`: “默认检索范围”独占一行，四个目录字段按 2×2 排列；提示改成“不指定范围时用这个”，不再出现 `scope` 术语。
- `docs`: 范围示例改用 `~/Projects` / `~/Work`，不再默认 Windows 盘符；`es.exe` 与路径改写仍保留 Windows 示例。
- `docs`: 面向模型与页面的“盘符 / drive”改成“可检索的根 / root”；Windows 盘符、macOS 挂载卷、Linux `/home` 只出现在平台说明与 `status` 的实际根里。

## 0.3.1 — 2026-10-31

- `page`: 配置卡片不再因界面模块缺失而整块消失——`require('@deepseek-ai/dsh-client-ui-primitives')` 抛异常会连整个浏览器半边一起带走，现在包在 `try`/`catch` 里：缺模块时退成一行「本部署没有这个界面控件」，并在 console 留一条原因，工具与 profile 里的配置照旧可用。`dsh.client.inject` 也去掉了 primitives——它由宿主的模块表直接给，声明只排激活顺序（宿主没有对应的行就跳过），本来就不是硬依赖。
- `page`: 启动时的配置写回失败现在显示在页面描述下方，而不是只写一条用户不会去看的日志——`/api/describe` 的 `autoconfig.error` 之前一直被丢掉（迁移被拒也走这条）。
- `page`: 两个后端选择器补上各自的 `id`：原来 DOM 里是 `undefined-everything` / `undefined-anytxt`，同一个字段的 `label` 与 `aria-controls` 都指着它，再注册一个后端还会撞 id。新增一条测试钉住「每个控件都带浏览器要的可访问名（id + label）」。

## 0.3.0 — 2026-10-31

**配置键迁移**：`esPath`、`esEncoding`、`anytxtUrl`、`workspaceRoot`、`workRoot`、`personalRoot`、`allRoots`、`maxResults`、`readMaxChars` 从顶层搬进 `files.*` / `content.*` / `scopes.*` / `limits.*`。启动时把旧键读进新结构并清掉旧键；写入被 home patch 覆盖时旧键保留，读侧继续认它。0.2 的 profile 不需要手改。

- `search`: `engine` 参数的 `auto` 改为跟随配置的 `files.backend` / `content.backend`，不再是「注册表里第一个后端」。
- `page`: 配置页改成能力优先——两节是「文件名检索」「文件内容检索」，节内先选后端（产品名），选中后展开该后端字段；检索范围与上限两个与后端无关的节留在页尾。
- `page`: 新增 `GET /dsh-local-search/api/describe`，后端列表、每个后端的字段、类型、choices 和硬上限由 Host 给；页面只按它渲染，新增后端不再改页面逻辑。
- `page`: 页面不再自带一份硬上限，`maxResults` / `readMaxChars` 的上限来自 describe，与 schema 同源。
- `engines`: 首用自动配置——探测到的 `es.exe` 绝对路径、以及 Anytxt 实际应答的地址（与默认不同才写，`:9921` 上的安装会被记下来），写进仍为空的用户层字段；配置齐全时不探测，所以没有额外启动成本。写盘不留可见记录；有引擎不可用时在 `shell.overlay` 提示一次（按浏览器会话记一次，primitives 没有 `Toast` 的部署不提示）。
- `engines`: 首用自动配置只在一次启动里做决定，并把 `autoConfigured`（隐藏键）一起落盘；此后清空的字段保持空着，不会被自动填回去。启动配置改到 Loader 安顿好之后执行，否则 `settings.describe()` 还看不到本行，迁移会被静默跳过。
- `page`: 保存前先校验——改动地址、`es.exe` 路径或检索范围里的目录时，页面先问一次 Host。不通过就不写，改由弹窗问一次「仍然保存」；路径上没有文件、目录不存在、地址被拒这类硬错没有强行写入的出口。Host 只查存在性，不启动请求里指定的文件（`?esPath=` / `?dir=`，越界即 `ES_PATH_REJECTED` / `DIR_REJECTED`）。
- `page`: 去掉逐字段的「本页设置」徽标与重置按钮，改成一个**重置**入口（描述正下方，实心）：点开弹窗说清会清什么，确认后一次原子写入——清掉引擎与上限、探一次、把 `esPath` 与 Anytxt 地址按探测结果填回去（检索范围保留）。做法由 `describe.reset` 描述，页面不写死清哪些字段。
- `page`: 列数改由宽度查询决定（`matchMedia('(min-width: 656px)')`）：656px 以上两列、以下一列，整块上限 1100px，所以全屏仍是原来的 2×542，约 700px 的容器也排两列；单列时每格上限 560px，不会横贯整屏。
- `page`: 重置、被拦下的保存、测试连接三处都走 primitives 的 `Modal`——它自己 portal 到 `document.body`，Esc、Tab 焦点陷阱与关闭后的焦点归还都由壳子兜住，本包仍然不发 CSS。部署里没有 `Modal` 时退回页内提示（和 `Toast` 同一条规矩）。提示语压成一行，红色用 `--dsw-alias-state-error-primary`，链接用 `--dsw-alias-link`——原来写的 `--dsw-alias-state-warning-primary` 这个 token 不存在、`--dsw-alias-brand-primary` 是近中性品牌色。
- `page`: 保存前把带路径语义的字段改写成标准写法——盘符大写、只用 `\`、折叠重复与去掉末尾分隔符，`allRoots` 按 `;` 逐项改写；`d:/alpha/` 写成 `D:\alpha`。只认 `D:\` 与 `\\server` 两种开头，POSIX 写法不碰；名字里的空格与中文原样保留（`drawio a` 这种目录名照写，宿主按值传，不经过 shell）。校验通过后 `status` 路由再把磁盘上的真实写法回给页面（`d:/alpha` → `D:\Alpha`），落盘的是这一份。
- `page`: 三个弹窗的文案按「标题说是什么事，正文只给增量」重写：重置是「重置 / 按探测结果重新填入；检索范围保留，其余恢复默认。」（取消 / 重置）；硬错是「无法保存 / <原因>。」（只有关闭）；引擎不可用是「仍要保存？/ <原因>。」（取消 / 仍然保存）；测试连接正文是一个无序列表，一行一个引擎（通过的带版本），失败那行下面挂自己的修法，不再有合成的一段指引、错误码和地址行，字号跟弹窗正文走。文案里不出现引擎名与字段名，后端或清空列表变了也不用改文案。页内那句「…，没有写入。」只留给没有 `Modal` 的部署。
- `page`: **测试连接现在会校验输入框里的 `es.exe` 路径**——把这个草稿一起交给 Host，路径打错时弹窗直接说「es.exe 路径上找不到文件」，而不是拿已保存（或自动找到）的那个报「正常」。Host 仍然只查存在性，绝不运行请求里给出的路径。
- `page`: 路径字段与 Anytxt 地址都改在**失焦时**校验（路径问 Host 的 `?checkOnly=1`，跳过引擎探测；地址在本地判形状，不发请求），边打字不再跳红字。不存在、填反了、地址不是本机，都把字段说明换成红字，值一改就收回。
- `route`: 草稿校验分清「不存在」和「填反了」——目录位置填了文件是 `DIR_NOT_DIRECTORY`，`es.exe` 位置填了目录是 `ES_PATH_NOT_FILE`，页面据此说「这里要填目录，不是文件」，而不是含糊的「不存在」。
- `page`: 字段说明改成一句话说清「填什么」：`完整目录，例如 D:\Alpha；留空跟随当前工作目录。`、`本机地址，例如 http://127.0.0.1:9920。`——不再出现 `scope=workspace` 这种内部叫法，也不再长篇解释 `TextDecoder` 标签。
- `page`: 底部「超时只在 profile 的 YAML 里配」那段压成一句。
- `page`: 测试连接的三种状态对齐壳子的弹窗版式：单行结论（找不到文件 / 地址被拒 / 请求失败 / 测试中）走 `description`，和「重置」「仍要保存？」的正文同一个位置、同一个字号；成功时那份列表外面套一层 `marginTop:-20px`，抵掉 `.body` 固定多的 20px 上边距，标题下面不再空一块。修法仍是 12px 灰。
- `config`: 迁移改成一张「退役路径表」（`lib/config.js` 的 `RETIRED_PATHS`）：读取兜底、schema 里的隐藏旧键、启动迁移都只读这一份，按发布顺序累积。因此 0.1 或 0.2 直装当前版本走的是同一条链，不需要中间版本存在过；规则与加一条迁移的步骤见 `docs/config-migration.md`。迁移**只搬用户层里真的写过的旧键**——schema 给退役路径也带默认值，按配置判断会把这几个默认值写进 profile，还会让首用自动配置以为地址已设、丢掉 `:9921` 的发现。
- `page`: 清空一个字段现在等于 `unset`（回落到 profile 层或默认值），不再写一个空覆盖值把 profile 挡住；整数框清空后也能直接保存。
- `config`: 启动写回撞上并发修改（例如探测那一秒里有人在页面点了保存）会重读 revision 再试一次；写回失败的原因会进 describe 的 `autoconfig.error`，不再只落一条看不见的日志。已知限制：在市场里**禁用后再启用**插件时，宿主会吞掉这次写入，配置要等下次正常启动才补齐；启用/禁用之后重启一次即可。
- `docs`: 注释改中文（`lib/*.js`、`test/*.test.js`、`scripts/*.mjs`）；报错文案、日志和 schema 的 `description` 仍是英文。
- `privacy`: 新增 `npm run privacy`；CI 在测试之外单独跑，提交前也要跑。真实场景的路径进 `test/fixtures/local.*`，该文件已在 `.gitignore`。
- `release`: 发布说明改为中文在前、英文在后，模板是 `docs/releases/TEMPLATE.md`。
- `test`: 新增 `test/describe.test.js` 与 `test/bootstrap.test.js`；`test/config.test.js`、`test/client.test.js` 按嵌套结构重写，`test/route.test.js` 补上 describe 路由。`test/client.test.js` 现在比对 describe 给出的每个字典键，并用一套会真的重渲染的 hooks 驱动页面——静态的 `useState` 桩看不出「effect 改了状态、那个状态又在依赖数组里」这类死锁。

更早的版本（0.2.1 及以前）在 [docs/CHANGELOG-archive.md](docs/CHANGELOG-archive.md)。
