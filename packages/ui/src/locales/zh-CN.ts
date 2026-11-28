// Simplified Chinese: the project's first set of interface copy, and the type every other pack is checked against
// (a pack must have its shape; one missing key does not compile).
// The voice is the product's, not a conversation's: a state is a noun, a button a verb, and an error says what
// happened and what to do. The copy ids are those of docs/UI.md §3. Comments here are for developers and are in
// English like the rest of the code; only the strings are Chinese.
import type { ProviderErrorKind } from './index.ts'
import { PREVIEW_SOURCE, PREVIEW_TARGET } from './preview.ts'
import { spacedAfterCjk } from './spacing.ts'

/** What the settings page says about a field the schema refused (config/schema.ts, config/appearance.ts, config/services.ts) */
const FIELD: Record<string, string> = {
  provider: '不是有效的翻译服务',
  glossary: '术语表总长超过上限，会显著增加每次请求的 token',
  color: '不是有效的颜色值',
  css: '只填声明，不写选择器和花括号',
  baseURL: '不是有效的地址',
  apiKey: 'API Key 不合法',
  model: '模型名不能为空',
  name: '名称长度不合法',
}

const S = {
  brand: 'Read arXiv', // S-P-01
  settings: '设置', // S-P-02
  /** P0, no paper in the tab: find one (S-P-03…08) */
  find: {
    lead: '打开 arXiv 论文（HTML 或 PDF）即可翻译', // S-P-03
    field: '按标题、作者、摘要或链接搜索论文', // S-P-04
    enter: '按回车搜索', // S-P-05
    advanced: '高级搜索', // S-P-05
    search: (q: string) => `在 arXiv 搜索「${q}」`, // S-P-06
    elsewhere: '只能打开 arXiv 的论文链接。也可以输入标题或作者搜索。', // S-P-08
    /** the paper a link or an id names: a name and an id, the same in every language */
    paper: (id: string) => `arXiv ${id}`, // S-P-07
  },
  /** An arXiv paper's page that has not answered yet: not P0, and no field */
  loading: '页面加载中', // S-P-03d
  rows: {
    service: '翻译服务', // S-P-10
    language: '译为', // S-P-20: the home page's word
    prompt: '提示词', // S-P-47
    highlight: '对照高亮', // S-P-80
    highlightTitle: '悬停时高亮对应句子；仅译文模式下停留可查看原文', // S-P-81
    images: '图片翻译', // S-P-85
    style: '译文样式', // S-P-82; the same name as “Reading · Translation style” in the settings: the two are one thing
    manageStyles: '管理译文样式…', // S-P-83: the last row of the style menu, opening the settings at “Appearance”
    managePrompts: '管理提示词…', // S-P-49: the prompt menu's last row, opening the settings at the prompts
  },
  service: {
    microsoft: 'Microsoft 翻译',
    google: 'Google 翻译',
    llm: 'LLM',
    chrome: 'Chrome 翻译',
    free: '免费', // S-P-44
    chrome_ready: '浏览器内置，无需联网', // S-P-43
    llm_noKey: '尚未配置 API Key', // S-P-45: the LLM item's hint until a key is set
    llm_rejected: 'API Key 已失效', // S-P-45: the hint of a service whose key the endpoint refused
    microsoft_unsupported: '不支持所选语言',
    chrome_download: '下载', // S-P-40
    chrome_downloading: '语言包下载中', // S-P-41
    chrome_unavailable: '当前不可用', // S-P-42
    manage: '管理翻译服务…', // S-P-48: the last row of the menu, opens the settings page
  },
  menu: {
    searchLanguages: '搜索语言', // S-P-22
    noMatch: '没有匹配的语言', // S-P-23
  },
  note: {
    // S-P-30: {service put aside}: {reason}. The page now runs on {service in use}
    replaced: (from: string, reason: string, to: string) => `${from}：${reason}。本页已改用 ${to}`,
    // S-P-31: {why the chosen service cannot run}, this time {service} will be used
    willFallback: (why: string, to: string) => `${why}，本次将使用 ${to}`,
    // S-P-32: the chosen service cannot run and nothing takes over; the reason alone
    cannotRun: (why: string) => why,
    llmNoKey: 'LLM 尚未配置 API Key',
    llmRejected: 'API Key 已失效', // S-P-32e: a key the endpoint refused
    chromeNoPack: 'Chrome 翻译的语言包尚未下载',
    chromeDownloading: 'Chrome 翻译的语言包下载中，约需 1 分钟',
    microsoftUnsupported: 'Microsoft 翻译不支持所选语言',
    serviceGone: '选中的翻译服务已被删除，请重新选择', // S-P-32d
    paused: (reason: string) => `${reason}。请检查设置后重新翻译`, // S-P-33
    imagesPaused: (reason: string) => `图片翻译已暂停：${reason}`, // S-P-35
    noHtml: 'arXiv 没有这篇论文的 HTML 版本，无法翻译', // S-P-33b
    noHtmlVersion: 'arXiv 没有这篇论文的 HTML 版本', // S-P-33a: the PDF entry beside it translates
  },
  // an abstract or PDF page's two entries, the reader's to choose (S-P-50b; the reader's design, §2, §15)
  entry: { html: 'HTML 翻译', pdf: 'PDF 翻译' },
  primary: {
    translate: '翻译本页', // S-P-50
    restore: '显示原文', // S-P-51 / S-P-53
    retranslate: '重新翻译', // S-P-52
  },
  failed: {
    text: (n: number) => `${n} 处翻译失败`, // S-P-60
    retry: '重试', // S-P-61
  },
  mode: {
    stack: '上下', // S-P-70; the order is MODE_ORDER's
    side: '左右',
    only: '仅译文',
    stackTitle: '译文紧跟在原文下方', // S-P-71
    sideTitle: '原文与译文并排；窗口较窄时按上下显示', // S-P-72
    onlyTitle: '隐藏原文，参考文献仍保留双语', // S-P-73
    narrow: '窗口较窄，暂按上下显示', // S-P-74
    stackPdf: 'PDF 对照不支持上下排列', // S-P-75: the popup while the PDF reader is open
  },
  actionFailed: (message: string) => message, // S-P-90
  /** The popup action found no active tab to talk to (shared/messages.ts throws NoActiveTabError) */
  noActiveTab: '没有活动标签页',
  /** A change the store refused because the saved settings cannot be read (config/storage.ts ConfigUnreadableError); S-O-02 is where the reader acts */
  settingsUnreadable: '设置读取失败，更改未保存，请到设置页处理',
  /** The text inside the paper page (S-I) and the context menu, from the same pack as the popup */
  page: {
    retry: '重试', // S-I-02
    menuToggle: '翻译本页 / 显示原文', // the context menu (issue #146)
    alreadyOn: '翻译已开启，滚动会继续翻',
    sessionOver: '这次翻译已经停止',
    notPaper: '不是 arXiv HTML 页面',
    nothingToTranslate: '这一页没有可翻译的内容',
    abstractLink: (brand: string) => `双语版本（${brand}）`, // the entry on the abstract page (issue #146)
    /** The floating button on arXiv's pages (UI.md S-I-06); the corner controls' wording follows Read Frog's, whose they are */
    floating: {
      panel: '控制面板',
      options: '悬浮按钮选项',
      lock: '锁定位置',
      unlock: '解锁位置',
      hideForNow: '本次隐藏',
      hideAlways: '不再显示',
    },
    viewer: { open: '放大查看', zoomIn: '放大', zoomOut: '缩小', close: '关闭' },
    backendSilent: '扩展后台没有响应',
    backendSilentWith: (detail: string) => `扩展后台没有响应：${detail}`,
    noService: '未配置 API key，请先到设置页填写',
  },
} as const

