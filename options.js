const FIELDS = ["endpoint", "model", "apiKey", "sourceLang", "targetLang", "chunkChars",
  "concurrency", "maxTokens", "temperature", "timeoutMs", "extraRule", "selectionButton",
  "hoverExplain", "ttsRate", "ttsEndpoint", "ttsModel", "ttsApiKey"];

const DEFAULTS = {
  endpoint: "",
  model: "",
  apiKey: "",
  sourceLang: "英文",
  targetLang: "中文",
  chunkChars: 6000,
  concurrency: 0,
  maxTokens: 4096,
  temperature: 0,
  timeoutMs: 120000,
  extraRule: "",
  selectionButton: true,
  hoverExplain: false,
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
  ttsApiKey: "",
  mode: "dual"
};

const SOURCES = ["api", "edge", "local"];
const SOURCE_NAMES = { api: "接口发音", edge: "Edge 发音", local: "本机系统发音" };

// 发音语言只取翻译支持的语言；英文单独分美音/英音
const SPEECH_LANGS = [
  { key: "en", label: "英文" },
  { key: "zh", label: "中文" },
  { key: "zh-TW", label: "繁体中文" },
  { key: "ja", label: "日文" },
  { key: "ko", label: "韩文" },
  { key: "fr", label: "法语" },
  { key: "de", label: "德语" },
  { key: "es", label: "西班牙语" },
  { key: "ru", label: "俄语" },
  { key: "pt", label: "葡萄牙语" },
  { key: "it", label: "意大利语" },
  { key: "ar", label: "阿拉伯语" }
];
const SPEECH_LABEL = {};
for (const l of SPEECH_LANGS) SPEECH_LABEL[l.key] = l.label;
const SPEECH_KEYS = new Set(SPEECH_LANGS.map((l) => l.key));
const LANG_TAGS = {
  en: "en-US", zh: "zh-CN", "zh-TW": "zh-TW", ja: "ja-JP", ko: "ko-KR",
  fr: "fr-FR", de: "de-DE", es: "es-ES", ru: "ru-RU", pt: "pt-PT",
  it: "it-IT", ar: "ar-SA"
};

// Edge 神经音色。Alfie / Elliot / Noemi 已不在 Edge 免费接口的在线列表里，
// 保留它们会导致英音合成没有音频，这里只列实际可用的音色。
const EDGE_VOICES = {
  "en-US": [
    "en-US-AnaNeural", "en-US-AndrewMultilingualNeural", "en-US-AndrewNeural",
    "en-US-AriaNeural", "en-US-AvaMultilingualNeural", "en-US-AvaNeural",
    "en-US-BrianMultilingualNeural", "en-US-BrianNeural", "en-US-ChristopherNeural",
    "en-US-EmmaMultilingualNeural", "en-US-EmmaNeural", "en-US-EricNeural",
    "en-US-GuyNeural", "en-US-JennyNeural", "en-US-MichelleNeural",
    "en-US-RogerNeural", "en-US-SteffanNeural"
  ],
  "en-GB": [
    "en-GB-LibbyNeural", "en-GB-MaisieNeural", "en-GB-RyanNeural",
    "en-GB-SoniaNeural", "en-GB-ThomasNeural"
  ]
};

// Edge 非英语音色（与翻译支持的语言一一对应）
const EDGE_LANG_VOICES = {
  zh: [
    "zh-CN-XiaoxiaoNeural", "zh-CN-XiaoyiNeural", "zh-CN-YunjianNeural",
    "zh-CN-YunxiNeural", "zh-CN-YunxiaNeural", "zh-CN-YunyangNeural",
    "zh-CN-liaoning-XiaobeiNeural", "zh-CN-shaanxi-XiaoniNeural"
  ],
  "zh-TW": [
    "zh-TW-HsiaoChenNeural", "zh-TW-HsiaoYuNeural", "zh-TW-YunJheNeural",
    "zh-HK-HiuGaaiNeural", "zh-HK-HiuMaanNeural", "zh-HK-WanLungNeural"
  ],
  ja: ["ja-JP-NanamiNeural", "ja-JP-KeitaNeural"],
  ko: ["ko-KR-SunHiNeural", "ko-KR-InJoonNeural", "ko-KR-HyunsuMultilingualNeural"],
  fr: [
    "fr-FR-DeniseNeural", "fr-FR-EloiseNeural", "fr-FR-HenriNeural",
    "fr-FR-RemyMultilingualNeural", "fr-FR-VivienneMultilingualNeural"
  ],
  de: [
    "de-DE-KatjaNeural", "de-DE-AmalaNeural", "de-DE-ConradNeural",
    "de-DE-KillianNeural", "de-DE-FlorianMultilingualNeural",
    "de-DE-SeraphinaMultilingualNeural"
  ],
  es: ["es-ES-ElviraNeural", "es-ES-AlvaroNeural", "es-ES-XimenaNeural"],
  ru: ["ru-RU-SvetlanaNeural", "ru-RU-DmitryNeural"],
  pt: [
    "pt-PT-RaquelNeural", "pt-PT-DuarteNeural", "pt-BR-FranciscaNeural",
    "pt-BR-AntonioNeural", "pt-BR-ThalitaMultilingualNeural"
  ],
  it: [
    "it-IT-ElsaNeural", "it-IT-IsabellaNeural", "it-IT-DiegoNeural",
    "it-IT-GiuseppeMultilingualNeural"
  ],
  ar: ["ar-SA-ZariyahNeural", "ar-SA-HamedNeural", "ar-EG-SalmaNeural", "ar-EG-ShakirNeural"]
};

const EDGE_ALL = new Set([
  ...EDGE_VOICES["en-US"],
  ...EDGE_VOICES["en-GB"],
  ...Object.values(EDGE_LANG_VOICES).flat()
]);

