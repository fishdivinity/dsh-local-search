/**
 * 配置页（浏览器半边）：卡片、表单、测试连接、复制诊断、右下角提示卡、语言包注册。
 *
 * 页面不硬编码后端：能力节、字段与上限来自 `GET /api/describe`，这里只渲染；文案在 `BASELINE`
 * 与 `FIELD_COPY`（zh/en），其余语言走 `lib/locales/<lang>.json`。
 *
 * 本文件是发布出去的客户端 bundle：模块系统按 lazy-CJS 工厂格式直接执行它，所以没有
 * import/export。控件是页面自己的实现（颜色只走 `--dsw-*` token），本包不发 CSS，也不再向宿主
 * 要界面控件。
 */
window.__ModuleLoader__.load({
	id: '@fishdivinity/dsh-local-search',
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		const { createElement: h, useState, useEffect } = require('react');

		/** 本插件拥有的字典命名空间。 */
		const NS = 'localSearchConfig';
		/** 卡片 id，必须等于设置命名空间 = bundle patch 声明的行 id。 */
		const ITEM_ID = 'fishdivinity-local-search';
		/** Host 的后端描述路由，按本页自己的 base URI 解析。 */
		const DESCRIBE_ROUTE = '/dsh-local-search/api/describe';
		/** Host 的只读探测路由。 */
		const STATUS_ROUTE = '/dsh-local-search/api/status';
		/** Host 的可复制诊断文本路由。 */
		const DIAGNOSE_ROUTE = '/dsh-local-search/api/diagnose';
		/** Host 的语言包路由：一次回全部，页面只注册壳子里已有的语言。 */
		const LOCALES_ROUTE = '/dsh-local-search/api/locales';
		/** 探测路由接受未保存地址的参数名。 */
		const DRAFT_PARAM = 'anytxtUrl';
		/** 探测路由校验未保存 `es.exe` 路径用的参数名。 */
		const DRAFT_PATH_PARAM = 'esPath';
		/** 探测路由校验未保存目录用的参数名（可重复）。 */
		const DRAFT_DIR_PARAM = 'dir';
		/** 只要校验草稿、不跑引擎探测的参数名：失焦校验用它。 */
		const CHECK_ONLY_PARAM = 'checkOnly';
		/** 本半边需要的客户端服务；两个都由 web shell 提供。 */
		const inject = ['slots', 'locale'];

		/** 每个引擎的下载页。本插件从不下载它们。 */
		const DOWNLOADS = {
			everything: 'https://www.voidtools.com/downloads/',
			anytxt: 'https://anytxt.net/download/',
		};

		/**
		 * 修法的形态：整句可点（下载页），还是只把「安装」两个字做成链接。
		 *
		 * 这与文案无关，是每个后端唯一还需要写下来的展示事实；加一个后端就加一行。
		 */
		const ENGINE_FIX = {
			everything: { page: DOWNLOADS.everything, style: 'whole' },
			anytxt: { page: DOWNLOADS.anytxt, style: 'install-link' },
		};

		/** 诊断弹窗里那个 issue 链接的落点：报告带着诊断文本才有用。 */
		const ISSUES_URL = 'https://github.com/fishdivinity/dsh-local-search/issues';

		/**
		 * 已保存地址允许指向的 host。这个 bundle 不能 import `lib/config.js`（普通脚本没有 ESM
		 * import），所以这份列表是 Host 那份的副本；有一条测试比对两者。
		 */
		const LOOPBACK_HOSTS = ['127.0.0.1', '::1', 'localhost'];

		/** 启动检查在后台跑，页面要等它出结果才决定出不出卡。 */
		const NOTICE_POLL_MS = 1500;
		/**
		 * 等 Host 出结果的最长时间（按真实时间算，不按轮询次数）。loader 安顿没有上限，所以按时间退避，
		 * 不按「轮询几次」硬截断——硬截断会让慢启动的部署永远看不到这张卡。
		 */
		const NOTICE_WAIT_MS = 60000;
		/** 卡挂着的时候多久问一次引擎是否已恢复：只在这张卡存在时轮询，关掉即停。 */
		const NOTICE_HEAL_MS = 20000;
		/** 自愈轮询上限（30 × 20s ≈ 10 分钟）：还不恢复就不再问，卡留给用户关。 */
		const NOTICE_HEAL_LIMIT = 30;
		/** 单次探测请求的上限：Host 的 status 自己最多花 5 秒（两个后端并行）。 */
		const NOTICE_FETCH_MS = 10000;
		/** 关闭状态按标签页记：刷新与 HMR 重建之后都还认，新标签页/手机各算各的。 */
		const NOTICE_DISMISS_KEY = 'dsh-local-search.notice.dismissed';

		function readNoticeDismissed() {
			try {
				return globalThis.sessionStorage?.getItem(NOTICE_DISMISS_KEY) === '1';
			} catch {
				return false;
			}
		}

		function rememberNoticeDismissed() {
			try {
				globalThis.sessionStorage?.setItem(NOTICE_DISMISS_KEY, '1');
			} catch {
				// 没有存储的部署：这次执行里不再出现，刷新后会再提示一次。
			}
		}

		/** 用户关过这张卡没有：模块变量挡住同一页面内的重复 apply，存储挡住刷新与 HMR。 */
		let noticeDismissed = readNoticeDismissed();

		/**
		 * 逐字段文案：[标签, 说明]。键名 = 配置路径的末段（`esPath`、`checkEnginesOnStart`…），
		 * 与 Host describe 给的 `field.<名字>.label` / `.hint` 一一对应，所以不需要另写一张表。
		 */
		const FIELD_COPY = {
			esPath: {
				en: ['es.exe path', 'Full path, e.g. C:\\Tools\\es.exe; leave empty to detect it.'],
				zh: ['es.exe 路径', '完整路径，例如 C:\\Tools\\es.exe；留空自动查找。'],
			},
			esEncoding: {
				en: ['es.exe output encoding', 'GBK for a zh-CN console, UTF-8 otherwise.'],
				zh: ['es.exe 输出编码', '简中控制台选 GBK，其余选 UTF-8。'],
			},
			anytxtUrl: {
				// 不写具体端口：默认地址只有 `lib/config.js` 一份，示例写死一个数字只会多一处要改。
				en: ['Anytxt endpoint', 'A local address (127.0.0.1, localhost or [::1]); leave empty for the default address.'],
				zh: ['Anytxt 地址', '本机地址（127.0.0.1、localhost 或 [::1]）；留空用默认地址。'],
			},
			workspaceRoot: {
				en: ['Workspace directory', 'A full directory, e.g. ~/Projects; empty follows the working directory.'],
				zh: ['工作区目录', '完整目录，例如 ~/Projects；留空跟随当前工作目录。'],
			},
			workRoot: {
				en: ['Work directory', 'A full directory, e.g. ~/Work; the scope is unavailable while empty.'],
				zh: ['工作目录', '完整目录，例如 ~/Work；留空则这个范围不可用。'],
			},
			personalRoot: {
				en: ['Personal directory', 'A full directory; the scope is unavailable while empty.'],
				zh: ['个人目录', '完整目录；留空则这个范围不可用。'],
			},
			allRoots: {
				en: ['Whole-computer directories', 'Full directories separated by semicolons; empty uses the platform default roots.'],
				zh: ['整台电脑的目录', '多个完整目录，分号隔开；留空用该平台的默认根。'],
			},
			defaultScope: {
				en: ['Default search scope', 'Used when no scope is given; "Whole computer" searches every available root.'],
				zh: ['默认检索范围', '不指定范围时用这个；选“整台电脑”会搜本机所有可检索的位置。'],
			},
			maxResults: {
				en: ['Default results per call', 'Used when the tool omits limit; a single call can still ask up to 100.'],
				zh: ['默认结果数', '调用不传 limit 时使用；单次调用仍最多 100 条。'],
			},
			readMaxChars: {
				en: ['Read window (characters)', 'Characters per read, 1–20,000.'],
				zh: ['读取窗口（字符）', '每次读取多少字符，1–20,000。'],
			},
			checkEnginesOnStart: {
				en: ['Check engines on startup', 'Probe both backends once per start and report a failure in the corner; off means no probe and no card.'],
				zh: ['启动时检查引擎', '每次启动把两个后端各探一次，有失败就在右下角提示；关掉即不探也不提示。'],
			},
		};

		/** 版式样式，全部取自主题 token；皮肤要改就覆盖 token。 */
		const H3_STYLE = { margin: 0, fontSize: '13px', fontWeight: '600', lineHeight: '1.5', color: 'var(--dsw-alias-label-primary)' };
		const LABEL_STYLE = { fontSize: '13px', fontWeight: '600', color: 'var(--dsw-alias-label-primary)' };
		const HINT_STYLE = { margin: '4px 0 0', fontSize: '12px', lineHeight: '1.6', color: 'var(--dsw-alias-label-secondary)' };
		/**
		 * 被拦下的保存、以及重置的提示共用这一行样式：红色、正常字重。
		 *
		 * token 名必须是主题真有的：`--dsw-alias-state-warning-primary` 不存在，写错只会静默
		 * 回落到普通文字色（看起来像没上色）。状态的专用 token 是
		 * `--dsw-alias-state-{error,warn,success}-primary`。
		 */
		const NOTICE_STYLE = {
			margin: '8px 0 0',
			fontSize: '13px',
			lineHeight: '1.6',
			color: 'var(--dsw-alias-state-error-primary)',
		};
		/**
		 * 探测结果的无序列表：一行一个引擎，失败的那行下面跟一句修法。
		 *
		 * 字号/行高/颜色照壳子弹窗正文那句 `_description`（14px / 22px / label-primary）写：
		 * 不写就会继承到别处的基准字号（16px），跟「重置」「仍要保存？」那些弹窗的正文差一档。
		 */
		const PROBE_LIST_STYLE = {
			margin: 0,
			paddingLeft: '18px',
			fontSize: '14px',
			lineHeight: '22px',
			color: 'var(--dsw-alias-label-primary)',
		};
		const PROBE_ITEM_STYLE = { marginTop: '2px' };
		/** 修法那行：比结论浅一档，是补充说明，不跟结论抢同一行。 */
		const PROBE_FIX_STYLE = {
			display: 'block',
			fontSize: '12px',
			lineHeight: '1.6',
			color: 'var(--dsw-alias-label-secondary)',
		};
		/** 链接用主题的链接色：品牌色在亮色主题下是近黑，看起来像没上色。 */
		const LINK_STYLE = { color: 'var(--dsw-alias-link)', textDecoration: 'none' };
		const ROW_STYLE = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' };
		/**
		 * 字段网格：两列，整块限宽 1100px，容器窄于 {@link WIDE_QUERY} 时回落一列。
		 *
		 * 为什么不是 `auto-fit` + 最小列宽：一条最小列宽没法同时满足「700px 的容器也排两列」和
		 * 「全屏不要第三列」——前者要求 ≤342px，后者要求 >366px（1100/3）。所以列数直接由宽度
		 * 判断（`matchMedia`），两列时每列 `1fr`，全屏就是 2×542。
		 */
		const WIDE_QUERY = '(min-width: 656px)';
		const GRID_MAX_WIDTH = '1100px';

		function gridStyle(wide) {
			return {
				display: 'grid',
				gridTemplateColumns: wide ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
				gap: '16px',
				marginTop: '8px',
				maxWidth: GRID_MAX_WIDTH,
			};
		}

		const SECTION_STYLE = { minWidth: 0, padding: '16px 0' };
		/** 一个字段占的格子；上限让单列布局不至于横贯整屏。 */
		const CELL_STYLE = { minWidth: 0, maxWidth: '560px' };
		/** 后端选择器只占一小条，别拉满整行。 */
		const SELECTOR_STYLE = { marginTop: '8px', maxWidth: '320px' };

		/**
		 * 选项组的轨道：13px 字、4px 内边距、圆角与轨道底色都走 token；用可换行的 flex，
		 * 而不是等宽网格——标签长度由翻译决定，格子宽度不该决定它能不能读。
		 */
		const CHOICE_GROUP_STYLE = {
			display: 'flex',
			flexWrap: 'wrap',
			gap: '2px',
			padding: '4px',
			borderRadius: 'var(--dsw-radius-md)',
			background: 'var(--dsw-alias-interactive-bg-hover)',
			width: 'fit-content',
			maxWidth: '100%',
		};

		/**
		 * 一个选项的外观。选中项有底色与阴影，未选中透明；`nowrap` 让标签不折字，
		 * 放不下时由外层换行，而不是压到邻居身上。
		 * @param active - 是否选中
		 * @param hovered - 鼠标是否停在上面（inline 样式没有 `:hover`）
		 * @param disabled - 是否禁用
		 * @returns 组件的 `style`
		 */
		function choiceItemStyle(active, hovered, disabled) {
			return {
				height: '28px',
				padding: '0 16px',
				border: 0,
				borderRadius: 'var(--dsw-radius-sm)',
				background: active ? 'var(--dsw-alias-bg-layer-1)' : 'transparent',
				color: active || hovered ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-secondary)',
				font: 'inherit',
				fontSize: '13px',
				lineHeight: '20px',
				// 字重固定：选中加粗会让选中块宽度跟着跳，换行时整行还会重排。
				fontWeight: 500,
				whiteSpace: 'nowrap',
				cursor: disabled ? 'default' : 'pointer',
				opacity: disabled ? 0.4 : 1,
				boxShadow: active ? 'var(--dsw-elevation-soft)' : 'none',
				transition: 'color 120ms ease',
			};
		}

		/** 重置那行：描述正下方，靠下留白与第一个小节分开。 */
		const RESET_TOP_STYLE = { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' };

		/**
		 * 自绘按钮的底子。父件的 `Button` 只是 token 样式，这里把同样的 token 抄一遍：页面不再
		 * 向宿主借控件，但换肤仍然跟着主题走。
		 */
		const BUTTON_BASE_STYLE = {
			boxSizing: 'border-box',
			display: 'inline-flex',
			alignItems: 'center',
			justifyContent: 'center',
			gap: '4px',
			border: 'none',
			borderRadius: 'var(--dsw-radius-md)',
			cursor: 'pointer',
			font: 'inherit',
			fontSize: '14px',
			lineHeight: '22px',
			color: 'var(--dsw-alias-label-primary)',
			background: 'transparent',
			padding: '0 14px',
		};
		const BUTTON_SIZE_STYLE = {
			md: { height: '36px' },
			sm: {
				height: '28px',
				fontSize: '12px',
				lineHeight: '18px',
				padding: '0 10px',
				borderRadius: 'var(--dsw-radius-sm)',
			},
		};
		const BUTTON_VARIANT_STYLE = {
			primary: {
				background: 'var(--dsw-alias-button-primary-fill)',
				color: 'var(--dsw-alias-label-primary-foreground)',
			},
			ghost: {},
			// `0.5px` 的透明边框保住布局；内描边在高分屏上不会断成虚线。
			outline: {
				border: '0.5px solid transparent',
				boxShadow: 'inset 0 0 0 var(--dsh-hairline-width, 0.5px) var(--dsh-button-outline-color, var(--dsw-alias-border-l3))',
			},
		};

		/**
		 * 一个按钮的样式。
		 * @param variant - `primary` / `ghost` / `outline`
		 * @param size - `md` / `sm`
		 * @param disabled - 是否禁用
		 * @returns 组件的 `style`
		 */
		function buttonStyle(variant, size, disabled) {
			return {
				...BUTTON_BASE_STYLE,
				...BUTTON_SIZE_STYLE[size] ?? BUTTON_SIZE_STYLE.md,
				...BUTTON_VARIANT_STYLE[variant] ?? BUTTON_VARIANT_STYLE.ghost,
				...(disabled ? { opacity: 0.4, cursor: 'not-allowed' } : null),
			};
		}

		/**
		 * 原生 `<button>`：不再有组件边界，测试按 `type: 'button'` 就能找到它。
		 * @param props - 原生属性 + `variant` / `size`
		 * @param children - 按钮文字
		 * @returns 按钮元素
		 */
		function buttonNode(props, ...children) {
			const { variant, size, disabled, style, ...rest } = props;
			return h('button', {
				type: 'button',
				...rest,
				disabled,
				style: { ...buttonStyle(variant, size, disabled), ...style },
			}, ...children);
		}

		const SWITCH_STYLE = {
			boxSizing: 'border-box',
			position: 'relative',
			flex: '0 0 auto',
			width: '36px',
			height: '20px',
			padding: '2px',
			border: 0,
			borderRadius: '999px',
			cursor: 'pointer',
		};
		const SWITCH_THUMB_STYLE = {
			display: 'block',
			width: '16px',
			height: '16px',
			borderRadius: '50%',
			transition: 'transform 120ms ease',
		};

		/**
		 * 自绘开关：状态只由 `aria-checked` 决定，视觉与读屏读到的不会打架。
		 * @param props - `id` / `checked` / `label` / `disabled` / `title` / `onChange`
		 * @returns 开关按钮
		 */
		function switchNode({ id, checked, label, disabled, title = undefined, onChange }) {
			return h('button', {
				id,
				type: 'button',
				role: 'switch',
				'aria-checked': checked === true,
				'aria-label': label,
				title,
				disabled,
				style: {
					...SWITCH_STYLE,
					background: checked === true
						? 'var(--dsw-alias-brand-primary)'
						: 'var(--dsw-alias-border-l3)',
					opacity: disabled ? 0.5 : 1,
				},
				onClick: () => { onChange(checked !== true); },
			}, h('span', {
				style: {
					...SWITCH_THUMB_STYLE,
					background: checked === true
						? 'var(--dsw-alias-label-primary-foreground)'
						: 'var(--dsw-alias-switch-thumb)',
					transform: checked === true ? 'translateX(16px)' : 'none',
				},
			}));
		}

		const FIELD_STYLE = { display: 'flex', flexDirection: 'column', gap: '6px', padding: '12px 0' };
		const FIELD_LABEL_STYLE = {
			flex: 1,
			minWidth: 0,
			fontSize: '13px',
			fontWeight: 500,
			lineHeight: '1.5',
			color: 'var(--dsw-alias-label-primary)',
		};
		const INPUT_STYLE = {
			boxSizing: 'border-box',
			height: '34px',
			padding: '0 12px',
			border: '0.5px solid var(--dsw-alias-border-l4)',
			borderRadius: 'var(--dsw-radius-md)',
			background: 'var(--dsw-alias-bg-layer-3)',
			font: 'inherit',
			fontSize: '13px',
			lineHeight: '1.5',
			color: 'var(--dsw-alias-label-primary)',
		};
		const INVALID_INPUT_STYLE = {
			...INPUT_STYLE,
			borderColor: 'var(--dsw-alias-state-error-primary)',
		};
		const FIELD_MESSAGE_STYLE = {
			margin: 0,
			fontSize: '12px',
			lineHeight: '1.5',
			color: 'var(--dsw-alias-label-tertiary)',
		};
		const FIELD_ERROR_STYLE = { ...FIELD_MESSAGE_STYLE, color: 'var(--dsw-alias-state-error-primary)' };

		/**
		 * 文本 / 数字字段：标签、输入框、说明或红字。与父件 `SettingsValueField` 的可见结构一致，
		 * 只是不再有「已覆盖」徽标与逐字段重置——本页两样都不用。
		 * @param props - `id` / `label` / `hint` / `text` / `invalid` / `invalidLabel` / `disabled` / `numeric` / `onEdit`
		 * @returns 字段元素
		 */
		function valueField(props) {
			const { id, label, hint, text, invalid, invalidLabel, disabled, numeric, onEdit } = props;
			const messageId = `${id}-message`;
			return h('div', { style: FIELD_STYLE },
				h('label', { htmlFor: id, style: FIELD_LABEL_STYLE }, label),
				h('input', {
					id,
					type: 'text',
					...(numeric === true ? { inputMode: 'numeric' } : {}),
					...(invalid === true ? { 'aria-invalid': true } : {}),
					'aria-describedby': invalid === true || Boolean(hint) ? messageId : undefined,
					value: text,
					disabled,
					style: invalid === true ? INVALID_INPUT_STYLE : INPUT_STYLE,
					onChange: (event) => { onEdit(event.target.value); },
				}),
				h('p', { id: messageId, style: invalid === true ? FIELD_ERROR_STYLE : FIELD_MESSAGE_STYLE },
					invalid === true ? invalidLabel : hint),
			);
		}

		const FORM_STYLE = { display: 'flex', flexDirection: 'column' };
		const READONLY_STYLE = {
			margin: '0 0 12px',
			fontSize: '12px',
			lineHeight: '1.5',
			color: 'var(--dsw-alias-label-tertiary)',
		};
		const FORM_FOOTER_STYLE = { display: 'flex', alignItems: 'center', gap: '8px', paddingTop: '16px' };
		const FORM_FAILED_STYLE = {
			flex: 1,
			minWidth: 0,
			margin: 0,
			fontSize: '12px',
			lineHeight: '1.5',
			color: 'var(--dsw-alias-state-error-primary)',
		};
		/** 保存按钮：与其它按钮同一套 token 底子，只是用实心主色与紧凑的内边距。 */
		const SAVE_BUTTON_STYLE = {
			...BUTTON_BASE_STYLE,
			border: '1px solid transparent',
			padding: '5px 14px',
			fontSize: '13px',
			lineHeight: '1.5',
			background: 'var(--dsw-alias-label-primary)',
			color: 'var(--dsw-alias-bg-layer-3)',
		};

		/** 弹窗层：遮罩 + 居中卡片，24px 气窗；token 与父件的 `Modal` 同一套。 */
		const DIALOG_ROOT_STYLE = {
			pointerEvents: 'auto',
			position: 'fixed',
			inset: 0,
			zIndex: 1000,
			display: 'flex',
			alignItems: 'center',
			justifyContent: 'center',
			padding: 'max(24px, var(--dsh-frame-overlay-top, 24px)) 24px',
		};
		const DIALOG_MASK_STYLE = {
			position: 'absolute',
			top: 'var(--dsh-frame-chrome-top, 0px)',
			right: 0,
			bottom: 0,
			left: 0,
			background: 'var(--dsw-alias-bg-mask-1)',
		};
		const DIALOG_CARD_STYLE = {
			boxSizing: 'border-box',
			position: 'relative',
			zIndex: 1,
			display: 'flex',
			flexDirection: 'column',
			gap: '20px',
			width: 'min(380px, 100%)',
			maxHeight: '100%',
			overflow: 'auto',
			padding: '0 0 24px',
			border: 0,
			borderRadius: 'var(--dsw-radius-panel)',
			background: 'var(--dsw-alias-bg-layer-2)',
			boxShadow: 'var(--dsw-elevation-prominent)',
			color: 'var(--dsw-alias-label-primary)',
		};
		const DIALOG_HEADER_STYLE = {
			display: 'flex',
			alignItems: 'center',
			justifyContent: 'space-between',
			gap: '8px',
			padding: '22px 14px 12px 24px',
		};
		const DIALOG_TITLE_STYLE = {
			margin: 0,
			fontSize: '16px',
			lineHeight: '24px',
			fontWeight: 500,
			color: 'var(--dsw-alias-label-primary)',
		};
		const DIALOG_CLOSE_STYLE = {
			flex: 'none',
			display: 'inline-flex',
			alignItems: 'center',
			justifyContent: 'center',
			width: '28px',
			height: '28px',
			border: 'none',
			borderRadius: 'var(--dsw-radius-sm)',
			background: 'transparent',
			cursor: 'pointer',
			color: 'var(--dsw-alias-label-secondary)',
			fontSize: '16px',
			lineHeight: '20px',
		};
		const DIALOG_DESCRIPTION_STYLE = {
			margin: 0,
			padding: '0 24px',
			fontSize: '14px',
			lineHeight: '22px',
			color: 'var(--dsw-alias-label-primary)',
		};
		const DIALOG_BODY_STYLE = {
			display: 'flex',
			flexDirection: 'column',
			minWidth: 0,
			padding: '0 24px',
		};
		const DIALOG_FOOTER_STYLE = {
			display: 'flex',
			alignItems: 'center',
			justifyContent: 'flex-end',
			gap: '8px',
			padding: '0 24px',
		};

		/** 弹窗里能拿到焦点的一条：Tab 陷阱只在这几个元素之间循环。 */
		const FOCUSABLE = 'button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])';

		/**
		 * 自绘弹窗：遮罩、标题、关闭按钮、正文与页脚。
		 *
		 * 不挂到 `document.body`（不需要 `react-dom`）：页面本来就在自己的面板里，用
		 * `position: fixed` 盖在上面就够了。键盘操作由它自己补全——Esc 关闭、打开时把焦点
		 * 放进第一个控件、关闭后把焦点还给触发它的那个元素、Tab 只在弹窗内循环。
		 * @param props - `id` / `title` / `closeLabel` / `description` / `children` / `footer` / `onClose`
		 * @returns 弹窗层
		 */
		function Dialog(props) {
			const { id, title, closeLabel, description, children, footer, onClose } = props;
			useEffect(() => {
				if (typeof window === 'undefined') return undefined;
				const onKeyDown = (event) => { if (event.key === 'Escape') onClose(); };
				window.addEventListener('keydown', onKeyDown);
				return () => { window.removeEventListener('keydown', onKeyDown); };
			}, [onClose]);
			useEffect(() => {
				if (typeof document === 'undefined') return undefined;
				const previous = /** @type {HTMLElement|null} */ (document.activeElement);
				const card = document.getElementById(id);
				// 焦点落在第一个可聚焦控件上，而不是容器：容器上的 Shift+Tab 会直接逃到弹窗外。
				const first = /** @type {HTMLElement|null|undefined} */ (card?.querySelector?.(FOCUSABLE));
				(first ?? card)?.focus?.();
				return () => { previous?.focus?.(); };
			}, [id]);
			const trapTab = (event) => {
				if (typeof document === 'undefined' || event.key !== 'Tab') return;
				const card = document.getElementById(id);
				const focusable = /** @type {NodeListOf<HTMLElement>|undefined} */ (card?.querySelectorAll?.(FOCUSABLE));
				if (!focusable || focusable.length === 0) return;
				const first = focusable[0];
				const last = focusable[focusable.length - 1];
				const active = document.activeElement;
				// 容器本身也算「在弹窗里」：焦点还没落进控件时，Tab 也不能把它带出去。
				if (event.shiftKey && (active === first || active === card)) {
					event.preventDefault();
					last.focus();
				} else if (!event.shiftKey && (active === last || active === card)) {
					event.preventDefault();
					first.focus();
				}
			};
			// 标题走 aria-label（读屏进入对话框时先念它），下面这段说明用 aria-describedby 挂上去，
			// 否则读屏只会念到标题和第一个控件，看不到「这次要确认什么」。
			const descriptionId = description === undefined || description === '' ? undefined : `${id}-description`;
			return h('div', { style: DIALOG_ROOT_STYLE, role: 'presentation' },
				h('div', { style: DIALOG_MASK_STYLE, 'aria-hidden': 'true', onClick: onClose }),
				h('div', {
					id,
					tabIndex: -1,
					role: 'dialog',
					'aria-modal': 'true',
					'aria-label': title,
					...(descriptionId === undefined ? {} : { 'aria-describedby': descriptionId }),
					style: DIALOG_CARD_STYLE,
					onKeyDown: trapTab,
				},
					h('div', { style: DIALOG_HEADER_STYLE },
						h('h2', { style: DIALOG_TITLE_STYLE }, title),
						h('button', { type: 'button', 'aria-label': closeLabel, onClick: onClose, style: DIALOG_CLOSE_STYLE }, '×'),
					),
					descriptionId === undefined ? null : h('p', { id: descriptionId, style: DIALOG_DESCRIPTION_STYLE }, description),
					// 弹窗开着时正文会自己变（探测中 → 结果列表、诊断中 → 文本），用 live region
					// 让读屏把这些变化念出来，而不是等用户去 Tab 找。
					children === undefined ? null : h('div', { style: DIALOG_BODY_STYLE, 'aria-live': 'polite' }, children),
					footer === undefined ? null : h('div', { style: DIALOG_FOOTER_STYLE }, footer),
				),
			);
		}

		/**
		 * 基线字典：zh / en 两种内置语言，随 bundle 同步可用。
		 *
		 * 键名点号分段（`field.esPath.label`、`section.files`、`dialog.reset.title`）：语言包是一棵
		 * 扁平的 `{键: 值}`，键集合就是这里的键集合。zh / en 不搬进 JSON 是因为 `apply` 不能等一次
		 * 网络请求——路由慢或压根没有 webServer 的部署里，工具会连注册都做不到；而且首屏（卡片
		 * 标题、加载中那行）必须同步可用，否则中文用户会先看到一屏英文。
		 */
		const BASELINE = [
			['description', '只读的本机文件搜索与文档全文检索：Everything 查文件名，Anytxt 查 PDF/Office 正文。', 'Read-only local file search and document full-text search: Everything for names, Anytxt for text inside PDF/Office files.'],
			['item.label', '本地搜索', 'Local Search'],
			['section.files', '文件名检索', 'File names'],
			['section.content', '文件内容检索', 'File contents'],
			['section.scopes', '检索范围', 'Search scopes'],
			['section.limits', '上限', 'Limits'],
			['section.startup', '启动', 'Startup'],
			['engine.everything', 'Everything', 'Everything'],
			['engine.anytxt', 'Anytxt', 'Anytxt'],
			['note', '单次调用的超时只能改 profile 的 YAML，改完要重载插件。', 'The per-call timeout lives in the profile YAML only; change it there and reload the plugin.'],
			['error.invalidValue', '这个值不合法。', 'Not a valid value.'],
			['error.invalidNumber', '请填范围内的整数。', 'Enter a whole number in range.'],
			['error.invalidFile', '这个文件不存在。', 'No such file.'],
			['error.invalidDir', '这个目录不存在。', 'No such directory.'],
			['error.invalidNotFile', '这里要填文件，不是目录。', 'A file goes here, not a directory.'],
			['error.invalidNotDir', '这里要填目录，不是文件。', 'A directory goes here, not a file.'],
			['error.invalidLocal', '只支持本机地址。', 'A local address only.'],
			['deploy.unavailable', '当前部署没有提供本插件的设置命名空间，请改在 profile 的 cordis.patch.yml 里配置。', "This deployment does not serve this plugin's settings; set the values in the profile's cordis.patch.yml instead."],
			['deploy.readOnly', '本部署的设置为只读。', 'This deployment stores settings read-only.'],
			['error.saveFailed', '宿主没有接受这些值。', 'The Host did not accept these values.'],
			['action.save', '保存', 'Save'],
			['action.saving', '保存中…', 'Saving…'],
			// 拼接用的标点：中文全角、英文半角加空格。写死在模板里，英文界面就会冒出「。」。
			['punct.listSeparator', '、', ', '],
			['punct.colon', '：', ': '],
			['punct.fullStop', '。', '.'],
			['action.saveAnyway', '仍然保存', 'Save anyway'],
			['error.engineDown', '引擎现在不可用：', 'The engine is unavailable now: '],
			['error.pathMissing', 'es.exe 路径上找不到文件', 'No file at that es.exe path'],
			['error.pathNotFile', 'es.exe 路径是个目录，不是文件', 'The es.exe path is a directory, not a file'],
			['error.dirMissing', '这个目录不存在', 'No such directory'],
			['error.dirNotDir', '这个路径是个文件，不是目录', 'That path is a file, not a directory'],
			['error.endpointInvalid', '这个地址不被接受', 'That address was rejected'],
			['dialog.blocked.title', '无法保存', 'Could not save'],
			['dialog.saveAnyway.title', '仍要保存？', 'Save anyway?'],
			['action.close', '关闭', 'Close'],
			['action.cancel', '取消', 'Cancel'],
			['action.reset', '重置', 'Reset'],
			['dialog.reset.title', '重置', 'Reset'],
			['dialog.reset.hint', '按探测结果重新填入；检索范围与启动检查保留，其余恢复默认。', 'Refills from a fresh probe; search scopes and the startup check stay, everything else returns to its default.'],
			['action.resetting', '重置中…', 'Resetting…'],
			['reset.done', '已重置。', 'Reset done.'],
			['reset.failed', '重置没有写进去。', 'The reset was not written.'],
			['describe.loading', '正在读取后端列表…', 'Loading the backend list…'],
			['describe.failed', '读不到后端列表：', 'Could not read the backend list:'],
			['autoconfig.failed', '启动时的配置写回没有成功：', 'The startup config write did not land: '],
			['action.retry', '重试', 'Retry'],
			['field.esEncoding.choice.gbk', 'GBK（简中）', 'GBK (zh-CN)'],
			['field.esEncoding.choice.utf-8', 'UTF-8', 'UTF-8'],
			['field.defaultScope.choice.all', '整台电脑', 'Whole computer'],
			['field.defaultScope.choice.workspace', '当前工作区', 'Current workspace'],
			['field.defaultScope.choice.work', '工作目录', 'Work directory'],
			['field.defaultScope.choice.personal', '个人目录', 'Personal directory'],
			['action.test', '测试连接', 'Test connection'],
			['action.testing', '测试中…', 'Testing…'],
			['action.testAgain', '再测一次', 'Test again'],
			['test.hint', '用上面输入框里的地址试一次，不用先保存；只探测，不改配置。', 'Probes the address above without saving it first; changes nothing.'],
			['error.testLocalOnly', '地址必须是本机 http(s)：127.0.0.1、localhost 或 [::1]。', 'The address must be a local http(s) url: 127.0.0.1, localhost or [::1].'],
			['error.testFailed', '测试请求失败', 'The test request failed'],
			['status.everything.ok', 'Everything 正常', 'Everything: OK'],
			['status.everything.down', 'Everything 不可用', 'Everything: DOWN'],
			['status.everything.timeout', 'Everything 超时', 'Everything: timed out'],
			['status.anytxt.ok', 'Anytxt 正常', 'Anytxt: OK'],
			['status.anytxt.down', 'Anytxt 不可达', 'Anytxt: DOWN'],
			['status.anytxt.timeout', 'Anytxt 超时', 'Anytxt: timed out'],
			['fix.download.everything', '下载 Everything', 'Download Everything'],
			['fix.anytxt.notRunning', '已安装但没在运行：启动 Anytxt（ATGUI.exe）', 'Installed but not running: start Anytxt (ATGUI.exe)'],
			['fix.anytxt.timeout', '索引忙，稍后重试', 'Index busy — try again later'],
			['fix.anytxt.unknown', '端口没有应答：确认 Anytxt 是否在运行；', 'No answer on the port: check whether Anytxt is running, or '],
			['fix.anytxt.install', '点击安装', 'install Anytxt'],
			['fix.everything.notRunning', '已安装但没在运行：启动它', 'Installed but not running: start it'],
			['fix.everything.timeout', '响应超时，稍后重试', 'Timed out — try again later'],
			['fix.everything.notInstalled', '没装：先安装 Everything', 'Not installed: install Everything first'],
			['fix.everything.esMissing', '缺 es.exe：装上后填到上面的路径', 'es.exe is missing: install it and set the path'],
			// 右下角提示卡：标题一句结论，正文一行一个后端加修法（修法复用作测试连接那份）。
			['notice.title', '检索后端不可用', 'Search backends unavailable'],
			['notice.close', '关闭提示', 'Dismiss this notice'],
			// Host 在另一台机器上时要说一句：否则用户会以为搜的是自己这台。
			['remote.note', '这个页面连的是另一台机器上的 Host：检索的是那台机器的盘。', "This page talks to a Host on another machine, so searches use that machine's drives."],
			['diagnose.copy', '复制诊断', 'Copy diagnostics'],
			['diagnose.title', '诊断信息', 'Diagnostics'],
			['diagnose.hint', '先复制给 AI 排查；确认解决不了，再提 {issue}。', 'Copy it and ask the AI first; if that does not solve it, open an {issue}.'],
			['diagnose.issue', 'issue', 'issue'],
			['diagnose.loading', '正在生成诊断…', 'Building the diagnostics…'],
			['diagnose.error', '拿不到诊断信息：', 'Could not build the diagnostics: '],
			['diagnose.copyAction', '复制', 'Copy'],
			['diagnose.copied', '已复制', 'Copied'],
			['diagnose.copyFailed', '复制失败，请手动全选复制。', 'Copy failed; select the text and copy it yourself.'],
		];

		function dictionary(copy) {
			const words = {};
			for (const [key, zhText, enText] of BASELINE) words[key] = copy(zhText, enText);
			for (const [name, entry] of Object.entries(FIELD_COPY)) {
				words[`field.${name}.label`] = copy(entry.zh[0], entry.en[0]);
				words[`field.${name}.hint`] = copy(entry.zh[1], entry.en[1]);
			}
			return words;
		}

		const en = dictionary((zhText, enText) => enText);
		const zh = dictionary((zhText) => zhText);

		/**
		 * 本页 base URI 下的一条路由，因此挂载在 origin 子路径上的部署也能到达 Host。
		 * @param path - Host 上的绝对路径
		 * @returns 请求路径
		 */
		function api(path) {
			const relative = String(path).replace(/^\/+/, '');
			if (typeof document === 'undefined') return `/${relative}`;
			return new URL(relative, document.baseURI).pathname;
		}

		/** 取后端描述。 */
		function describeUrl() {
			return api(DESCRIBE_ROUTE);
		}

		/**
		 * 探测请求的地址。草稿走查询串，所以测试永远不需要先保存；Host 只接受本机 `http(s)`
		 * 的地址、只查存在性的 `es.exe` 路径。
		 * @param draft - 输入框里的地址，空串表示探测已保存的值
		 * @param esPath - 输入框里的 `es.exe` 路径，空串表示用已保存的（或自动查找）
		 * @returns 请求路径，含查询串
		 */
		function statusUrl(draft, esPath) {
			const path = api(STATUS_ROUTE);
			const params = new URLSearchParams();
			const address = String(draft ?? '').trim();
			if (address !== '') params.set(DRAFT_PARAM, address);
			const binary = String(esPath ?? '').trim();
			if (binary !== '') params.set(DRAFT_PATH_PARAM, binary);
			const query = params.toString();
			return query === '' ? path : `${path}?${query}`;
		}

		/** 路径的字符串键；staged 用它当 Map 键。 */
		function pathKey(path) {
			return path.join('.');
		}

		/**
		 * 这个页面跑在哪种壳里：桌面 preload 会暴露 `dshDesktop`，普通浏览器里没有。
		 * @returns {'desktop-app'|'browser'}
		 */
		function shellName() {
			try {
				return typeof globalThis !== 'undefined' && globalThis.dshDesktop !== undefined ? 'desktop-app' : 'browser';
			} catch {
				return 'browser';
			}
		}

		/**
		 * 页面是不是连着一台别的机器上的 Host。
		 *
		 * 只有 http(s) 页面才谈得上「Host 在哪台机器」：桌面壳用 `dsh-app://` 直接把 bundle 交给窗口，
		 * 它没有远端可言，把 `dsh-app://app` 的 hostname（`app`）当成远程地址会误报一行「检索的是
		 * 那台机器的盘」。取不到 location 时也不猜。
		 * @returns {'yes'|'no'|undefined} 判断不了时为 undefined
		 */
		function remoteOf() {
			try {
				const location = globalThis.location;
				if (location === undefined || location === null) return undefined;
				const protocol = String(location.protocol ?? '');
				if (protocol !== '' && protocol !== 'http:' && protocol !== 'https:') return 'no';
				const host = String(location.hostname ?? '');
				if (host === '') return undefined;
				return LOOPBACK_HOSTS.includes(host) ? 'no' : 'yes';
			} catch {
				return undefined;
			}
		}

		/** DSH 的版本：页面启动时注入了 `window.__DSH_BOOT__`，没有就整段省略。 */
		function dshVersion() {
			try {
				const version = globalThis.__DSH_BOOT__?.release?.version;
				return typeof version === 'string' && version !== '' ? version : undefined;
			} catch {
				return undefined;
			}
		}

		/**
		 * 诊断路由的地址。
		 *
		 * `shell` / `remote` / `dsh` 只有页面知道（Host 拿不到页面里的 preload 与 boot 数据），
		 * 所以由页面当查询参数带上去；Host 只把它们当字符串拼进文本，不解析、不回写。
		 * @returns 请求路径
		 */
		function diagnoseUrl() {
			const params = new URLSearchParams();
			params.set('shell', shellName());
			const remote = remoteOf();
			if (remote !== undefined) params.set('remote', remote);
			const version = dshVersion();
			if (version !== undefined) params.set('dsh', version);
			return `${api(DIAGNOSE_ROUTE)}?${params.toString()}`;
		}

		/** 沿路径取值。 */
		function pathValue(object, path) {
			let node = object;
			for (const key of path) {
				if (node === null || typeof node !== 'object') return undefined;
				node = node[key];
			}
			return node;
		}

		/** 盘符路径 / UNC 路径。只重写这两种写法，POSIX 与相对路径原样留着。 */
		const WINDOWS_PATH = /^[a-z]:[\\/]/i;
		const UNC_PATH = /^[\\/]{2}/;

		/**
		 * 平台描述里的路径风格。`describe` 给的是 `{ os, pathStyle }`；拿不到时按 Windows 处理，
		 * 不猜。
		 * @param platform - describe 给的 `{ os, pathStyle }`，或平台名
		 * @returns {'windows'|'posix'}
		 */
		function pathStyleOf(platform) {
			if (typeof platform === 'string') return platform === 'win32' ? 'windows' : 'posix';
			return platform?.pathStyle === 'posix' ? 'posix' : 'windows';
		}

		/**
		 * 把一个路径草稿改写成标准写法：盘符大写、只用 `\`、去掉多余与末尾的分隔符。
		 *
		 * 只在 Windows 风格上改写，只认 `D:\` / `D:/` 与 `\\server\share`；`/home/me` 换个分隔符只会
		 * 造出一个不存在的路径。空格、中文、`~` 都不动：前者 Windows 允许、宿主按值传不经过 shell，
		 * 后者由 Host 在使用点展开；保存时页面把 Host 解析后的绝对路径写回。
		 * @param text - 输入框里的路径
		 * @param platform - describe 给的 `{ os, pathStyle }`
		 * @returns 标准写法；空串仍是空串
		 */
		function normalizePath(text, platform) {
			const trimmed = String(text ?? '').trim();
			if (trimmed === '') return '';
			if (pathStyleOf(platform) !== 'windows') return trimmed;
			if (!WINDOWS_PATH.test(trimmed) && !UNC_PATH.test(trimmed)) return trimmed;
			const unc = UNC_PATH.test(trimmed);
			let value = trimmed.replace(/\//g, '\\').replace(/\\{2,}/g, '\\');
			// 折叠分隔符会把 UNC 开头的两个也压成一个，这里补回来。
			if (unc) value = `\\${value}`;
			if (/^[a-z]:/.test(value)) value = `${value[0].toUpperCase()}${value.slice(1)}`;
			// 目录末尾的分隔符没有信息量；盘符根 `D:\` 只有三个字符，留着。
			if (value.length > 3 && value.endsWith('\\')) value = value.replace(/\\+$/, '');
			return value;
		}

		/**
		 * 分号列表的同一个改写；空项丢掉（它们本来就会被 verifyQuery 跳过）。
		 * @param text - 分号分隔的目录列表
		 * @param platform - describe 给的 `{ os, pathStyle }`
		 * @returns 标准写法，分号分隔
		 */
		function normalizePaths(text, platform) {
			return String(text ?? '')
				.split(';')
				.map((value) => normalizePath(value, platform))
				.filter((value) => value !== '')
				.join(';');
		}

		/**
		 * 保存前把带路径语义的草稿改写成标准写法。
		 * @param staged - 路径键到草稿
		 * @param fields - 路径键到 describe 字段
		 * @param platform - describe 给的 `{ os, pathStyle }`
		 * @returns 改写后的草稿，以及是否真的改动了
		 */
		function normalizeStaged(staged, fields, platform) {
			let changed = false;
			const next = {};
			for (const [key, entry] of Object.entries(staged)) {
				const field = fields.get(key);
				if (entry.op !== 'set' || field === undefined) {
					next[key] = entry;
					continue;
				}
				const text = String(entry.text);
				const normalized = field.verifyPath === true
					? normalizePath(text, platform)
					: field.verifyDir === true ? normalizePaths(text, platform) : text;
				if (normalized === text) {
					next[key] = entry;
					continue;
				}
				changed = true;
				next[key] = { ...entry, text: normalized };
			}
			return { next, changed };
		}

		/**
		 * 一个字段的草稿要翻成哪些查询参数。
		 *
		 * 保存前的整表校验、失焦时的单字段校验、测试连接都走这里：参数名与拆分规则只写一遍。
		 * @param field - describe 给的字段
		 * @param text - 输入框里的值
		 * @param platform - describe 给的 `{ os, pathStyle }`
		 * @returns 参数名到值的列表；不可校验或空值时为空
		 */
		function draftEntries(field, text, platform) {
			const value = String(text ?? '').trim();
			if (value === '') return [];
			if (field.probeEndpoint === true) return [[DRAFT_PARAM, value]];
			if (field.verifyPath === true) return [[DRAFT_PATH_PARAM, normalizePath(value, platform)]];
			if (field.verifyDir === true) {
				// `allRoots` 是分号列表：每个目录单独校验，空项跳过。
				return normalizePaths(value, platform).split(';').filter(Boolean).map((dir) => [DRAFT_DIR_PARAM, dir]);
			}
			return [];
		}

		/**
		 * 一次保存要交给 Host 校验的草稿，按发送顺序列出。
		 *
		 * 顺序是回填的依据：Host 按同样的顺序回答每个目录的规范写法（磁盘上的真实大小写），所以
		 * 查询串与回填都从这份清单来，不能各算一遍。
		 * @param staged - 路径键到草稿
		 * @param fields - 路径键到 describe 字段
		 * @param platform - describe 给的 `{ os, pathStyle }`
		 * @returns 每一项的路径键、种类（endpoint/path/dir）、规范后的值
		 */
		function draftPlan(staged, fields, platform) {
			const plan = [];
			for (const [key, entry] of Object.entries(staged)) {
				if (entry.op !== 'set') continue;
				const field = fields.get(key);
				if (field === undefined) continue;
				const entries = draftEntries(field, entry.text, platform);
				if (entries.length === 0) continue;
				const kind = field.probeEndpoint === true ? 'endpoint' : field.verifyPath === true ? 'path' : 'dir';
				const values = entries.map(([, value]) => value);
				plan.push({
					key,
					kind,
					text: kind === 'dir' ? values.join(';') : values[0],
					dirs: kind === 'dir' ? values : [],
					entries,
				});
			}
			return plan;
		}

		/**
		 * 保存前要交给 Host 校验的草稿查询串。
		 *
		 * 只有能安全校验的字段进得来：地址（Host 用草稿探测）、`es.exe` 路径与目录（Host 只查存在，
		 * 绝不启动）。没有可校验字段时返回空串，保存就不必先多发一次请求。
		 * @param staged - 路径键到草稿
		 * @param fields - 路径键到 describe 字段
		 * @param platform - describe 给的 `{ os, pathStyle }`
		 * @returns 查询串（不含 `?`），或空串
		 */
		function verifyQuery(staged, fields, platform) {
			const params = new URLSearchParams();
			for (const item of draftPlan(staged, fields, platform)) {
				for (const [name, value] of item.entries) params.append(name, value);
			}
			return params.toString();
		}

		/**
		 * 把 Host 回来的规范写法（磁盘上的真实大小写、真实分隔符）写回草稿。
		 *
		 * 只改写法，不改语义：`value` 已经校验过存在，`resolved` 指向同一个文件/目录。
		 * @param draft - 规范化之后的草稿
		 * @param fields - 路径键到 describe 字段
		 * @param drafts - status 路由回答里的 `drafts`
		 * @param platform - describe 给的 `{ os, pathStyle }`
		 * @returns 改写后的草稿；没有可回填的值时原样返回
		 */
		function applyCanonical(draft, fields, drafts, platform) {
			if (drafts === undefined || drafts === null) return draft;
			const plan = draftPlan(draft, fields, platform);
			let cursor = 0;
			let changed = false;
			const next = { ...draft };
			for (const item of plan) {
				if (item.kind === 'path') {
					const value = drafts.esPath;
					if (typeof value !== 'string' || value === '' || value === item.text) continue;
					next[item.key] = { ...next[item.key], text: value };
					changed = true;
					continue;
				}
				if (item.kind !== 'dir') continue;
				const slice = (drafts.dirs ?? []).slice(cursor, cursor + item.dirs.length);
				cursor += item.dirs.length;
				if (slice.length !== item.dirs.length) continue;
				const joined = slice.join(';');
				if (joined === item.text) continue;
				next[item.key] = { ...next[item.key], text: joined };
				changed = true;
			}
			return changed ? next : draft;
		}

		/**
		 * 从探测结果里取「要写回某个字段的值」。
		 * @param probed - status 路由的回答
		 * @param from - 点分路径，如 `everything.path`
		 * @returns 非空字符串，或 undefined
		 */
		function fillValue(probed, from) {
			let node = probed;
			for (const key of String(from ?? '').split('.')) {
				if (node === null || typeof node !== 'object') return undefined;
				node = node[key];
			}
			return typeof node === 'string' && node !== '' ? node : undefined;
		}

		/**
		 * 一次保存提交的原子操作列表。清空的字段是 `unset`，回落到 profile 层，而不是钉一个
		 * 空覆盖值。
		 * @param staged - 路径键到 `{ op: 'set', text }` 或 `{ op: 'unset' }`
		 * @returns 保存提交的操作
		 */
		function operations(staged) {
			return Object.entries(staged).map(([key, entry]) => {
				if (entry.op === 'unset') return { op: 'unset', path: key.split('.') };
				return { op: 'set', path: key.split('.'), value: entry.numeric === true ? Number(entry.text) : entry.text };
			});
		}

		/**
		 * 值是否是本机 `http(s)` 地址——Host 只接受这种形状，所以字段先拒绝同一批值。
		 * @param value - 候选地址
		 * @returns 本机 `http(s)` 地址时为 true
		 */
		function isLoopbackUrl(value) {
			let parsed;
			try {
				parsed = new URL(String(value));
			} catch {
				return false;
			}
			if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
			const host = parsed.hostname.replace(/^\[|\]$/g, '');
			return LOOPBACK_HOSTS.includes(host);
		}

		/**
		 * 已保存的值该落在那一段上。
		 *
		 * profile 里可能还写着 `utf8`（或 `gb18030`）这类任意 `TextDecoder` 标签，要落到正确的
		 * 那一段，而不是显示成 GBK、再在保存时把值改写。别名表由 Host 的 describe 给。
		 * @param field - describe 给的字段描述
		 * @param value - 已保存的值
		 * @returns 选中的 choice 值
		 */
		function choiceValue(field, value) {
			const normalize = (raw) => String(raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
			const key = normalize(value);
			const exact = field.choices.find((choice) => normalize(choice.value) === key);
			if (exact !== undefined) return exact.value;
			const alias = field.aliases === undefined ? undefined : field.aliases[key];
			return alias === undefined ? field.choices[0].value : alias;
		}

		/**
		 * 保存会被拒绝的第一个草稿字段。
		 *
		 * 只管「不借助文件系统就能判」的那些：整数范围在这里挡，地址留到失焦或保存前的 Host
		 * 校验（`isLoopbackUrl` 判得了形状，但把红字提前到每敲一个字符就跳出来只会烦人）。
		 * @param staged - 路径键到草稿
		 * @param fields - 路径键到 describe 字段
		 * @returns 路径键；全部可接受时 undefined
		 */
		function invalidField(staged, fields) {
			for (const [key, entry] of Object.entries(staged)) {
				if (entry.op === 'unset') continue;
				const field = fields.get(key);
				if (field === undefined) continue;
				if (field.type === 'count') {
					const value = Number(entry.text);
					if (!Number.isInteger(value) || value < 1 || value > field.max) return key;
				}
			}
			return undefined;
		}

		/**
		 * 探测结果：一行一个后端，通过的带版本，失败的不带错误码——修法比错误码有用。
		 *
		 * 遍历路由给的 `engines`，不点名任何后端：加一个后端时这里不用改，只要字典里有
		 * `status.<id>.*` 与 `fix.<id>.*`（这两组键由 `test/client.test.js` 检查）。
		 * @param t - 字典查找
		 * @param body - 路由的 JSON 回答
		 * @returns 每个后端的状态行与（可选的）修法
		 */
		function probeResult(t, body) {
			return Object.entries(body?.engines ?? {}).map(([engine, status]) => ({
				key: engine,
				text: status?.ok
					? `${t(`status.${engine}.ok`)}${status.version ? ` · ${status.version}` : ''}`
					: t(statusLineKey(engine, status ?? {})),
				fix: status?.ok ? undefined : cardGuidance(t, { ...status, engine }),
			}));
		}

		/**
		 * 失败项那行标题的键：超时不是「不可达」，两种失败要分开说。
		 * @param engine - 后端名
		 * @param status - 探测结果（带 `code`）
		 * @returns 字典键
		 */
		function statusLineKey(engine, status) {
			return String(status?.code ?? '').endsWith('_TIMEOUT') ? `status.${engine}.timeout` : `status.${engine}.down`;
		}

		/**
		 * 一行修法的内容：正文，或者「正文 + 一个链接」。
		 *
		 * `link` 存在时只把那一小段渲染成链接；`href` 是整句都可点的旧形态（下载页那条）。
		 * @param fix - `{ text, href?, link? }`
		 * @returns 可以放进 `span` 的子节点
		 */
		function fixContent(fix) {
			if (fix.link === undefined) {
				return fix.href === undefined
					? fix.text
					: h('a', { href: fix.href, target: '_blank', rel: 'noreferrer noopener', style: LINK_STYLE }, fix.text);
			}
			return [
				fix.text,
				h('a', {
					key: 'link',
					href: fix.link.href,
					target: '_blank',
					rel: 'noreferrer noopener',
					style: LINK_STYLE,
				}, fix.link.text),
			];
		}

		/**
		 * 一个小节：小标题、可选的后端选择器、官方网格上的字段，以及网格下的附加块。
		 * @param props - 标题、标题 id、选择器、网格样式、字段与页脚
		 * @returns 小节元素
		 */
		function Section(props) {
			return h('section', { style: SECTION_STYLE, 'aria-labelledby': props.id },
				h('h3', { id: props.id, style: H3_STYLE }, props.title),
				props.header === undefined ? null : props.header,
				h('div', { style: props.grid }, props.children),
				props.footer === undefined ? null : props.footer,
			);
		}

		/** 单选组里能移动焦点的键。 */
		const WALK_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];

		/**
		 * 走一步的方向键落点：跳过禁用项、两端回绕，Home/End 跳到首尾。
		 * @param options - 选项（`{value, disabled?}`）
		 * @param from - 当前选中的值
		 * @param key - 按下的方向键
		 * @returns 落点选项；没有可选项时为 undefined
		 */
		function nextChoice(options, from, key) {
			const enabled = options.filter((option) => option.disabled !== true);
			if (enabled.length === 0) return undefined;
			if (key === 'Home') return enabled[0];
			if (key === 'End') return enabled[enabled.length - 1];
			const step = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
			const at = enabled.findIndex((option) => option.value === from);
			const start = at === -1 ? 0 : at;
			return enabled[((start + step) % enabled.length + enabled.length) % enabled.length];
		}

		/**
		 * 选项组：自绘的分段选择器。
		 *
		 * 宿主的 `SegmentedControl` 是等宽网格加 `white-space: nowrap`，既不给省略也不换行：
		 * 四个会被翻译拉长的标签只分到 ~200px，俄语的「Текущее рабочее пространство」有 240px，
		 * 直接压到相邻项和选中高亮上。这里换成内容定宽、可换行的按钮组，换行而不是截断。
		 *
		 * 用 radiogroup 而不是宿主的 tablist：这些选项背后没有面板，单选组才是「多选一」。
		 */
		function ChoiceGroup(props) {
			const { id, value, options, onChange, disabled, labelledBy } = props;
			const [hovered, setHovered] = useState(undefined);
			const choose = (next) => { if (next !== value) onChange(next); };
			const onKeyDown = (event) => {
				if (disabled === true || !WALK_KEYS.includes(event.key)) return;
				const target = nextChoice(options, value, event.key);
				if (target === undefined) return;
				event.preventDefault();
				choose(target.value);
				// 选中项变了之后 DOM 还是这批按钮（靠 key 复用），所以直接把焦点交给落点，
				// 不用等一次 effect。
				const buttons = event.currentTarget.querySelectorAll('[role="radio"]');
				buttons[options.indexOf(target)]?.focus();
			};
			return h('div', {
				role: 'radiogroup',
				'aria-labelledby': labelledBy ?? `${id}-label`,
				style: CHOICE_GROUP_STYLE,
				onKeyDown,
			}, options.map((option) => {
				const active = option.value === value;
				const locked = disabled === true || option.disabled === true;
				return h('button', {
					key: option.value,
					id: `${id}-${option.value}`,
					type: 'button',
					role: 'radio',
					'aria-checked': active,
					tabIndex: active ? 0 : -1,
					disabled: locked,
					title: option.title,
					onClick: () => { choose(option.value); },
					onMouseEnter: () => { setHovered(option.value); },
					onMouseLeave: () => { setHovered(undefined); },
					style: choiceItemStyle(active, hovered === option.value, locked),
				}, option.label);
			}));
		}

		/**
		 * 多选一字段。取值集合是封闭的，所以用控件而不是文本框——文本框会让用户敲出一个
		 * 静默回退到误值。
		 */
		function ChoiceField(props) {
			const { t, field, id, value, invalid, disabled, onEdit } = props;
			const label = t(field.labelKey);
			const options = field.choices.map((choice) => ({
				value: choice.value,
				label: choice.labelKey === undefined ? String(choice.value) : t(choice.labelKey),
			}));
			return h('div', { style: { minWidth: 0 } },
				h('div', { style: ROW_STYLE },
					h('span', { id: `${id}-label`, style: LABEL_STYLE }, label),
				),
				h('div', { style: { marginTop: '6px' } },
					h(ChoiceGroup, {
						id,
						value: choiceValue(field, value),
						options,
						onChange: onEdit,
						disabled,
					}),
				),
				h('p', { style: HINT_STYLE }, t(field.hintKey)),
				invalid ? h('p', { role: 'alert', style: HINT_STYLE }, t('error.invalidValue')) : null,
			);
		}

		/**
		 * 布尔字段。开关是页面自己画的：状态只由 `aria-checked` 决定，视觉与读屏读到的不会打架。
		 */
		function FlagField(props) {
			const { t, field, id, value, disabled, onEdit } = props;
			const label = t(field.labelKey);
			const checked = value === true;
			return h('div', { style: { minWidth: 0 } },
				h('div', { style: ROW_STYLE },
					h('span', { style: LABEL_STYLE }, label),
					switchNode({
						id,
						checked,
						label,
						disabled,
						onChange: (next) => { onEdit(next === true); },
					}),
				),
				h('p', { style: HINT_STYLE }, t(field.hintKey)),
			);
		}

		/**
		 * 宿主给页面的设置表单。
		 *
		 * @typedef {object} SettingsForm
		 * @property {{value: object, user: object, writable: boolean}} state - 当前生效值、用户层与可写性
		 * @property {(ops: Array<object>) => Promise<boolean>} mutate - 原子写入；true 表示落盘
		 */

		/**
		 * 同一时刻开着的那个弹窗。用联合而不是几个布尔：一次只能有一个，且每个的正文与按钮都不同。
		 *
		 * @typedef {{kind: 'reset'}
		 *   | {kind: 'save-anyway', message: string}
		 *   | {kind: 'blocked', message: string}
		 *   | {kind: 'probe', field: object}} Dialog
		 */

		/**
		 * 两种表面共用的配置表单。
		 * @param {{t: Function, form: SettingsForm|undefined, view: 'page'|'summary'}} props - 语言、视图与配置表单
		 * @returns 页面的 React 节点
		 */
		function ConfigPage(props) {
			const { t, form, view } = props;
			const [staged, setStaged] = useState({});
			const [saving, setSaving] = useState(false);
			const [failed, setFailed] = useState(false);
			// 探测：idle → running → done / rejected（地址被拒）/ path-missing（es.exe 不在）/
			// path-not-file（es.exe 位置上是个目录）/ failed。
			const [probe, setProbe] = useState({ status: 'idle' });
			const [described, setDescribed] = useState({ status: 'idle' });
			const [reload, setReload] = useState(0);
			// 保存前校验：idle → running → idle / failed。失败时由弹窗问一次「仍然保存」。
			const [check, setCheck] = useState({ status: 'idle' });
			// 统一重置：idle → running → done / failed。
			const [resetState, setResetState] = useState({ status: 'idle' });
			// 开着的弹窗：{ kind: 'reset' }、{ kind: 'save-anyway', message }、
			// { kind: 'blocked', message } 或 { kind: 'probe', field }。
			/** @type {[Dialog|null, (next: Dialog|null) => void]} */
			const [dialog, setDialog] = useState(null);
			// 失焦校验的结论：路径键 → 'missing' | 'not-file' | 'not-dir' | 'bad-url'。值一改就清掉。
			const [pathChecks, setPathChecks] = useState({});
			// 诊断文本：idle → loading → done / failed。每次点开都现取，不缓存。
			const [diagnose, setDiagnose] = useState({ status: 'idle' });
			// 列数由宽度决定：656px 以下一列，以上两列，两列时每列 1fr（全屏就是 2×542）。
			const [wide, setWide] = useState(true);

			useEffect(() => {
				if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
				const query = window.matchMedia(WIDE_QUERY);
				setWide(query.matches);
				const onChange = (event) => setWide(event.matches);
				query.addEventListener('change', onChange);
				return () => query.removeEventListener('change', onChange);
			}, []);

			// 草稿只在 page 视图里有意义。切到 summary 时组件并没有卸载，所以要在 view 变化时
			// 主动清掉；否则再切回来会看到上一次没保存的值。只靠卸载时清理没用——state 本来
			// 就会跟着组件一起消失。
			useEffect(() => {
				if (view === 'page') return undefined;
				setStaged({});
				setPathChecks({});
				return undefined;
			}, [view]);

			// 后端描述只在页面视图里取；拿不到就显示一行可重试的提示，而不是空白表单。
			//
			// 依赖数组里只能放「什么时候该重取」的因素（视图、重试次数），绝不能放结果状态：
			// 一旦 status 进了依赖，effect 里那句「标记为读取中」会立刻触发一次 cleanup，把本次
			// 请求的 live 置 false，于是请求回来时被丢掉，页面就永远停在「正在读取后端列表…」。
			useEffect(() => {
				if (view !== 'page') return undefined;
				let live = true;
				fetch(describeUrl(), { cache: 'no-store' })
					.then(async (response) => {
						if (!response.ok) {
							// 500 的 body 里有原因（例如补写失败），比一句 HTTP 状态码有用。
							const body = await response.json().catch(() => undefined);
							throw new Error(body?.message ?? `HTTP ${response.status}`);
						}
						return response.json();
					})
					.then((body) => {
						if (live) setDescribed({ status: 'done', body });
					})
					.catch((error) => {
						if (!live) return;
						setDescribed({ status: 'failed', message: error instanceof Error ? error.message : String(error) });
					});
				return () => {
					live = false;
				};
			}, [view, reload]);

			// 摘要渲染拿不到 form，所以它不能假装持有值状态。
			if (view === 'summary') return h('span', null, t('description'));
			// 没有设置命名空间的部署：只说一行，别画一张写了也不生效的表单。
			if (form === undefined) return h('p', { role: 'status', style: HINT_STYLE }, t('deploy.unavailable'));

			const values = form?.state.value ?? {};
			const writable = form?.state.writable ?? false;
			const sections = described.status === 'done' ? described.body.sections ?? [] : [];
			const resetInfo = described.status === 'done' ? described.body.reset : undefined;
			// 路径改写的平台：Host 说它跑在哪种写法上，页面照做；拿不到时按 Windows 处理。
			const platform = described.status === 'done' ? described.body.platform : undefined;
			// 所有后端的所有字段，按路径键索引：校验和取值都要用它，不能只看当前选中后端的。
			const fields = new Map();
			for (const section of sections) {
				for (const field of section.fields ?? []) fields.set(pathKey(field.path), field);
			}
			const invalid = invalidField(staged, fields);
			const dirty = Object.keys(staged).length > 0;
			const busy = saving || probe.status === 'running' || check.status === 'running' || resetState.status === 'running';
			const disabled = !writable || busy;

			const edit = (path, text, numeric) => {
				const key = pathKey(path);
				// 清空 = unset（回落到 profile 层或默认值），不是写一个空覆盖值把 profile 挡住。
				const cleared = String(text ?? '').trim() === '';
				setStaged((previous) => ({
					...previous,
					[key]: cleared ? { op: 'unset' } : { op: 'set', text, numeric: numeric === true },
				}));
				// 草稿一变，上一次的「仍然保存」、校验结论、失焦结论与开着的弹窗就都过期了。
				setCheck({ status: 'idle' });
				setResetState({ status: 'idle' });
				setDialog(null);
				clearPathCheck(key);
			};
			const valueOf = (path) => {
				const entry = staged[pathKey(path)];
				if (entry === undefined) return pathValue(values, path);
				// 清空的字段显示成空串——别把已保存的值弹回输入框，那会让「清空」看起来没生效。
				return entry.op === 'unset' ? '' : entry.text;
			};
			// 选中的后端：草稿优先，空值回落到 describe 的第一个后端。
			const backendOf = (section) => {
				if (section.backendPath === undefined) return undefined;
				const value = String(valueOf(section.backendPath) ?? '');
				if (value !== '') return value;
				return section.backends?.[0]?.name;
			};
			const visibleFields = (section) => (section.fields ?? [])
				.filter((field) => field.backend === undefined || field.backend === backendOf(section));

			const clearPathCheck = (key) => {
				setPathChecks((previous) => {
					if (previous[key] === undefined) return previous;
					const next = { ...previous };
					delete next[key];
					return next;
				});
			};

			/**
			 * 失焦时判一次这个字段：路径问 Host 还在不在，地址在本地判形状。
			 *
			 * 边打字边校验会在半截值上一直报错，所以只在这里做；路径那条请求带 `checkOnly`，
			 * 不花一次 es.exe 启动。取不到答案（网络失败）时不标红——那是 Host 的问题，不是值的问题。
			 * @param field - describe 给的字段
			 */
			const checkField = async (field) => {
				const key = pathKey(field.path);
				const text = String(valueOf(field.path) ?? '').trim();
				if (field.localUrl === true) {
					if (text === '' || isLoopbackUrl(text)) clearPathCheck(key);
					else setPathChecks((previous) => ({ ...previous, [key]: 'bad-url' }));
					return;
				}
				const entries = draftEntries(field, text, platform);
				if (entries.length === 0) {
					clearPathCheck(key);
					return;
				}
				const params = new URLSearchParams();
				for (const [name, value] of entries) params.append(name, value);
				params.set(CHECK_ONLY_PARAM, '1');
				let reason;
				try {
					const response = await fetch(`${api(STATUS_ROUTE)}?${params}`, { cache: 'no-store' });
					if (response.ok) {
						clearPathCheck(key);
						return;
					}
					const body = await response.json().catch(() => undefined);
					reason = body?.code === 'ES_PATH_NOT_FILE' ? 'not-file'
						: body?.code === 'DIR_NOT_DIRECTORY' ? 'not-dir' : 'missing';
				} catch {
					return;
				}
				setPathChecks((previous) => ({ ...previous, [key]: reason }));
			};

			// 字段原件用 `.field + .field` 画分隔线，直接进网格会在格子里画一条半宽横线。
			// 所以每个字段都包一层普通 div，官方 subagent 页也是这么做的。失焦挂在这一层上：
			// 原件没有 onBlur 入参，而 focusout 会从输入框冒到这里。
			//
			// `full` 的字段横跨整行，就不该再套 560px 上限：4 个选项的控件在 560 里必然换行，
			// 整行才装得下（`full` 只有一个字段用它，网格本身限宽 1100）。
			const cell = (field) => h('div', {
				key: pathKey(field.path),
				style: field.full === true
					? { ...CELL_STYLE, maxWidth: '100%', gridColumn: '1 / -1' }
					: CELL_STYLE,
				onBlur: () => { void checkField(field); },
			}, fieldNode(field));

			/** 失焦结论 → 红字文案。 */
			const invalidCopy = (field, reason) => {
				if (reason === 'not-file') return t('error.invalidNotFile');
				if (reason === 'not-dir') return t('error.invalidNotDir');
				if (reason === 'bad-url') return t('error.invalidLocal');
				if (field.verifyPath === true) return t('error.invalidFile');
				if (field.verifyDir === true) return t('error.invalidDir');
				return t('error.invalidValue');
			};

			// 字段上不挂徽标与重置：这个插件只有一个写入面，逐行标「本页设置」没有信息量；
			// 回默认值交给描述下方那个统一按钮，那里能一次说清会动到什么。
			//
			// `id` 与 `label` 是可访问名：`valueField` 画成 `<label for=id>` + `<input id>`，少一个
			// 浏览器就报「表单字段没有标签」，所以两个都必须非空，`id` 还必须在本页唯一。
			const textField = (field) => {
				const key = pathKey(field.path);
				// 失焦校验的结论与整数越界共用 invalid：说明会换成这行红字。
				const reason = pathChecks[key];
				const invalidLabel = invalid === key ? t('error.invalidNumber') : invalidCopy(field, reason);
				return valueField({
					key,
					id: `plugin-config-local-search-${key}`,
					label: t(field.labelKey),
					hint: t(field.hintKey),
					text: String(valueOf(field.path) ?? ''),
					invalid: reason !== undefined || invalid === key,
					invalidLabel,
					disabled,
					numeric: field.type === 'count',
					onEdit: (next) => edit(field.path, next, field.type === 'count'),
				});
			};

			const fieldNode = (field) => {
				const key = pathKey(field.path);
				if (field.type === 'choice') {
					return h(ChoiceField, {
						key,
						t,
						field,
						id: `plugin-config-local-search-${key}`,
						value: valueOf(field.path),
						invalid: invalid === key,
						disabled,
						onEdit: (next) => edit(field.path, next, false),
					});
				}
				if (field.type === 'flag') {
					return h(FlagField, {
						key,
						t,
						field,
						id: `plugin-config-local-search-${key}`,
						value: valueOf(field.path),
						disabled,
						onEdit: (next) => edit(field.path, next, false),
					});
				}
				return textField(field);
			};

			/**
			 * 保存前问一次 Host：草稿里的地址能通、`es.exe` 路径真的存在。
			 *
			 * 校验只覆盖「能安全校验」的字段（Host 侧不 spawn 任何草稿路径）。返回 ok 就直接写；
			 * 失败时不写，只把结论挂出来。
			 *
			 * `hard` 区分两种失败：400（路径上没有文件 / 目录不存在 / 地址被拒）是值本身错了，
			 * 没有「稍后会好」的可能，给不出「仍然保存」；引擎不可用与请求失败是暂时的，可以强行保存。
			 * @returns 校验结论、是否硬错，与失败文案
			 */
			const verify = async (draft) => {
				const query = verifyQuery(draft, fields, platform);
				if (query === '') return { ok: true };
				setCheck({ status: 'running' });
				let body;
				let response;
				try {
					response = await fetch(`${api(STATUS_ROUTE)}?${query}`, { cache: 'no-store' });
					body = await response.json().catch(() => undefined);
				} catch (error) {
					return { ok: false, reason: `${t('error.testFailed')}: ${error instanceof Error ? error.message : String(error)}` };
				}
				if (response.status === 400) {
					const reason = body?.code === 'ES_PATH_REJECTED' ? t('error.pathMissing')
						: body?.code === 'ES_PATH_NOT_FILE' ? t('error.pathNotFile')
							: body?.code === 'DIR_REJECTED' ? t('error.dirMissing')
								: body?.code === 'DIR_NOT_DIRECTORY' ? t('error.dirNotDir') : t('error.endpointInvalid');
					return { ok: false, hard: true, reason };
				}
				if (!response.ok) return { ok: false, reason: `${t('error.testFailed')}: HTTP ${response.status}` };
				if (body?.ok === true) return { ok: true, drafts: body.drafts };
				const down = Object.entries(body?.engines ?? {})
					.filter(([, status]) => status?.ok === false)
					.map(([engine, status]) => t(statusLineKey(engine, status)));
				return { ok: false, reason: `${t('error.engineDown')}${down.join(t('punct.listSeparator'))}` };
			};

			/**
			 * 重置的原子写入：清掉引擎与上限，再按探测结果把 esPath 与 Anytxt 地址填回去。
			 *
			 * 它就是「把首用自动配置重跑一遍」。`scopes` 不在清空列表里（那是手填的机器路径）。
			 */
			const writeReset = async () => {
				if (form === undefined || resetInfo === undefined) return;
				setResetState({ status: 'running' });
				let probed;
				try {
					const response = await fetch(statusUrl(''), { cache: 'no-store' });
					probed = response.ok ? await response.json() : undefined;
				} catch {
					probed = undefined;
				}
				const ops = (resetInfo.clear ?? []).map((path) => ({ op: 'unset', path }));
				for (const fill of resetInfo.fills ?? []) {
					const value = fillValue(probed, fill.from);
					if (value === undefined) continue;
					// 探到的值与默认一致就不写：写一条等于默认的覆盖，只会让 profile 变脏。
					if (fill.default !== undefined && String(value) === String(fill.default)) continue;
					ops.push({ op: 'set', path: fill.path, value });
				}
				if (resetInfo.marker !== undefined) ops.push({ op: 'set', path: resetInfo.marker, value: true });
				let landed = false;
				try {
					landed = await form.mutate(ops);
				} catch {
					landed = false;
				}
				if (landed) {
					setStaged({});
					setPathChecks({});
				}
				setResetState({ status: landed ? 'done' : 'failed' });
			};

			/**
			 * 重置按钮：只负责开确认弹窗。真写由弹窗里的确认触发。
			 */
			const runReset = () => {
				if (form === undefined || busy || resetInfo === undefined) return;
				setDialog({ kind: 'reset' });
			};

			/**
			 * @param force - 用户在弹窗里选了「仍然保存」，跳过这次校验直接写
			 */
			const save = async (force) => {
				if (form === undefined || busy || !dirty || invalid !== undefined) return;
				// 路径先改成标准写法再校验、再写：`d:/alpha/` 落盘的是 `D:\alpha`，草稿也跟着更新，
				// 所以用户看到的就是存进去的样子。
				const { next: normalized, changed } = normalizeStaged(staged, fields, platform);
				let draft = normalized;
				if (changed) setStaged(draft);
				if (force !== true) {
					const result = await verify(draft);
					if (!result.ok) {
						// 校验的 running 必须在这里收掉：它会算进 `busy`，否则接下来的写入会被自己挡住。
						setCheck({ status: 'idle' });
						setDialog(result.hard === true
							? { kind: 'blocked', message: `${result.reason}${t('punct.fullStop')}` }
							: { kind: 'save-anyway', message: `${result.reason}${t('punct.fullStop')}` });
						return;
					}
					// Host 会把草稿解析成磁盘上的真实写法（`d:/alpha` → `D:\Alpha`），回填后再落盘。
					const canonical = applyCanonical(draft, fields, result.drafts, platform);
					if (canonical !== draft) {
						draft = canonical;
						setStaged(draft);
					}
				}
				setCheck({ status: 'idle' });
				setDialog(null);
				setSaving(true);
				setFailed(false);
				let landed = false;
				try {
					// 不显式带 revision：表单会用它知道的最新 revision 圈住这次写入，所以这个保存
					// 不会因为读到的是旧值而被判过期。
					landed = await form.mutate(operations(draft));
				} catch {
					landed = false;
				}
				setSaving(false);
				if (landed) {
					setStaged({});
					setPathChecks({});
				} else {
					setFailed(true);
				}
			};

			/** 输入框里的 `es.exe` 路径；空串表示用已保存的（或自动查找）。 */
			const esPathDraft = () => {
				for (const field of fields.values()) {
					if (field.verifyPath !== true) continue;
					const entries = draftEntries(field, valueOf(field.path), platform);
					return entries.length === 0 ? '' : entries[0][1];
				}
				return '';
			};

			const runProbe = async (field) => {
				if (probe.status === 'running') return;
				setProbe({ status: 'running' });
				const target = String(valueOf(field.path) ?? '').trim();
				try {
					// 连输入框里的 `es.exe` 路径一起交给 Host：它只查存在性，所以路径打错时这次
					// 测试会直接报出来，而不是拿已保存的那个（或自动找到的那个）报「正常」。
					const response = await fetch(statusUrl(target, esPathDraft()), { cache: 'no-store' });
					const body = await response.json().catch(() => undefined);
					if (response.status === 400) {
						if (body?.code === 'ANYTXT_URL_REJECTED') {
							setProbe({ status: 'rejected' });
							return;
						}
						// 路径的两种拒绝要分开说：不存在与「是个目录」是两种改法。
						if (body?.code === 'ES_PATH_REJECTED') {
							setProbe({ status: 'path-missing' });
							return;
						}
						if (body?.code === 'ES_PATH_NOT_FILE') {
							setProbe({ status: 'path-not-file' });
							return;
						}
					}
					if (!response.ok) throw new Error(`HTTP ${response.status}`);
					setProbe({ status: 'done', body });
				} catch (error) {
					setProbe({ status: 'failed', message: error instanceof Error ? error.message : String(error) });
				}
			};

			/**
			 * 测试按钮：开弹窗并立刻探一次；结论始终放进弹窗。
			 * @param field - 带 `probeEndpoint` 的那个字段
			 */
			const openProbe = (field) => {
				setDialog({ kind: 'probe', field });
				void runProbe(field);
			};

			/**
			 * 探测的单行结论：被拒的草稿、请求失败。
			 *
			 * 放进弹窗的 `description`，字号与「重置」「仍要保存？」的正文一致；探测跑完时没有
			 * 单行结论（那时正文是列表）。
			 * @returns 一行文字；没有时为 undefined
			 */
			const probeMessage = () => {
				if (probe.status === 'path-missing') return `${t('error.pathMissing')}${t('punct.fullStop')}`;
				if (probe.status === 'path-not-file') return `${t('error.pathNotFile')}${t('punct.fullStop')}`;
				if (probe.status === 'rejected') return t('error.testLocalOnly');
				if (probe.status === 'failed') return `${t('error.testFailed')}${t('punct.colon')}${probe.message}${t('punct.fullStop')}`;
				return undefined;
			};

			/**
			 * 探测结果的列表：每个引擎一行，失败的那行下面再挂一句可照做的修法。
			 * @returns 列表节点；探测没跑完时为空数组
			 */
			const probeBody = () => {
				if (probe.status !== 'done') return [];
				const rows = probeResult(t, probe.body);
				return [h('ul', { key: 'status', style: PROBE_LIST_STYLE }, rows.map((row) => h('li', {
					key: row.key,
					style: PROBE_ITEM_STYLE,
				},
					h('span', null, row.text),
					row.fix === undefined ? null : h('span', { key: 'fix', style: PROBE_FIX_STYLE }, fixContent(row.fix)),
				)))];
			};

			// 测试按钮只出现在带 `probeEndpoint` 的字段所在小节，且紧跟其网格：它回答的是那个
			// 地址的问题，不该随页面漂移。表单脏着也可用，因为它探测的是输入框里的值；结论进弹窗。
			const probeBlock = (section) => {
				const field = visibleFields(section).find((candidate) => candidate.probeEndpoint === true);
				if (field === undefined) return undefined;
				return h('div', { key: 'probe' },
					h('div', { key: 'action', style: { marginTop: '8px' } },
						buttonNode({
							variant: 'outline',
							size: 'sm',
							disabled,
							onClick: () => { openProbe(field); },
						}, probe.status === 'running' ? t('action.testing') : t('action.test')),
					),
					h('p', { key: 'hint', style: HINT_STYLE }, t('test.hint')),
				);
			};

			/**
			 * 当前开着的那个弹窗。
			 *
			 * 用页面自己的 `Dialog`：`title` 同时是对话框的可访问名，`closeLabel` 是关闭按钮的名字。
			 * @returns 弹窗节点；没开时为 null
			 */
			const dialogNode = () => {
				if (dialog === null) return null;
				const close = () => { setDialog(null); };
				const button = (key, variant, label, onClick, extra) => buttonNode({
					key, variant, onClick, ...extra,
				}, label);
				if (dialog.kind === 'reset') {
					return h(Dialog, {
						key: 'dialog-reset',
						id: 'plugin-config-local-search-dialog-reset',
						title: t('dialog.reset.title'),
						closeLabel: t('action.close'),
						description: t('dialog.reset.hint'),
						onClose: close,
						footer: [
							button('cancel', 'outline', t('action.cancel'), close),
							// 确认即关弹窗：进度由页面上那个按钮显示（重置中…），弹窗不该盖着一页按钮。
							button('confirm', 'primary', t('action.reset'), () => {
								setDialog(null);
								void writeReset();
							}),
						],
					});
				}
				// 硬错没有「稍后会好」的可能：说清是哪个值不行，只给关闭。
				if (dialog.kind === 'blocked') {
					return h(Dialog, {
						key: 'dialog-blocked',
						id: 'plugin-config-local-search-dialog-blocked',
						title: t('dialog.blocked.title'),
						closeLabel: t('action.close'),
						description: dialog.message,
						onClose: close,
						footer: [button('close', 'primary', t('action.close'), close)],
					});
				}
				if (dialog.kind === 'save-anyway') {
					return h(Dialog, {
						key: 'dialog-save-anyway',
						id: 'plugin-config-local-search-dialog-save-anyway',
						title: t('dialog.saveAnyway.title'),
						closeLabel: t('action.close'),
						description: dialog.message,
						onClose: close,
						footer: [
							button('cancel', 'outline', t('action.cancel'), close),
							button('confirm', 'primary', t('action.saveAnyway'), () => { void save(true); }),
						],
					});
				}
				const body = probeBody();
				return h(Dialog, {
					key: 'dialog-probe',
					id: 'plugin-config-local-search-dialog-probe',
					title: t('action.test'),
					closeLabel: t('action.close'),
					// 单行结论走 description（和别的弹窗正文同一个字号），探测结果走列表。
					description: probe.status === 'running' ? t('action.testing') : probeMessage(),
					onClose: close,
					children: body.length > 0 ? h('div', { key: 'body' }, body) : undefined,
					footer: [
						button('again', 'outline', t('action.testAgain'), () => { void runProbe(dialog.field); }, { disabled: probe.status === 'running' }),
						button('close', 'primary', t('action.close'), close),
					],
				});
			};

			/**
			 * 取一份诊断文本：每次点开都现算，缓存只会骗人（用户要的是「现在」的状态）。
			 */
			const runDiagnose = async () => {
				if (diagnose.status === 'loading') return;
				setDiagnose({ status: 'loading' });
				try {
					const response = await fetch(diagnoseUrl(), { cache: 'no-store' });
					const body = await response.json().catch(() => undefined);
					if (!response.ok || typeof body?.text !== 'string') throw new Error(`HTTP ${response.status}`);
					setDiagnose({ status: 'done', text: body.text, copied: false });
				} catch (error) {
					setDiagnose({ status: 'failed', message: error instanceof Error ? error.message : String(error) });
				}
			};

			/**
			 * 复制诊断文本。被拒时不能只弹一句失败：文本还留在可选中的 textarea 里，用户手动复制。
			 */
			const copyDiagnose = async () => {
				if (typeof diagnose.text !== 'string') return;
				try {
					await navigator.clipboard.writeText(diagnose.text);
					setDiagnose((previous) => ({ ...previous, copied: true, refused: false }));
				} catch {
					setDiagnose((previous) => ({ ...previous, copied: false, refused: true }));
				}
			};

			/**
			 * 诊断提示：一句话加一个指向 issue 的链接。
			 *
			 * 按 `{issue}` 切成三段而不是在句尾拼链接：语序不同，有的语言把链接放在句中。
			 * @param t - 页面的翻译函数
			 * @returns 可以放进 `Modal` 的 `description` 的节点数组
			 */
			function diagnoseHint(t) {
				const [before, after = ''] = t('diagnose.hint').split('{issue}');
				return [
					before,
					h('a', {
						key: 'issue',
						href: ISSUES_URL,
						target: '_blank',
						rel: 'noreferrer noopener',
						style: LINK_STYLE,
					}, t('diagnose.issue')),
					after,
				];
			}

			/**
			 * 诊断弹窗：可全选的 textarea + 复制按钮。
			 * @returns 弹窗节点；没开时为 null
			 */
			const diagnoseNode = () => {
				if (diagnose.status === 'idle') return null;
				const close = () => { setDiagnose({ status: 'idle' }); };
				const button = (key, variant, label, onClick) => buttonNode({ key, variant, onClick }, label);
				const description = diagnose.status === 'loading' ? t('diagnose.loading')
					: diagnose.status === 'failed' ? `${t('diagnose.error')}${diagnose.message}`
						: diagnoseHint(t);
				const footer = diagnose.status === 'done'
					? [
						button('copy', 'primary', diagnose.copied ? t('diagnose.copied') : t('diagnose.copyAction'), () => { void copyDiagnose(); }),
						button('close', 'outline', t('action.close'), close),
					]
					: [button('close', 'primary', t('action.close'), close)];
				const body = diagnose.status !== 'done' ? undefined : h('div', { key: 'body' },
					h('textarea', {
						key: 'text',
						readOnly: true,
						value: diagnose.text,
						rows: 14,
						'aria-label': t('diagnose.title'),
						style: {
							// `width:100%` + padding + border 只有 border-box 才和弹窗正文同宽；否则右边会被
							// padding 撑出去，看着像「左侧留白、右侧贴边」。
							boxSizing: 'border-box',
							display: 'block',
							width: '100%',
							minHeight: '180px',
							resize: 'vertical',
							fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
							fontSize: '12px',
							lineHeight: '1.6',
							color: 'var(--dsw-alias-label-primary)',
							background: 'var(--dsw-alias-bg-layer-1)',
							border: '1px solid var(--dsw-alias-border-l2)',
							borderRadius: 'var(--dsw-radius-md)',
							padding: '8px 10px',
						},
						onFocus: (event) => { event.target?.select?.(); },
					}),
					diagnose.refused === true ? h('p', { key: 'refused', style: HINT_STYLE }, t('diagnose.copyFailed')) : null,
				);
				return h(Dialog, {
					key: 'dialog-diagnose',
					id: 'plugin-config-local-search-dialog-diagnose',
					title: t('diagnose.title'),
					closeLabel: t('action.close'),
					description,
					onClose: close,
					children: body,
					footer,
				});
			};

			const sectionNode = (section) => {
				const backends = section.backends ?? [];
				const selectorId = `plugin-config-local-search-${section.id}-backend`;
				// 选择器的可访问名直接用小节标题，不再多画一行重复的可见标签。
				const header = backends.length === 0 ? undefined : h('div', { style: SELECTOR_STYLE },
					h(ChoiceGroup, {
						id: selectorId,
						labelledBy: `plugin-config-local-search-${section.id}`,
						value: backendOf(section),
						options: backends.map((backend) => ({
							value: backend.name,
							label: backend.labelKey === undefined ? backend.name : t(backend.labelKey),
						})),
						onChange: (next) => edit(section.backendPath, next, false),
						disabled,
					}));
				return h(Section, {
					key: section.id,
					id: `plugin-config-local-search-${section.id}`,
					title: t(section.titleKey),
					header,
					grid: gridStyle(wide),
					footer: probeBlock(section),
				}, visibleFields(section).map((field) => cell(field)));
			};

			// 描述还没到手时，表单至少要有内容：加载中一行，失败一行带重试。
			let children;
			if (described.status === 'failed') {
				children = [h('p', { key: 'describe', role: 'status', style: HINT_STYLE },
					`${t('describe.failed')} ${described.message} `,
					buttonNode({
						variant: 'ghost',
						size: 'sm',
						onClick: () => {
							setDescribed({ status: 'idle' });
							setReload((count) => count + 1);
						},
					}, t('action.retry')))];
			} else if (described.status === 'done') {
				const resetButton = buttonNode({
					key: 'reset',
					variant: 'primary',
					size: 'sm',
					disabled,
					onClick: () => { runReset(); },
				}, resetState.status === 'running' ? t('action.resetting') : t('action.reset'));
				// 诊断在描述正下方，和重置同一行：两个都是「对整张表的操作」，不挂在任何字段上。
				const diagnoseButton = buttonNode({
					key: 'diagnose',
					variant: 'outline',
					size: 'sm',
					disabled: busy || diagnose.status === 'loading',
					onClick: () => { void runDiagnose(); },
				}, t('diagnose.copy'));
				const actions = [h('div', { key: 'actions', style: RESET_TOP_STYLE },
					...(resetInfo === undefined ? [] : [resetButton]),
					diagnoseButton)];
				children = [
					...actions,
					// Host 在另一台机器上：不说一句，用户会以为搜的是自己这台。
					...(remoteOf() === 'yes' ? [h('p', { key: 'remote', style: HINT_STYLE }, t('remote.note'))] : []),
					...sections.map(sectionNode),
					h('p', { key: 'note', style: HINT_STYLE }, t('note')),
				];
				if (resetState.status === 'done') {
					children = [...children, h('p', { key: 'reset-done', style: NOTICE_STYLE }, t('reset.done'))];
				} else if (resetState.status === 'failed') {
					children = [...children, h('p', { key: 'reset-failed', role: 'alert', style: NOTICE_STYLE }, t('reset.failed'))];
				}
			} else {
				children = [h('p', { key: 'describe', role: 'status', style: HINT_STYLE }, t('describe.loading'))];
			}
			// 启动时的迁移或自动配置写回失败：原因只有这一处看得见（日志里的那条用户不会去翻）。
			const autoconfigError = described.status === 'done' ? described.body.autoconfig?.error : undefined;
			if (typeof autoconfigError === 'string' && autoconfigError !== '') {
				children = [...children, h('p', { key: 'autoconfig', role: 'alert', style: NOTICE_STYLE },
					`${t('autoconfig.failed')}${autoconfigError}`)];
			}
			const modal = dialogNode();
			if (modal !== null) children = [...children, modal];
			const diagnoseModal = diagnoseNode();
			if (diagnoseModal !== null) children = [...children, diagnoseModal];

			// 表单外壳：只读提示、字段、保存。可见结构与父件的 `SettingsForm` 一致，图标与徽标
			// 这些本页用不上的一律不带。
			const saveBlocked = !dirty || invalid !== undefined || saving;
			return h('div', { style: FORM_STYLE },
				...(writable ? [] : [h('p', { key: 'readonly', role: 'status', style: READONLY_STYLE }, t('deploy.readOnly'))]),
				...children,
				h('div', { key: 'footer', style: FORM_FOOTER_STYLE },
					failed ? h('p', { role: 'status', style: FORM_FAILED_STYLE }, t('error.saveFailed')) : null,
					h('button', {
						type: 'button',
						disabled: saveBlocked,
						onClick: () => { void save(); },
						style: {
							...SAVE_BUTTON_STYLE,
							...(saveBlocked ? { opacity: 0.4, cursor: 'default' } : null),
						},
					}, saving ? t('action.saving') : t('action.save')),
				),
			);
		}

		/**
		 * 右下角提示卡的位置与配色。
		 *
		 * 壳子的 `Toast` 是顶中、`pointer-events:none`、到点自己走：既没有关闭按钮的位置，也等不到
		 * 用户把引擎修好。所以这张提示卡由插件自绘，但颜色仍然只取 `--dsw-*` token——切主题时它跟着变，
		 * 不需要监听主题，也不需要本包发一份 CSS。
		 */
		const CARD_STYLE = {
			position: 'fixed',
			right: '16px',
			bottom: '16px',
			zIndex: 1050,
			width: 'min(360px, calc(100vw - 32px))',
			display: 'flex',
			flexDirection: 'column',
			gap: '6px',
			padding: '12px 14px',
			// 实心底：`layer-2` 在亮色主题下是半透明的，卡会和后面的会话内容糊在一起。
			background: 'var(--dsw-alias-bg-layer-1)',
			border: '1px solid var(--dsw-alias-border-l2)',
			borderRadius: 'var(--dsw-radius-lg)',
			boxShadow: 'var(--dsw-shadow-lv3)',
			color: 'var(--dsw-alias-label-primary)',
			pointerEvents: 'auto',
		};
		/** 标题前那颗状态点：卡只用一句话说结论，颜色替它说明「出问题了」。 */
		const CARD_DOT_STYLE = {
			width: '8px',
			height: '8px',
			marginTop: '7px',
			borderRadius: '999px',
			background: 'var(--dsw-alias-state-error-primary)',
			flex: '0 0 auto',
		};
		const CARD_LIST_STYLE = {
			margin: 0,
			paddingLeft: '18px',
			fontSize: '12px',
			lineHeight: '1.6',
			color: 'var(--dsw-alias-label-primary)',
		};
		const CARD_CLOSE_STYLE = {
			alignSelf: 'flex-start',
			padding: '0 4px',
			border: 0,
			background: 'transparent',
			color: 'var(--dsw-alias-label-secondary)',
			fontSize: '16px',
			lineHeight: '20px',
			cursor: 'pointer',
		};

		/**
		 * 卡上一个后端的修法。文案与「测试连接」那份是同一批键，不另起一套。
		 *
		 * 选中哪条键只看 `code` / `detail`，不看后端名；后端只提供一条数据——下载页与修法形态
		 * （整句可点，还是只把「安装」做成链接）。加一个后端 = `ENGINE_FIX` 加一行 + 字典里补
		 * `fix.<id>.*`。
		 * @param t - 字典查找
		 * @param failure - `describe.health.failures` 的一项，带 `engine` 与 `detail`
		 * @returns 一行修法，可能带下载链接
		 */
		function cardGuidance(t, failure) {
			const engine = String(failure?.engine ?? '');
			const style = ENGINE_FIX[engine] ?? { page: DOWNLOADS[engine], style: 'whole' };
			const code = String(failure?.code ?? '');
			if (code.endsWith('_TIMEOUT')) return { key: engine, text: t(`fix.${engine}.timeout`) };
			if (failure?.detail === 'not-running') return { key: engine, text: t(`fix.${engine}.notRunning`) };
			if (failure?.detail === 'not-installed' || failure?.detail === 'es-missing') {
				const suffix = failure.detail === 'es-missing' ? 'esMissing' : 'notInstalled';
				return { key: engine, text: t(`fix.${engine}.${suffix}`), href: style.page };
			}
			if (style.style === 'install-link') {
				return {
					key: engine,
					text: t(`fix.${engine}.unknown`),
					link: { text: t(`fix.${engine}.install`), href: style.page },
				};
			}
			// 其余（含 detail=unknown）退回整句下载指引：新后端只要补了这条键就有落点。
			return { key: engine, text: t(`fix.download.${engine}`), href: style.page };
		}

		/**
		 * 右下角的引擎提示卡：标题一句结论，正文一行一个后端挂自己的修法。
		 *
		 * 关闭只记在这个组件的 state 里（并让外层停掉重探）：跨会话的「别再提醒」是配置页那个
		 * `checkEnginesOnStart`，不需要第二个记忆点。卡只用页面自己的按钮样式，不再借宿主的按钮。
		 * @param props - 字典、失败项与关闭回调
		 * @returns 卡片节点
		 */
		function EngineCard(props) {
			const { t, failures, onClose } = props;
			const [closed, setClosed] = useState(false);
			if (closed) return null;
			const closeLabel = t('notice.close');
			const close = () => {
				setClosed(true);
				onClose?.();
			};
			const closeControl = h('button', {
				key: 'close',
				type: 'button',
				'aria-label': closeLabel,
				title: closeLabel,
				style: CARD_CLOSE_STYLE,
				onClick: close,
			}, '×');
			return h('div', { role: 'status', style: CARD_STYLE },
				h('div', { key: 'head', style: { display: 'flex', alignItems: 'flex-start', gap: '8px' } },
					h('span', { key: 'dot', style: CARD_DOT_STYLE, 'aria-hidden': 'true' }),
					h('div', { key: 'title', style: { flex: 1, fontSize: '13px', fontWeight: '600', lineHeight: '1.5' } }, t('notice.title')),
					closeControl,
				),
				h('ul', { key: 'list', style: CARD_LIST_STYLE },
					failures.map((failure) => {
						const guidance = cardGuidance(t, failure);
						const engine = String(failure?.engine ?? '');
						return h('li', { key: engine, style: PROBE_ITEM_STYLE },
							h('span', null, t(statusLineKey(engine, failure))),
							h('span', { style: PROBE_FIX_STYLE }, fixContent(guidance)),
						);
					}),
				),
			);
		}

		/**
		 * 只注册壳子已经有的语言包。
		 *
		 * 基线 zh / en 在 `apply` 里同步注册（不能等网络）；其余语言从 `/api/locales` 取一次，只给
		 * `ctx.locale.getSnapshot().locales` 里已有的语言注册。绝不 `addLanguage`：那会让语言选择器
		 * 里冒出一个只有这张卡翻译过的语言。
		 * @param ctx - 浏览器插件上下文
		 * @param register - 收集 disposer 的数组
		 * @param disposed - 卸载后不再注册
		 */
		async function loadLocalePacks(ctx, register, disposed) {
			let available;
			try {
				const snapshot = ctx.locale.getSnapshot?.();
				available = new Set((snapshot?.locales ?? []).map((language) => language?.id).filter(Boolean));
			} catch {
				return;
			}
			if (available.size === 0) return;
			let packs;
			try {
				const response = await fetch(api(LOCALES_ROUTE), { cache: 'no-cache' });
				if (!response.ok) return;
				packs = await response.json();
			} catch {
				return;
			}
			if (packs === null || typeof packs !== 'object' || disposed()) return;
			for (const lang of Object.keys(packs).sort()) {
				// 基线已经有这两种；同一个 ns + 语言重复注册会让 locale 服务当场抛。
				if (lang === 'zh' || lang === 'en' || !available.has(lang)) continue;
				const dictionary = packs[lang];
				if (dictionary === null || typeof dictionary !== 'object' || Array.isArray(dictionary)) continue;
				try {
					register.push(ctx.locale.register(NS, lang, dictionary));
				} catch (error) {
					// 没有这门语言不是故障：页面照常回退英文，只留一条 console。
					console.warn(`dsh-local-search: could not register the ${lang} locale pack`, error);
				}
			}
		}

		/**
		 * 挂载配置卡进 Plugins 页的 Official plugins 组，并在启动检查报错时显示一张提示卡。
		 * @param ctx - 浏览器插件上下文
		 */
		function apply(ctx) {
			const t = ctx.locale.bind(NS);
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'local-search: config dictionary');
			// 语言包在基线之后异步补；卸载时把已注册的那些一起撤掉。
			const packs = [];
			let disposed = false;
			ctx.effect(() => () => {
				disposed = true;
				for (const dispose of packs.splice(0)) {
					try {
						dispose();
					} catch {
						// 已经卸载过了。
					}
				}
			}, 'local-search: locale packs');
			void loadLocalePacks(ctx, packs, () => disposed);
			ctx.effect(() => ctx.slots.inject('plugins.item', () => ctx.slots.register({
				name: 'plugins.item',
				id: ITEM_ID,
				order: 100,
				label: () => t('item.label'),
				locale: NS,
			}, ConfigPage)), 'local-search: config card');
			ctx.effect(() => engineNotice(ctx, t), 'local-search: engine notice');
		}

		/**
		 * 等启动检查出结果，有失败就在 `shell.overlay` 里显示一张提示卡；引擎后来恢复，卡片自己移除。
		 * 先轮询 `describe.health` 到一分钟；拿到失败再看 `/api/status`——那是当前状态，比启动快照
		 * 可信（另一台设备、已恢复的刷新页面都靠它）。卡片显示后每 20 秒复核：两个都好就移除卡片，
		 * 只好了一个就把卡片里的行换成现状。用户关过就不再回来。
		 * @param ctx - 浏览器插件上下文
		 * @param t - 字典查找
		 * @returns 清理函数
		 */
		function engineNotice(ctx, t) {
			// 这个页面已经关过：不再画、也不再轮询。
			if (noticeDismissed) return () => {};
			let disposed = false;
			let disposeSlot;
			let timer;
			let rows = [];

			const stop = () => {
				disposed = true;
				if (timer !== undefined) clearTimeout(timer);
				timer = undefined;
				disposeSlot?.();
				disposeSlot = undefined;
			};

			const dismiss = () => {
				noticeDismissed = true;
				rememberNoticeDismissed();
				stop();
			};

			/** 读一次 JSON；超时、网络错误、非 2xx 都只回 undefined，由调用方决定要不要再来一次。 */
			const probeJson = async (url) => {
				try {
					const response = await fetch(url, {
						cache: 'no-store',
						signal: AbortSignal.timeout(NOTICE_FETCH_MS),
					});
					return response.ok ? await response.json() : undefined;
				} catch {
					return undefined;
				}
			};

			/** `/api/status` 的形状 → 卡上的失败行；每个后端都 ok 时是空数组。 */
			const rowsOf = (body) => Object.entries(body?.engines ?? {})
				.filter(([, status]) => status?.ok !== true)
				.map(([engine, status]) => ({
					engine,
					state: status.state,
					detail: status.detail,
					code: String(status.code ?? 'UNKNOWN'),
				}));

			const mount = (failures) => {
				if (typeof ctx.slots?.inject !== 'function') return false;
				try {
					disposeSlot = ctx.slots.inject('shell.overlay', () => ctx.slots.register({
						name: 'shell.overlay',
						id: 'fishdivinity-local-search.engine-notice',
						order: 900,
						locale: NS,
					}, () => h(EngineCard, { t, failures, onClose: dismiss })));
					return true;
				} catch {
					// 没有这个槽位的部署就不显示提示卡；下次启动照常再试，不留「已提示」的痕迹。
					return false;
				}
			};

			/** 显示提示卡，或把已有的卡片换成新内容；内容没变就不重复注册。 */
			const show = (failures) => {
				if (disposeSlot !== undefined) {
					if (JSON.stringify(failures) === JSON.stringify(rows)) return true;
					disposeSlot();
					disposeSlot = undefined;
				}
				rows = failures;
				return mount(failures);
			};

			/** 卡片显示期间：问一次当前状态，好了移除卡片，坏了按现状更新卡片里的行。 */
			const heal = async (attempt) => {
				if (disposed || attempt >= NOTICE_HEAL_LIMIT) return;
				const body = await probeJson(statusUrl());
				if (disposed) return;
				if (body?.ok === true) {
					stop();
					return;
				}
				if (body !== undefined) show(rowsOf(body));
				// 这次没问到也继续排下一次：否则路由短暂不可用时卡会永久留在屏上。
				timer = setTimeout(() => { void heal(attempt + 1); }, NOTICE_HEAL_MS);
			};

			const waitForHealth = async (deadline) => {
				if (disposed) return;
				const body = await probeJson(describeUrl());
				if (disposed) return;
				const health = body?.health;
				// 开关关掉时 Host 不探也不报：这里不该再出卡。
				if (health?.disabled === true) return;
				if (health !== undefined && health.pending !== true) {
					const failures = Array.isArray(health.failures) ? health.failures : [];
					if (failures.length === 0) return;
					const fresh = await probeJson(statusUrl());
					if (disposed) return;
					// 快照可能是旧的：当前状态两个都好，就不画这张卡。
					if (fresh?.ok === true) return;
					const next = fresh === undefined ? failures : rowsOf(fresh);
					if (next.length === 0) return;
					if (show(next)) timer = setTimeout(() => { void heal(0); }, NOTICE_HEAL_MS);
					return;
				}
				if (Date.now() < deadline) {
					timer = setTimeout(() => { void waitForHealth(deadline); }, NOTICE_POLL_MS);
					return;
				}
				console.warn('dsh-local-search: the startup check did not settle within a minute; the engine card was skipped');
			};

			timer = setTimeout(() => { void waitForHealth(Date.now() + NOTICE_WAIT_MS); }, NOTICE_POLL_MS);
			return stop;
		}

		exports.apply = apply;
		exports.inject = inject;
		exports.NS = NS;
		exports.ITEM_ID = ITEM_ID;
		exports.DESCRIBE_ROUTE = DESCRIBE_ROUTE;
		exports.STATUS_ROUTE = STATUS_ROUTE;
		exports.DIAGNOSE_ROUTE = DIAGNOSE_ROUTE;
		exports.LOCALES_ROUTE = LOCALES_ROUTE;
		exports.DRAFT_PARAM = DRAFT_PARAM;
		exports.DRAFT_PATH_PARAM = DRAFT_PATH_PARAM;
		exports.DRAFT_DIR_PARAM = DRAFT_DIR_PARAM;
		exports.ConfigPage = ConfigPage;
		exports.EngineCard = EngineCard;
		// 函数组件要单独暴露，测试才能像 React 那样把它展开（桩不会展开组件，只会画它的宿主元素）。
		exports.Dialog = Dialog;
		exports.FlagField = FlagField;
		exports.ChoiceField = ChoiceField;
		exports.ChoiceGroup = ChoiceGroup;
		// 暴露出来，让测试能证明它们与 Host 的规则一致 / 能把草稿翻成嵌套路径。
		exports.LOOPBACK_HOSTS = LOOPBACK_HOSTS;
		exports.internals = {
			pathKey, pathValue, operations, invalidField, choiceValue, verifyQuery, fillValue,
			normalizePath, normalizePaths, normalizeStaged, pathStyleOf, cardGuidance, fixContent, ENGINE_FIX,
			diagnoseUrl, shellName, remoteOf, loadLocalePacks, NOTICE_DISMISS_KEY,
		};
		// 样式常量也暴露出来，测试才能钉住「用的是主题真有的 token」。
		exports.styles = {
			NOTICE_STYLE, LINK_STYLE, gridStyle, GRID_MAX_WIDTH, WIDE_QUERY, CELL_STYLE, RESET_TOP_STYLE,
			CARD_STYLE, CARD_LIST_STYLE, CARD_CLOSE_STYLE, BUTTON_BASE_STYLE, SWITCH_STYLE, FORM_STYLE,
			INPUT_STYLE, DIALOG_CARD_STYLE, FORM_FAILED_STYLE,
		};
		exports.en = en;
		exports.zh = zh;
		return module.exports;
	}
});
