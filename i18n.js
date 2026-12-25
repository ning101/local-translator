// 轻量 i18n：默认跟随浏览器语言（中/英），可在设置页固定。
// 约定：t() 的 key 就是中文原文，英文表按中文原文索引；缺英文时回退中文，
// 因此新增文案只在中文写一次也不会崩。占位符统一用 {name}。
// 该文件同时被 service worker（importScripts）、content script（manifest 注入）
// 和设置页 / 弹窗（<script>）加载，必须保持经典脚本、无 ES module 语法。

// 语言目录里的中文规范名 → 英文显示名（存储值仍是中文，只影响显示与 prompt）
var LT_LABELS_EN = {
  "中文": "Chinese",
  "繁体中文": "Traditional Chinese",
  "英文": "English",
  "日文": "Japanese",
  "韩文": "Korean",
  "法语": "French",
  "德语": "German",
  "西班牙语": "Spanish",
  "葡萄牙语": "Portuguese",
  "意大利语": "Italian",
  "俄语": "Russian",
  "阿拉伯语": "Arabic",
  "印地语": "Hindi",
  "泰语": "Thai",
  "越南语": "Vietnamese",
  "印尼语": "Indonesian",
  "马来语": "Malay",
  "荷兰语": "Dutch",
  "波兰语": "Polish",
  "土耳其语": "Turkish",
  "乌克兰语": "Ukrainian",
  "捷克语": "Czech",
  "瑞典语": "Swedish",
  "丹麦语": "Danish",
  "挪威语": "Norwegian",
  "芬兰语": "Finnish",
  "希腊语": "Greek",
  "希伯来语": "Hebrew",
  "波斯语": "Persian",
  "罗马尼亚语": "Romanian",
  "匈牙利语": "Hungarian",
  "加泰罗尼亚语": "Catalan",
  "泰米尔语": "Tamil",
  "孟加拉语": "Bengali",
  "乌尔都语": "Urdu",
  "菲律宾语": "Filipino",
  "自动检测": "auto-detect"
};

// 语言短名（悬停卡 / 发音按钮只有一两个字符宽）
var LT_SHORT_EN = {
  "自动检测": "Auto",
  "中文": "ZH",
  "繁体中文": "ZH-T",
  "英文": "EN",
  "日文": "JA",
  "韩文": "KO",
  "法语": "FR",
  "德语": "DE",
  "西班牙语": "ES",
  "葡萄牙语": "PT",
  "意大利语": "IT",
  "俄语": "RU",
  "阿拉伯语": "AR",
  "印地语": "HI",
  "泰语": "TH",
  "越南语": "VI",
  "印尼语": "ID",
  "马来语": "MS",
  "荷兰语": "NL",
  "波兰语": "PL",
  "土耳其语": "TR",
  "乌克兰语": "UK",
  "捷克语": "CS",
  "瑞典语": "SV",
  "丹麦语": "DA",
  "挪威语": "NB",
  "芬兰语": "FI",
  "希腊语": "EL",
  "希伯来语": "HE",
  "波斯语": "FA",
  "罗马尼亚语": "RO",
  "匈牙利语": "HU",
  "加泰罗尼亚语": "CA",
  "泰米尔语": "TA",
  "孟加拉语": "BN",
  "乌尔都语": "UR",
  "菲律宾语": "FIL"
};

// 设置默认值：background / options / popup 共用，避免多处重复后字段漂移。
// content.js 的 cfg 是按页面逻辑筛选的子集，运行时由 getSettings 合并得到完整配置。
var LT_DEFAULTS = {
  endpoint: "",
  model: "",
  apiKey: "",
  maxTokens: 4096,
  temperature: 0,
  timeoutMs: 120000,
  streamMode: "auto",
  chunkChars: 6000,
  concurrency: 0,
  mode: "dual",
  uiLang: "auto",
  sourceLang: "英文",
  targetLang: "中文",
  extraRule: "",
  selectionButton: true,
  hoverExplain: false,
  hoverSpeak: false,
  speechSource: "online",
  voiceId: "edge",
  edgeVoice: "en-US-JennyNeural",
  edgeVoiceUK: "",
  edgeVoiceLangs: {},
  localVoice: "",
  localVoiceUK: "",
  localVoiceLangs: {},
  ttsRate: 1,
  ttsEndpoint: "",
  ttsModel: "",
  ttsVoice: "",
  ttsVoiceUK: "",
  ttsVoiceLangs: {},
  // 拉取音色列表时按语言保存候选，供自动检测到的语言选用，避免回退到英文音色
  ttsVoiceCatalog: {},
  ttsApiKey: ""
};

// 已下架的 Edge 英音音色 → 现役替代，background/options 共用
var LT_DEAD_EDGE_VOICES = {
  "en-GB-AlfieNeural": "en-GB-SoniaNeural",
  "en-GB-ElliotNeural": "en-GB-SoniaNeural",
  "en-GB-NoemiNeural": "en-GB-SoniaNeural"
};

// 本机音色的口音显示名（中文原文 → 当前语言文案）
var LT_ACCENTS = {
  "en-us": "美音", "en-gb": "英音", "en-au": "澳音", "en-ca": "加音",
  "en-ie": "爱音", "en-in": "印音", "en-nz": "新音", "en-za": "南非音"
};