const SAMPLE = "Beautiful morning, isn't it?";
const SAMPLES = {
  en: SAMPLE,
  zh: "今天天气很好，适合出去走走。",
  ja: "今日はいい天気ですね。",
  ko: "오늘 날씨가 정말 좋네요.",
  fr: "Il fait très beau aujourd'hui.",
  de: "Heute ist das Wetter wunderschön.",
  es: "Hoy hace muy buen tiempo.",
  it: "Oggi il tempo è bellissimo.",
  pt: "Hoje o tempo está ótimo.",
  ru: "Сегодня прекрасная погода.",
  ar: "الطقس جميل اليوم.",
  hi: "आज मौसम बहुत अच्छा है।",
  nl: "Het weer is vandaag prachtig.",
  pl: "Dziś jest piękna pogoda.",
  tr: "Bugün hava çok güzel.",
  vi: "Hôm nay thời tiết rất đẹp."
};

function sampleFor(lang) {
  const base = String(lang || "en").toLowerCase().split(/[-_]/)[0] || "en";
  return SAMPLES[base] || SAMPLE;
}

let apiVoices = null;
const voiceStore = {
  api: { us: DEFAULTS.ttsVoice, uk: DEFAULTS.ttsVoiceUK, langs: {} },
  edge: { us: DEFAULTS.edgeVoice, uk: DEFAULTS.edgeVoiceUK, langs: {} },
  local: { us: DEFAULTS.localVoice, uk: DEFAULTS.localVoiceUK, langs: {} }
};

let previewSeq = 0;
let previewAudio = null;
let previewUrl = "";
let previewUtter = null;
let previewTimer = 0;

function $(id) { return document.getElementById(id); }

function status(text, isErr) {
  const el = $("status");
  el.textContent = text;
  el.className = isErr ? "err" : "";
}

function voiceTip(text, isErr) {
  const el = $("voiceTip");
  el.textContent = text;
  el.style.color = isErr ? "var(--err)" : "var(--ok)";
}

function previewTip(text, isErr) {
  const el = $("previewTip");
  el.textContent = text;
  el.style.color = isErr ? "var(--err)" : "var(--ok)";
}

function setVoiceState(text) {
  const el = $("voiceState");
  if (el) el.textContent = text || "";
}

function accentName(lang) {
  const l = String(lang || "").replace("_", "-").toLowerCase();
  return { "en-us": "美音", "en-gb": "英音", "en-au": "澳音", "en-ca": "加音",
    "en-ie": "爱音", "en-in": "印音", "en-nz": "新音", "en-za": "南非音" }[l] || (l || "未知");
}

function localVoices() {
  return (window.speechSynthesis && speechSynthesis.getVoices()) || [];
}

// macOS / iOS 自带的玩具音色与音效（Albert、Bells、Zarvox 等），读英文时明显不正常，不列出来
const NOVELTY_VOICES = new Set([
  "albert", "bad news", "bahh", "bells", "boing", "bubbles", "cellos", "deranged",
  "good news", "hysterical", "jester", "organ", "pipe organ", "superstar",
  "trinoids", "whisper", "wobble", "zarvox"
]);

function plainVoiceName(name) {
  return String(name || "")
    .replace(/^com\.apple\.speech\.synthesis\.voice\./i, "")
    .replace(/\s*[（(][^）)]*[）)]\s*$/, "")
    .trim();
}

function isOddVoice(name) {
  const base = plainVoiceName(name).toLowerCase();
  return !base || NOVELTY_VOICES.has(base);
}

function localNames(lang) {
  const want = String(lang || "").replace("_", "-").toLowerCase();
  const seen = new Set();
  const out = [];
  for (const v of localVoices()) {
    const name = String(v.name || "").trim();
    if (!name || isOddVoice(name)) continue;
    const l = String(v.lang || "").replace("_", "-").toLowerCase();
    if (l !== want || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  out.sort((a, b) => a.localeCompare(b));
  return out;
}

// 按翻译语言的规范 key 找本机音色：zh 收 zh-CN / zh-Hans，
// zh-TW 收 zh-TW / zh-HK / zh-Hant，ar 收 ar-SA / ar-EG 等
function localNamesByKey(key) {
  const want = String(key || "").trim();
  if (!want || want === "en") return localNames("en-US");
  const seen = new Set();
  const out = [];
  for (const v of localVoices()) {
    const name = String(v.name || "").trim();
    if (!name || isOddVoice(name)) continue;
    if (canonicalLang(v.lang) !== want || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  out.sort((a, b) => a.localeCompare(b));
  return out;
}

let voicesWait = null;
function ensureVoices() {
  if (localVoices().length) return Promise.resolve();
  if (voicesWait) return voicesWait;
  voicesWait = new Promise((resolve) => {
    if (!window.speechSynthesis) { resolve(); return; }
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { speechSynthesis.removeEventListener("voiceschanged", run); } catch (e) { }
      voicesWait = null;
      resolve();
    };
    const timer = setTimeout(run, 1500);
    try { speechSynthesis.addEventListener("voiceschanged", run); } catch (e) { }
    try { speechSynthesis.getVoices(); } catch (e) { }
  });
  return voicesWait;
}

function currentSource() {
  const el = document.querySelector('input[name="speechSource"]:checked');
  return el && SOURCES.includes(el.value) ? el.value : "edge";
}

function setRadio(src) {
  const el = document.querySelector('input[name="speechSource"][value="' + src + '"]');
  if (el) el.checked = true;
}

// 旧版存下来的 Edge 音色可能已经下架，改回现役的英音音色，避免英音没有声音
const DEPRECATED_EDGE = {
  "en-GB-AlfieNeural": "en-GB-SoniaNeural",
  "en-GB-ElliotNeural": "en-GB-SoniaNeural",
  "en-GB-NoemiNeural": "en-GB-SoniaNeural"
};

function storedLangMap(obj) {
  const out = {};
  if (!obj || typeof obj !== "object") return out;
  for (const k of Object.keys(obj)) {
    const key = canonicalLang(k);
    const v = String(obj[k] || "").trim();
    if (key && v && SPEECH_KEYS.has(key)) out[key] = v;
  }
  return out;
}

async function load() {
  const res = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "getSettings" }, (r) => resolve(r || {}));
  });
  const s = Object.assign({}, DEFAULTS, res.settings || {});
  for (const k of FIELDS) {
    const el = $(k);
    if (!el) continue;
    if (el.type === "checkbox") el.checked = !!s[k];
    else el.value = s[k] ?? "";
  }
  const src = SOURCES.includes(s.voiceId) ? s.voiceId : "edge";
  setRadio(src);
  voiceStore.api = {
    us: String(s.ttsVoice || DEFAULTS.ttsVoice),
    uk: String(s.ttsVoiceUK || ""),
    langs: storedLangMap(s.ttsVoiceLangs)
  };
  const edgeUK = DEPRECATED_EDGE[String(s.edgeVoiceUK || "").trim()] || String(s.edgeVoiceUK || "");
  voiceStore.edge = {
    us: String(s.edgeVoice || DEFAULTS.edgeVoice),
    uk: edgeUK,
    langs: storedLangMap(s.edgeVoiceLangs)
  };
  voiceStore.local = {
    us: String(s.localVoice || ""),
    uk: String(s.localVoiceUK || ""),
    langs: storedLangMap(s.localVoiceLangs)
  };
  showSource(src, false);
}

