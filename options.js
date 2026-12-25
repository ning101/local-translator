// 设置页：接口/模型/鉴权、语言、并发、发音（来源/音色/试听）、测试连接、清缓存。
const FIELDS = ["endpoint", "model", "apiKey", "sourceLang", "targetLang", "chunkChars",
  "concurrency", "maxTokens", "temperature", "timeoutMs", "extraRule", "selectionButton",
  "hoverExplain", "hoverSpeak", "uiLang", "ttsRate", "ttsEndpoint", "ttsModel", "ttsApiKey",
  "ttsVoiceCatalog"];

const DEFAULTS = Object.assign({}, LT_DEFAULTS);

const SOURCES = ["api", "edge", "local"];

// 语言目录（key / 名称 / 发音标签 / 文字系统 / 别名）统一来自 i18n.js 的 LT_LANGS，
// 设置页只额外补一份 Edge 在线音色表，避免与 background / content 各存一份后字段漂移。
const EDGE_LANG_VOICES = {
  zh: ["zh-CN-XiaoxiaoNeural","zh-CN-XiaoyiNeural","zh-CN-YunjianNeural","zh-CN-YunxiNeural","zh-CN-YunxiaNeural","zh-CN-YunyangNeural","zh-CN-liaoning-XiaobeiNeural","zh-CN-shaanxi-XiaoniNeural"],
  "zh-TW": ["zh-TW-HsiaoChenNeural","zh-TW-HsiaoYuNeural","zh-TW-YunJheNeural","zh-HK-HiuGaaiNeural","zh-HK-HiuMaanNeural","zh-HK-WanLungNeural"],
  ja: ["ja-JP-NanamiNeural","ja-JP-KeitaNeural"],
  ko: ["ko-KR-SunHiNeural","ko-KR-InJoonNeural","ko-KR-HyunsuMultilingualNeural"],
  fr: ["fr-FR-DeniseNeural","fr-FR-EloiseNeural","fr-FR-HenriNeural","fr-FR-RemyMultilingualNeural","fr-FR-VivienneMultilingualNeural"],
  de: ["de-DE-KatjaNeural","de-DE-AmalaNeural","de-DE-ConradNeural","de-DE-KillianNeural","de-DE-FlorianMultilingualNeural","de-DE-SeraphinaMultilingualNeural"],
  es: ["es-ES-ElviraNeural","es-ES-AlvaroNeural","es-ES-XimenaNeural"],
  pt: ["pt-PT-RaquelNeural","pt-PT-DuarteNeural","pt-BR-FranciscaNeural","pt-BR-AntonioNeural","pt-BR-ThalitaMultilingualNeural"],
  it: ["it-IT-ElsaNeural","it-IT-IsabellaNeural","it-IT-DiegoNeural","it-IT-GiuseppeMultilingualNeural"],
  ru: ["ru-RU-SvetlanaNeural","ru-RU-DmitryNeural"],
  ar: ["ar-SA-ZariyahNeural","ar-SA-HamedNeural","ar-EG-SalmaNeural","ar-EG-ShakirNeural"],
  hi: ["hi-IN-SwaraNeural","hi-IN-MadhurNeural"],
  th: ["th-TH-PremwadeeNeural","th-TH-NiwatNeural"],
  vi: ["vi-VN-HoaiMyNeural","vi-VN-NamMinhNeural"],
  id: ["id-ID-GadisNeural","id-ID-ArdiNeural"],
  ms: ["ms-MY-YasminNeural","ms-MY-OsmanNeural"],
  nl: ["nl-NL-ColetteNeural","nl-NL-FennaNeural","nl-NL-MaartenNeural"],
  pl: ["pl-PL-ZofiaNeural","pl-PL-MarekNeural"],
  tr: ["tr-TR-EmelNeural","tr-TR-AhmetNeural"],
  uk: ["uk-UA-PolinaNeural","uk-UA-OstapNeural"],
  cs: ["cs-CZ-VlastaNeural","cs-CZ-AntoninNeural"],
  sv: ["sv-SE-SofieNeural","sv-SE-MattiasNeural"],
  da: ["da-DK-ChristelNeural","da-DK-JeppeNeural"],
  nb: ["nb-NO-IselinNeural","nb-NO-FinnNeural"],
  fi: ["fi-FI-SelmaNeural","fi-FI-NooraNeural","fi-FI-HarriNeural"],
  el: ["el-GR-AthinaNeural","el-GR-NestorasNeural"],
  he: ["he-IL-HilaNeural","he-IL-AvriNeural"],
  fa: ["fa-IR-DilaraNeural","fa-IR-FaridNeural"],
  ro: ["ro-RO-AlinaNeural","ro-RO-EmilNeural"],
  hu: ["hu-HU-NoemiNeural","hu-HU-TamasNeural"],
  ca: ["ca-ES-AlbaNeural","ca-ES-EnricNeural"],
  ta: ["ta-IN-PallaviNeural","ta-IN-ValluvarNeural"],
  bn: ["bn-BD-NabanitaNeural","bn-BD-PradeepNeural"],
  ur: ["ur-PK-AsadNeural","ur-PK-UzmaNeural"],
  fil: ["fil-PH-BlessicaNeural"]
};

const SPEECH_LANGS = LT_LANGS.map((r) => ({ key: r[0], label: r[1] }));
const SPEECH_LABEL = {};
for (const r of LT_LANGS) SPEECH_LABEL[r[0]] = r[1];
const SPEECH_KEYS = LT_SPEECH_KEYS;
const LANG_TAGS = LT_LANG_TAGS;

// 语言名称 / 代码 → 规范 key；不在目录里的返回空串
const langKeyOfName = ltLangKeyOf;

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

const EDGE_ALL = new Set([
  ...EDGE_VOICES["en-US"],
  ...EDGE_VOICES["en-GB"],
  ...Object.values(EDGE_LANG_VOICES).flat()
]);