// 语言目录：key, 规范名称, 发音标签, 文字系统, 别名。
// background / content / options 共用这一份，避免三处各存一份后字段漂移。
var LT_LANGS = [
  ["zh", "中文", "zh-CN", "han", "chinese,zh,zh-cn,zh-hans,mandarin,简体中文,简体,汉语,漢語,普通话"],
  ["zh-TW", "繁体中文", "zh-TW", "han", "zh-tw,zh-hant,traditionalchinese,繁體中文,繁体,繁體"],
  ["en", "英文", "en-US", "latin", "english,en,en-us,en-gb,英语,英語"],
  ["ja", "日文", "ja-JP", "kana", "japanese,ja,日语,日本語"],
  ["ko", "韩文", "ko-KR", "hangul", "korean,ko,韩语,한국어"],
  ["fr", "法语", "fr-FR", "latin", "french,fr,法文"],
  ["de", "德语", "de-DE", "latin", "german,de,德文"],
  ["es", "西班牙语", "es-ES", "latin", "spanish,es,西语,西班牙文"],
  ["pt", "葡萄牙语", "pt-PT", "latin", "portuguese,pt,葡语,葡萄牙文"],
  ["it", "意大利语", "it-IT", "latin", "italian,it,意语,意大利文"],
  ["ru", "俄语", "ru-RU", "cyrillic", "russian,ru,俄文"],
  ["ar", "阿拉伯语", "ar-SA", "arabic", "arabic,ar,阿语,阿拉伯文"],
  ["hi", "印地语", "hi-IN", "devanagari", "hindi,hi,印地文"],
  ["th", "泰语", "th-TH", "thai", "thai,th,泰文"],
  ["vi", "越南语", "vi-VN", "latin", "vietnamese,vi,越语,越南文"],
  ["id", "印尼语", "id-ID", "latin", "indonesian,id,印度尼西亚语,印尼文"],
  ["ms", "马来语", "ms-MY", "latin", "malay,ms,马来文"],
  ["nl", "荷兰语", "nl-NL", "latin", "dutch,nl,荷兰文"],
  ["pl", "波兰语", "pl-PL", "latin", "polish,pl,波兰文"],
  ["tr", "土耳其语", "tr-TR", "latin", "turkish,tr,土耳其文"],
  ["uk", "乌克兰语", "uk-UA", "cyrillic", "ukrainian,uk,乌克兰文"],
  ["cs", "捷克语", "cs-CZ", "latin", "czech,cs,捷克文"],
  ["sv", "瑞典语", "sv-SE", "latin", "swedish,sv,瑞典文"],
  ["da", "丹麦语", "da-DK", "latin", "danish,da,丹麦文"],
  ["nb", "挪威语", "nb-NO", "latin", "norwegian,nb,no,挪威文"],
  ["fi", "芬兰语", "fi-FI", "latin", "finnish,fi,芬兰文"],
  ["el", "希腊语", "el-GR", "greek", "greek,el,希腊文"],
  ["he", "希伯来语", "he-IL", "hebrew", "hebrew,he,iw,希伯来文"],
  ["fa", "波斯语", "fa-IR", "arabic", "persian,farsi,fa,波斯文"],
  ["ro", "罗马尼亚语", "ro-RO", "latin", "romanian,ro,罗马尼亚文"],
  ["hu", "匈牙利语", "hu-HU", "latin", "hungarian,hu,匈牙利文"],
  ["ca", "加泰罗尼亚语", "ca-ES", "latin", "catalan,ca,加泰罗尼亚文"],
  ["ta", "泰米尔语", "ta-IN", "tamil", "tamil,ta,泰米尔文"],
  ["bn", "孟加拉语", "bn-BD", "bengali", "bengali,bangla,bn,孟加拉文"],
  ["ur", "乌尔都语", "ur-PK", "arabic", "urdu,ur,乌尔都文"],
  ["fil", "菲律宾语", "fil-PH", "latin", "filipino,tagalog,fil,tl,他加禄语,菲律宾文"]
];

var LT_LANG_BY_KEY = new Map();
var LT_LANG_BY_ALIAS = new Map();
var LT_LANG_TAGS = {};
for (var ltLi = 0; ltLi < LT_LANGS.length; ltLi++) {
  var ltRow = LT_LANGS[ltLi];
  var ltDef = { key: ltRow[0], name: ltRow[1], tag: ltRow[2], script: ltRow[3] };
  LT_LANG_BY_KEY.set(ltDef.key, ltDef);
  LT_LANG_BY_KEY.set(ltDef.name.toLowerCase(), ltDef);
  LT_LANG_BY_KEY.set(ltDef.tag.toLowerCase(), ltDef);
  LT_LANG_TAGS[ltDef.key] = ltDef.tag;
  var ltAliases = String(ltRow[4] || "").split(",");
  for (var ltAi = 0; ltAi < ltAliases.length; ltAi++) {
    var ltAlias = ltAliases[ltAi].trim().toLowerCase().replace(/\s+/g, "");
    if (ltAlias) LT_LANG_BY_ALIAS.set(ltAlias, ltDef);
  }
}

var LT_SPEECH_KEYS = new Set(LT_LANGS.map(function (r) { return r[0]; }));

function ltLangDefOf(lang) {
  var raw = String(lang || "").trim();
  if (!raw) return null;
  var key = raw.toLowerCase().replace(/\s+/g, "");
  return LT_LANG_BY_ALIAS.get(key) || LT_LANG_BY_KEY.get(key) || null;
}

function ltLangKeyOf(lang) {
  var def = ltLangDefOf(lang);
  return def ? def.key : "";
}

function ltScriptOfKey(key) {
  var def = LT_LANG_BY_KEY.get(String(key || ""));
  return def ? def.script : "";
}

function ltScriptOf(lang) {
  var def = ltLangDefOf(lang);
  return def ? def.script : "";
}

var LT_SCRIPT_RE = {
  han: /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g,
  kana: /[\u3040-\u30ff\u31f0-\u31ff]/g,
  hangul: /[\uac00-\ud7af\u1100-\u11ff]/g,
  latin: /[A-Za-z\u00c0-\u024f\u1e00-\u1eff]/g,
  cyrillic: /[\u0400-\u04ff\u0500-\u052f]/g,
  arabic: /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/g,
  devanagari: /[\u0900-\u097f]/g,
  thai: /[\u0e00-\u0e7f]/g,
  hebrew: /[\u0590-\u05ff]/g,
  greek: /[\u0370-\u03ff\u1f00-\u1fff]/g,
  bengali: /[\u0980-\u09ff]/g,
  tamil: /[\u0b80-\u0bff]/g
};
var LT_SCRIPT_ORDER = ["kana", "hangul", "han", "cyrillic", "arabic", "hebrew",
  "greek", "devanagari", "thai", "bengali", "tamil", "latin"];
var LT_KEY_BY_SCRIPT = {
  han: "zh", kana: "ja", hangul: "ko", latin: "en", cyrillic: "ru",
  arabic: "ar", devanagari: "hi", thai: "th", hebrew: "he", greek: "el",
  bengali: "bn", tamil: "ta"
};

function ltCountScript(text, script) {
  var re = LT_SCRIPT_RE[script];
  if (!re) return 0;
  re.lastIndex = 0;
  return (String(text || "").match(re) || []).length;
}

function ltDetectScript(text) {
  var best = "";
  var max = 0;
  for (var i = 0; i < LT_SCRIPT_ORDER.length; i++) {
    var s = LT_SCRIPT_ORDER[i];
    var n = ltCountScript(text, s);
    if (n > max) { max = n; best = s; }
  }
  return max ? best : "";
}

// 是否属于某种文字系统；中文与日文共用汉字，用假名/谚文区分。
// 空 script 视为「匹配」（background 的旧语义），content 用 ltMatchesScript 取反。
function ltHasScript(text, script) {
  if (!script) return true;
  if (script === "kana") {
    return ltCountScript(text, "kana") > 0 || ltCountScript(text, "han") > 0;
  }
  if (script === "han") {
    var kana = ltCountScript(text, "kana");
    return ltCountScript(text, "han") > 0 && (!kana || ltCountScript(text, "hangul") > 0);
  }
  return ltCountScript(text, script) > 0;
}