function collect() {
  const out = {};
  for (const k of FIELDS) {
    const el = $(k);
    if (!el) continue;
    if (el.type === "checkbox") { out[k] = !!el.checked; continue; }
    let v = el.value;
    if (["chunkChars", "concurrency", "maxTokens", "temperature", "timeoutMs", "ttsRate"].includes(k)) {
      v = Number(v);
    }
    out[k] = v;
  }
  const rawConc = Math.round(Number(out.concurrency));
  out.concurrency = (rawConc >= 0 && rawConc <= 6) ? rawConc : 0;

  out.voiceId = currentSource();
  out.speechSource = out.voiceId === "local" ? "local" : "online";
  out.ttsVoice = voiceStore.api.us;
  out.ttsVoiceUK = voiceStore.api.uk;
  out.ttsVoiceLangs = cleanLangs(voiceStore.api.langs);
  out.edgeVoice = voiceStore.edge.us;
  out.edgeVoiceUK = voiceStore.edge.uk;
  out.edgeVoiceLangs = cleanLangs(voiceStore.edge.langs);
  out.localVoice = voiceStore.local.us;
  out.localVoiceUK = voiceStore.local.uk;
  out.localVoiceLangs = cleanLangs(voiceStore.local.langs);
  return out;
}

// 只保留语言 key 合法且有值的项
function cleanLangs(map) {
  const out = {};
  if (!map || typeof map !== "object") return out;
  for (const k of Object.keys(map)) {
    const key = canonicalLang(k);
    const v = String(map[k] || "").trim();
    if (key && v && SPEECH_KEYS.has(key)) out[key] = v;
  }
  return out;
}

async function save() {
  const cur = await chrome.storage.local.get("settings");
  const picked = collect();
  const merged = Object.assign({}, DEFAULTS, cur.settings || {}, picked);
  await chrome.storage.local.set({ settings: merged });
  status("已保存");
  return merged;
}

const CUSTOM_VOICE = "__custom__";

function addOption(sel, value, text) {
  const opt = document.createElement("option");
  opt.value = value;
  opt.textContent = text || value;
  sel.appendChild(opt);
}

// Edge 音色名太长，下拉里只显示 Jenny / Sonia / Xiaoxiao 这种短名
function voiceLabel(src, value) {
  if (src === "edge") {
    return String(value).replace(/^[a-z]{2,3}-[A-Za-z]{2,4}-/, "").replace(/Neural$/, "");
  }
  return value;
}

// 常见语言代码：只用来判断「这个音色绑定在哪种语言上」，
// 避免把 my-voice 这类自定义名字误判成外语。
const LANG_CODES = new Set([
  "en", "zh", "ja", "ko", "fr", "de", "es", "it", "pt", "ru", "ar", "hi", "nl",
  "pl", "tr", "vi", "th", "id", "ms", "sv", "da", "fi", "nb", "no", "cs", "sk",
  "hu", "ro", "el", "he", "uk", "bg", "hr", "sr", "sl", "et", "lv", "lt", "ca",
  "eu", "gl", "fa", "ur", "ta", "te", "bn", "gu", "kn", "ml", "mr", "pa", "sw",
  "af", "sq", "hy", "az", "be", "bs", "cy", "eo", "fil", "ga", "is", "ka", "kk",
  "km", "ky", "lo", "mk", "mn", "my", "ne", "si", "so", "tl", "uz", "am", "yo", "zu",
  "cmn", "yue", "wuu", "nan", "hak", "iw", "in", "jw", "ji", "mo", "nob", "nno"
]);

function normalizeLangTag(v) {
  const s = String(v || "").trim().toLowerCase().replace(/[_\s]+/g, "-");
  const m = s.match(/^([a-z]{2,3})(?:-([a-z0-9]{2,8}))?/);
  if (!m) return "";
  return m[2] ? m[1] + "-" + m[2] : m[1];
}