const SAMPLE = "Beautiful morning, isn't it?";
const SAMPLES = {
  en: SAMPLE,
  zh: "今天天气很好，适合出去走走。",
  "zh-TW": "今天天氣很好，適合出去走走。",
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
  th: "วันนี้อากาศดีมาก",
  vi: "Hôm nay thời tiết rất đẹp.",
  id: "Hari ini cuacanya sangat cerah.",
  ms: "Hari ini cuaca sangat baik.",
  nl: "Het weer is vandaag prachtig.",
  pl: "Dziś jest piękna pogoda.",
  tr: "Bugün hava çok güzel.",
  uk: "Сьогодні чудова погода.",
  cs: "Dnes je krásné počasí.",
  sv: "Vädret är underbart idag.",
  da: "Vejret er dejligt i dag.",
  nb: "Været er nydelig i dag.",
  fi: "Sää on tänään kaunis.",
  el: "Ο καιρός είναι υπέροχος σήμερα.",
  he: "מזג האוויר נפלא היום.",
  fa: "امروز هوا بسیار خوب است.",
  ro: "Vremea este frumoasă astăzi.",
  hu: "Ma gyönyörű az idő.",
  ca: "Avui fa molt bon temps.",
  ta: "இன்று வானிலை மிகவும் நன்றாக உள்ளது.",
  bn: "আজ আবহাওয়া খুব সুন্দর।",
  ur: "آج موسم بہت خوبصورت ہے۔",
  fil: "Napakaganda ng panahon ngayon."
};

function sampleFor(lang) {
  const key = langKeyOfName(lang) || canonicalLang(lang) ||
    String(lang || "en").toLowerCase().split(/[-_]/)[0] || "en";
  return SAMPLES[key] || SAMPLES[String(lang || "").toLowerCase().split(/[-_]/)[0]] || SAMPLE;
}

let apiVoices = null;
let apiVoiceCatalog = {};

// 音色列表缓存：接口地址 / 发音模型 / Key 没变时直接复用，不用每次重新拉取
const VOICE_CACHE_KEY = "voiceListCache";
let voiceCacheSig = "";
let voiceCacheStale = false;

// 只看真正决定音色列表的字段；tts 项留空时沿用翻译接口的地址和 Key
function voiceConfigSig(s) {
  const get = (k) => String((s && s[k]) || "").trim();
  return JSON.stringify([
    get("ttsEndpoint") || get("endpoint"),
    get("ttsModel"),
    get("ttsApiKey") || get("apiKey")
  ]);
}

function readVoiceCache() {
  return new Promise((resolve) => {
    chrome.storage.local.get(VOICE_CACHE_KEY, (r) => resolve(r[VOICE_CACHE_KEY] || null));
  });
}

function writeVoiceCache(voices) {
  return new Promise((resolve) => {
    chrome.storage.local.set(
      { [VOICE_CACHE_KEY]: { sig: voiceConfigSig(collect()), voices } }, resolve);
  });
}

function clearVoiceCache() {
  return new Promise((resolve) => {
    chrome.storage.local.remove(VOICE_CACHE_KEY, resolve);
  });
}

// 配置变了以后，设置里按旧列表生成的语言候选也不能继续给网页端用
async function clearStoredVoiceCatalog() {
  const cur = await chrome.storage.local.get("settings");
  const stored = cur.settings || {};
  if (!Object.keys(stored.ttsVoiceCatalog || {}).length) return;
  await chrome.storage.local.set({ settings: Object.assign({}, stored, { ttsVoiceCatalog: {} }) });
}

// 模型列表缓存：地址 / Key 没变时复用上次拉取的选项；接口暂时不通也能显示已保存的模型
const MODEL_CACHE_KEY = "modelListCache";

function modelConfigSig(s, speech) {
  const get = (k) => String((s && s[k]) || "").trim();
  return JSON.stringify(speech
    ? [get("ttsEndpoint") || get("endpoint"), get("ttsApiKey") || get("apiKey")]
    : [get("endpoint"), get("apiKey")]);
}

function readModelCache() {
  return new Promise((resolve) => {
    chrome.storage.local.get(MODEL_CACHE_KEY, (r) => resolve(r[MODEL_CACHE_KEY] || null));
  });
}

function writeModelCache(s, chatIds, speechIds) {
  return new Promise((resolve) => {
    chrome.storage.local.set({
      [MODEL_CACHE_KEY]: {
        chat: { sig: modelConfigSig(s, false), ids: chatIds },
        speech: { sig: modelConfigSig(s, true), ids: speechIds }
      }
    }, resolve);
  });
}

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
const PREVIEW_DEBOUNCE_MS = 220;   // 试听按钮防抖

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
  const zh = LT_ACCENTS[l];
  if (zh) return ltT(zh);
  return l || ltT("未知");
}

function localVoices() {
  return (window.speechSynthesis && speechSynthesis.getVoices()) || [];
}