function ltMatchesScript(text, script) {
  if (!script) return false;
  return ltHasScript(text, script);
}

// 语言标签 → 设置里保存的音色语言 key（zh-TW 与 zh 分开；未知语言保留 base）
function ltSpeechKeyOf(lang) {
  var t = String(lang || "").trim().toLowerCase().replace(/_/g, "-");
  if (!t) return "";
  var base = t.split("-")[0];
  if (!base) return "";
  if (base === "en") return "en";
  if (base === "zh" || base === "cmn" || base === "yue") {
    return /-(tw|hk|mo)($|-)/.test(t) || /-hant/.test(t) || base === "yue" ? "zh-TW" : "zh";
  }
  return base;
}

// 接口发音音色选择，background / content / options 共用：
// en-GB 用英音（留空回落到美音）；非英文按已存选择 → 候选清单，绝不回退英文音色；英文用美音。
function ltApiVoiceFor(s, langTag) {
  var tag = String(langTag || "").trim();
  var base = ltSpeechKeyOf(tag);
  var uk = String(s.ttsVoiceUK || "").trim();
  var def = String(s.ttsVoice || "").trim();
  var langs = (s.ttsVoiceLangs && typeof s.ttsVoiceLangs === "object") ? s.ttsVoiceLangs : {};
  var catalog = (s.ttsVoiceCatalog && typeof s.ttsVoiceCatalog === "object") ? s.ttsVoiceCatalog : {};
  var fromCatalog = function (key) {
    var list = catalog[key] || (key ? catalog[String(key).toLowerCase()] : null);
    if (!Array.isArray(list)) return "";
    for (var i = 0; i < list.length; i++) {
      var id = String(list[i] || "").trim();
      if (id) return id;
    }
    return "";
  };
  if (/^en-GB$/i.test(tag)) return uk || def;
  if (base && base !== "en") {
    return String(langs[base] || langs[tag] || fromCatalog(base) || fromCatalog(tag) || "").trim();
  }
  return def;
}

// 系统玩具音色（Albert、Bells、Zarvox 等），content / options 共用
var LT_NOVELTY_VOICES = new Set([
  "albert", "bad news", "bahh", "bells", "boing", "bubbles", "cellos", "deranged",
  "good news", "hysterical", "jester", "organ", "pipe organ", "superstar",
  "trinoids", "whisper", "wobble", "zarvox"
]);

function ltLocalBaseName(name) {
  return String(name || "")
    .replace(/^com\.apple\.speech\.synthesis\.voice\./i, "")
    .replace(/\s*[（(][^）)]*[）)]\s*$/, "")
    .trim()
    .toLowerCase();
}