// 接口元数据里写成 american / British / en-US 的，统一成 us / uk / both / other
function accentWordOf(v) {
  const s = String(v || "").trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (!s) return "";
  if (/(^|[^a-z])(us|usa|united-states|american)($|[^a-z])/.test(s)) return "us";
  if (/(^|[^a-z])(gb|uk|united-kingdom|british|britain)($|[^a-z])/.test(s)) return "uk";
  if (s === "en" || /^english($|-|\()/.test(s)) return "both";
  if (/^(en-)?(australian|canadian|irish|indian|new-zealand|south-african)/.test(s)) return "both";
  return "";
}

// us = 美音，uk = 英音，both = 接口自动判断语言（两个列表都放），other = 绑定在其他语言上
function voiceAccent(id, lang) {
  const raw = String(id || "").trim();
  const meta = String(lang || "").trim();
  if (meta) {
    const word = accentWordOf(meta);
    if (word) return word;
    const tag = normalizeLangTag(meta);
    if (tag === "en-us") return "us";
    if (tag === "en-gb") return "uk";
    if (/^en(-|$)/.test(tag)) return "both";
    if (tag) return "other";
  }
  if (!raw) return "both";

  const low = raw.toLowerCase();
  // Kokoro：a/b 前缀分别是美式、英式英语；e/f/h/i/j/p/z 是其他语言
  const kk = low.match(/^([abefhijpz])([fm])_/);
  if (kk) {
    if (kk[1] === "a") return "us";
    if (kk[1] === "b") return "uk";
    return "other";
  }

  // Azure / Edge / Google / Piper 这类「语言-地区-名字」：en-US-xxx、en_US-xxx
  const s = low.replace(/_/g, "-");
  const m = s.match(/(^|[^a-z])([a-z]{2,3})-([a-z]{2})(?=$|[^a-z])/);
  if (m && LANG_CODES.has(m[2])) {
    if (m[2] === "en") return m[3] === "us" ? "us" : m[3] === "gb" ? "uk" : "both";
    return "other";
  }

  // alloy、verse、Kore、UUID、自定义名字：没有语言语义，交给模型自动判断
  return "both";
}

function apiEntries() {
  if (!apiVoices || !apiVoices.length) return [];
  const out = [];
  for (const v of apiVoices) {
    if (typeof v === "string") {
      const id = v.trim();
      if (id) out.push({ id, lang: "" });
      continue;
    }
    if (!v || typeof v !== "object") continue;
    const id = String(v.id || v.voice_id || v.voice || v.name || "").trim();
    if (!id) continue;
    out.push({ id, lang: String(v.lang || v.language || "").trim() });
  }
  return out;
}

const KOKORO_LANGS = { a: "en", b: "en", e: "es", f: "fr", h: "other", i: "it", j: "ja", p: "pt", z: "zh" };

// 任意标签/元数据 → 翻译支持的规范语言 key；不支持的返回空串
function canonicalLang(v) {
  const t = normalizeLangTag(v);
  if (!t) return "";
  const base = t.split("-")[0];
  if (base === "en") return "en";
  if (base === "zh" || base === "cmn" || base === "yue") {
    return /-(tw|hk|mo)($|-)/.test(t) || /-hant/.test(t) || base === "yue" ? "zh-TW" : "zh";
  }
  return SPEECH_KEYS.has(base) ? base : "";
}

function looksLikeLangTag(v) {
  return /^[a-z]{2,3}([-_][a-z0-9]{2,8})?$/i.test(String(v || "").trim());
}

// 音色绑定在哪种语言上：en / zh / zh-TW / ja ...；"" 表示语言无关；
// "other" 表示明确绑在翻译不支持的语言上，不该出现在任何下拉里
function voiceLangKey(id, lang) {
  const meta = String(lang || "").trim();
  if (meta) {
    if (accentWordOf(meta)) return "en";
    const hit = canonicalLang(meta);
    if (hit) return hit;
    if (looksLikeLangTag(meta)) return "other";
  }
  const raw = String(id || "").trim();
  if (!raw) return "";
  const low = raw.toLowerCase();
  // Kokoro：a/b=英语，e=西班牙语，f=法语，h=印地语（不支持），i=意大利语，j=日语，p=葡萄牙语，z=中文
  const kk = low.match(/^([abefhijpz])([fm])_/);
  if (kk) return KOKORO_LANGS[kk[1]] || "";
  // Azure / Edge / Google / Piper：en-US-xxx、zh_CN-xxx
  const s = low.replace(/_/g, "-");
  const m = s.match(/(^|[^a-z])([a-z]{2,3})-([a-z]{2})(?=$|[^a-z])/);
  if (m && LANG_CODES.has(m[2])) {
    const hit = canonicalLang(m[2] + "-" + m[3]);
    return hit || "other";
  }
  return "";
}

function langLabel(key) {
  return SPEECH_LABEL[key] || String(key || "");
}

function langTagFor(key) {
  return LANG_TAGS[key] || key || "en-US";
}

function availableLangKeys(src) {
  return SPEECH_LANGS.map((l) => l.key).filter((key) => {
    if (key === "en") return true;
    if (src === "edge") return (EDGE_LANG_VOICES[key] || []).length > 0;
    if (src === "local") return localNamesByKey(key).length > 0;
    return apiEntries().some((e) => voiceLangKey(e.id, e.lang) === key);
  });
}

function setLangOptions(src) {
  const sel = $("voiceLang");
  if (!sel) return;
  const cur = sel.value || "en";
  const keys = new Set(availableLangKeys(src || currentSource()));
  sel.innerHTML = "";
  for (const l of SPEECH_LANGS) {
    if (!keys.has(l.key)) continue;
    addOption(sel, l.key, l.key === "en" ? "英文（美音 / 英音）" : l.label);
  }
  sel.value = keys.has(cur) ? cur : "en";
}

function langKey() {
  const el = $("voiceLang");
  return (el && el.value) || "en";
}

function previewLang() {
  const key = langKey();
  return key === "en" ? "en-US" : langTagFor(key);
}

function getStored(src, which) {
  const key = langKey();
  if (key !== "en") {
    if (which !== "us") return "";
    const map = voiceStore[src].langs || {};
    return String(map[key] || "").trim();
  }
  return String(voiceStore[src][which] || "").trim();
}

function setStored(src, which, value) {
  const key = langKey();
  if (key !== "en") {
    if (which !== "us") return;
    voiceStore[src].langs = voiceStore[src].langs || {};
    voiceStore[src].langs[key] = String(value || "").trim();
    return;
  }
  voiceStore[src][which] = String(value || "").trim();
}

function apiSplit(langCode) {
  const key = canonicalLang(langCode) || "en";
  const entries = apiEntries();

  // 非英语：该语言的音色排前面，语言无关的音色（alloy / Kore / UUID）跟在后面
  if (key !== "en") {
    const own = [];
    const generic = [];
    for (const e of entries) {
      const k = voiceLangKey(e.id, e.lang);
      if (k === key) own.push(e.id);
      else if (k === "") generic.push(e.id);
    }
    const all = own.concat(generic);
    return { us: all, uk: [], usDefault: own[0] || generic[0] || "", ukDefault: "" };
  }

  const us = [];
  const uk = [];
  let usFirst = "", ukFirst = "", usExact = "", ukExact = "";
  for (const e of entries) {
    const accent = voiceAccent(e.id, e.lang);
    if (accent === "us" || accent === "both") {
      us.push(e.id);
      if (!usFirst) usFirst = e.id;
      if (accent === "us" && !usExact) usExact = e.id;
    }
    if (accent === "uk" || accent === "both") {
      uk.push(e.id);
      if (!ukFirst) ukFirst = e.id;
      if (accent === "uk" && !ukExact) ukExact = e.id;
    }
  }
  let usDefault = usExact || usFirst;
  let ukDefault = ukExact || ukFirst;
  // 只有英音音色时，美音列表也借它兜底，避免完全没有可用的美音
  if (!us.length && uk.length) {
    for (const id of uk) us.push(id);
    usDefault = ukDefault;
  }
  return {
    us,
    uk,
    usDefault: usDefault || ukDefault,
    ukDefault: ukDefault || usDefault
  };
}

// 单个语言的全部候选音色（非英语只用一个下拉）
function langVoiceChoices(src, key) {
  if (src === "edge") return (EDGE_LANG_VOICES[key] || []).slice();
  if (src === "local") return localNamesByKey(key);
  return apiSplit(key).us;
}

function voiceChoices(src, which) {
  const key = langKey();
  if (key !== "en") return langVoiceChoices(src, key);
  if (src === "api") return apiSplit("en")[which === "uk" ? "uk" : "us"];
  if (src === "edge") return EDGE_VOICES[which === "uk" ? "en-GB" : "en-US"].slice();
  return localNames(which === "uk" ? "en-GB" : "en-US");
}

function localDefault(lang) {
  return localNames(lang)[0] || "";
}

function fillVoice(src, which) {
  const sel = $(which === "us" ? "voiceUS" : "voiceUK");
  const extra = $(which === "us" ? "voiceUSCustom" : "voiceUKCustom");
  const values = voiceChoices(src, which);
  const code = langKey();
  const nonEn = code !== "en";
  const emptyLabel = which === "uk"
    ? (src === "api" ? "（同美音）" : "（默认 Sonia）")
    : nonEn
      ? (values.length ? "（未选音色）" : "（该语言暂无音色）")
      : src === "api"
        ? (values.length ? "（未选音色）" : "（先拉取音色列表）")
        : "（默认 Jenny）";

  sel.innerHTML = "";
  extra.value = "";
  extra.hidden = true;

  if (src === "local") {
    // 本机音色不留「系统默认」：系统默认常常是难听的玩具音色，直接用列表第一个
    if (!values.length) {
      addOption(sel, "", nonEn ? "（没读到" + langLabel(code) + "系统音色）" : "（未读到系统音色）");
      sel.value = "";
      return;
    }
    let cur = getStored(src, which);
    if (!cur || !values.includes(cur)) {
      cur = values[0];
      setStored(src, which, cur);
    }
    for (const v of values) addOption(sel, v, voiceLabel(src, v));
    sel.value = cur;
    return;
  }

  let cur = getStored(src, which);
  // 非英语语言首次打开时自动选该语言的第一个音色
  if (nonEn && !cur && values.length) {
    cur = values[0];
    setStored(src, which, cur);
  }
  addOption(sel, "", emptyLabel);
  const seen = new Set([""]);
  for (const v of values) {
    if (seen.has(v)) continue;
    seen.add(v);
    addOption(sel, v, voiceLabel(src, v));
  }
  addOption(sel, CUSTOM_VOICE, "自定义…");
  const guess = values[0] || (src === "edge"
    ? (nonEn ? langTagFor(code) + "-XxxNeural" : which === "uk" ? "en-GB-SoniaNeural" : "en-US-JennyNeural")
    : which === "uk" ? "bf_emma" : "af_bella");
  extra.placeholder = "输入音色名，如 " + guess;

  if (!cur) {
    sel.value = "";
    return;
  }
  if (!seen.has(cur)) {
    sel.value = CUSTOM_VOICE;
    extra.value = cur;
    extra.hidden = false;
    return;
  }
  sel.value = cur;
}

function refreshVoices() {
  const src = currentSource();
  // 系统音色是异步加载的，读完要重算「发音语言」里哪些语言有音色
  setLangOptions(src);
  const nonEn = langKey() !== "en";
  fillVoice(src, "us");
  if (!nonEn) fillVoice(src, "uk");
  updateVoiceState();
}

let localKick = false;
function kickLocalVoices() {
  if (localKick || localVoices().length) return;
  localKick = true;
  ensureVoices().then(() => {
    localKick = false;
    if (currentSource() === "local") refreshVoices();
  });
}

function showSource(src, doPreview) {
  const api = src === "api";
  setLangOptions(src);
  const code = langKey();
  const nonEn = code !== "en";
  $("apiConfig").hidden = !api;
  $("voiceLangField").hidden = false;
  $("voiceUKField").hidden = nonEn;
  $("usLabel").textContent = nonEn ? langLabel(code) + "音色" : "美音";
  $("usHint").textContent = nonEn
    ? (src === "edge" ? "Edge 该语言神经音色"
      : src === "local" ? "本机该语言音色" : "接口返回的该语言音色")
    : src === "edge" ? "Edge 神经音色，默认 Jenny"
      : api ? "接口音色，先拉取列表" : "本机系统音色";
  $("previewUK").hidden = nonEn;
  $("previewUS").textContent = nonEn ? "试听" + langLabel(code) : "试听美音";
  $("checkVoices").textContent = nonEn ? "检测音色" : "检测两个音";
  fillVoice(src, "us");
  if (!nonEn) fillVoice(src, "uk");
  if (src === "local") kickLocalVoices();
  updateVoiceState();
  if (doPreview) autoPreview({ source: src, lang: previewLang() });
}

function voiceOk(src, value) {
  if (!value) return true;
  if (src === "local") return localVoices().some((v) => v.name === value);
  if (src === "edge") return EDGE_ALL.has(value);
  if (!apiVoices || !apiVoices.length) return true;
  return apiEntries().some((e) => e.id === value);
}

function effective(src, lang) {
  const st = voiceStore[src];
  const us = st.us.trim() || (src === "edge" ? "en-US-JennyNeural"
    : src === "api" ? "" : localDefault("en-US"));
  // 英音留空时：本机取英音列表第一个，Edge 用 Sonia；接口音色留空就沿用美音（自动判断语言的音色两边相同）
  const ukRaw = st.uk.trim();
  const uk = ukRaw || (src === "edge" ? "en-GB-SoniaNeural"
    : src === "api" ? us : (localDefault("en-GB") || us));
  return lang === "en-GB"
    ? { value: uk, same: !ukRaw && src === "api", us }
    : { value: us, same: false, us };
}

function updateVoiceState() {
  const src = currentSource();
  const code = langKey();
  if (code !== "en") {
    const v = getStored(src, "us");
    const parts = [langLabel(code) + "音色：" + (v || "（未选）") +
      (voiceOk(src, v) ? "" : "（不存在，换一个）")];
    if (src === "local" && !localVoices().length) parts.push("还没读到系统音色");
    if (src === "api") {
      if (!$("ttsModel").value.trim()) parts.push("还没填发音模型");
      if (!v) parts.push("还没选该语言的音色，先拉取音色列表");
    }
    setVoiceState(parts.join(" · "));
    return;
  }
  const us = effective(src, "en-US").value;
  const uk = effective(src, "en-GB");
  const parts = [
    "美音：" + (us || "（未选）") + (voiceOk(src, us) ? "" : "（不存在，换一个）"),
    "英音：" + (uk.same ? (us || "（未选）") + "（同美音）" : (uk.value || "（未选）")) +
      (voiceOk(src, uk.value) ? "" : "（不存在，换一个）")
  ];
  if (src === "local" && !localVoices().length) parts.push("还没读到系统音色");
  if (src === "api" && !$("ttsModel").value.trim()) parts.push("还没填发音模型");
  if (src === "api" && !us) parts.push("还没选接口音色，先拉取音色列表");
  if (src === "api" && !us && availableLangKeys("api").length > 1) parts.push("可在上方「发音语言」里切换");
  setVoiceState(parts.join(" · "));
}

async function fetchVoices() {
  voiceTip("正在读取音色列表…");
  const res = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "listVoices", settings: collect() }, (r) => {
      resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : (r || {}));
    });
  });
  const voices = res.voices || [];
  if (res.error && !voices.length) { voiceTip("拉取失败：" + res.error, true); return; }
  if (!voices.length) { voiceTip("接口没有返回音色列表，可手动填写音色名", true); return; }

  apiVoices = voices;
  setLangOptions("api");
  const en = apiSplit("en");
  // 拉取成功后给空着的口音补一个默认项，避免还要手动挑一轮
  if (!voiceStore.api.us.trim() && en.usDefault) voiceStore.api.us = en.usDefault;
  const usNow = voiceStore.api.us.trim();
  if (!voiceStore.api.uk.trim() && en.ukDefault && en.ukDefault !== usNow) {
    voiceStore.api.uk = en.ukDefault;
  }
  if (currentSource() === "api") showSource("api", false);
  updateVoiceState();
  voiceTip("已拉取 " + apiEntries().length +
    " 个音色：英文按美音/英音拆分，其他语言已加入上方「发音语言」下拉");
}