// macOS / iOS 自带的玩具音色与音效（Albert、Bells、Zarvox 等），读英文时明显不正常，不列出来。
// 名称归一化与列表来自 i18n.js，content.js 用同一份。
function isOddVoice(name) {
  const base = ltLocalBaseName(name);
  return !base || LT_NOVELTY_VOICES.has(base);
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

let loadedSnapshot = "";

// 切到接口发音时提示音色列表从哪来：用了缓存，还是配置变了要重拉
function voiceCacheTip() {
  if (voiceCacheStale) { voiceTip(ltT("接口配置已更改，请重新拉取音色列表"), true); return; }
  if (apiVoices && apiVoices.length) {
    voiceTip(ltT("已使用缓存的 {n} 个音色，配置未变无需重新拉取", { n: apiEntries().length }));
  }
}

// 串行化加载：onChanged 与初始加载并发时避免交错写回
let loadChain = Promise.resolve();
function load() {
  loadChain = loadChain.then(loadSettings).catch(() => { });
  return loadChain;
}

async function loadSettings() {
  const res = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "getSettings" }, (r) => {
      resolve(chrome.runtime.lastError ? null : (r || {}));
    });
  });
  if (!res) { voiceTip(ltT("读取设置失败，请刷新页面重试"), true); return; }
  const s = Object.assign({}, DEFAULTS, res.settings || {});
  // 先定界面语言，再填语言下拉，标签才会跟着语言走
  ltSetLang(s.uiLang);
  ltApplyI18n(document);
  populateLangSelects();
  // 旧配置里的「英语 / 日语」等别名归一到目录里的规范名称
  let source = s.sourceLang;
  let target = s.targetLang;
  if (source !== "自动检测" && langKeyOfName(source)) {
    source = SPEECH_LABEL[langKeyOfName(source)] || source;
  }
  if (langKeyOfName(target)) {
    target = SPEECH_LABEL[langKeyOfName(target)] || target;
  }
  s.sourceLang = source;
  s.targetLang = target;
  // 写回归一化结果：popup 等直接读 storage 的界面才不会继续显示旧别名
  const stored = res.settings || {};
  const migrated = {};
  if (source !== String(stored.sourceLang || "")) migrated.sourceLang = source;
  if (target !== String(stored.targetLang || "")) migrated.targetLang = target;
  if (Object.keys(migrated).length) {
    await chrome.storage.local.set({ settings: Object.assign({}, stored, migrated) });
  }
  for (const k of FIELDS) {
    const el = $(k);
    if (!el) continue;
    if (el.type === "checkbox") el.checked = !!s[k];
    else el.value = s[k] ?? "";
  }
  // 先用缓存里的模型列表填下拉，再保证当前配置值在列表里可见
  const modelCache = await readModelCache();
  const chatIds = modelCache && modelCache.chat && modelCache.chat.sig === modelConfigSig(s, false)
    ? modelCache.chat.ids : [];
  const speechIds = modelCache && modelCache.speech && modelCache.speech.sig === modelConfigSig(s, true)
    ? modelCache.speech.ids : [];
  fillModelSelect("model", chatIds, s.model);
  fillModelSelect("ttsModel", speechIds, s.ttsModel);
  const src = SOURCES.includes(s.voiceId) ? s.voiceId : "edge";
  setRadio(src);
  const cached = await readVoiceCache();
  voiceCacheSig = cached ? String(cached.sig || "") : "";
  apiVoices = cached && Array.isArray(cached.voices) && cached.sig === voiceConfigSig(s)
    ? cached.voices : null;
  // 缓存还在但当前配置对不上（例如别的页面改了接口），算作失效
  voiceCacheStale = !!cached && !apiVoices;
  apiVoiceCatalog = apiVoices && apiVoices.length
    ? buildApiVoiceCatalog()
    : cleanVoiceCatalog(s.ttsVoiceCatalog || (res.settings && res.settings.ttsVoiceCatalog));
  voiceStore.api = {
    us: String(s.ttsVoice || DEFAULTS.ttsVoice),
    uk: String(s.ttsVoiceUK || ""),
    langs: storedLangMap(s.ttsVoiceLangs)
  };
  const edgeUK = LT_DEAD_EDGE_VOICES[String(s.edgeVoiceUK || "").trim()] || String(s.edgeVoiceUK || "");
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
  showSource(src, false, preferredSpeechKey(s));
  if (src === "api") voiceCacheTip();
  updateBrowserLangHint(s.uiLang);
  loadedSnapshot = JSON.stringify(collect());
}

// 切换界面语言：立刻刷新页面文案与语言下拉，并把选择直接写回设置
async function applyUiLang(raw) {
  ltSetLang(raw);
  ltApplyI18n(document);
  const el = $("uiLang");
  if (el) el.value = raw;
  populateLangSelects();
  // 只换文案，不动用户已选的「发音语言」
  const keepVoiceLang = $("voiceLang") ? $("voiceLang").value : "";
  refreshVoices();
  showSource(currentSource(), false, keepVoiceLang || undefined);
  syncToggleKeyLabel();
  updateBrowserLangHint(raw);
  await persistUiLang(raw);
  loadedSnapshot = JSON.stringify(collect());
}

// 只写 uiLang，其余设置保持原样（避免把表单里没保存的改动一起写进去）
async function persistUiLang(raw) {
  const cur = await chrome.storage.local.get("settings");
  const merged = Object.assign({}, cur.settings || {}, { uiLang: raw });
  await chrome.storage.local.set({ settings: merged });
  status(ltT("界面语言已更新并保存"));
}

// 「跟随浏览器」后面标出浏览器当前语言，方便确认
function updateBrowserLangHint(raw) {
  const hint = $("browserLangHint");
  if (!hint) return;
  hint.textContent = raw === "auto"
    ? ltT("跟随浏览器（{lang}）", { lang: ltLangLabel(ltDetectLang() === "zh" ? "中文" : "英文") })
    : "";
}

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// 会被 clamp 的数值字段；保存时的「已调整」提示只应针对它们。
const NUMERIC_FIELDS = ["chunkChars", "concurrency", "maxTokens", "temperature", "timeoutMs", "ttsRate"];

let lastClampedFields = [];