var LT_EN = {
  // ---- 右键菜单 / 快捷键 ----
  "翻译当前页面": "Translate this page",
  "恢复原文": "Restore original",
  "用本地模型解析这段": "Explain this with the local model",
  "翻译选中内容": "Translate selection",

  // ---- 弹窗 ----
  "本地模型翻译": "Local Model Translator",
  "翻译本页": "Translate page",
  "翻译助手": "Translator assistant",
  "整页一次性译完，进度条点一下可中途停止": "Translate the whole page at once; click the progress bar to stop",
  "在当前页面打开翻译助手对话框，可就翻译、语法、用词向模型提问": "Open the assistant on this page to ask about translation, grammar or wording",
  "撤销本页译文，恢复原文": "Remove this page's translations and restore the original text",
  "快捷键 {key} 切换翻译；译文中途点左下角状态条可停止。": "Shortcut {key} toggles translation; click the status bar at the bottom left to stop.",
  "页面悬停约 1 秒弹卡片：{state}": "Hover card after ~1s: {state}",
  "词卡自动发音：{state}": "Word card speaks automatically: {state}",
  "开": "on",
  "关": "off",
  "显示方式": "Display",
  "双语对照": "Bilingual",
  "只显示译文": "Translation only",
  "发音音色": "Voice",
  "接口发音（/v1/audio/speech）": "API voice (/v1/audio/speech)",
  "Edge 发音（神经音色 · 需联网）": "Edge voice (neural · online)",
  "本机系统发音（离线）": "System voice (offline)",
  "语言：": "Language: ",
  "模型：": "Model: ",
  "接口：": "Endpoint: ",
  "未设置": "Not set",
  "打开设置": "Open settings",
  "当前页面不支持注入（如浏览器内置页面），请切换到普通网页": "This page can't be scripted (browser-internal page). Switch to a normal web page.",

  // ---- 设置页：标题与模型接口 ----
  "本地模型翻译 · 设置": "Local Model Translator · Settings",
  "翻译和解析请求只发往你自己指定的模型接口，不经过任何第三方。接口地址、模型和 API Key 均无内置默认值，填写后点「测试连接」验证。":
    "Translation and explanation requests go only to the model endpoint you configure — never to a third party. Endpoint, model and API key have no built-in defaults; fill them in and press “Test connection” to verify.",
  "模型接口": "Model endpoint",
  "翻译、解析、追问和翻译助手共用这一组配置；接口发音可单独填地址和 Key，留空就沿用上面的。":
    "Translation, explanation, follow-up questions and the assistant share these settings. The speech endpoint and key are optional; leave them empty to reuse the ones above.",
  "接口地址": "Endpoint",
  "OpenAI 兼容，支持 /v1、/api/v3、/v1beta/openai 或完整 /chat/completions":
    "OpenAI-compatible; /v1, /api/v3, /v1beta/openai or a full /chat/completions URL",
  "https://你的接口地址/v1": "https://your-endpoint/v1",
  "模型": "Model",
  "点右侧按钮一次拉取对话模型和发音模型": "One click fetches both chat and speech models",
  "选择或手填模型 ID": "Pick or type a model ID",
  "拉取列表": "Fetch list",
  "API Key": "API key",
  "接口需要鉴权时填写；只填值，不要带「Bearer 」": "Only if the endpoint requires auth; value only, no “Bearer ”",
  "填入接口要求的 Key；不校验鉴权可留空": "Key required by your endpoint; leave empty if it does not check auth",
  "显示": "Show",
  "隐藏": "Hide",

  // ---- 设置页：翻译 ----
  "翻译": "Translation",
  "控制整页翻译的语言方向、分批与输出预算。": "Language direction, batching and output budget for full-page translation.",
  "翻译语言": "Language pair",
  "默认英译中，可点「⇄」快速互换，源语言支持自动检测": "Defaults to English → Chinese; “⇄” swaps them; the source language can be auto-detected",
  "源语言": "Source language",
  "互换源语言和目标语言": "Swap source and target language",
  "目标语言": "Target language",
  "源语言：{name}": "Source: {name}",
  "目标：{name}": "Target: {name}",
  "每批字符数": "Characters per batch",
  "调小能让首批译文更早出现": "Smaller values show the first results sooner",
  "并发策略": "Concurrency",
  "自动识别单槽本地模型或高并发远程接口": "Auto-detects single-slot local models vs. high-concurrency remote APIs",
  "自动适配（推荐）": "Auto (recommended)",
  "1（串行 · 单槽本地模型）": "1 (serial · single-slot local model)",
  "4（高并发接口）": "4 (high-concurrency API)",
  "限制单次输出；被截断时会自动拆小重试": "Caps a single reply; truncated replies are split and retried automatically",
  "用于解析和追问；翻译固定 0": "Used for explanation and follow-ups; translation is always 0",
  "超时（毫秒）": "Timeout (ms)",
  "额外要求（术语/译法）": "Extra instructions (terms / wording)",
  "会加入翻译、解析和助手的 prompt": "Appended to the translation, explanation and assistant prompts",
  "例如：技术术语保留英文，不要意译": "e.g. keep technical terms in English, do not paraphrase",

  // ---- 设置页：发音 ----
  "发音": "Speech",
  "解析面板与悬停卡片的发音。切换发音方式或改动音色会立即试听；检测按钮只请求音频、不播放。":
    "Speech for the explanation panel and hover cards. Changing the source or voice previews immediately; “Check” only fetches audio without playing.",
  "发音方式": "Speech source",
  "先选来源，再选发音语言，然后挑该语言的音色": "Pick a source, then a speech language, then a voice for that language",
  "接口发音": "API voice",
  "Edge 发音": "Edge voice",
  "本机系统发音": "System voice",
  "发音语言": "Speech language",
  "默认跟随源语言；英文分美音 / 英音，其他语言各一个音色": "Follows the source language by default; English has US/UK voices, others use one voice",
  "英文（美音 / 英音）": "English (US / UK)",
  "美音": "US",
  "英音": "UK",
  "澳音": "AU",
  "加音": "CA",
  "爱音": "IE",
  "印音": "IN",
  "新音": "NZ",
  "南非音": "ZA",
  "默认": "default",
  "输入音色名": "Enter a voice name",
  "留空 = 自动选英音音色（接口发音沿用美音音色）": "Empty = auto-pick a UK voice (API voice reuses the US voice)",
  "三种发音方式都按「发音语言」分别记音色：英文分美音 / 英音，其他语言用单个音色。接口发音的语言与音色来自服务端返回（alloy、Kore 这类不区分语言的音色会出现在每种语言里），只能选「拉取音色列表」拿到的音色；Edge 发音按内置的在线音色表列出该语言可用音色；本机系统发音从系统音色里按语言筛选，并过滤玩具音效（列表为空时按第一个音色用，不用系统默认）。Edge 发音也可选「自定义…」手填音色名。":
    "All three sources remember voices per speech language: English keeps separate US/UK voices, other languages one each. API languages and voices come from the server (language-agnostic voices such as alloy or Kore appear under every language), and only voices returned by “Fetch voice list” can be selected; Edge lists its built-in online voices for that language; system speech filters installed voices by language and drops novelty voices (falls back to the first voice, not the system default). Edge speech also accepts “Custom…” with a manual voice name.",
  "试听美音": "Preview US",
  "试听英音": "Preview UK",
  "检测两个音": "Check both",
  "检测音色": "Check voice",
  "试听{name}": "Preview {name}",
  "句子发音语速": "Sentence speed",
  "解析面板的播放器上点「1×」也能随手切": "Tap the “1×” control in the panel player to change it on the fly",
  "0.5× 慢速跟读": "0.5× slow shadowing",
  "1× 原速": "1× normal",
  "只影响句子的在线发音和本机语音；单词仍按录音原速播，听感更自然。":
    "Affects sentences only; single words keep their recorded speed and sound more natural.",
  "接口发音的音色完全来自服务端：点「拉取音色列表」后，语言下拉会列出接口返回的所有语言，音色下拉只显示对应语言的音色；英文按美音/英音分开，其他语言各用一个音色。":
    "API voices come entirely from the server: after “Fetch voice list” the language dropdown lists every language the API returned, and the voice dropdown only shows voices for that language. English is split into US/UK, other languages use one voice.",
  "发音模型": "Speech model",
  "OpenAI 兼容 /v1/audio/speech，如 tts-1、gpt-4o-mini-tts": "OpenAI-compatible /v1/audio/speech, e.g. tts-1 or gpt-4o-mini-tts",
  "选项来自服务端，点上面的「拉取列表」刷新":
    "Options come from the server; press “Fetch list” above to refresh",
  "（暂无模型，点拉取列表）": "(No models yet — press Fetch list)",
  "填写语音模型 ID": "Speech model ID",
  "选择或手填发音模型 ID": "Pick or type a speech model ID",
  "发音模型与对话模型都从 /v1/models 读取；音色从 /v1/audio/voices 或 /v1/voices 读取。":
    "Speech and chat models both come from /v1/models; voices come from /v1/audio/voices or /v1/voices.",
  "发音接口地址": "Speech endpoint",
  "留空沿用上面的接口地址": "Empty reuses the endpoint above",
  "https://你的接口地址/v1 或完整 /audio/speech": "https://your-endpoint/v1 or a full /audio/speech URL",
  "发音 API Key": "Speech API key",
  "留空沿用上面的 Key": "Empty reuses the key above",
  "留空 = 同上": "Empty = same as above",
  "拉取音色列表": "Fetch voice list",

  // ---- 设置页：解析与交互 ----
  "解析与交互": "Explanation & interaction",
  "网页上的划词解析与悬停单词卡片。": "Selection explanation and hover word cards on web pages.",
  "选中文字时显示「析」按钮": "Show the “析” button when text is selected",
  "关掉后仍可用右键菜单「用本地模型解析这段」。": "The right-click menu “Explain this with the local model” still works.",
  "页面上鼠标悬停约 1 秒弹小卡片": "Show a word card after hovering for ~1 s",
  "悬停单词约 1 秒弹出音标、释义与记忆钩子；点击卡片右下角「完整解析」展开详情。英文按单词切分，中日韩等语言按分词取词。":
    "Hover a word for about a second to see its IPA, meaning and a memory hook; click “Full explanation” in the card to expand. English is split by word, CJK languages by dictionary segmentation.",
  "词卡自动发音": "Speak automatically when the word card appears",
  "悬停卡片出现后自动朗读该词，不用再点发音按钮。":
    "Reads the word aloud as soon as the hover card opens, no clicking needed.",

  // ---- 设置页：界面 ----
  "界面与提示词": "Interface & prompts",
  "菜单、设置页、页内面板以及发给模型的提示词语言。默认跟随浏览器，可在这里固定。":
    "Language of menus, this page, the in-page panels and the prompts sent to the model. Follows the browser unless pinned here.",
  "界面语言": "Interface language",
  "跟随浏览器（{lang}）": "Follow browser ({lang})",
  "中文": "Chinese",
  "English": "English",
  "选择后立即生效并自动保存：本页、右键菜单与网页里的解析面板、悬停卡片、翻译助手都会一起换成新语言。":
    "Takes effect and saves at once: this page, the context menu and the in-page panel, hover card and assistant all switch to the new language.",
  "界面语言已更新并保存": "Interface language updated and saved",

  // ---- 设置页：底部动作与状态 ----
  "保存": "Save",
  "测试连接": "Test connection",
  "清空缓存（翻译 + 解析）": "Clear cache (translation + explanation)",
  "已保存": "Saved",
  "已保存（{fields} 超出范围，已自动调整为允许值）": "Saved ({fields} were out of range and adjusted to allowed values)",
  "先填写接口地址": "Enter the endpoint first",
  "先选一个模型": "Pick a model first",
  "请求中…": "Requesting…",
  "失败：{err}": "Failed: {err}",
  "成功（{secs} 秒）：{out}": "OK ({secs}s): {out}",
  "模型返回为空 —— 请稍后重试，或在设置中调大输出长度上限":
    "The model returned nothing — retry later or raise the output limit",
  "正在读取音色列表…": "Loading voices…",
  "拉取失败：{err}": "Fetch failed: {err}",
  "接口没有返回音色列表，可手动填写音色名": "The API returned no voices; you can type a voice name manually",
  "已拉取 {n} 个音色：英文按美音/英音拆分，其他语言已加入上方「发音语言」下拉，记得点保存":
    "Fetched {n} voices: English is split into US/UK, other languages were added to the “Speech language” dropdown; remember to save",
  "已使用缓存的 {n} 个音色，配置未变无需重新拉取":
    "Using {n} cached voices; no need to fetch again while settings are unchanged",
  "接口配置已更改，请重新拉取音色列表":
    "API voice settings changed; fetch the voice list again",
  "正在读取模型列表…": "Loading models…",
  "读取失败：{err}。请检查接口地址和 API Key 后重新拉取":
    "Load failed: {err}. Check the endpoint and API key, then fetch again",
  "接口通了，但模型列表是空的 —— 请确认模型服务已加载，且 /v1/models 返回模型列表":
    "The endpoint responds but returned no models — make sure a model is loaded and /v1/models returns a list",
  "缓存已清空": "Cache cleared",
  "试听中…": "Previewing…",
  "播放失败：{err}": "Playback failed: {err}",
  "试听失败：{err}": "Preview failed: {err}",
  "这个浏览器不支持本机语音": "This browser has no system speech support",
  "检测中…（不会播放）": "Checking… (no playback)",
  "可用": "available",
  "不可用": "unavailable",
  "接口发音需要先在「模型接口」里选择发音模型": "Select a speech model under “Model endpoint” first",
  "Chrome 里设置页连不上 Edge 发音：微软按 UA 拒绝扩展页发起的连接。请到任意网页里划词或悬停试听（Edge 浏览器可直接在本页试听）。":
    "Edge voices can't be reached from the settings page in Chrome (Microsoft rejects connections from extension pages by UA). Select or hover text on a web page to preview instead (Edge browser can preview here).",

  // ---- 页内 UI：进度与状态 ----
  "已停止（成功 {ok} 段）": "Stopped ({ok} blocks translated)",
  "翻译没成功（{failed} 段都没有结果），可再点一次重试": "Translation failed for all {failed} blocks; click again to retry",
  "没有需要翻译的内容": "Nothing to translate",
  "正在翻译 {done}/{total} 段，点状态条可停止": "Translating {done}/{total} blocks; click the status bar to stop",
  "首屏已译 {ok} 段，滚动自动翻译其余 {n} 段": "First screen translated ({ok} blocks); the remaining {n} translate as you scroll",
  "正在翻译，稍等一下…": "Translating, one moment…",
  "这页已经全部译完了（{already} 段），没有新的段落": "This page is fully translated ({already} blocks); nothing new",
  "没找到符合源语言（{lang}）的可翻译段落，可检查设置中的源语言或改用划词解析":
    "No translatable blocks match the source language ({lang}). Check the setting or use selection explanation.",
  "没有需要翻译的正文段落": "No body text to translate",
  "翻译中 {done}/{total}（点此停止）": "Translating {done}/{total} (click to stop)",
  "开始翻译：{total} 段（点此停止）": "Translating {total} blocks (click to stop)",
  "补译 {n} 段…": "Retranslating {n} blocks…",
  "已恢复原文": "Original text restored",
  "播放被浏览器拦下了，再点一次试试": "The browser blocked playback; press play again",
  "语速 {rate} 倍": "Speed {rate}×",
  "这段超过 {max} 字，只朗读前 {max} 字": "Over {max} characters; reading the first {max} only",
  "浏览器拦下了自动播放，再点一次 ▶ 就开始": "The browser blocked autoplay; press ▶ to start",
  "「{voice}」没取到音频，已改用本机语音": "No audio for “{voice}”; using the system voice",
  "「{voice}」还没配置好发音模型或音色，已改用本机语音": "“{voice}” has no speech model or voice configured; using the system voice",
  "音色已切到「{name}」，试听中…": "Voice switched to “{name}”, previewing…",
  "这个浏览器不支持语音朗读，换 Chrome / Edge": "This browser has no speech synthesis; use Chrome or Edge",
  "本机语音不可用：没读到系统音色，请改用接口发音": "System speech unavailable: no system voices; use API or Edge voices",
  "本机没有「{lang}」音色，建议改用 Edge 或接口发音": "No system voice for {lang}; try Edge or API voices",
  "本机没有英文音色，建议改用 Edge 或接口发音": "No English system voice; try Edge or API voices",
  "接口发音没有「{lang}」音色，临时改用 Edge 发音": "No API voice for {lang}; using the Edge voice for now",
  "发音失败：{err}": "Speech failed: {err}",

  // ---- 页内 UI：悬停卡 ----
  "发音按钮": "Speak",
  "用本地模型解析（点击）": "Explain with the local model (click)",
  "查询中…": "Looking up…",
  "完整解析": "Full explanation",
  "在解析面板里打开「{word}」的完整解析": "Open the full explanation of “{word}” in the panel",
  "查询失败：{err}": "Lookup failed: {err}",
  "没查到释义": "No definition found",
  "音": "IPA",
  "义": "meaning",
  "记": "memory",
  "英式发音": "UK pronunciation",
  "美式发音": "US pronunciation",
  "{name}发音": "{name} pronunciation",
  "音标": "IPA",
  "释义": "meaning",
  "记忆": "memory",

  // ---- 页内 UI：解析面板 ----
  "返回上一个解析": "Back to the previous explanation",
  "返回": "Back",
  "复制全部内容": "Copy everything",
  "复制": "Copy",
  "关闭（Esc）": "Close (Esc)",
  "关闭": "Close",
  "就这段解析继续提问…": "Ask a follow-up about this explanation…",
  "提问": "Ask",
  "提问中…": "Asking…",
  "问：{q}": "Q: {q}",
  "请求模型中…": "Waiting for the model…",
  "出错：{err}": "Error: {err}",
  "回答达到长度上限，可能不完整；可在设置中调大 max_tokens。": "The answer hit the length limit and may be incomplete; raise max_tokens in settings.",
  "（模型返回为空）": "(the model returned nothing)",
  "模型解析中": "Explaining",
  "重试": "Retry",
  "重试中…": "Retrying…",
  "重试中": "Retrying",
  "原文": "Original",
  "单词解析": "Word explanation",
  "句子解析": "Sentence explanation",
  "解析中": "Explaining",
  "生成中": "Generating",
  "…（流式预览已截断，完整内容见生成结果）": "… (live preview truncated; see the final result)",
  "失败": "Failed",
  "模型没有返回内容。请重试；若频繁出现，可在设置中调大输出长度上限。":
    "The model returned nothing. Retry; if it keeps happening, raise the output limit in settings.",
  "原文超过 2000 字，只解析了前 2000 字。": "The text exceeded 2000 characters; only the first 2000 were explained.",
  "输出达到长度上限，解析可能不完整；可调大 max_tokens 或缩短选段后重试。":
    "The output hit the length limit and may be incomplete; raise max_tokens or shorten the selection.",
  "检测到重复，重新生成中": "Repetition detected; regenerating",
  "模型输出陷入重复，已自动重试仍失败。请重试，或在设置中降低 temperature、更换模型。":
    "The model got stuck repeating itself and the automatic retry did not help. Try again, lower the temperature in settings, or switch models.",
  "译文": "Translation",
  "翻译中": "Translating",
  "发音音色：{name}（点击切换）": "Voice: {name} (click to change)",
  "已复制": "Copied",
  "音色": "voice",

  // ---- 页内 UI：翻译助手 ----
  "清空对话": "Clear chat",
  "清空": "Clear",
  "拖动调整输入框高度": "Drag to resize the input box",
  "输入要翻译的内容…（Enter 发送，Shift+Enter 换行）": "Type something to translate… (Enter to send, Shift+Enter for a new line)",
  "翻译风格": "Style",
  "自然流畅": "Natural",
  "正式书面": "Formal",
  "口语日常": "Casual",
  "发送": "Send",
  "当前页面": "Current page",
  "自动识别 → {tgt}": "auto-detected → {tgt}",
  "你好，我是翻译助手。发来的内容默认直接翻译，按内容给几个版本，每个版本一句简短说明（当前 {pair}；{tgt}内容译回{rev}）；要解释或问答请先说「不要翻译」。左下角可选翻译风格。":
    "Hi, I'm the translation assistant. Anything you send is translated by default into a few versions with a one-line note each (currently {pair}; {tgt} text is translated back to {rev}). Say “do not translate” if you want an explanation instead. Pick a style at the bottom left.",
  "思考中…": "Thinking…",
  "扩展刚重新加载过，这个页面还在用旧脚本。按 Ctrl+R / ⌘R 刷新页面后重试。":
    "The extension was just reloaded and this page still runs the old script. Press Ctrl+R / ⌘R and try again.",
  "扩展后台未响应。可到 chrome://extensions 点该扩展的「重新加载」，再刷新本页。":
    "The extension background is not responding. Reload the extension at chrome://extensions, then refresh this page.",

  // ---- 页内 UI：播放器 / 音色菜单 ----
  "播放": "Play",
  "暂停": "Pause",
  "播放进度": "Playback progress",
  "切换语速": "Change speed",
  "正在取语音": "Fetching audio",
  "本机语音 · 无进度": "System speech · no progress",
  "载入中…": "Loading…",
  "OpenAI 兼容 · /v1/audio/speech": "OpenAI-compatible · /v1/audio/speech",
  "神经音色 · 在设置页按发音语言选择": "Neural voices · pick per language in settings",
  "离线 · 使用系统语音": "Offline · uses system voices",
  " · 未配置模型，去设置页填写": " · no model configured, set it in Options",
  " · 未选音色，去设置页拉取音色列表": " · no voice selected, fetch the voice list in Options",

  // ---- 模型侧提示词（缩短用）与错误 ----
  "已取消": "Cancelled",
  "请求超时（超过 {secs} 秒）": "Request timed out (over {secs}s)",
  "读取设置失败，请刷新页面重试": "Failed to read settings; please reload the page", 
  "连不上 {root}（本机地址或端口不对，服务没起）": "Cannot reach {root} (wrong local address/port, or the server is down)",
  "连不上 {root}（检查接口地址是否正确、服务端是否可访问）": "Cannot reach {root} (check the endpoint URL and server availability)",
  "模型返回空内容。请重试；若频繁出现，可在设置中调大输出长度上限或调小每批字符数":
    "The model returned nothing. Retry; if it keeps happening, raise the output limit or lower characters per batch.",
  "接口返回的不是 JSON：{raw}": "The endpoint did not return JSON: {raw}",

  // ---- 设置页：音色与状态 ----
  "未知": "unknown",
  "自动检测": "auto-detect",
  "（同美音）": "(same as US)",
  "（默认 Sonia）": "(Sonia by default)",
  "（未选音色）": "(no voice selected)",
  "（自动选择）": "(auto)",
  "（该语言暂无音色）": "(no voices for this language)",
  "（先拉取音色列表）": "(fetch the voice list first)",
  "（默认 Jenny）": "(Jenny by default)",
  "（没读到{lang}系统音色）": "(no {lang} system voices found)",
  "（未读到系统音色）": "(no system voices found)",
  "自定义…": "Custom…",
  "输入音色名，如 {guess}": "Enter a voice name, e.g. {guess}",
  "{lang}音色": "{lang} voice",
  "Edge 该语言神经音色": "Edge neural voices for this language",
  "本机该语言音色": "system voices for this language",
  "接口返回的该语言音色": "voices returned by the API for this language",
  "Edge 神经音色，默认 Jenny": "Edge neural voice, Jenny by default",
  "接口音色，先拉取列表": "API voices, fetch the list first",
  "本机系统音色": "system voices",
  "{lang}音色：{voice}": "{lang} voice: {voice}",
  "{lang}音色：{text}": "{lang} voice: {text}",
  "（未选）": "(none)",
  "（不存在，换一个）": "(missing, pick another)",
  "还没读到系统音色": "no system voices found yet",
  "还没选发音模型": "no speech model selected yet",
  "还没选该语言的音色，先拉取音色列表": "no voice for this language yet, fetch the voice list",
  "美音：{voice}": "US: {voice}",
  "英音：{voice}": "UK: {voice}",
  "还没选接口音色，先拉取音色列表": "no API voice yet, fetch the voice list",
  "可在上方「发音语言」里切换": "you can switch above under “Speech language”",
  "找到 {n} 个对话模型{skipped}，已选中 {name}，记得点保存": "Found {n} chat models{skipped}; selected {name} — remember to save",
  "（已过滤 {m} 个向量/重排模型）": " ({m} embedding/rerank models filtered out)",
  "{items}{skipped}，记得点保存": "{items}{skipped} — remember to save",
  "找到 {n} 个对话模型（{name}）": "Found {n} chat models ({name})",
  "对话模型读取失败：{err}，请检查接口地址和 Key": "Chat model fetch failed: {err}. Check the endpoint and key",
  "找到 {n} 个发音模型（{name}）": "Found {n} speech models ({name})",
  "发音模型拉取失败：{err}": "Speech model fetch failed: {err}",
  "没找到发音模型；请确认接口地址指向提供 /v1/models 的服务":
    "No speech model found; point the endpoint at a service providing /v1/models",
  "（已过滤 {m} 个其他类型模型）": " ({m} other model types filtered out)",
  "接口发音还没选音色，先点「拉取音色列表」": "No API voice selected yet; press “Fetch voice list”",
  "接口发音还没选「{lang}」音色，先拉取音色列表": "No {lang} voice selected for API speech; fetch the voice list first",
  "接口发音没取到音频：{err}（可换一个音色）": "No audio from the API voice: {err} (try another voice)",
  "空音频": "empty audio",
  "Edge 没有「{lang}」音色，换一种语言试试": "Edge has no {lang} voice; try another language",
  "Edge 发音没取到音频：{err}（可换一个音色）": "No audio from the Edge voice: {err} (try another voice)",
  "本机没有「{name}」这个音色，请在音色列表里换一个": "No system voice named {name}; pick another one in the list",
  "本机没有「{lang}」音色，请在系统里安装对应的语音包": "No system voice for {lang}; install the matching speech pack",
  "系统默认": "system default",
  "（系统没有英音音色，沿用美音）": " (no UK system voice, using the US one)",
  "不可用（没读到该语言的系统音色）": "unavailable (no system voices for this language)",
  "不可用（系统里没有该音色）": "unavailable (the system has no such voice)",
  "不可用（Edge 没有该语言音色）": "unavailable (Edge has no voice for this language)",
  "不可用（Chrome 里设置页无法试听，请到网页里试听）": "unavailable (Chrome cannot preview from the settings page; try it on a web page)",
  "不可用（{err}）": "unavailable ({err})",
  "不可用（未填写发音模型）": "unavailable (no speech model set)",
  "不可用（未选音色）": "unavailable (no voice selected)",
  "可用（系统默认）": "available (system default)",

  // ---- 页内 UI：补充 ----
  "英": "UK",
  "美": "US",
  "翻译中断：{err}{done}": "Translation interrupted: {err}{done}",
  "（已译 {ok} 段）": " ({ok} blocks done)",
  "全部译完：{ok} 段{failed}{more}": "Done: {ok} blocks{failed}{more}",
  "（{failed} 段失败）": " ({failed} failed)",
  "，还有更多内容，再点一次继续": ", more content remains — click again to continue",
  "Edge 连接已断开": "Edge connection closed",
  "取不到 Edge 发音凭据": "Could not get Edge speech credentials",
  "Edge 连接超时": "Edge connection timed out",
  "Edge 连不上": "Cannot reach Edge",
  "Edge 握手被拒绝": "Edge handshake rejected",
  "Edge 连接被断开": "Edge connection dropped",
  "没有要朗读的文本": "Nothing to read",
  "Edge 合成超时": "Edge synthesis timed out",
  "Edge 返回了空音频": "Edge returned empty audio",
  "Edge 返回的不是音频": "Edge did not return audio",
  "缓存 · ": "cached · ",

  // ---- 后台报错 ----
  "请先在设置页填写接口地址": "Set the endpoint in the settings page first",
  "接口地址格式无效，请填写完整 http:// 或 https:// 地址": "Invalid endpoint URL; enter a full http:// or https:// address",
  "接口地址仅支持 http:// 或 https:// 协议": "The endpoint must use http:// or https://",
  "请先在设置页填写模型名": "Set the model name in the settings page first",
  "请先在设置页填写发音模型": "Set the speech model in the settings page first",
  "请先在设置页填写发音模型（如 tts-1 或 gpt-4o-mini-tts）": "Set the speech model in the settings page first (e.g. tts-1 or gpt-4o-mini-tts)",
  "请先在设置页填写接口地址或发音接口地址": "Set the endpoint (or speech endpoint) in the settings page first",
  "还没有选择「{lang}」的接口音色：请在设置页拉取音色列表后保存，或改用 Edge / 本机发音":
    "No API voice selected for {lang}: fetch the voice list in the settings page and save, or use Edge / system speech",
  "还没有选择接口音色：请先在设置页拉取音色列表，再选美音音色":
    "No API voice selected: fetch the voice list in the settings page, then pick a US voice",
  "发音接口返回的是网页，不是音频（状态 {status}）。请检查发音接口地址是否指向 /v1/audio/speech":
    "The speech API returned a web page instead of audio (status {status}). Check that the speech endpoint points to /v1/audio/speech",
  "发音接口返回的不是音频": "The speech API did not return audio",
  "请求超时": "Request timed out",
  "连不上 {url}": "Cannot reach {url}",
  "连不上 {url}。请检查发音接口地址和服务端状态": "Cannot reach {url}. Check the speech endpoint and the server status",
  "连不上 {url}。请检查设置里的接口地址和服务端状态": "Cannot reach {url}. Check the endpoint in the settings page and the server status",
  "语音接口鉴权失败（{status}）。请检查发音 API Key": "Speech API authentication failed ({status}). Check the speech API key",
  "接口返回了网页，不是音色列表": "The API returned a web page instead of a voice list",
  "返回内容不是 JSON": "The response is not JSON",
  "接口报错": "The API reported an error",
  "返回的音色列表是空的": "The returned voice list is empty",
  "接口没有提供音色列表": "The API provided no voice list",
  "拉取模型列表超时（15 秒）": "Fetching the model list timed out (15s)",
  "接口返回的是网页而不是 JSON，可能被登录页或代理拦截。请检查接口地址、鉴权配置与服务端日志":
    "The API returned a web page instead of JSON (possibly a login page or proxy). Check the endpoint, credentials and server logs",
  "（拿到的是 HTML 网页而非 JSON：前面挡着登录/拦截页，Bearer 头过不去）": " (got an HTML page instead of JSON: a login or block page is in the way, so the Bearer header did not get through)",

  // ---- 静态页面 ----
  "跟随浏览器": "Follow browser",
  "快捷键": "Shortcut",
  "切换翻译；译文中途点左下角状态条可停止。": "toggles translation; click the status bar at the bottom left to stop midway."
};