async function fetchModels() {
  const s = await save();
  status("正在读取模型列表…");
  const res = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "listModels", settings: s }, (r) => {
      resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : (r || {}));
    });
  });
  if (res.error) { status("读取失败：" + res.error, true); return; }
  const models = res.models || [];
  if (!models.length) {
    status("接口通了，但模型列表是空的 —— 请确认模型服务已加载，且 /v1/models 返回模型列表", true);
    return;
  }

  const sel = $("modelList");
  sel.innerHTML = "";
  for (const m of models) {
    const opt = document.createElement("option");
    opt.value = m;
    opt.textContent = m;
    sel.appendChild(opt);
  }
  sel.style.display = "block";
  sel.value = models.includes(s.model) ? s.model : models[0];
  $("model").value = sel.value;
  const skipped = (res.all || []).length - models.length;
  status("找到 " + models.length + " 个对话模型" +
    (skipped > 0 ? "（已过滤 " + skipped + " 个向量/重排模型）" : "") +
    "，已选中 " + sel.value + "，记得点保存");
}

async function test() {
  const s = await save();
  if (!s.endpoint) { status("先填写接口地址", true); return; }
  if (!s.model) { status("先选一个模型", true); return; }
  status("请求中…");
  const t0 = Date.now();
  const sample = s.sourceLang === "中文"
    ? "会议已推迟，另行通知。"
    : "The meeting has been postponed until further notice.";
  const res = await new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: "translate", texts: [sample], sourceLang: s.sourceLang, lang: s.targetLang },
      (r) => resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : (r || {}))
    );
  });
  if (res.error) { status("失败：" + res.error, true); return; }
  const out = (res.results || [])[0];
  if (!out) { status("模型返回为空 —— 请稍后重试，或在设置中调大输出长度上限", true); return; }
  status("成功（" + ((Date.now() - t0) / 1000).toFixed(1) + " 秒）：" + out);
}