function collect() {
  const out = {};
  for (const k of FIELDS) {
    const el = $(k);
    if (!el) continue;
    if (el.type === "checkbox") { out[k] = !!el.checked; continue; }
    let v = el.value;
    if (NUMERIC_FIELDS.includes(k)) {
      v = Number(v);
    }
    out[k] = v;
  }
  // 表单的 min/max 只在 submit 时生效，而「保存」是普通按钮，这里显式 clamp。
  // 记录被纠正过的字段，保存时提示用户，避免「明明填了 99999 却说已保存」的困惑。
  const beforeClone = Object.assign({}, out);
  out.chunkChars = clampNum(out.chunkChars, 120, 8000, DEFAULTS.chunkChars);
  out.maxTokens = clampNum(out.maxTokens, 200, 8000, DEFAULTS.maxTokens);
  out.temperature = clampNum(out.temperature, 0, 2, DEFAULTS.temperature);
  out.timeoutMs = clampNum(out.timeoutMs, 10000, 600000, DEFAULTS.timeoutMs);
  out.ttsRate = clampNum(out.ttsRate, 0.5, 1.5, DEFAULTS.ttsRate);
  const rawConc = Math.round(Number(out.concurrency));
  out.concurrency = (rawConc >= 0 && rawConc <= 6) ? rawConc : 0;
  // 只检查数值字段：旧写法对全部字段做 Number() 比较，""/false 会转成 0，
  // 把未勾选的复选框与空文本框也误报成「超出范围」。
  const clamped = NUMERIC_FIELDS.filter((k) =>
    k in beforeClone && Number.isFinite(Number(beforeClone[k])) &&
    Number(beforeClone[k]) !== out[k]);
  lastClampedFields = clamped;

  out.voiceId = currentSource();
  out.speechSource = out.voiceId === "local" ? "local" : "online";
  out.ttsVoice = voiceStore.api.us;
  out.ttsVoiceUK = voiceStore.api.uk;
  out.ttsVoiceLangs = cleanLangs(voiceStore.api.langs);
  out.ttsVoiceCatalog = cleanVoiceCatalog(apiVoiceCatalog);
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

// 保存接口返回的全部候选音色（按语言归类），供内容脚本自动检测语言后直接选用
function cleanVoiceCatalog(map) {
  const out = {};
  if (!map || typeof map !== "object") return out;
  for (const k of Object.keys(map)) {
    const key = canonicalLang(k);
    if (!key || !SPEECH_KEYS.has(key)) continue;
    const list = Array.isArray(map[k]) ? map[k] : [];
    const ids = [];
    for (const v of list) {
      const id = String(v || "").trim();
      if (id && !ids.includes(id)) ids.push(id);
    }
    if (ids.length) out[key] = ids;
  }
  return out;
}

function buildApiVoiceCatalog() {
  const out = {};
  const generic = [];
  for (const e of apiEntries()) {
    const key = voiceLangKey(e.id, e.lang);
    if (key === "other") continue;
    if (!key) {
      // alloy/coral 这类无语言标记的音色常是多语种音色，作为各语言的兜底候选。
      if (!generic.includes(e.id)) generic.push(e.id);
      continue;
    }
    if (!SPEECH_KEYS.has(key)) continue;
    if (!out[key]) out[key] = [];
    if (!out[key].includes(e.id)) out[key].push(e.id);
  }
  if (generic.length) {
    for (const l of SPEECH_LANGS) {
      const key = l.key;
      if (!out[key]) out[key] = [];
      for (const id of generic) {
        if (!out[key].includes(id)) out[key].push(id);
      }
    }
  }
  return out;
}

async function save() {
  const cur = await chrome.storage.local.get("settings");
  const picked = collect();
  const merged = Object.assign({}, DEFAULTS, cur.settings || {}, picked);
  await chrome.storage.local.set({ settings: merged });
  // 保存后同步快照：否则 onChanged 触发的 load() 会拿钳制前的旧值再刷一遍表单
  loadedSnapshot = JSON.stringify(collect());
  if (lastClampedFields.length) {
    // 提示用界面标签而不是英文字段 id
    const fieldLabel = (key) => {
      const input = document.getElementById(key);
      const field = input && input.closest(".field");
      const label = field && field.querySelector("label");
      const text = label ? label.textContent.replace(/\s+/g, " ").trim() : "";
      return text ? text.slice(0, 24) : key;
    };
    status(ltT("已保存（{fields} 超出范围，已自动调整为允许值）", {
      fields: lastClampedFields.map(fieldLabel).join("、")
    }), true);
  } else {
    status(ltT("已保存"));
  }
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
  // 单独的 uk / uk-UA 是乌克兰语（ISO 639-1），不是英音 British；
  // 只有 en-UK / gb / british 这类明确写法才算英国口音
  if (/^uk(-|$)/.test(s)) return "other";
  if (/(^|[^a-z])(us|usa|united-states|american)($|[^a-z])/.test(s)) return "us";
  if (/(^|[^a-z])(gb|united-kingdom|british|britain)($|[^a-z])/.test(s)) return "uk";
  if (/(^|[^a-z])en-uk($|[^a-z])/.test(s)) return "uk";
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

  // provider:lang 形式（supertonic:uk）：冒号后是语言码，uk 是乌克兰语
  const colon = s.match(/:([a-z]{2,3})(?=$|[^a-z])/);
  if (colon) {
    if (colon[1] === "en") return "both";
    if (colon[1] === "us") return "us";
    if (colon[1] === "gb") return "uk";
    if (LANG_CODES.has(colon[1])) return "other";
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

const KOKORO_LANGS = { a: "en", b: "en", e: "es", f: "fr", h: "hi", i: "it", j: "ja", p: "pt", z: "zh" };

// 任意标签/元数据 → 翻译支持的规范语言 key；不支持的返回空串
function canonicalLang(v) {
  const key = ltSpeechKeyOf(normalizeLangTag(v));
  return key && SPEECH_KEYS.has(key) ? key : "";
}

function looksLikeLangTag(v) {
  return /^[a-z]{2,3}([-_][a-z0-9]{2,8})?$/i.test(String(v || "").trim());
}

// 音色绑定在哪种语言上：en / zh / zh-TW / ja ...；"" 表示语言无关；
// "other" 表示明确绑在翻译不支持的语言上，不该出现在任何下拉里
function voiceLangKey(id, lang) {
  const meta = String(lang || "").trim();
  if (meta) {
    const accent = accentWordOf(meta);
    // 只有 us / uk / both 才是英语口音；other 表示明确绑在别的语言上（如 uk 乌克兰语）
    if (accent === "us" || accent === "uk" || accent === "both") return "en";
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
  // provider:lang 形式（supertonic:uk）：冒号后的语言码优先，uk 是乌克兰语
  const colon = s.match(/:([a-z]{2,3})(?=$|[^a-z])/);
  if (colon) {
    if (colon[1] === "en" || colon[1] === "us" || colon[1] === "gb") return "en";
    if (LANG_CODES.has(colon[1])) {
      const hit = canonicalLang(colon[1]);
      return hit || "other";
    }
  }
  return "";
}

function langLabel(key) {
  return ltLangLabel(SPEECH_LABEL[key] || String(key || ""));
}

function langTagFor(key) {
  return LANG_TAGS[key] || key || "en-US";
}

function availableLangKeys(src) {
  if (src === "api") {
    const entries = apiEntries();
    if (!entries.length) return ["en"];
    const generic = entries.some((e) => !voiceLangKey(e.id, e.lang));
    return SPEECH_LANGS.map((l) => l.key).filter((key) =>
      key === "en" || generic || entries.some((e) => voiceLangKey(e.id, e.lang) === key));
  }
  return SPEECH_LANGS.map((l) => l.key).filter((key) => {
    if (key === "en") return true;
    if (src === "edge") return (EDGE_LANG_VOICES[key] || []).length > 0;
    return localNamesByKey(key).length > 0;
  });
}

function setLangOptions(src, preferKey) {
  const sel = $("voiceLang");
  if (!sel) return;
  const cur = (preferKey || sel.value || "en");
  const keys = new Set(availableLangKeys(src || currentSource()));
  sel.innerHTML = "";
  for (const l of SPEECH_LANGS) {
    if (!keys.has(l.key)) continue;
    addOption(sel, l.key, l.key === "en" ? ltT("英文（美音 / 英音）") : ltLangLabel(l.label));
  }
  if (keys.has(cur)) sel.value = cur;
  else if (keys.has("en")) sel.value = "en";
  else sel.value = Array.from(keys)[0] || "";
}

// 源语言 / 目标语言下拉由语言目录生成，避免 HTML 与语音表再次脱节
function populateLangSelects() {
  const src = $("sourceLang");
  const tgt = $("targetLang");
  if (!src || !tgt) return;
  // 重建下拉会丢掉当前选择，先记住再还原（切界面语言时不该改动语言方向）
  const keepSrc = src.value;
  const keepTgt = tgt.value;
  src.innerHTML = "";
  tgt.innerHTML = "";
  addOption(src, "自动检测", ltT("源语言：{name}", { name: ltT("自动检测") }));
  for (const r of LT_LANGS) {
    addOption(src, r[1], ltT("源语言：{name}", { name: ltLangLabel(r[1]) }));
    addOption(tgt, r[1], ltT("目标：{name}", { name: ltLangLabel(r[1]) }));
  }
  if (keepSrc) src.value = keepSrc;
  if (keepTgt) tgt.value = keepTgt;
}

// 发音语言默认跟随源语言；自动检测时跟随目标语言（英译中场景仍默认英文）
function preferredSpeechKey(settings) {
  const sk = langKeyOfName(settings.sourceLang);
  if (sk) return sk;
  const tk = langKeyOfName(settings.targetLang);
  if (settings.sourceLang === "自动检测" && tk === "zh") return "en";
  return tk || "en";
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

// 统一经 ltApiVoiceFor 取某语言的接口音色：
// 先看已保存的选择，再看拉取列表时存下的候选（ttsVoiceCatalog），否则试听会误报「未选音色」。
function apiVoiceForLang(key, lang) {
  return ltApiVoiceFor({
    ttsVoice: voiceStore.api.us,
    ttsVoiceUK: voiceStore.api.uk,
    ttsVoiceLangs: voiceStore.api.langs,
    ttsVoiceCatalog: apiVoiceCatalog
  }, lang);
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
    ? (src === "api" ? ltT("（同美音）") : ltT("（默认 Sonia）"))
    : nonEn
      ? (values.length ? ltT("（未选音色）") : ltT("（该语言暂无音色）"))
      : src === "api"
        ? (values.length ? ltT("（未选音色）") : ltT("（先拉取音色列表）"))
        : ltT("（默认 Jenny）");

  sel.innerHTML = "";
  extra.value = "";
  extra.hidden = true;

  if (src === "local") {
    // 本机音色不留「系统默认」：系统默认常常是难听的玩具音色，直接用列表第一个
    if (!values.length) {
      addOption(sel, "", nonEn ? ltT("（没读到{lang}系统音色）", { lang: langLabel(code) }) : ltT("（未读到系统音色）"));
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
  // 接口发音只能选服务端拉回来的音色，不给自定义入口
  if (src !== "api") addOption(sel, CUSTOM_VOICE, ltT("自定义…"));
  const guess = values[0] || (src === "edge"
    ? (nonEn ? langTagFor(code) + "-XxxNeural" : which === "uk" ? "en-GB-SoniaNeural" : "en-US-JennyNeural")
    : which === "uk" ? "bf_emma" : "af_bella");
  extra.placeholder = ltT("输入音色名，如 {guess}", { guess });

  if (!cur) {
    sel.value = "";
    return;
  }
  if (!seen.has(cur)) {
    if (src === "api") {
      // 旧的自定义音色或服务端已下线的音色：直接清掉，不再发给接口
      setStored(src, which, "");
      sel.value = "";
      return;
    }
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

function showSource(src, doPreview, preferKey) {
  const api = src === "api";
  setLangOptions(src, preferKey);
  const code = langKey();
  const nonEn = code !== "en";
  $("voiceFetchField").hidden = !api;
  $("voiceLangField").hidden = false;
  $("voiceUKField").hidden = nonEn;
  $("usLabel").textContent = nonEn ? ltT("{lang}音色", { lang: langLabel(code) }) : ltT("美音");
  $("usHint").textContent = nonEn
    ? (src === "edge" ? ltT("Edge 该语言神经音色")
      : src === "local" ? ltT("本机该语言音色") : ltT("接口返回的该语言音色"))
    : src === "edge" ? ltT("Edge 神经音色，默认 Jenny")
      : api ? ltT("接口音色，先拉取列表") : ltT("本机系统音色");
  $("previewUK").hidden = nonEn;
  $("previewUS").textContent = nonEn ? ltT("试听{name}", { name: langLabel(code) }) : ltT("试听美音");
  $("checkVoices").textContent = nonEn ? ltT("检测音色") : ltT("检测两个音");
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
    const v = src === "api" ? apiVoiceForLang(code, langTagFor(code)) : getStored(src, "us");
    const parts = [ltT("{lang}音色：{voice}", {
      lang: langLabel(code),
      voice: v || ltT("（未选）")
    }) + (voiceOk(src, v) ? "" : ltT("（不存在，换一个）"))];
    if (src === "local" && !localVoices().length) parts.push(ltT("还没读到系统音色"));
    if (src === "api") {
      if (!$("ttsModel").value.trim()) parts.push(ltT("还没选发音模型"));
      if (!v) parts.push(ltT("还没选该语言的音色，先拉取音色列表"));
    }
    setVoiceState(parts.join(" · "));
    return;
  }
  const us = effective(src, "en-US").value;
  const uk = effective(src, "en-GB");
  const parts = [
    ltT("美音：{voice}", { voice: us || ltT("（未选）") }) + (voiceOk(src, us) ? "" : ltT("（不存在，换一个）")),
    ltT("英音：{voice}", {
      voice: uk.same ? (us || ltT("（未选）")) + ltT("（同美音）") : (uk.value || ltT("（未选）"))
    }) + (voiceOk(src, uk.value) ? "" : ltT("（不存在，换一个）"))
  ];
  if (src === "local" && !localVoices().length) parts.push(ltT("还没读到系统音色"));
  if (src === "api" && !$("ttsModel").value.trim()) parts.push(ltT("还没选发音模型"));
  if (src === "api" && !us) parts.push(ltT("还没选接口音色，先拉取音色列表"));
  if (src === "api" && !us && availableLangKeys("api").length > 1) parts.push(ltT("可在上方「发音语言」里切换"));
  setVoiceState(parts.join(" · "));
}

async function fetchVoices() {
  voiceTip(ltT("正在读取音色列表…"));
  const res = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "listVoices", settings: collect() }, (r) => {
      resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : (r || {}));
    });
  });
  const voices = res.voices || [];
  if (res.error && !voices.length) { voiceTip(ltT("拉取失败：{err}", { err: res.error }), true); return; }
  if (!voices.length) { voiceTip(ltT("接口没有返回音色列表，可手动填写音色名"), true); return; }

  apiVoices = voices;
  apiVoiceCatalog = buildApiVoiceCatalog();
  voiceCacheStale = false;
  voiceCacheSig = voiceConfigSig(collect());
  await writeVoiceCache(voices);
  setLangOptions("api");
  // 自动检测会用到很多语言：拉取列表后为每个语言预选一个候选音色，
  // 不然运行时只能退回英文音色，出现「按钮是日文、读出来是英文」。
  for (const key of Object.keys(apiVoiceCatalog)) {
    if (!voiceStore.api.langs[key] && apiVoiceCatalog[key].length) {
      voiceStore.api.langs[key] = apiVoiceCatalog[key][0];
    }
  }
  const en = apiSplit("en");
  // 拉取成功后给空着的口音补一个默认项，避免还要手动挑一轮
  if (!voiceStore.api.us.trim() && en.usDefault) voiceStore.api.us = en.usDefault;
  const usNow = voiceStore.api.us.trim();
  if (!voiceStore.api.uk.trim() && en.ukDefault && en.ukDefault !== usNow) {
    voiceStore.api.uk = en.ukDefault;
  }
  if (currentSource() === "api") showSource("api", false);
  updateVoiceState();
  voiceTip(ltT("已拉取 {n} 个音色：英文按美音/英音拆分，其他语言已加入上方「发音语言」下拉，记得点保存", {
    n: apiEntries().length
  }));
}

// 接口地址 / 发音模型 / Key 一改，缓存的列表就不能代表新接口了
function invalidateVoiceCache() {
  const sig = voiceConfigSig(collect());
  if (sig === voiceCacheSig) return;
  voiceCacheSig = sig;
  const had = !!apiVoices || voiceCacheStale;
  apiVoices = null;
  apiVoiceCatalog = {};
  voiceCacheStale = had;
  if (had) {
    if (currentSource() === "api") showSource("api", false);
    voiceTip(ltT("接口配置已更改，请重新拉取音色列表"), true);
  }
  clearVoiceCache();
  clearStoredVoiceCatalog();
}

function requestModels(settings, purpose) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "listModels", settings, purpose }, (r) => {
      resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : (r || {}));
    });
  });
}