function ltDetectLang() {
  var nav = (typeof navigator !== "undefined" && navigator) || {};
  var list = [nav.language].concat(nav.languages || []);
  for (var i = 0; i < list.length; i++) {
    var v = String(list[i] || "").toLowerCase();
    if (!v) continue;
    return v.indexOf("zh") === 0 ? "zh" : "en";
  }
  return "zh";
}

// 初始语言：跟随浏览器，设置页读到的 uiLang 会覆盖它
var LT_CUR = (typeof navigator !== "undefined" && navigator.language) ? ltDetectLang() : "zh";

// 把设置里的 uiLang（auto/zh/en，含旧值）归一成实际语言
function ltLang(raw) {
  var v = String(raw == null ? "" : raw).trim().toLowerCase();
  if (v === "zh" || v === "zh-cn" || v === "zh-tw" || v === "zh-hk" || v === "cn") return "zh";
  if (v === "en" || v === "en-us" || v === "en-gb") return "en";
  // auto/browser/空/未知语言一律跟随浏览器
  return ltDetectLang();
}

// 用给定语言（不改变全局状态）取文案
function ltText(lang, zh, vars) {
  var table = lang === "en" ? LT_EN : null;
  var out = table && Object.prototype.hasOwnProperty.call(table, zh) ? table[zh] : zh;
  if (vars) {
    out = String(out).replace(/\{(\w+)\}/g, function (full, key) {
      return Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : full;
    });
  }
  return out;
}