const O = {
  title: '设置',
  more: '更多',
  /** The four sections of the sidebar; their hashes are these ids */
  sections: { translate: '翻译', appearance: '外观', reading: '阅读', data: '数据' },
  search: {
    placeholder: '搜索设置',
    clear: '清空搜索',
    found: (n: number) => `找到 ${n} 项设置`,
    none: (q: string) => `没有与「${q}」匹配的设置`,
    /** A few words each row answers to besides its own (§6.1: the interface language answers to “language” too) */
    keywords: {
      'translate/services': '翻译服务 模型 LLM 接口 API Key',
      'translate/fallback': '失效 额度 断网 备用',
      'translate/language': '语言 翻译成 目标语言 language',
      'translate/prompts': 'LLM prompt 指令 消息',
      'translate/glossary': 'LLM 术语 词汇 glossary',
      'appearance/theme': '主题 深色 浅色 夜间 theme dark',
      'appearance/dim': '夜间 亮度 阅读器',
      'appearance/styles': '译文样式 颜色 下划线 模糊 字体',
      'appearance/highlight': '悬停 句子 背景',
      'reading/way': '提前 用量 按需 整篇',
      'reading/images': '图片 图 figure',
      'reading/open-in': '标签页 打开 tab',
      'reading/floating': '悬浮 按钮 贴边',
      'reading/pdf': 'PDF 阅读器 查看器',
      'reading/classes': '翻译范围 PDF 对照 图 表格 页眉 页脚 参考文献 作者 姓名 信息 单位 机构',
      'data/cache': '缓存 清空 存储',
      'data/diagnostics': '日志 反馈 导出',
      'language/ui': 'language Interface 语言 界面',
    },
  },
  /** S-O-05: the interface language. Not the target language, so it sits under the navigation, away from it */
  uiLanguage: '界面语言',
  uiLanguageAuto: '跟随浏览器',
  /** §6.1: the foot row's name — a reader who cannot read this interface is the one looking for it */
  uiLanguageName: '界面语言 · Interface language',
  /** the row a search shows for it: where the control is, at the window's width (the sidebar's foot; below 640 px the title row's end) */
  uiLanguageElsewhere: '也在左下角',
  uiLanguageElsewhereNarrow: '也在右上角',
  /** The second half of the notice shown when the settings cannot be read (config/storage.ts reports the cause, not a sentence) */
  fallbackWhy: {
    tooNew: (stored: number, supported: number) => `存储里的配置是 v${stored}，这个版本只认到 v${supported}（可能装过更新的版本）`,
    upgradeFailed: (stored: number, supported: number) => `存储里的配置是 v${stored}，升级到 v${supported} 时出错。之后的版本或许仍能读出；重置会覆盖它们`,
    invalid: (where: string, message: string) => (where ? `${where}：${message}` : message),
    /** The sentence for a field the schema refused, by the field's name; the zod message itself is the diagnostic */
    field: FIELD,
    unknown: '未知原因',
  },
  fallbackNotice: '设置读取失败，当前使用默认设置；已保存的 API Key 与服务选择均未生效。原设置保留未动，重置后可重新填写。',
  fallbackReset: '重置设置',
  fallbackResetConfirm: '确认重置',
  fallbackResetFailed: '重置没有成功，请再试一次',
  /** §6.2: deleting is undone, not confirmed — the row gives way to this for 5 s */
  undo: { deleted: (name: string) => `已删除「${name}」`, undo: '撤销' },
  /** One sentence for a failed save anywhere on the page (a schema error's JSON or anything else thrown by the
   * caller's save must never reach the reader): a service's connection, a glossary row */
  saveFailed: '保存失败，请再试一次',
  /** §6.4: 外观 */
  appearance: {
    theme: '外观',
    themes: { system: '跟随系统', light: '浅色', dark: '深色' },
    dim: '深色时调暗 PDF 页面',
    dimHint: '深色外观下把 PDF 页面调暗；高亮与图中译文保持原色',
    highlightHint: '悬停时高亮对应的句子；仅译文时停留可查看原文',
    colour: '颜色',
    pickColour: '自选颜色',
    styles: '译文样式',
    restore: '恢复内置样式',
    edit: (name: string) => `编辑「${name}」`,
    create: '新建样式…',
    newStyle: '新样式',
    /** at the schema's cap (APPEARANCE_LIMITS): 新建样式… and 复制一份 greyed, this their reason */
    stylesLimit: (n: number) => `最多 ${n} 个样式`,
    /** at the schema's cap with no colour of one's own yet: 自选颜色 greyed, this the 颜色 row's reason */
    coloursLimit: (n: number) => `最多 ${n} 种颜色`,
    editor: {
      name: '名称',
      colour: '颜色',
      follow: '跟随原文',
      pick: '自选颜色',
      strength: '浓淡',
      /** §6.4: 1 · 0.7 · 0.5 (0.7 is the built-in 淡一档's) */
      strengths: ['原样', '淡一些', '更淡'],
      css: '自定义 CSS（只写声明，例如 letter-spacing: 0.02em）',
      done: '完成',
      delete: '删除样式',
    },
  },
  /** §6.3: the glossary, a table (T8) */
  glossary: {
    title: '术语表',
    hint: '让同一篇里的译法一致',
    count: (n: number) => `${n} 条`,
    source: '原文',
    target: '译文',
    addSource: '添加原文',
    remove: (n: number) => `删除第 ${n} 行`,
    paste: '可以直接粘贴多行「原文, 译文」，会自动拆成多行',
    /** a row's reasons, without its line number: the row itself says it (S-O-63) */
    issue: { emptySource: '原文为空', emptyTarget: '译文为空' },
    tooBig: '术语表太长，超出上限后没有保存；请减少条目或缩短内容',
    /** beside O.saveFailed, once a write is refused */
    retry: '重试',
  },
  services: {
    /** §6.3: the group and its rows */
    title: '翻译服务',
    packNeeded: ' · 需要先下载语言包',
    moreFor: (name: string) => `「${name}」的更多操作`,
    rejected: 'API Key 已失效',
    add: '添加服务…',
    /** at the schema's cap (SERVICES_MAX): 添加服务… greyed, this its reason */
    limit: (n: number) => `最多 ${n} 个服务`,
    edit: '编辑…',
    autoFallback: '出问题时自动改用免费服务',
    autoFallbackHint: 'API Key 失效、额度用尽或断网时，翻译不会停下',
    name: '名称（选填）',
    namePlaceholder: '默认使用模型名',
    baseURL: '接口地址',
    baseURLSuggestions: '常用地址',
    apiKey: 'API Key',
    apiKeyClear: '清除',
    apiKeyLocalHint: '本机地址可以不填',
    model: '模型',
    thinking: '深度思考',
    thinkingHint: '翻译不需要推理，开启会明显变慢',
    /** Asking for access to the endpoint's address failed (entrypoints/options/permissions.ts reports which way) */
    permission: {
      badURL: '接口地址不合法',
      denied: (origin: string) => `没有拿到访问 ${origin} 的权限，浏览器的弹窗里需要点「允许」`,
    },
    connect: '连接',
    connecting: '连接中…',
    connected: (ms: number) => `已连接 · ${ms} ms`,
    failed: (reason: string) => `连接失败：${reason}`,
    delete: '删除',
    cancel: '取消',
    /** §6.3: the address suggestions fill an address, nothing else (T4); the other two are product names, in the form */
    localOllama: '本机 Ollama',
    modelEmpty: '填好接口地址和 API Key 后列出',
    modelLoading: '正在获取模型…',
    modelSearch: (n: number) => `搜索 ${n} 个模型`,
    modelNoMatch: '没有匹配的模型，可以直接填写',
    modelNoList: '没能列出模型，可以直接填写',
    addedOnConnect: '连接成功后才会添加',
    savedOnConnect: '连接成功后才会保存',
    /** A form is checked when it is submitted (§9); each reason at its field */
    checks: { baseURL: '填写接口地址，例如 https://openrouter.ai/api/v1', apiKey: '填写 API Key', model: '选择或填写一个模型' },
    /** Editing: the key field empty, the saved key kept unless one is typed */
    keySaved: '已保存 · 留空则不改',
    /** A key the endpoint refused (§4's record), or a service an earlier version stored without one */
    keyForm: { refused: '服务拒绝了这个 API Key，它可能无效或已过期。换一个新的，其他设置不变。', label: '新的 API Key', submit: '更新并连接' },
  },
  reading: {
    underline: '下划线',
    underlines: { none: '无', solid: '实线', dotted: '点线', dashed: '虚线', wavy: '波浪' },
    thickness: '线宽',
    blur: '悬停前模糊',
    blurHint: '译文先糊着，鼠标停上去才清晰',
    /** The four ways advanced CSS is refused (core/renderer/style-values.ts reports which) */
    advancedRejected: {
      closeBrace: '不要写右花括号：这里只填声明，选择器由扩展补上',
      openBrace: '不要写左花括号：这里只填声明，选择器由扩展补上',
      atRule: '不支持 @ 规则',
      angle: '不能包含 <',
    },
    duplicate: '复制一份',
    /** What a copy is called, from the shown name (duplicateStyle in config/appearance.ts): a sentence, not a suffix, since
     *  Japanese writes the name first and joins the words to it. `copyName` (ui/strings.ts) shortens the name to fit */
    copyName: (name: string) => `${name} 副本`,
    translateWay: '翻译方式',
    translateWays: ['按需翻译', '整篇翻译'],
    translateWayHints: ['只翻译正在阅读和即将读到的段落，用量最少', '打开论文时就请求整篇译文，滚到哪里都已翻好，用量较多'],
    openIn: '译文在哪里打开',
    openInHint: '从摘要页或 PDF 页打开译文时',
    openInStops: ['新标签页', '当前标签页'],
    floatingEntry: '显示悬浮按钮',
    floatingEntryHint: '在 arXiv 的摘要页、PDF 和全文页贴在窗口边缘',
    imagesHint: '图里的文字也翻，译文叠在图上，悬停查看原文',
    /** §6.5: the PDF group */
    pdf: 'PDF',
    pdfEnabled: '在 arXiv 的 PDF 上使用对照阅读器',
    pdfEnabledHint: '关掉后，PDF 用浏览器自带的查看器打开',
    syncHint: '原文和译文一起滚',
    /** S-O-56: the PDF reader's "What to translate", its heading's aside (the group's name and rows are the reader's, R.classes) */
    classesAside: '只对 PDF 对照生效',
    /** The names of the profiles shipped with the extension (`BUILT_IN_STYLES` / `BUILT_IN_HIGHLIGHTS`): they are ours,
     *  not the reader's writing, so they follow the interface language; once the reader renames one, the reader's name shows.
     *  A band's name here is not its stored one (the stored names stay, `BUILT_IN_HIGHLIGHTS`) */
    builtInStyles: { follow: '与原文相同', green: '绿色', blue: '蓝色', amber: '琥珀', muted: '淡一档', blur: '模糊' },
    builtInHighlights: { 'soft-green': '浅绿', sand: '浅黄', sky: '浅蓝' },
    previewSource: PREVIEW_SOURCE,
    previewTarget: PREVIEW_TARGET,
  },
  /** §6.3: the prompts, read as words */
  prompts: {
    title: '提示词',
    mine: '我的',
    copy: '复制后修改',
    locked: '内置提示词不能直接改',
    done: '完成',
    delete: '删除',
    create: '新建提示词…',
    import: '导入…',
    export: '导出…',
    newName: '新提示词',
    name: '名称',
    /** a prompt's two parts, named for what they do; nothing names the protocol the extension appends after them */
    parts: { system: ['指令', '翻译时始终遵守的要求'], user: ['消息', '每次随原文一起发送'] },
    /** its variables, drawn as labels, never {{…}} */
    tokens: { targetLanguage: '目标语言', input: '原文', paperTitle: '论文标题', abstract: '摘要', sectionTitle: '章节标题', glossary: '术语表' },
    /** What a copy of a built-in prompt is called */
    copyOf: (name: string) => `${name}（副本）`,
    /** The names of the two prompts shipped with the extension, by id (S-O-61c: in the interface's language) */
    builtInNames: { default: '默认', 'precision-rewrite': '精准改写' },
    /** The descriptions of the two prompts shipped with the extension, by id */
    builtIn: {
      default: '通用学术翻译：术语用既定译法，人名、期刊名、代码与链接保留原文',
      'precision-rewrite': '翻译即改写：摆脱原文句法、消除翻译腔，按目标语言的表达习惯重写，术语与格式照旧',
    },
    imported: (n: number) => `已导入 ${n} 条`,
    importFailed: { cantRead: '无法读取这个文件', noPrompts: '这个文件里没有可用的提示词' },
    /** also the style editor's (StyleEditor.tsx): words for any name, so kept free of the prompt */
    nameEmpty: '名称不能为空',
    messageEmpty: '消息不能为空',
  },
  /** §6.3: the LLM group */
  llm: { aside: '提示词与术语表只对 LLM 服务生效', empty: '添加 LLM 服务后可设置提示词与术语表' },
  data: {
    cache: '已缓存的译文',
    cacheLine: (entries: number, mb: string) => `${entries.toLocaleString('zh-CN')} 段 · ${mb} MB · 换了服务、模型或提示词会自动分开存，通常不用清`,
    cacheError: '没能读取缓存',
    pdf: '已缓存的 PDF 译文', // S-O-73
    pdfLine: (papers: number, mb: string) => `${papers} 篇 · ${mb} MB`,
    clear: '清空…',
    clearConfirm: '确认清空',
    cleared: '已清空',
    diagnostics: '诊断日志',
    diagnosticsHint: '最近几百条运行记录：请求失败、服务切换、页面事件。不含 API Key 与论文正文，可随问题反馈一并附上',
    diagnosticsExport: '导出',
    diagnosticsError: '没能导出',
  },
} as const