function fillModelSelect(id, ids, current, fresh) {
  const sel = $(id);
  if (!sel) return "";
  const list = [];
  for (const v of ids || []) {
    const x = String(v || "").trim();
    if (x && !list.includes(x)) list.push(x);
  }
  const cur = String(current || "").trim();
  // 拉取后以服务端返回为准，旧值不再保留；只有拉不到或列表为空时才留着旧值
  if (!fresh || !list.length) {
    if (cur && !list.includes(cur)) list.unshift(cur);
  }
  sel.innerHTML = "";
  if (!list.length) addOption(sel, "", ltT("（暂无模型，点拉取列表）"));
  else for (const v of list) addOption(sel, v, v);
  sel.value = cur && list.includes(cur) ? cur : (list[0] || "");
  return sel.value;
}

// 拉取后把新选中的模型写回设置，后台运行时才不会继续用旧模型
async function persistModels(model, ttsModel) {
  const cur = await chrome.storage.local.get("settings");
  const merged = Object.assign({}, cur.settings || {}, { model, ttsModel });
  await chrome.storage.local.set({ settings: merged });
}

async function fetchModels() {
  const s = await save();
  status(ltT("正在读取模型列表…"));
  // 一个按钮同时拉对话模型和发音模型。两边都从 /v1/models 取；
  // 发音接口地址填了才可能与对话接口不同，需要问两次，留空时同一接口一次就够。
  const chatRes = await requestModels(s, "chat");
  const speechRes = String(s.ttsEndpoint || "").trim()
    ? await requestModels(s, "speech")
    : chatRes;

  const chatModels = chatRes.models || [];
  // 发音接口没返回发音模型时，再退回到对话接口列表里找（有些服务把两类模型混在 /v1/models）
  const speechModels = speechRes.speechModels && speechRes.speechModels.length
    ? speechRes.speechModels
    : (chatRes.speechModels || []);
  const ttsErr = speechRes.error && !speechModels.length ? speechRes.error : "";
  // 只配了发音接口时，对话接口报错不该连累发音模型列表
  if (chatRes.error && !speechModels.length) {
    status(ltT("读取失败：{err}。请检查接口地址和 API Key 后重新拉取", { err: chatRes.error }), true);
    return;
  }
  const pickedChat = fillModelSelect("model", chatModels, s.model, true);
  const pickedTts = fillModelSelect("ttsModel", speechModels, s.ttsModel, true);
  await writeModelCache(s, chatModels, speechModels);
  await persistModels(pickedChat, pickedTts);
  loadedSnapshot = JSON.stringify(collect());
  invalidateVoiceCache();
  if (pickedTts !== String(s.ttsModel || "").trim()) updateVoiceState();
  const skipped = Math.max(0, (chatRes.all || []).length - chatModels.length - speechModels.length);

  if (!chatModels.length && !speechModels.length) {
    status(ltT("接口通了，但模型列表是空的 —— 请确认模型服务已加载，且 /v1/models 返回模型列表"), true);
    return;
  }
  const parts = [];
  if (chatRes.error) {
    parts.push(ltT("对话模型读取失败：{err}，请检查接口地址和 Key", { err: chatRes.error }));
  } else if (chatModels.length) {
    parts.push(ltT("找到 {n} 个对话模型（{name}）", { n: chatModels.length, name: pickedChat }));
  }
  if (speechModels.length) {
    parts.push(ltT("找到 {n} 个发音模型（{name}）", {
      n: speechModels.length,
      name: $("ttsModel").value.trim() || pickedTts
    }));
  } else if (ttsErr) {
    parts.push(ltT("发音模型拉取失败：{err}", { err: ttsErr }));
  } else {
    parts.push(ltT("没找到发音模型；请确认接口地址指向提供 /v1/models 的服务"));
  }
  status(ltT("{items}{skipped}，记得点保存", {
    items: parts.join("、"),
    skipped: skipped > 0 ? ltT("（已过滤 {m} 个其他类型模型）", { m: skipped }) : ""
  }), !!ttsErr || !!chatRes.error);
  if (currentSource() === "api") updateVoiceState();
}