// 以当前语言取文案；key 就是中文原文
function ltT(zh, vars) {
  return ltText(LT_CUR, zh, vars);
}

function ltSetLang(raw) {
  LT_CUR = ltLang(raw);
  return LT_CUR;
}

// 语言规范名（中文）→ 当前语言下的显示名
function ltLangLabel(name) {
  return ltLangLabelFor(name, LT_CUR);
}

// 语言规范名（中文）→ 指定语言下的显示名
function ltLangLabelFor(name, lang) {
  const raw = String(name == null ? "" : name).trim();
  if (!raw) return raw;
  if (lang !== "en") return raw;
  return LT_LABELS_EN[raw] || raw;
}

function ltLangShort(name) {
  var raw = String(name == null ? "" : name).trim();
  if (!raw) return raw;
  if (LT_CUR === "en") return LT_SHORT_EN[raw] || raw.slice(0, 4).toUpperCase();
  if (raw === "繁体中文") return "繁";
  return raw.replace(/[语文]$/, "") || raw;
}

// 语言的书写方向：阿拉伯语 / 希伯来语 / 波斯语 / 乌尔都语为 RTL。
// 既接受规范中文名，也接受 key 与语言标签，供译文注入时设置 dir 属性。
var LT_RTL_KEYS = { ar: true, he: true, fa: true, ur: true };
function ltLangDir(lang) {
  var def = ltLangDefOf(lang);
  var key = def ? def.key : "";
  if (!key) {
    var raw = String(lang || "").trim().toLowerCase().split("-")[0];
    key = raw;
  }
  return LT_RTL_KEYS[key] ? "rtl" : "ltr";
}