/**
 * The PDF reader's words (the reader's design §15; docs/UI.md §3.5, S-R). Where the popup says the same thing the
 * reader takes the popup's string (S), so the two never drift apart: the service and language rows, the language
 * search, 对照高亮, 设置, the failures' count and 重试, the reasons
 */
const R = {
  contents: '目录', // S-R-02
  abstract: '在 arXiv 打开摘要页', // S-R-03
  display: { name: '显示', original: '原文', bilingual: '对照', translation: '译文' }, // S-R-04
  swap: '左右互换', // S-R-05
  sync: '同步滚动', // S-R-06
  zoom: { out: '缩小', in: '放大', value: '缩放比例', width: '适合宽度', page: '适合页面', actual: '实际大小' }, // S-R-07
  options: { name: '阅读选项', color: '高亮颜色', appearance: '外观', light: '浅色', dark: '深色', system: '跟随系统', dim: '深色时调暗页面' }, // S-R-08
  // S-R-27 (作者信息 the whole author block): the reading options' "What to translate",
  // its heading and its rows in the order they are listed; the settings page's group too (S-O-56)
  classes: { name: '翻译范围', figures: '图中文字', tables: '表中文字', heads: '页眉页脚', references: '参考文献', names: '作者信息' },
  download: { name: '下载', translation: '译文 PDF', sideBySide: '对照 PDF', original: '原文 PDF' }, // S-R-09
  // S-R-09: the PDF download made in the page: its capsule's words, a file named by its form
  export: {
    making: (form: 'translation' | 'sideBySide', percent: number): string =>
      `正在生成${form === 'translation' ? '译文' : '对照'} PDF · ${percent}%`,
    done: (form: 'translation' | 'sideBySide'): string => `已下载${form === 'translation' ? '译文' : '对照'} PDF`,
    failed: (form: 'translation' | 'sideBySide'): string => `${form === 'translation' ? '译文' : '对照'} PDF 下载失败`,
    cancel: '取消',
    retry: '重试',
  },
  leave: '在默认查看器中打开', // S-R-10
  pill: { original: '原文页码', translation: '译文页码', previous: '上一页', next: '下一页' }, // S-R-11
  back: '回到原处', // S-R-29: the way back, one jump (link previews' §3.7)
  // link previews (UI.md S-R-30 to S-R-34): 前往 the narrow sheet's one verb for going to the target in this paper; the card's search
  // (shown only once its address is decided); a crop's keep button, the kept panel's name and its close; a target's label, each
  // an accessible name, never shown. {n} as the paper prints it
  preview: {
    go: '前往', // S-R-30
    search: '搜索这篇论文', // S-R-31
    read: '阅读全文', // S-R-35
    keep: (label: string): string => `${label}：留在屏幕上`, // S-R-32
    close: (label: string): string => `关闭${label}`, // S-R-32
    reset: '恢复原始大小', // S-R-34: the kept panel's percentage, named for what its press does
    figure: (n: string): string => `图 ${n}`, // S-R-33
    table: (n: string): string => `表 ${n}`,
    section: (n: string): string => `第 ${n} 节`,
    note: (n: string): string => `脚注 ${n}`,
    reference: (n: string): string => `参考文献 ${n}`,
    equation: (n: string): string => `公式 (${n})`, // NEW
  },
  fold: { expand: '展开', collapse: '收起' }, // the folds of the outline kept for the website's import contract (UI.md S-R-02a)
  // S-R-25: a layer's link with no text under it, named by where it goes and said to screen
  // readers; `site` is the address's host, `address` the mail address
  linkName: { internal: '本文中的其他位置', site: (site: string) => `打开 ${site}`, email: (address: string) => `发邮件给 ${address}`, fallback: '链接' },
  pageName: (side: 'original' | 'translation', n: number): string => `${R.display[side]} · 第 ${n} 页`, // S-R-11a: a page's name, said to screen readers; the number is a parameter, which a language places as it does its own numbers
  status: {
    loading: '正在加载', // S-R-12
    translating: '正在翻译',
    preparing: '正在准备', // S-R-23: said to screen readers while the paper's layer is prepared; the progress line shows it
    close: '关闭', // S-R-15: a notice's close button
    unsupported: (language: string) => `PDF 对照暂不支持${spacedAfterCjk(language)}`, // S-R-13: the language's own name, spaced from the Chinese unless it is Han, kana or hangul (§1 rule 9)
    chooseLanguage: '选择语言',
    narrow: '窗口较窄，暂只显示译文', // S-R-14, after S-P-74
    rateLimited: '请求过于频繁', // S-R-16: a stopped run does not retry by itself, so the card promises no retry
    noPdf: '这篇论文暂不支持 PDF 翻译', // S-R-17: no source, or nothing typeset
    useHtml: '改用 HTML 翻译', // S-R-18: the capsule's action, where the paper has an HTML version
    notNow: 'PDF 对照暂时无法加载', // S-R-24: our server out of reach; the original stays, with a retry and the HTML version
    limited: 'PDF 对照请求过于频繁，请稍后再试', // S-R-26: our server's limit (a 429), its own words since the run stops asking by itself (#88 E5); with the same retry and HTML version
    noPaper: '找不到这篇论文', // S-R-20: an address that names no paper
    goToArxiv: '前往 arXiv', // S-R-20's action
    unreadable: '设置读取失败，当前使用默认设置', // S-R-21: the note while the settings cannot be read, as S-O-02 words it
    unreadableHint: '设置读取失败', // S-R-21: the tooltip's second thought on a control that needs them
    facesLost: '部分字体加载失败，恢复后会自动显示译文', // S-R-28: a face the translation is set in could not be had; the website's too
  },
}

const REASON: Record<ProviderErrorKind, string> = {
  'no-key': '尚未配置 API Key',
  auth: 'API Key 无效或已过期',
  'rate-limit': '请求过于频繁，稍后自动重试',
  timeout: '翻译超时',
  network: '网络连接失败',
  'bad-request': '翻译服务拒绝了请求',
  'invalid-response': '译文格式无效',
  unknown: '翻译失败',
  aborted: '',
}
/**
 * S-E's two key reasons for an engine that carries no key (#88 E5): a built-in service — Microsoft's or Google's web translator,
 * Chrome's own — refused or not ready is never the reader's API key, and an engine not known says it without naming one
 */
const REASON_KEYLESS: Record<'no-key' | 'auth', string> = {
  'no-key': '翻译服务尚未就绪',
  auth: '翻译服务拒绝访问',
}
export const zh = { S, O, R, REASON, REASON_KEYLESS } as const