async function test() {
  // 测试连接只带上当前表单值发一次请求，不应把未点的草稿悄悄写进存储。
  const cur = await chrome.storage.local.get("settings");
  const s = Object.assign({}, DEFAULTS, cur.settings || {}, collect());
  if (!s.endpoint) { status(ltT("先填写接口地址"), true); return; }
  if (!s.model) { status(ltT("先选一个模型"), true); return; }
  status(ltT("请求中…"));
  const t0 = Date.now();
  const sample = s.sourceLang === "中文"
    ? "会议已推迟，另行通知。"
    : "The meeting has been postponed until further notice.";
  const res = await new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: "translate", texts: [sample], sourceLang: s.sourceLang, lang: s.targetLang, settings: s },
      (r) => resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : (r || {}))
    );
  });
  if (res.error) { status(ltT("失败：{err}", { err: res.error }), true); return; }
  const out = (res.results || [])[0];
  if (!out) { status(ltT("模型返回为空 —— 请稍后重试，或在设置中调大输出长度上限"), true); return; }
  status(ltT("成功（{secs} 秒）：{out}", {
    secs: ((Date.now() - t0) / 1000).toFixed(1),
    out
  }));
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

// 微软按 UA 校验朗读连接，只有页面内的 WebSocket 能被扩展改成 Edge UA；
// 设置页是扩展页，Chrome 下后台发起的握手改不了 UA，一定被拒。
function edgePageOnlyTip() {
  return ltT("Chrome 里设置页连不上 Edge 发音：微软按 UA 拒绝扩展页发起的连接。请到任意网页里划词或悬停试听（Edge 浏览器可直接在本页试听）。");
}