function stopPreview() {
  previewSeq++;
  if (previewAudio) {
    try { previewAudio.pause(); } catch (e) { }
    previewAudio = null;
  }
  if (previewUrl) {
    try { URL.revokeObjectURL(previewUrl); } catch (e) { }
    previewUrl = "";
  }
  previewUtter = null;
  try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) { }
  return previewSeq;
}

function b64ToUrl(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: type || "audio/mpeg" }));
}

function dropUrl(url) {
  try { URL.revokeObjectURL(url); } catch (e) { }
  if (previewUrl === url) previewUrl = "";
  if (previewAudio && previewAudio.src === url) previewAudio = null;
}

async function playUrl(url, rate) {
  const a = new Audio(url);
  a.playbackRate = rate;
  previewAudio = a;
  previewUrl = url;
  a.addEventListener("ended", () => {
    dropUrl(url);
    if (previewAudio === a) previewAudio = null;
  });
  await a.play();
}

function apiRequest(text, lang, settings) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "apiTts", text, lang, settings },
      (r) => resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : (r || {})));
  });
}

function edgeRequest(text, voice, lang) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "edgeTts", text, voice, lang },
      (r) => resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : (r || {})));
  });
}

// Edge 音色自带地区（zh-HK-xxx / pt-BR-xxx），合成时按音色本身的地区播
function edgeLocale(voice) {
  const m = String(voice || "").match(/^([a-z]{2,3})-([A-Za-z]{2})-/);
  return m ? m[1] + "-" + m[2] : "";
}