// 交换源/目标语言：源语言为「自动检测」时按目标语言挑一个具体语言，
// 否则仅当两个语言都能在对方下拉里找到时才交换。返回是否发生了交换。
// 设置页与弹窗共用；两边只改 select 的值，是否落库由调用方决定。
function ltSwapLangs(srcEl, tgtEl) {
  var curSrc = srcEl.value;
  var curTgt = tgtEl.value;
  if (curSrc === "自动检测") {
    srcEl.value = curTgt === "繁体中文" ? "中文" : curTgt;
    tgtEl.value = curTgt === "中文" || curTgt === "繁体中文" ? "英文" : "中文";
    return true;
  }
  var hasSrcInTgt = Array.prototype.some.call(tgtEl.options, function (o) { return o.value === curSrc; });
  var hasTgtInSrc = Array.prototype.some.call(srcEl.options, function (o) { return o.value === curTgt; });
  if (hasSrcInTgt && hasTgtInSrc) {
    srcEl.value = curTgt;
    tgtEl.value = curSrc;
    return true;
  }
  return false;
}

// 给静态页面用：data-i18n / data-i18n-ph / data-i18n-title / data-i18n-aria
function ltApplyI18n(root) {
  var doc = root || (typeof document !== "undefined" ? document : null);
  if (!doc || !doc.querySelectorAll) return;
  var nodes = doc.querySelectorAll("[data-i18n]");
  for (var i = 0; i < nodes.length; i++) {
    var el = nodes[i];
    var key = el.getAttribute("data-i18n") || "";
    if (!key) {
      // data-i18n 不带值时以元素自身文本作为 key：首次应用后把中文原文写回属性，
      // 这样中英来回切换时仍按原文取译文，不会卡在上一种语言
      key = String(el.textContent || "").trim();
      if (key) el.setAttribute("data-i18n", key);
    }
    el.textContent = ltT(key);
  }
  var applyAttr = function (attr) {
    var els = doc.querySelectorAll("[data-i18n-" + attr + "]");
    for (var j = 0; j < els.length; j++) {
      var el = els[j];
      el.setAttribute(attr, ltT(el.getAttribute("data-i18n-" + attr) || el.getAttribute(attr) || ""));
    }
  };
  applyAttr("ph");
  applyAttr("title");
  applyAttr("aria");
  if (doc.documentElement) doc.documentElement.setAttribute("lang", LT_CUR === "en" ? "en" : "zh-CN");
}

if (typeof window !== "undefined") {
  window.ltT = ltT;
  window.ltLang = ltLang;
  window.ltText = ltText;
  window.ltSetLang = ltSetLang;
  window.ltLangLabel = ltLangLabel;
  window.ltLangLabelFor = ltLangLabelFor;
  window.ltLangShort = ltLangShort;
  window.ltLangDir = ltLangDir;
  window.ltApplyI18n = ltApplyI18n;
  window.ltSwapLangs = ltSwapLangs;
}