function edgeBlockedInOptions() {
  return !/\bEdg\//i.test(String(navigator.userAgent || ""));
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
  previewTip(ltT("试听中…"));

  try {
  if (src === "api") {
    const s = collect();
    if (!s.ttsModel.trim()) {
      previewTip(ltT("接口发音需要先在「模型接口」里选择发音模型"), true);
      return;
    }
    const voice = key === "en"
      ? (lang === "en-GB" ? effective("api", "en-GB").value : effective("api", "en-US").value)
      : apiVoiceForLang(key, lang);
    // 英文必须显式选音色；其他语言交给后台按同样规则解析（已保存 > 候选音色），
    // 免得这里报「未选音色」而页面里其实能读出来
    if (!voice && key === "en") {
      previewTip(ltT("接口发音还没选音色，先点「拉取音色列表」"), true);
      return;
    }
    const res = await apiRequest(sampleFor(lang), lang, s);
    if (stale()) return;
    if (res.error || !res.b64) {
      previewTip(ltT("接口发音没取到音频：{err}（可换一个音色）", { err: res.error || ltT("空音频") }), true);
      return;
    }
    const objUrl = b64ToUrl(res.b64, res.type);
    try {
      await playUrl(objUrl, rate);
      if (stale()) return;
      const label = key === "en" ? (lang === "en-GB" ? ltT("英音") : ltT("美音")) : langLabel(key);
      previewTip(label + " · " + ltT("接口发音") + " · " + (voice || ltT("（自动选择）")) + " · " + rate + "×");
    } catch (e) {
      dropUrl(objUrl);
      previewTip(ltT("播放失败：{err}", { err: e.message || e }), true);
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
      previewTip(ltT("Edge 没有「{lang}」音色，换一种语言试试", { lang: langLabel(key) }), true);
      return;
    }
    const speak = edgeLocale(voice) || (key === "en" ? edgeLang : langTagFor(key));
    const res = await edgeRequest(sampleFor(speak), voice, speak);
    if (stale()) return;
    if (res.error || !res.b64) {
      previewTip(edgeBlockedInOptions()
        ? edgePageOnlyTip()
        : ltT("Edge 发音没取到音频：{err}（可换一个音色）", { err: res.error || ltT("空音频") }), true);
      return;
    }
    const objUrl = b64ToUrl(res.b64, res.type);
    try {
      await playUrl(objUrl, rate);
      if (stale()) return;
      const label = key === "en" ? (edgeLang === "en-GB" ? ltT("英音") : ltT("美音")) : langLabel(key);
      previewTip(label + " · " + ltT("Edge 发音") + " · " + voice + " · " + rate + "×");
    } catch (e) {
      dropUrl(objUrl);
      previewTip(ltT("播放失败：{err}", { err: e.message || e }), true);
    }
    return;
  }

  if (!window.speechSynthesis) { previewTip(ltT("这个浏览器不支持本机语音"), true); return; }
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
    previewTip(ltT("本机没有「{name}」这个音色，请在音色列表里换一个", { name }), true);
    return;
  }
  if (key !== "en" && !name) {
    previewTip(ltT("本机没有「{lang}」音色，请在系统里安装对应的语音包", { lang: langLabel(key) }), true);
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
    try { speechSynthesis.speak(u); } catch (e) { previewTip(ltT("播放失败：{err}", { err: e.message || e }), true); }
  }, 40);
  const spoken = key === "en"
    ? (v ? accentName(v.lang) : ltT("系统默认"))
    : langLabel(key);
  previewTip(spoken + " · " + ltT("本机系统发音") + " · " + (v ? v.name : ltT("系统默认")) + " · " + rate + "×" +
    (key === "en" && localLang === "en-GB" && uk === us ? ltT("（系统没有英音音色，沿用美音）") : ""));
  } catch (e) {
    previewTip(ltT("试听失败：{err}", { err: e.message || e }), true);
  }
}