async function preview(opts) {
  const o = opts || {};
  const src = SOURCES.includes(o.source) ? o.source : currentSource();
  const want = typeof o.lang === "string" && o.lang ? o.lang : previewLang();
  const lang = want === "en" ? "en-US" : want;
  const key = canonicalLang(lang) || "en";
  const rate = Number($("ttsRate").value) || 1;
  const seq = stopPreview();
  const stale = () => seq !== previewSeq;
  previewTip("试听中…");

  if (src === "api") {
    const s = collect();
    if (!s.ttsModel.trim()) {
      previewTip("接口发音需要先在「接口发音配置」里填写发音模型", true);
      return;
    }
    const voice = key === "en"
      ? (lang === "en-GB" ? effective("api", "en-GB").value : effective("api", "en-US").value)
      : String((voiceStore.api.langs || {})[key] || "").trim();
    if (!voice) {
      previewTip(key === "en"
        ? "接口发音还没选音色，先在下面点「拉取音色列表」"
        : "接口发音还没选「" + langLabel(key) + "」音色，先拉取音色列表", true);
      return;
    }
    const res = await apiRequest(sampleFor(lang), lang, s);
    if (stale()) return;
    if (res.error || !res.b64) {
      previewTip("接口发音没取到音频：" + (res.error || "空音频") + "（可换一个音色）", true);
      return;
    }
    const objUrl = b64ToUrl(res.b64, res.type);
    try {
      await playUrl(objUrl, rate);
      if (stale()) return;
      const label = key === "en" ? (lang === "en-GB" ? "英音" : "美音") : langLabel(key);
      previewTip(label + " · 接口发音 · " + voice + " · " + rate + "×");
    } catch (e) {
      dropUrl(objUrl);
      previewTip("播放失败：" + (e.message || e), true);
    }
    return;
  }

  if (src === "edge") {
    const edgeLang = lang === "en-GB" ? "en-GB" : "en-US";
    const voice = key === "en"
      ? (effective("edge", edgeLang).value ||
        (edgeLang === "en-GB" ? "en-GB-SoniaNeural" : "en-US-JennyNeural"))
      : (String((voiceStore.edge.langs || {})[key] || "").trim() ||
        (EDGE_LANG_VOICES[key] || [])[0] || "");
    if (!voice) {
      previewTip("Edge 没有「" + langLabel(key) + "」音色，换一种语言试试", true);
      return;
    }
    const speak = edgeLocale(voice) || (key === "en" ? edgeLang : langTagFor(key));
    const res = await edgeRequest(sampleFor(speak), voice, speak);
    if (stale()) return;
    if (res.error || !res.b64) {
      previewTip("Edge 发音没取到音频：" + (res.error || "空音频") + "（可换一个音色）", true);
      return;
    }
    const objUrl = b64ToUrl(res.b64, res.type);
    try {
      await playUrl(objUrl, rate);
      if (stale()) return;
      const label = key === "en" ? (edgeLang === "en-GB" ? "英音" : "美音") : langLabel(key);
      previewTip(label + " · Edge 发音 · " + voice + " · " + rate + "×");
    } catch (e) {
      dropUrl(objUrl);
      previewTip("播放失败：" + (e.message || e), true);
    }
    return;
  }

  if (!window.speechSynthesis) { previewTip("这个浏览器不支持本机语音", true); return; }
  await ensureVoices();
  if (stale()) return;

  const localLang = lang === "en-GB" ? "en-GB" : "en-US";
  const all = localVoices();
  const us = voiceStore.local.us.trim() || localDefault("en-US");
  const uk = voiceStore.local.uk.trim() || localDefault("en-GB") || us;
  const name = key === "en"
    ? (localLang === "en-GB" ? uk : us)
    : (String((voiceStore.local.langs || {})[key] || "").trim() || localNamesByKey(key)[0] || "");
  const v = name ? all.find((x) => x.name === name) : null;
  if (name && !v) {
    previewTip("本机没有「" + name + "」这个音色，请在音色列表里换一个", true);
    return;
  }
  if (key !== "en" && !name) {
    previewTip("本机没有「" + langLabel(key) + "」音色，请在系统里安装对应的语音包", true);
    return;
  }
  const fallbackLang = key === "en" ? (localLang === "en-GB" && uk === us ? "en-US" : localLang) : langTagFor(key);
  const u = new SpeechSynthesisUtterance(sampleFor(fallbackLang));
  u.lang = v ? (v.lang || fallbackLang) : fallbackLang;
  u.rate = rate;
  u.pitch = 1;
  if (v) u.voice = v;
  previewUtter = u;
  u.onend = () => { if (previewUtter === u) previewUtter = null; };
  u.onerror = () => { if (previewUtter === u) previewUtter = null; };
  // cancel() 后立刻 speak() 在部分平台会把开头吞掉，留一帧再播
  setTimeout(() => {
    if (stale()) return;
    try { speechSynthesis.speak(u); } catch (e) { previewTip("播放失败：" + (e.message || e), true); }
  }, 40);
  const spoken = key === "en"
    ? (v ? accentName(v.lang) : "系统默认")
    : langLabel(key);
  previewTip(spoken + " · 本机系统发音 · " + (v ? v.name : "系统默认") + " · " + rate + "×" +
    (key === "en" && localLang === "en-GB" && uk === us ? "（系统没有英音音色，沿用美音）" : ""));
}