async function checkVoices() {
  const src = currentSource();
  const s = collect();
  const code = langKey();
  setVoiceState(ltT("检测中…（不会播放）"));

  if (code !== "en") {
    const tag = langTagFor(code);
    const name = src === "api" ? apiVoiceForLang(code, tag) : getStored(src, "us");
    let text = "";
    if (src === "local") {
      await ensureVoices();
      if (!name) text = ltT("不可用（没读到该语言的系统音色）");
      else text = localVoices().some((v) => v.name === name) ? ltT("可用") : ltT("不可用（系统里没有该音色）");
    } else if (src === "edge") {
      const voice = name || (EDGE_LANG_VOICES[code] || [])[0] || "";
      if (!voice) text = ltT("不可用（Edge 没有该语言音色）");
      else {
        const locale = edgeLocale(voice) || tag;
        const r = await edgeRequest(sampleFor(locale), voice, locale);
        text = (r.error || !r.b64)
          ? (edgeBlockedInOptions() ? ltT("不可用（Chrome 里设置页无法试听，请到网页里试听）") : ltT("不可用（{err}）", { err: r.error || ltT("空音频") }))
          : ltT("可用");
      }
    } else if (!s.ttsModel.trim()) text = ltT("不可用（未填写发音模型）");
    else if (!name) text = ltT("不可用（未选音色）");
    else {
      const r = await apiRequest(sampleFor(tag), tag, s);
      text = (r.error || !r.b64) ? ltT("不可用（{err}）", { err: r.error || ltT("空音频") }) : ltT("可用");
    }
    setVoiceState(ltT("{lang}音色：{text}", { lang: langLabel(code), text }));
    return;
  }

  const us = effective(src, "en-US").value;
  const uk = effective(src, "en-GB");
  const out = [];

  for (const [label, lang, name] of [[ltT("美音"), "en-US", us], [ltT("英音"), "en-GB", uk.value]]) {
    let text = "";
    if (src === "local") {
      await ensureVoices();
      if (!name) text = ltT("可用（系统默认）");
      else text = localVoices().some((v) => v.name === name) ? ltT("可用") : ltT("不可用（系统里没有该音色）");
    } else if (src === "edge") {
      const r = await edgeRequest("Test.", name || "en-US-JennyNeural", lang);
      text = (r.error || !r.b64)
        ? (edgeBlockedInOptions() ? ltT("不可用（Chrome 里设置页无法试听，请到网页里试听）") : ltT("不可用（{err}）", { err: r.error || ltT("空音频") }))
        : ltT("可用");
    } else {
      if (!s.ttsModel.trim()) text = ltT("不可用（未填写发音模型）");
      else if (!name) text = ltT("不可用（未选音色）");
      else {
        const r = await apiRequest("Test.", lang, s);
        text = (r.error || !r.b64) ? ltT("不可用（{err}）", { err: r.error || ltT("空音频") }) : ltT("可用");
      }
    }
    out.push(label + "：" + text);
  }
  setVoiceState(out.join(" · "));
}

function autoPreview(opts) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => preview(opts), PREVIEW_DEBOUNCE_MS);
}

// 异步操作按钮加锁：请求期间禁用，避免重复点击发起并发请求、状态互相覆盖。
// 用 WeakSet 记录已包装的函数，防止同一函数绑到多个按钮时重复包装。
const busyWrapped = new WeakSet();
function withBusy(btn, fn) {
  if (busyWrapped.has(fn)) return fn;
  busyWrapped.add(fn);
  return async function (...args) {
    if (btn.disabled) return;
    btn.disabled = true;
    try { return await fn.apply(this, args); }
    finally { btn.disabled = false; }
  };
}

$("save").addEventListener("click", withBusy($("save"), save));
$("test").addEventListener("click", withBusy($("test"), test));
$("fetchModels").addEventListener("click", withBusy($("fetchModels"), () => fetchModels()));
$("fetchVoices").addEventListener("click", withBusy($("fetchVoices"), fetchVoices));
$("clear").addEventListener("click", withBusy($("clear"), () => {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "clearCache" }, () => {
      if (chrome.runtime.lastError) status(ltT("失败：{err}", { err: chrome.runtime.lastError.message }), true);
      else status(ltT("缓存已清空"));
      resolve();
    });
  });
}));
$("ttsModel").addEventListener("change", () => {
  invalidateVoiceCache();
  updateVoiceState();
});
$("toggleKey").addEventListener("click", () => {
  const inp = $("apiKey");
  const show = inp.type === "password";
  inp.type = show ? "text" : "password";
  $("toggleKey").textContent = show ? ltT("隐藏") : ltT("显示");
  $("toggleKey").setAttribute("aria-pressed", show ? "true" : "false");
});
// 切界面语言后，Key 的显示 / 隐藏状态要跟着文案一起刷新
function syncToggleKeyLabel() {
  const inp = $("apiKey");
  const btn = $("toggleKey");
  if (!inp || !btn) return;
  btn.textContent = inp.type === "password" ? ltT("显示") : ltT("隐藏");
  btn.setAttribute("aria-pressed", inp.type === "password" ? "false" : "true");
}
// 界面语言：选完立刻切换本页文案并自动保存，菜单与页内面板同步生效
$("uiLang").addEventListener("change", (e) => {
  applyUiLang(e.target.value);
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
  el.addEventListener("change", () => {
    if (!el.checked) return;
    showSource(el.value, true);
    if (el.value === "api") voiceCacheTip();
  });
});

// 这些字段决定音色列表：改了就清缓存并提示重新拉取（未真正影响列表的改动会由签名过滤）。
// input 每敲一个字符都会触发，若立即清库，哪怕马上撤销也会永久丢掉已拉取的音色目录；
// 因此 input 走防抖——等输入停下来再按最终签名判断，撤销回原值就不会误清。
let voiceInvalidateTimer = null;
function invalidateVoiceSoon() {
  clearTimeout(voiceInvalidateTimer);
  voiceInvalidateTimer = setTimeout(() => {
    voiceInvalidateTimer = null;
    invalidateVoiceCache();
  }, 500);
}
for (const id of ["endpoint", "apiKey", "ttsEndpoint", "ttsModel", "ttsApiKey"]) {
  const el = $(id);
  if (!el) continue;
  el.addEventListener("input", invalidateVoiceSoon);
  el.addEventListener("change", invalidateVoiceCache);
}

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
$("previewUK").addEventListener("click", withBusy($("previewUK"), () => preview({ lang: "en-GB" })));
$("previewUS").addEventListener("click", withBusy($("previewUS"), () => preview({ lang: previewLang() })));
$("checkVoices").addEventListener("click", withBusy($("checkVoices"), checkVoices));

if (window.speechSynthesis) {
  try { speechSynthesis.getVoices(); } catch (e) { }
  try {
    speechSynthesis.addEventListener("voiceschanged", () => {
      if (currentSource() === "local") refreshVoices();
    });
  } catch (e) { }
}

// 其他页面改动设置时同步到本页；用户正在编辑（与加载快照不一致）时跳过，避免覆盖未保存的改动
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.settings) return;
  try {
    if (JSON.stringify(collect()) !== loadedSnapshot) return;
  } catch (e) { return; }
  load();
});

load();