async function checkVoices() {
  const src = currentSource();
  const s = collect();
  const code = langKey();
  setVoiceState("检测中…（不会播放）");

  if (code !== "en") {
    const name = getStored(src, "us");
    const tag = langTagFor(code);
    let text = "";
    if (src === "local") {
      await ensureVoices();
      if (!name) text = "不可用（没读到该语言的系统音色）";
      else text = localVoices().some((v) => v.name === name) ? "可用" : "不可用（系统里没有该音色）";
    } else if (src === "edge") {
      const voice = name || (EDGE_LANG_VOICES[code] || [])[0] || "";
      if (!voice) text = "不可用（Edge 没有该语言音色）";
      else {
        const locale = edgeLocale(voice) || tag;
        const r = await edgeRequest(sampleFor(locale), voice, locale);
        text = (r.error || !r.b64) ? "不可用（" + (r.error || "空音频") + "）" : "可用";
      }
    } else if (!s.ttsModel.trim()) text = "不可用（未填写发音模型）";
    else if (!name) text = "不可用（未选音色）";
    else {
      const r = await apiRequest(sampleFor(tag), tag, s);
      text = (r.error || !r.b64) ? "不可用（" + (r.error || "空音频") + "）" : "可用";
    }
    setVoiceState(langLabel(code) + "音色：" + text);
    return;
  }

  const us = effective(src, "en-US").value;
  const uk = effective(src, "en-GB");
  const out = [];

  for (const [label, lang, name] of [["美音", "en-US", us], ["英音", "en-GB", uk.value]]) {
    let text = "";
    if (src === "local") {
      await ensureVoices();
      if (!name) text = "可用（系统默认）";
      else text = localVoices().some((v) => v.name === name) ? "可用" : "不可用（系统里没有该音色）";
    } else if (src === "edge") {
      const r = await edgeRequest("Test.", name || "en-US-JennyNeural", lang);
      text = (r.error || !r.b64) ? "不可用（" + (r.error || "空音频") + "）" : "可用";
    } else {
      if (!s.ttsModel.trim()) text = "不可用（未填写发音模型）";
      else if (!name) text = "不可用（未选音色）";
      else {
        const r = await apiRequest("Test.", lang, s);
        text = (r.error || !r.b64) ? "不可用（" + (r.error || "空音频") + "）" : "可用";
      }
    }
    out.push(label + "：" + text);
  }
  setVoiceState(out.join(" · "));
}

function autoPreview(opts) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => preview(opts), 220);
}

$("save").addEventListener("click", save);
$("test").addEventListener("click", test);
$("fetchModels").addEventListener("click", fetchModels);
$("fetchVoices").addEventListener("click", fetchVoices);
$("clear").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "clearCache" }, () => status("缓存已清空"));
});
$("modelList").addEventListener("change", (e) => { $("model").value = e.target.value; });
$("toggleKey").addEventListener("click", () => {
  const inp = $("apiKey");
  const show = inp.type === "password";
  inp.type = show ? "text" : "password";
  $("toggleKey").textContent = show ? "隐藏" : "显示";
});
$("swapLang").addEventListener("click", () => {
  const srcEl = $("sourceLang");
  const tgtEl = $("targetLang");
  const curSrc = srcEl.value;
  const curTgt = tgtEl.value;
  if (curSrc === "自动检测") {
    srcEl.value = curTgt === "繁体中文" ? "中文" : curTgt;
    tgtEl.value = curTgt === "中文" || curTgt === "繁体中文" ? "英文" : "中文";
    return;
  }
  const hasSrcInTgt = Array.from(tgtEl.options).some((o) => o.value === curSrc);
  const hasTgtInSrc = Array.from(srcEl.options).some((o) => o.value === curTgt);
  if (hasSrcInTgt && hasTgtInSrc) {
    srcEl.value = curTgt;
    tgtEl.value = curSrc;
  }
});

document.querySelectorAll('input[name="speechSource"]').forEach((el) => {
  el.addEventListener("change", () => { if (el.checked) showSource(el.value, true); });
});

$("voiceLang").addEventListener("change", () => showSource(currentSource(), true));

function bindVoice(which) {
  const sel = $(which === "us" ? "voiceUS" : "voiceUK");
  const extra = $(which === "us" ? "voiceUSCustom" : "voiceUKCustom");
  const pickLang = () => which === "us" ? previewLang() : "en-GB";
  sel.addEventListener("change", () => {
    if (sel.value === CUSTOM_VOICE) {
      extra.hidden = false;
      extra.focus();
      setStored(currentSource(), which, extra.value.trim());
      updateVoiceState();
      return;
    }
    extra.hidden = true;
    extra.value = "";
    setStored(currentSource(), which, sel.value);
    updateVoiceState();
    autoPreview({ lang: pickLang() });
  });
  extra.addEventListener("input", () => {
    setStored(currentSource(), which, extra.value.trim());
    updateVoiceState();
  });
  extra.addEventListener("change", () => {
    setStored(currentSource(), which, extra.value.trim());
    updateVoiceState();
    autoPreview({ lang: pickLang() });
  });
}
bindVoice("us");
bindVoice("uk");

$("ttsRate").addEventListener("change", () => autoPreview({ lang: previewLang() }));
$("ttsModel").addEventListener("input", updateVoiceState);
$("previewUK").addEventListener("click", () => preview({ lang: "en-GB" }));
$("previewUS").addEventListener("click", () => preview({ lang: previewLang() }));
$("checkVoices").addEventListener("click", checkVoices);

if (window.speechSynthesis) {
  try { speechSynthesis.getVoices(); } catch (e) { }
  speechSynthesis.addEventListener("voiceschanged", () => {
    if (currentSource() === "local") refreshVoices();
  });
}

load();
