(() => {
  if (window.__ltLoaded) return;
  window.__ltLoaded = true;

  const ATOMIC_TAGS = new Set(["code", "kbd", "samp", "var"]);
  const INLINE_SEL = "a,b,strong,em,i,u,code,sup,sub,mark,kbd,samp,var,abbr,small,s,del,ins,cite,q";
  const SKIP_TAGS = ["script", "style", "noscript", "svg", "button", "select", "textarea",
    "input", "img", "video", "audio", "iframe", "canvas"];
  const BLOCK_SEL = "p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,dd,dt,figcaption,summary";
  const OWN_UI_SEL = ".lt-tr,.lt-explain,.lt-chat,.lt-selbtn,.lt-pill,.lt-hoverdot,.lt-mini,.lt-voicemenu";
  const INNER_TAGS = ["td", "th", "li", "dd", "dt", "summary", "figcaption"];

  const BLOCK_CAP = 600;
  const SCAN_CAP = 1500;
  const FIRST_CHUNK_CHARS = 650;
  const LIVE_RENDER_CAP = 6000;
  const DRAW_THROTTLE_MS = 90;   // 解析 / 追问 / 助手的流式预览节流
  const MINI_DRAW_MS = 80;       // 悬停词卡的流式预览节流
  const HOVER_PROBE_MS = 60;     // 悬停位置探测节流

  let running = false;
  let aborted = false;
  let cfgLoaded = false;
  let detectedParallel = 0;

  const abortHooks = new Set();
  function setAborted(v) {
    aborted = v;
    if (!v) return;
    const hooks = Array.from(abortHooks);
    abortHooks.clear();
    for (const fn of hooks) { try { fn(); } catch (e) {  } }
  }
  let cfg = {
    selectionButton: true,
    sourceLang: "英文",
    targetLang: "中文",
    concurrency: 0,
    hoverExplain: false,
    hoverSpeak: false,
    uiLang: "auto",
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
    ttsVoiceCatalog: {}
  };

  // 与 options.js / background.js 保持一致的语言目录：
  // [key, 规范名称, 发音标签, 文字系统, 别名]
  const LANGS = [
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

  const LANG_BY_KEY = new Map();
  const LANG_BY_ALIAS = new Map();
  const LANG_TAGS = {};
  for (const d of LANGS) {
    const def = { key: d[0], name: d[1], tag: d[2], script: d[3] };
    LANG_BY_KEY.set(def.key, def);
    LANG_BY_KEY.set(def.name.toLowerCase(), def);
    LANG_BY_KEY.set(def.tag.toLowerCase(), def);
    LANG_TAGS[def.key] = def.tag;
    for (const a of String(d[4] || "").split(",")) {
      const k = a.trim().toLowerCase().replace(/\s+/g, "");
      if (k) LANG_BY_ALIAS.set(k, def);
    }
  }

  function langDefOf(lang) {
    const raw = String(lang || "").trim();
    if (!raw) return null;
    const key = raw.toLowerCase().replace(/\s+/g, "");
    return LANG_BY_ALIAS.get(key) || LANG_BY_KEY.get(key) || null;
  }

  // Edge 各语言的默认神经音色：用户没在设置页选该语言音色时使用，
  // 避免拿英语音色去读日语/俄语。
  const EDGE_DEFAULT = {
    zh: "zh-CN-XiaoxiaoNeural",
    "zh-TW": "zh-TW-HsiaoChenNeural",
    en: "en-US-JennyNeural",
    ja: "ja-JP-NanamiNeural",
    ko: "ko-KR-SunHiNeural",
    fr: "fr-FR-DeniseNeural",
    de: "de-DE-KatjaNeural",
    es: "es-ES-ElviraNeural",
    pt: "pt-PT-RaquelNeural",
    it: "it-IT-ElsaNeural",
    ru: "ru-RU-SvetlanaNeural",
    ar: "ar-SA-ZariyahNeural",
    hi: "hi-IN-SwaraNeural",
    th: "th-TH-PremwadeeNeural",
    vi: "vi-VN-HoaiMyNeural",
    id: "id-ID-GadisNeural",
    ms: "ms-MY-YasminNeural",
    nl: "nl-NL-ColetteNeural",
    pl: "pl-PL-ZofiaNeural",
    tr: "tr-TR-EmelNeural",
    uk: "uk-UA-PolinaNeural",
    cs: "cs-CZ-VlastaNeural",
    sv: "sv-SE-SofieNeural",
    da: "da-DK-ChristelNeural",
    nb: "nb-NO-IselinNeural",
    fi: "fi-FI-SelmaNeural",
    el: "el-GR-AthinaNeural",
    he: "he-IL-HilaNeural",
    fa: "fa-IR-DilaraNeural",
    ro: "ro-RO-AlinaNeural",
    hu: "hu-HU-NoemiNeural",
    ca: "ca-ES-AlbaNeural",
    ta: "ta-IN-PallaviNeural",
    bn: "bn-BD-NabanitaNeural",
    ur: "ur-PK-AsadNeural",
    fil: "fil-PH-BlessicaNeural"
  };

  const SCRIPT_RE = {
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
  const SCRIPT_ORDER = ["kana", "hangul", "han", "cyrillic", "arabic", "hebrew",
    "greek", "devanagari", "thai", "bengali", "tamil", "latin"];
  const KEY_BY_SCRIPT = {
    han: "zh", kana: "ja", hangul: "ko", latin: "en", cyrillic: "ru",
    arabic: "ar", devanagari: "hi", thai: "th", hebrew: "he", greek: "el",
    bengali: "bn", tamil: "ta"
  };

  function countScript(text, script) {
    const re = SCRIPT_RE[script];
    if (!re) return 0;
    re.lastIndex = 0;
    return (String(text || "").match(re) || []).length;
  }

  function detectScript(text) {
    let best = "";
    let max = 0;
    for (const s of SCRIPT_ORDER) {
      const n = countScript(text, s);
      if (n > max) { max = n; best = s; }
    }
    return max ? best : "";
  }

  // 判断文本是否属于某种文字系统；中文与日文共用汉字，用假名/谚文区分
  function matchesScript(text, script) {
    if (!script) return false;
    if (script === "kana") return countScript(text, "kana") > 0 || countScript(text, "han") > 0;
    if (script === "han") {
      const kana = countScript(text, "kana");
      return countScript(text, "han") > 0 && (!kana || countScript(text, "hangul") > 0);
    }
    return countScript(text, script) > 0;
  }

  function scriptOfKey(key) {
    const def = LANG_BY_KEY.get(String(key || ""));
    return def ? def.script : "";
  }

  // 当前原文应当用哪种语言发音：源语言明确时优先源语言，自动检测时按文字系统推断。
  // langOverride 用于解析面板里的文字（那里是目标语言，而不是页面源语言）。
  function speechTagFor(text, langOverride) {
    const det = detectScript(text);
    // 日文句子常含汉字：只看数量最多的文字系统会判成中文。假名/汉字混排且无谚文时，
    // 即使汉字占多数也应判为日文，否则会把「日本語」读成中文。
    const effectiveScript = (det === "han" && countScript(text, "kana") > 0 &&
      countScript(text, "hangul") === 0) ? "kana" : det;
    if (langOverride) {
      const key = (langDefOf(langOverride) || {}).key || "";
      const script = scriptOfKey(key);
      if (key && script) {
        // 面板正文是目标语言；引用的其他文字（如中文解析里的英文单词）跟着实际文字走
        const same = script === "kana"
          ? (effectiveScript === "kana" || effectiveScript === "han" || !effectiveScript)
          : (effectiveScript === script || !effectiveScript);
        if (same) return LANG_TAGS[key] || "en-US";
        return LANG_TAGS[KEY_BY_SCRIPT[effectiveScript] || "en"] || "en-US";
      }
    }
    const srcKey = (langDefOf(cfg.sourceLang) || {}).key || "";
    if (srcKey) {
      const s = scriptOfKey(srcKey);
      // 源语言是中文但文本里有假名时，按实际文字读日文，不能被中文配置带偏。
      const strongMismatch = s === "han" && countScript(text, "kana") > 0 &&
        countScript(text, "hangul") === 0;
      if (!strongMismatch && (!s || matchesScript(text, s))) return LANG_TAGS[srcKey] || "en-US";
      // 源语言是拉丁文字、但这段文字明显是中文/俄文等：按实际文字发音
      if (s === "latin" && effectiveScript && effectiveScript !== "latin") {
        return LANG_TAGS[KEY_BY_SCRIPT[effectiveScript] || "en"] || "en-US";
      }
    }
    const key = (srcKey && scriptOfKey(srcKey) === effectiveScript)
      ? srcKey : (KEY_BY_SCRIPT[effectiveScript] || "en");
    return LANG_TAGS[key] || "en-US";
  }

  function shortLangName(key) {
    const def = LANG_BY_KEY.get(key);
    if (!def) return ltT("发音按钮");
    return ltLangShort(def.name);
  }

  // 按实际文字推断出发音语言名，用于让词卡/解析 prompt 说对「什么语言的单词」
  function speechLangName(text, langOverride) {
    const def = LANG_BY_KEY.get(speechKeyOf(speechTagFor(text, langOverride)));
    return def ? def.name : (langOverride || cfg.sourceLang || "");
  }

  function pronChoicesForTag(tag) {
    const key = speechKeyOf(tag) || "en";
    if (key === "en") {
      return [
        { label: ltT("英音"), short: ltT("英"), tag: "en-GB", kind: "uk" },
        { label: ltT("美音"), short: ltT("美"), tag: "en-US", kind: "us" }
      ];
    }
    const def = LANG_BY_KEY.get(key);
    return [{
      label: def ? def.name : ltT("发音按钮"),
      short: shortLangName(key),
      tag: LANG_TAGS[key] || tag,
      kind: "lang"
    }];
  }

  // 发音按钮：英语分英音/美音，其他语言一个按钮
  function pronChoices(text, langOverride) {
    return pronChoicesForTag(speechTagFor(text, langOverride));
  }

  // 发音按钮的悬浮提示：{name} · {voice}
  function pronTitle(p, voiceName) {
    const label = p.kind === "uk" ? ltT("英式发音")
      : p.kind === "us" ? ltT("美式发音")
        : ltT("{name}发音", { name: ltLangLabel(p.label) });
    return label + " · " + voiceName;
  }

  let displayMode = "dual";
  let selBtn = null;
  let selTimer = null;
  let selPoint = null;
  let panelPos = null;
  let panelSize = null;
  let explaining = false;
  let explainSeq = 0;

  let chatEl = null;
  let chatPos = null;
  let chatSize = null;
  let chatHistory = [];
  let chatBusy = false;
  let chatSeq = 0;
  let chatStyle = "natural";
  let chatInputHeight = 88;
  const CHAT_INPUT_MIN = 64;
  const CHAT_INPUT_MAX = 240;

  function humanize(raw) {
    const msg = String(raw || "");
    if (/context invalidated/i.test(msg)) {
      return ltT("扩展刚重新加载过，这个页面还在用旧脚本。按 Ctrl+R / ⌘R 刷新页面后重试。");
    }
    if (/Receiving end does not exist|message port closed|Could not establish connection/i.test(msg)) {
      return ltT("扩展后台未响应。可到 chrome://extensions 点该扩展的「重新加载」，再刷新本页。");
    }
    return msg;
  }

  const send = (msg) => new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (res) => {
        if (chrome.runtime.lastError) resolve({ error: humanize(chrome.runtime.lastError.message) });
        else resolve(res || {});
      });
    } catch (e) {
      resolve({ error: humanize(e && e.message) });
    }
  });

  // 流式端口的公共样板：连接 / 结束 / 回退 / 断开。各调用方只传消息体与增量处理
  function openStream(payload, fallbackMsg, hooks) {
    return new Promise((resolve) => {
      let port = null;
      let settled = false;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        if (hooks.onFinish) hooks.onFinish();
        try { if (port) port.disconnect(); } catch (e) {  }
        resolve(v);
      };
      const fallback = () => {
        if (settled) return;
        settled = true;
        if (hooks.onFinish) hooks.onFinish();
        try { if (port) port.disconnect(); } catch (e) {  }
        send(fallbackMsg).then((r) => resolve(r));
      };
      if (hooks.onReady) hooks.onReady(finish);

      try {
        port = chrome.runtime.connect({ name: "lt-stream" });
      } catch (e) {
        fallback();
        return;
      }

      port.onMessage.addListener((m) => {
        if (m) hooks.onMessage(m, finish);
      });

      port.onDisconnect.addListener(() => {
        if (settled) return;
        if (hooks.shouldFallback && !hooks.shouldFallback()) return;
        fallback();
      });

      try {
        port.postMessage(payload);
      } catch (e) {
        fallback();
      }
    });
  }

  function streamTranslate(texts, onItem) {
    const payload = {
      kind: "translate",
      texts,
      sourceLang: cfg.sourceLang,
      lang: cfg.targetLang,
      pageTitle: document.title || ""
    };
    let abortFinish = null;
    const onAbort = () => { if (abortFinish) abortFinish({ results: [] }); };
    abortHooks.add(onAbort);
    return openStream(payload, {
      type: "translate",
      texts,
      sourceLang: cfg.sourceLang,
      lang: cfg.targetLang,
      pageTitle: document.title || ""
    }, {
      onReady: (finish) => { abortFinish = finish; },
      onFinish: () => abortHooks.delete(onAbort),
      shouldFallback: () => !aborted,
      onMessage: (m, finish) => {
        if (m.kind !== "translate") return;
        if (aborted) { finish({ results: [] }); return; }
        if (m.item && onItem) {
          try { onItem(m.item.idx, m.item.text, !!m.item.cached); } catch (e) {  }
          return;
        }
        if (m.error && !m.done) { finish({ error: humanize(m.error) }); return; }
        if (m.done) {
          finish({ results: m.results || [], error: m.error ? humanize(m.error) : "" });
        }
      }
    });
  }

  function streamAsk(kind, text, onDelta, extra) {
    const ex = extra || {};
    const onRetry = typeof ex.onRetry === "function" ? ex.onRetry : null;
    const onLoop = typeof ex.onLoop === "function" ? ex.onLoop : null;
    const wireExtra = Object.assign({}, ex);
    // 回调函数不能随消息体序列化（部分环境会抛 DataCloneError 导致静默回退），统一剔除
    for (const k of Object.keys(wireExtra)) {
      if (typeof wireExtra[k] === "function") delete wireExtra[k];
    }
    const srcLang = ex.sourceLang || cfg.sourceLang;
    wireExtra.sourceLang = srcLang;

    const fallbackMsg = kind === "ask"
      ? { type: "ask", original: ex.original, lastReply: ex.lastReply, question: text, lang: cfg.targetLang, history: ex.history }
      : kind === "chat"
        ? { type: "assistant", question: text, lang: cfg.targetLang, sourceLang: srcLang, history: ex.history, page: ex.page, style: ex.style }
        : { type: kind, text, lang: cfg.targetLang, sourceLang: srcLang };

    return openStream(
      Object.assign({ kind, text, lang: cfg.targetLang, sourceLang: srcLang }, wireExtra),
      fallbackMsg,
      {
        onMessage: (m, finish) => {
          if (m.retry) {
            if (m.reason === "loop" && onLoop) { try { onLoop(); } catch (e) {  } }
            else if (onRetry) { try { onRetry(); } catch (e) {  } }
            return;
          }
          if (m.error) { finish({ error: humanize(m.error) }); return; }
          if (m.done) {
            finish({
              text: m.text || "",
              cached: !!m.cached,
              truncated: !!m.truncated,
              looping: !!m.looping,
              inputTruncated: !!m.inputTruncated
            });
            return;
          }
          if (typeof m.text === "string" && onDelta) {
            try { onDelta(m.text); } catch (e) {  }
          }
        }
      }
    );
  }

  async function loadCfg() {
    const res = await send({ type: "getSettings" });
    if (res.settings) {
      cfg = Object.assign({}, cfg, res.settings);
      cfgLoaded = true;
      ltSetLang(cfg.uiLang);
    }
  }

  try {
    chrome.storage.local.get(["panelPos", "panelSize"], (r) => {
      if (r && r.panelPos && typeof r.panelPos.left === "number") panelPos = r.panelPos;
      if (r && r.panelSize && typeof r.panelSize.width === "number" && typeof r.panelSize.height === "number") {
        panelSize = r.panelSize;
      }
      if (panel) applyPanelPos();
    });
  } catch (e) {  }
  try {
    chrome.storage.local.get(["chatPos", "chatStyle", "chatInputHeight", "chatSize"], (r) => {
      if (r && r.chatPos && typeof r.chatPos.left === "number") chatPos = r.chatPos;
      if (r && r.chatSize && typeof r.chatSize.width === "number" && typeof r.chatSize.height === "number") {
        chatSize = r.chatSize;
      }
      if (r && typeof r.chatStyle === "string") chatStyle = r.chatStyle;
      if (r && typeof r.chatInputHeight === "number") {
        chatInputHeight = Math.max(CHAT_INPUT_MIN, Math.min(CHAT_INPUT_MAX, Math.round(r.chatInputHeight)));
      }
      if (chatEl) { applyChatPos(); syncChatComposer(); }
    });
  } catch (e) {  }
  loadCfg().then(syncHoverBinding);

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.settings && changes.settings.newValue) {
        const next = changes.settings.newValue;
        const prev = changes.settings.oldValue || cfg;
        if (next.endpoint !== prev.endpoint || next.model !== prev.model) {
          detectedParallel = 0;
        }
        cfg = Object.assign({}, cfg, next);
        cfgLoaded = true;
        if (String(next.uiLang || "") !== String(prev.uiLang || "")) {
          // 界面语言变了：后续新建的卡片与面板用新语言，已打开的界面重新贴标签
          ltSetLang(next.uiLang);
          relabelUi();
        }

        if (next.mode && normalizeMode(next.mode) !== displayMode &&
          document.querySelector(".lt-tr")) {
          applyMode(next.mode);
        }
        if (!cfg.selectionButton) hideSelBtn();
        syncHoverBinding();

        const vt = panel && panel.querySelector(".lt-voice-btn .lt-vt");
        if (vt) vt.textContent = voiceName(curVoiceId());
        if (next.voiceId === "api" && curView && curView.original) {
          prefetchSpeech(curView.original, curView.lang);
        }
      }
    });
  } catch (e) {  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  const ATTR_ESC = { "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" };
  const URL_ATTRS = new Set(["href", "src", "xlink:href", "action", "poster"]);
  const DROP_ATTRS = new Set(["srcdoc", "formaction", "ping", "srcset"]);
  const SAFE_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);
  // 去掉控制字符、空白与零宽字符，避免用不可见字符拆开协议名绕过检查
  const INVISIBLE_RE = /[\u0000-\u0020\u007F\u00A0\u1680\u2000-\u200F\u2028\u2029\u202F\u205F\u3000\uFEFF]+/g;
  function stripInvisible(v) {
    return String(v == null ? "" : v).replace(INVISIBLE_RE, "");
  }
  function isSafeAttrUrl(v) {
    const raw = String(v == null ? "" : v).trim();
    if (!raw) return true;
    let protocol;
    try { protocol = new URL(raw, location.href).protocol.toLowerCase(); }
    catch (e) { return false; }
    if (!SAFE_URL_PROTOCOLS.has(protocol)) return false;
    const clean = stripInvisible(raw);
    if (/^[a-z][a-z0-9+.-]*:/i.test(clean)) {
      try {
        if (!SAFE_URL_PROTOCOLS.has(new URL(clean, location.href).protocol.toLowerCase())) return false;
      } catch (e) { return false; }
    }
    return true;
  }
  function openTagOf(el) {
    const tag = el.tagName.toLowerCase();
    let out = "<" + tag;
    for (const a of el.attributes) {
      const name = a.name;
      const lower = name.toLowerCase();
      if (/^on/i.test(lower) || DROP_ATTRS.has(lower)) continue;
      let v = String(a.value);
      if (URL_ATTRS.has(lower) && !isSafeAttrUrl(v)) continue;
      if (lower === "style" && /expression\s*\(|javascript\s*:|vbscript\s*:/i.test(stripInvisible(v))) continue;
      v = v.replace(/[&"<>]/g, (c) => ATTR_ESC[c]);
      out += " " + name + '="' + v + '"';
    }
    return out + ">";
  }

  function isAtomicText(txt) {
    const t = String(txt || "").trim();
    if (!t) return true;
    if (!/\p{L}/u.test(t)) return true;
    return /^(?:https?:\/\/|www\.|mailto:|[@#/][\w./-]+|v?\d+(?:\.\d+)+)\S*$/i.test(t);
  }

  function unwrapOuterInline(el) {
    let cur = el;
    let wrapOpen = "";
    let wrapClose = "";
    for (let depth = 0; depth < 2; depth++) {
      let onlyEl = null;
      let hasText = false;
      for (const c of cur.childNodes) {
        if (c.nodeType === 3) {
          if (c.nodeValue && c.nodeValue.trim()) { hasText = true; break; }
          continue;
        }
        if (c.nodeType === 1) {
          if (c.classList && c.classList.contains("lt-tr")) continue;
          if (onlyEl) { onlyEl = null; hasText = true; break; }
          onlyEl = c;
        }
      }
      if (hasText || !onlyEl) break;
      const tag = onlyEl.tagName.toLowerCase();
      if (ATOMIC_TAGS.has(tag) || SKIP_TAGS.includes(tag) || !onlyEl.matches(INLINE_SEL)) break;
      if (isAtomicText(onlyEl.textContent)) break;
      wrapOpen += openTagOf(onlyEl);
      wrapClose = "</" + tag + ">" + wrapClose;
      cur = onlyEl;
    }
    return { innerRoot: cur, wrapOpen, wrapClose };
  }

  function serialize(el) {
    const { innerRoot, wrapOpen, wrapClose } = unwrapOuterInline(el);
    const parts = [];
    const map = {};
    let n = 0;

    function walk(node) {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === 3) {
          parts.push(child.nodeValue);
        } else if (child.nodeType === 1) {
          const tag = child.tagName.toLowerCase();
          if (tag === "br" || tag === "hr" || tag === "wbr") { parts.push(" "); continue; }
          if (SKIP_TAGS.includes(tag)) {
            if (tag !== "script" && tag !== "style" && tag !== "noscript") parts.push(" ");
            continue;
          }

          if (child.classList && child.classList.contains("lt-tr")) continue;

          if (tag === "ul" || tag === "ol" || tag === "dl" || tag === "table") continue;
          if (child.matches(INLINE_SEL) && child.textContent.trim()) {
            const rawInner = child.textContent;
            if (ATOMIC_TAGS.has(tag) || isAtomicText(rawInner)) {
              n += 1;
              map[n] = { atom: openTagOf(child) + escapeHtml(rawInner) + "</" + tag + ">" };
              parts.push("〘" + n + "〙");
            } else {
              n += 1;
              map[n] = { open: openTagOf(child), close: "</" + tag + ">" };
              parts.push("〔" + n + "〕");
              walk(child);
              parts.push("〔/" + n + "〕");
            }
          } else {
            walk(child);
          }
        }
      }
    }

    walk(innerRoot);
    return { text: parts.join("").replace(/\s+/g, " ").trim(), map, wrapOpen, wrapClose };
  }

  function restore(it, translated) {
    const safe = escapeHtml(translated || "");
    const map = it.map || {};
    const body = safe.replace(/〔\s*(\/?)\s*(\d+)\s*〕|〘\s*(\d+)\s*〙/g, (m, slash, pairId, atomId) => {
      if (atomId) {
        const a = map[atomId];
        return (a && a.atom) || "";
      }
      const item = map[pairId];
      if (!item) return "";
      return slash ? item.close : item.open;
    });
    return (it.wrapOpen || "") + body + (it.wrapClose || "");
  }

  function visibleRect(el) {
    if (typeof el.checkVisibility === "function") {
      if (!el.checkVisibility({ visibilityProperty: true })) return null;
    } else {
      const st = getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden") return null;
    }
    const r = el.getBoundingClientRect();
    return (r.width === 0 && r.height === 0) ? null : r;
  }

  function viewportTier(r, vh) {
    if (r.bottom > -80 && r.top < vh + 120) return 0;
    if (r.top >= vh + 120 && r.top < vh * 3) return 1;
    if (r.top >= vh * 3) return 2;
    return 3;
  }

  function prioritizeByViewport(entries) {
    if (entries.length <= 1) return entries.map((e) => e.el);
    entries.sort((a, b) => a.tier - b.tier);
    return entries.slice(0, BLOCK_CAP).map((e) => e.el);
  }

  function inlineTextLen(el) {
    let n = 0;
    const walk = (node) => {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) { n += c.nodeValue.trim().length; continue; }
        if (c.nodeType !== 1) continue;
        const tag = c.tagName.toLowerCase();
        if (tag === "span" || tag === "font" || c.matches(INLINE_SEL)) walk(c);
      }
    };
    walk(el);
    return n;
  }

  function sourceMinLen() {
    const def = langDefOf(cfg.sourceLang);
    if (!def) return 6;
    if (def.key === "zh" || def.key === "zh-TW" || def.key === "ja" || def.key === "ko") return 4;
    if (def.script === "latin") return 12;
    return 6;
  }

  function matchesSourceLang(t) {
    const text = String(t || "").trim();
    if (text.length < sourceMinLen()) return false;
    if (!/\p{L}/u.test(text)) return false;
    const src = langDefOf(cfg.sourceLang);
    const tgt = langDefOf(cfg.targetLang);
    if (src) {
      const sScript = src.script;
      if (sScript && !matchesScript(text, sScript)) return false;
      return true;
    }
    // 自动检测：跳过已经是目标语言的段落，避免把译文再翻一遍。
    // 拉丁字母无法可靠区分英/法/德等语言，只对拉丁目标里的英文做跳过。
    if (tgt) {
      if (tgt.script && tgt.script !== "latin" && matchesScript(text, tgt.script)) return false;
      if (tgt.key === "en" && detectScript(text) === "latin" &&
          !/[\u00c0-\u024f\u1e00-\u1eff]/.test(text)) return false;
    }
    return true;
  }

  function collect() {
    const all = document.querySelectorAll(BLOCK_SEL);
    const entries = [];
    const minLen = sourceMinLen();
    const vh = window.innerHeight || 800;

    for (const el of all) {
      if (entries.length >= SCAN_CAP) break;
      if (el.dataset.ltDone === "1") continue;
      if (el.closest(OWN_UI_SEL)) continue;

      const t = el.textContent;
      if (!matchesSourceLang(t)) continue;

      if (el.closest("pre,code,textarea,[contenteditable='true']")) continue;
      if (el.querySelector(BLOCK_SEL) && inlineTextLen(el) < minLen) continue;

      const r = visibleRect(el);
      if (!r) continue;

      entries.push({ el, tier: viewportTier(r, vh) });
    }
    return finishCollect(entries);
  }

  function finishCollect(entries) {
    morePending = entries.length > BLOCK_CAP;
    return prioritizeByViewport(entries);
  }

  function ownTextLen(el) {
    let n = 0;
    for (const c of el.childNodes) {
      if (c.nodeType === 3) n += c.nodeValue.trim().length;
    }
    return n;
  }

  function collectDeep() {
    const sel = "div,span,p,li,td,th,blockquote,section,article,aside,dd,dt," +
      "figcaption,summary,h1,h2,h3,h4,h5,h6,label,font";
    const entries = [];
    const pickedSet = new Set();
    const minLen = sourceMinLen();
    const vh = window.innerHeight || 800;
    for (const el of document.querySelectorAll(sel)) {
      if (entries.length >= SCAN_CAP) break;
      if (el.dataset.ltDone === "1") continue;
      if (ownTextLen(el) < minLen) continue;

      let anc = el.parentElement;
      let dup = false;
      while (anc) {
        if (pickedSet.has(anc)) { dup = true; break; }
        anc = anc.parentElement;
      }
      if (dup) continue;

      const t = el.textContent;
      if (!matchesSourceLang(t)) continue;

      if (el.closest(OWN_UI_SEL)) continue;
      if (el.closest("pre,code,textarea,[contenteditable='true']")) continue;

      const r = visibleRect(el);
      if (!r) continue;

      entries.push({ el, tier: viewportTier(r, vh) });
      pickedSet.add(el);
    }
    return finishCollect(entries);
  }

  function hideOrig(el, inner) {
    if (!inner) {
      el.classList.add("lt-hide-orig");
      return;
    }
    if (!el.classList.contains("lt-hide-orig-inner")) {
      const cs = getComputedStyle(el);
      el.style.setProperty("--lt-fs", cs.fontSize || "16px");
      el.style.setProperty("--lt-lh", cs.lineHeight && cs.lineHeight !== "normal" ? cs.lineHeight : "1.6");
      el.classList.add("lt-hide-orig-inner");
    }
  }

  function showOrig(el) {
    el.classList.remove("lt-hide-orig", "lt-hide-orig-inner");
    el.style.removeProperty("--lt-fs");
    el.style.removeProperty("--lt-lh");
  }

  function canInjectInside(el) {
    const tag = el.tagName.toLowerCase();
    if (INNER_TAGS.includes(tag)) return true;
    const cs = getComputedStyle(el);
    const disp = cs.display || "";
    if (disp.indexOf("flex") >= 0 || disp.indexOf("grid") >= 0 || disp === "contents" || disp === "inline") {
      return false;
    }
    if ((cs.overflowY === "hidden" || cs.overflow === "hidden") && cs.maxHeight && cs.maxHeight !== "none") {
      return false;
    }
    return true;
  }

  function copyOrigStyle(el, holder) {
    const cs = getComputedStyle(el);
    holder.style.fontFamily = cs.fontFamily;
    holder.style.fontSize = cs.fontSize;
    holder.style.fontWeight = cs.fontWeight;
    holder.style.fontStyle = cs.fontStyle;
    holder.style.lineHeight = cs.lineHeight;
    holder.style.letterSpacing = cs.letterSpacing;
    holder.style.color = cs.color;
    holder.style.textAlign = cs.textAlign;
    holder.style.setProperty("--lt-orig-mt", cs.marginTop);
    holder.style.setProperty("--lt-orig-mb", cs.marginBottom);
    holder.style.setProperty("--lt-orig-ml", cs.marginLeft);
    holder.style.setProperty("--lt-orig-mr", cs.marginRight);
  }

  function injectTranslation(el, html, mode) {
    const m = mode || displayMode;
    const inner = canInjectInside(el);
    const holder = document.createElement(inner ? "span" : "div");
    holder.className = "lt-tr" + (inner ? " lt-tr-inner" : " lt-tr-sibling") + (m === "only" ? " lt-tr-only" : "");
    holder.innerHTML = html;

    holder.ltOrig = el;
    el.dataset.ltDone = "1";

    if (inner) {
      let before = null;
      for (const c of el.children) {
        const ct = c.tagName.toLowerCase();
        if (ct === "ul" || ct === "ol" || ct === "dl" || ct === "table") {
          before = c;
          break;
        }
      }
      if (before) el.insertBefore(holder, before);
      else el.appendChild(holder);
    } else {
      copyOrigStyle(el, holder);
      el.insertAdjacentElement("afterend", holder);
    }
    if (m === "only") hideOrig(el, inner);
    reportPageStateSoon();
  }

  function normalizeMode(m) {
    return m === "only" ? "only" : "dual";
  }

  function applyMode(mode) {
    const m = normalizeMode(mode);
    displayMode = m;
    document.querySelectorAll(".lt-tr").forEach((h) => {
      const orig = h.ltOrig || (h.previousElementSibling &&
        !h.previousElementSibling.classList.contains("lt-tr") ? h.previousElementSibling : h.parentElement);
      if (!orig) return;
      const inner = h.parentElement === orig;
      if (m === "only") {
        h.classList.add("lt-tr-only");
        hideOrig(orig, inner);
      } else {
        h.classList.remove("lt-tr-only");
        showOrig(orig);
      }
    });
  }

  function clearAll() {
    document.querySelectorAll(".lt-tr").forEach((n) => n.remove());
    document.querySelectorAll("[data-lt-done]").forEach((n) => {
      delete n.dataset.ltDone;
      showOrig(n);
    });
    reportPageState();
  }

  function reportPageState() {
    try {
      const p = chrome.runtime.sendMessage({
        type: "pageState",
        translated: !!document.querySelector(".lt-tr"),
      });
      if (p && p.catch) p.catch(() => {});
    } catch (e) {  }
  }

  let reportTimer = null;
  function reportPageStateSoon() {
    if (reportTimer) return;
    reportTimer = setTimeout(() => { reportTimer = null; reportPageState(); }, 600);
  }

  let pill = null;

  function setStatus(text, pct) {
    if (!pill) {
      pill = document.createElement("div");
      pill.className = "lt-pill";
      pill.addEventListener("click", () => { if (running) setAborted(true); });
      document.documentElement.appendChild(pill);
    }
    pill.textContent = text;
    pill.style.setProperty("--lt-pct", pct == null ? "0%"
      : Math.max(0, Math.min(100, Math.round(pct * 100))) + "%");
    pill.style.display = "block";
    clearTimeout(pill._t);
    pill._t = setTimeout(() => { if (!running) pill.style.display = "none"; }, 2200);
  }

  let prog = { d: 0, t: 0 };

  let morePending = false;

  function finishTranslate(ok, failed, err) {
    if (!running) return;
    running = false;
    if (pill) pill.style.display = "none";
    reportPageState();
    if (aborted) { setStatus(ltT("已停止（成功 {ok} 段）", { ok })); return; }

    if (err) {
      setStatus(ltT("翻译中断：{err}{done}", {
        err,
        done: ok ? ltT("（已译 {ok} 段）", { ok }) : ""
      }));
      return;
    }
    if (!ok) {
      setStatus(failed
        ? ltT("翻译没成功（{failed} 段都没有结果），可再点一次重试", { failed })
        : ltT("没有需要翻译的内容"));
      return;
    }
    setStatus(ltT("全部译完：{ok} 段{failed}{more}", {
      ok,
      failed: failed ? ltT("（{failed} 段失败）", { failed }) : "",
      more: morePending ? ltT("，还有更多内容，再点一次继续") : ""
    }), 1);
  }

  async function runTranslate(mode) {
    if (!cfgLoaded) await loadCfg();

    displayMode = normalizeMode(mode || cfg.mode);

    if (document.querySelector(".lt-tr")) applyMode(displayMode);

    if (running) {
      setStatus(prog.t
        ? ltT("正在翻译 {done}/{total} 段，点状态条可停止", { done: prog.d, total: prog.t })
        : ltT("正在翻译，稍等一下…"), prog.t ? prog.d / prog.t : 0);
      return;
    }
    running = true;
    aborted = false;
    abortHooks.clear();
    prog = { d: 0, t: 0 };
    morePending = false;

    let blocks = collect();

    if (blocks.length < 3) {
      const prevMore = morePending;
      const deep = collectDeep();
      if (deep.length > blocks.length) blocks = deep;
      else morePending = prevMore;
    }
    if (!blocks.length) {
      running = false;

      const already = document.querySelectorAll(".lt-tr").length;
      if (already) {
        setStatus(ltT("这页已经全部译完了（{already} 段），没有新的段落", { already }));
        return;
      }
      setStatus(ltT("没找到符合源语言（{lang}）的可翻译段落，可检查设置中的源语言或改用划词解析", {
        lang: ltLangLabel(cfg.sourceLang || "英文")
      }));
      return;
    }

    const items = [];
    for (const el of blocks) {
      const s = serialize(el);
      const plainCheck = s.text.replace(/〔\s*\/?\s*\d+\s*〕|〘\s*\d+\s*〙/g, "").trim();
      if (plainCheck.length < 2 || !/\p{L}/u.test(plainCheck)) continue;
      items.push({ el, text: s.text, map: s.map, wrapOpen: s.wrapOpen, wrapClose: s.wrapClose });
    }
    if (!items.length) {
      running = false;
      setStatus(ltT("没有需要翻译的正文段落"));
      return;
    }

    const total = items.length;
    let done = 0;
    let okCount = 0;
    let hardErr = "";
    let statusRaf = 0;

    const scheduleProgress = () => {
      prog = { d: done, t: total };
      if (statusRaf || !running || aborted) return;
      statusRaf = requestAnimationFrame(() => {
        statusRaf = 0;
        if (!running || aborted) return;
        setStatus(ltT("翻译中 {done}/{total}（点此停止）", { done, total }), total ? done / total : 0);
      });
    };

    const chunkChars = Number(cfg.chunkChars) || 6000;
    const memo = new Map();
    const settled = new WeakSet();
    const bad = new Set();
    const retryItems = [];

    const emit = (it, translated) => {
      if (settled.has(it.el)) return false;
      settled.add(it.el);
      done += 1;
      if (!translated || !translated.trim()) {
        bad.add(it.el);
        retryItems.push(it);
        return false;
      }
      const needRestore = it.wrapOpen || /〔\s*\/?\s*\d+\s*〕|〘\s*\d+\s*〙/.test(it.text);
      const html = needRestore ? restore(it, translated) : escapeHtml(translated);
      injectTranslation(it.el, html, displayMode);
      okCount += 1;
      return true;
    };

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    const translate = async (list, retryCap) => {
      const byText = new Map();
      const uniqueTexts = [];
      for (const it of list) {
        if (memo.has(it.text)) {
          emit(it, memo.get(it.text));
          continue;
        }
        let arr = byText.get(it.text);
        if (!arr) {
          arr = [];
          byText.set(it.text, arr);
          uniqueTexts.push(it.text);
        }
        arr.push(it);
      }
      if (!uniqueTexts.length) {
        scheduleProgress();
        return true;
      }

      const emitByText = (srcText, translated, allowEmpty) => {
        if (!translated || !translated.trim()) {
          if (!allowEmpty) return;
          memo.set(srcText, "");
        } else {
          memo.set(srcText, translated);
        }
        const targets = byText.get(srcText);
        if (!targets) return;
        let changed = false;
        for (const one of targets) {
          if (emit(one, translated)) changed = true;
        }
        if (changed) scheduleProgress();
      };

      const configuredConc = Math.max(0, Math.min(6, Math.round(Number(cfg.concurrency) || 0)));
      let effectiveConc = configuredConc > 0 ? configuredConc : (detectedParallel || 1);
      let probing = false;
      let cursor = 0;
      let chunkIdx = 0;

      const remainingChars = () => {
        let sum = 0;
        for (let i = cursor; i < uniqueTexts.length; i++) sum += uniqueTexts[i].length;
        return sum;
      };

      const pullChunk = () => {
        if (cursor >= uniqueTexts.length) return null;
        let cap = chunkChars;
        let itemCap = 30;
        let minItems = 1;

        if (retryCap) {
          cap = retryCap;
          itemCap = 16;
        } else if (chunkIdx === 0) {
          cap = Math.min(chunkChars, FIRST_CHUNK_CHARS);
          itemCap = 6;
        } else if (probing) {
          cap = Math.min(chunkChars, 1400);
          itemCap = 12;
          minItems = 2;
        } else if (effectiveConc <= 1) {
          cap = Math.min(chunkChars, 4200);
          itemCap = 30;
        } else {
          const share = Math.ceil(remainingChars() / effectiveConc);
          cap = Math.min(chunkChars, 2200, Math.max(800, share));
          itemCap = 20;
        }

        const batch = [];
        let curLen = 0;
        while (cursor < uniqueTexts.length && batch.length < itemCap) {
          const t = uniqueTexts[cursor];
          if (batch.length >= minItems && curLen + t.length > cap) break;
          if (batch.length >= 1 && curLen + t.length > chunkChars) break;
          batch.push(t);
          curLen += t.length;
          cursor += 1;
        }
        chunkIdx += 1;
        return batch;
      };

      const execBatch = async (batch, hooks) => {
        if (!batch || !batch.length || aborted || hardErr) return false;
        let netStreamed = false;
        const res = await streamTranslate(batch, (idx, translated, isCached) => {
          if (aborted) return;
          if (!isCached && !netStreamed) {
            netStreamed = true;
            if (hooks && hooks.onNetStream) hooks.onNetStream();
          }
          const srcText = batch[idx];
          if (srcText !== undefined && translated) emitByText(srcText, translated, false);
        });
        if (hooks && hooks.onFinish) hooks.onFinish(netStreamed);
        if (aborted) return false;
        if (res.error) {
          for (const srcText of batch) {
            const targets = byText.get(srcText) || [];
            for (const one of targets) {
              if (!settled.has(one.el)) done += 1;
            }
          }
          hardErr = String(res.error).slice(0, 70);
          return false;
        }
        const out = res.results || [];
        for (let i = 0; i < batch.length; i++) {
          emitByText(batch[i], out[i] || "", true);
        }
        return true;
      };

      const allWorkers = [];
      let activeWorkers = 0;
      const spawnWorker = (firstBatch, hooks) => {
        if (!firstBatch && cursor >= uniqueTexts.length) return null;
        activeWorkers += 1;
        const p = (async () => {
          try {
            if (firstBatch) {
              const ok = await execBatch(firstBatch, hooks);
              if (!ok) return;
            }
            while (!aborted && !hardErr && cursor < uniqueTexts.length) {
              if (activeWorkers > effectiveConc) break;
              const next = pullChunk();
              if (!next) break;
              const ok = await execBatch(next, null);
              if (!ok) break;
            }
          } finally {
            activeWorkers -= 1;
          }
        })();
        allWorkers.push(p);
        return p;
      };

      // 首包独占发送视口内前几段，保证无论单卡还是云端都能在 ~0.5-1s 内先看到当前屏幕译文
      const firstBatch = pullChunk();
      if (!retryCap && configuredConc === 0 && detectedParallel === 0) {
        const ok0 = await execBatch(firstBatch, null);
        if (!ok0 || aborted || hardErr) return false;

        if (cursor < uniqueTexts.length) {
          probing = true;
          const batchA = pullChunk();
          const batchB = (batchA && batchA.length >= 2 && cursor < uniqueTexts.length) ? pullChunk() : null;
          probing = false;

          if (!batchB) {
            effectiveConc = 1;
            spawnWorker(batchA, null);
          } else {
            let activeStreams = 0;
            let overlapSeen = false;
            const probeHooks = {
              onNetStream: () => {
                activeStreams += 1;
                if (activeStreams >= 2 && !overlapSeen) {
                  overlapSeen = true;
                  detectedParallel = 4;
                  effectiveConc = 4;
                  for (let w = activeWorkers; w < effectiveConc && cursor < uniqueTexts.length; w++) {
                    spawnWorker(pullChunk(), null);
                  }
                }
              },
              onFinish: (wasNet) => {
                if (wasNet) activeStreams = Math.max(0, activeStreams - 1);
                if (!overlapSeen && wasNet && !detectedParallel) {
                  detectedParallel = 1;
                  effectiveConc = 1;
                }
              }
            };
            effectiveConc = 2;
            spawnWorker(batchA, probeHooks);
            await sleep(25);
            if (!aborted && !hardErr) spawnWorker(batchB, probeHooks);
          }
        }
      } else {
        spawnWorker(firstBatch, null);
        if (effectiveConc > 1 && cursor < uniqueTexts.length) {
          await sleep(25);
          while (!aborted && !hardErr && activeWorkers < effectiveConc && cursor < uniqueTexts.length) {
            const b = pullChunk();
            if (!b) break;
            spawnWorker(b, null);
          }
        }
      }

      while (allWorkers.length) {
        const snapshot = allWorkers.splice(0);
        await Promise.all(snapshot);
      }
      return !hardErr && !aborted;
    };

    prog = { d: 0, t: total };

    const onAbort = () => {
      if (statusRaf) { cancelAnimationFrame(statusRaf); statusRaf = 0; }
      finishTranslate(okCount, bad.size, hardErr);
    };
    abortHooks.add(onAbort);

    setStatus(ltT("开始翻译：{total} 段（点此停止）", { total }));
    try {
      await translate(items, 0);

      if (!aborted && !hardErr && retryItems.length) {
        const again = retryItems.splice(0);
        for (const it of again) {
          settled.delete(it.el);
          bad.delete(it.el);
          memo.delete(it.text);
        }
        setStatus(ltT("补译 {n} 段…", { n: again.length }), 1);
        await translate(again, Math.max(240, Math.min(1800, Math.floor(chunkChars / 2))));
      }
    } finally {
      if (statusRaf) { cancelAnimationFrame(statusRaf); statusRaf = 0; }
      abortHooks.delete(onAbort);
    }
    finishTranslate(okCount, bad.size, hardErr);
  }

  let panel = null;
  let navStack = [];
  let curView = null;

  const RESIZE_DIRS = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

  function makeResizable(el, opt) {
    const minW = (opt && opt.minWidth) || 240;
    const minH = (opt && opt.minHeight) || 180;
    const onDone = opt && opt.onDone;

    const startResize = (e, dir) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const r = el.getBoundingClientRect();
      const ax = e.clientX, ay = e.clientY;
      const start = { left: r.left, top: r.top, w: r.width, h: r.height };

      el.style.right = "auto";
      el.style.bottom = "auto";
      el.style.left = r.left + "px";
      el.style.top = r.top + "px";
      el.style.width = r.width + "px";
      el.style.height = r.height + "px";
      el.style.maxWidth = "none";
      el.style.maxHeight = "none";
      el.classList.add("is-resizing");

      const onMove = (ev) => {
        if (!el.isConnected) {
          document.removeEventListener("mousemove", onMove, true);
          document.removeEventListener("mouseup", onUp, true);
          return;
        }
        let left = start.left, top = start.top;
        let w = start.w, h = start.h;
        const dx = ev.clientX - ax, dy = ev.clientY - ay;

        if (dir.indexOf("e") >= 0) w += dx;
        if (dir.indexOf("w") >= 0) { w -= dx; left += dx; }
        if (dir.indexOf("s") >= 0) h += dy;
        if (dir.indexOf("n") >= 0) { h -= dy; top += dy; }

        if (w < minW) {
          if (dir.indexOf("w") >= 0) left -= (minW - w);
          w = minW;
        }
        if (h < minH) {
          if (dir.indexOf("n") >= 0) top -= (minH - h);
          h = minH;
        }

        if (left < 2) { w += left - 2; left = 2; }
        if (top < 2) { h += top - 2; top = 2; }
        const maxW = window.innerWidth - left - 2;
        const maxH = window.innerHeight - top - 2;
        if (w > maxW) w = maxW;
        if (h > maxH) h = maxH;
        w = Math.max(minW, w);
        h = Math.max(minH, h);

        el.style.left = Math.round(left) + "px";
        el.style.top = Math.round(top) + "px";
        el.style.width = Math.round(w) + "px";
        el.style.height = Math.round(h) + "px";
        ev.preventDefault();
      };

      const onUp = () => {
        document.removeEventListener("mousemove", onMove, true);
        document.removeEventListener("mouseup", onUp, true);
        if (!el.isConnected) return;
        el.classList.remove("is-resizing");
        if (!onDone) return;
        const rect = el.getBoundingClientRect();
        onDone({
          left: Math.round(rect.left),
          top: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        });
      };

      document.addEventListener("mousemove", onMove, true);
      document.addEventListener("mouseup", onUp, true);
    };

    for (const dir of RESIZE_DIRS) {
      const h = document.createElement("div");
      h.className = "lt-rs lt-rs-" + dir;
      h.dataset.ltDir = dir;
      h.addEventListener("mousedown", (e) => startResize(e, dir));
      el.appendChild(h);
    }
  }

  function destroyPanel() {
    // 关闭面板即作废所有在途解析/追问，避免旧响应写进随后打开的新面板
    explainSeq++;
    explaining = false;
    if (panel) { panel.remove(); panel = null; }
    stopAudio();
    closeVoiceMenu();
    hideSelBtn();
    hideMini();
    cancelHover();
    syncHoverBinding();
  }

  function closePanel() {
    destroyPanel();
    navStack = [];
    curView = null;
  }

  function syncBack() {
    if (!panel) return;
    const b = panel.querySelector(".lt-back");
    if (b) b.style.display = navStack.length ? "inline-flex" : "none";
  }

  function captureView() {
    if (!panel || !curView) return null;
    const body = panel.querySelector(".lt-explain-body");
    if (!body || !body.innerHTML.trim()) return null;
    if (body.querySelector(".lt-loading")) return null;
    if (body.querySelector(".lt-err")) return null;

    const title = panel.querySelector(".lt-title");
    const sub = panel.querySelector(".lt-sub");
    const ask = panel.querySelector(".lt-ask");
    if (!title || !sub || !ask) return null;

    const tmp = document.createElement("div");
    tmp.innerHTML = body.innerHTML;
    tmp.querySelectorAll(".lt-player").forEach((n) => n.remove());
    return {
      title: title.textContent,
      // 标题的中文 key：切界面语言后「返回」要按新语言显示，不能还原旧语言的文本
      titleKey: panel.dataset.ltTitle || "",
      sub: sub.textContent,
      html: tmp.innerHTML,
      scrollTop: body.scrollTop,
      view: {
        original: curView.original,
        reply: curView.reply,
        history: (curView.history || []).slice(),
        langSrc: curView.langSrc,
        lang: curView.lang
      },
      askVisible: ask.style.display !== "none"
    };
  }

  function refreshPronLabels() {
    if (!panel) return;
    const v = voiceOf(curVoiceId());
    for (const b of panel.querySelectorAll(".lt-pron-btn")) {
      const t = b.querySelector(".lt-vt");
      if (t) {
        t.textContent = voiceName(v.id);
        b.title = ltT("发音音色：{name}（点击切换）", { name: voiceName(v.id) });
        continue;
      }
      const label = b.textContent.trim();
      if (b.dataset.lang) {
        b.title = (label === ltT("英音") ? ltT("英式发音")
          : label === ltT("美音") ? ltT("美式发音") : ltT("{name}发音", { name: ltLangLabel(label) })) +
          " · " + voiceName(v.id);
      }
    }
  }

  // relabelUi 的小工具：只对已存在的节点贴文案，省去每处重复的判空样板
  function labelText(root, sel, key, vars) {
    const el = root.querySelector(sel);
    if (el) el.textContent = ltT(key, vars);
  }
  function labelTitle(root, sel, key, vars) {
    const el = root.querySelector(sel);
    if (el) el.title = ltT(key, vars);
  }
  function labelPair(root, sel, textKey, titleKey, vars) {
    labelText(root, sel, textKey, vars);
    labelTitle(root, sel, titleKey, vars);
  }

  // 界面语言变了：把页内已经打开的面板 / 助手 / 词卡按新语言重新贴标签，
  // 让设置页改完语言后网页里的 UI 立刻跟着换，不用关掉重开
  function relabelUi() {
    if (panel) {
      labelPair(panel, ".lt-back", "返回", "返回上一个解析");
      labelPair(panel, ".lt-copy", "复制", "复制全部内容");
      labelPair(panel, ".lt-close", "关闭", "关闭（Esc）");
      const askInput = panel.querySelector(".lt-ask input");
      if (askInput) askInput.placeholder = ltT("就这段解析继续提问…");
      const askBtn = panel.querySelector(".lt-ask-btn");
      if (askBtn && !askBtn.disabled) askBtn.textContent = ltT("提问");
      const titleKey = panel.dataset.ltTitle;
      if (titleKey) labelText(panel, ".lt-title", titleKey);
      labelText(panel, ".lt-src-label", "原文");
      // 发音按钮的标签（英音 / 美音 / 语言名）随语言变，整排重画一次
      const pronWrap = panel.querySelector(".lt-pron");
      const original = (curView && curView.original) || "";
      if (pronWrap && original) {
        const fresh = buildPron(original);
        if (fresh) pronWrap.replaceWith(fresh);
      }
      refreshPronLabels();
    }

    if (chatEl) {
      labelText(chatEl, ".lt-title", "翻译助手");
      labelPair(chatEl, ".lt-chat-clear", "清空", "清空对话");
      labelPair(chatEl, ".lt-chat-close", "关闭", "关闭（Esc）");
      labelTitle(chatEl, ".lt-chat-grip", "拖动调整输入框高度");
      labelText(chatEl, ".lt-chat-input textarea", "输入要翻译的内容…（Enter 发送，Shift+Enter 换行）");
      const style = chatEl.querySelector(".lt-chat-style");
      if (style) {
        style.title = ltT("翻译风格");
        const names = { natural: "自然流畅", formal: "正式书面", casual: "口语日常" };
        for (const opt of style.options) {
          const zh = names[opt.value];
          if (zh) opt.textContent = ltT(zh);
        }
      }
      labelText(chatEl, ".lt-chat-send", "发送");
      const welcome = chatEl.querySelector(".lt-chat-welcome");
      if (welcome) welcome.textContent = chatWelcomeText();
    }

    if (miniEl) {
      labelText(miniEl, ".lt-mini-open", "完整解析");
      labelTitle(miniEl, ".lt-mini-open", "在解析面板里打开「{word}」的完整解析", { word: miniWord });
      labelText(miniEl, ".lt-mini-hook-tag", "记");
      // 加载中 / 失败提示也是界面文案，切语言时一并换掉
      labelText(miniEl, ".lt-mini-loading", "查询中…");
      const err = miniEl.querySelector(".lt-mini-err");
      if (err) {
        const raw = err.dataset.ltErr || "";
        err.textContent = raw
          ? ltT("查询失败：{err}", { err: raw })
          : ltT("没查到释义");
      }
      // 发音按钮整排重画（英/美/语言简称与提示都随语言变）
      const oldPron = miniEl.querySelector(".lt-mini-pron");
      if (oldPron && miniWord) {
        oldPron.replaceWith(buildMiniPron(miniWord, miniLangSrc));
      }
    }

    if (selBtn) selBtn.title = ltT("用本地模型解析（点击）");
  }

  function goBack() {
    const snap = navStack.pop();
    if (!snap || !panel) return;
    const body = panel.querySelector(".lt-explain-body");
    const title = panel.querySelector(".lt-title");
    const sub = panel.querySelector(".lt-sub");
    const ask = panel.querySelector(".lt-ask");
    const input = panel.querySelector(".lt-ask input");
    const askBtn = panel.querySelector(".lt-ask-btn");
    if (!body || !title || !sub || !ask || !input || !askBtn) return;
    body.innerHTML = snap.html;
    // 有中文 key 就按当前界面语言重算标题（切过语言后返回不会退回旧语言）
    if (snap.titleKey) {
      title.textContent = ltT(snap.titleKey);
      panel.dataset.ltTitle = snap.titleKey;
    } else {
      title.textContent = snap.title;
    }
    sub.textContent = snap.sub;
    ask.style.display = snap.askVisible ? "" : "none";
    curView = snap.view;
    lastLang = curView.lang || lastLang;
    prefetchSpeech(curView.original, curView.lang);
    input.disabled = false;
    input.value = "";
    askBtn.disabled = false;
    body.scrollTop = snap.scrollTop || 0;
    stopAudio();
    syncPlayerPresence();
    refreshPronLabels();
    syncBack();
    rearmHover(120);
  }

  async function askQuestion() {
    if (!panel || !curView) return;
    const seq = explainSeq;
    const askInput = panel.querySelector(".lt-ask input");
    const askBtn = panel.querySelector(".lt-ask-btn");
    const q = askInput.value.trim();
    if (!q || askBtn.disabled) return;

    askBtn.disabled = true;
    const label = askBtn.textContent;
    askBtn.textContent = ltT("提问中…");

    const body = panel.querySelector(".lt-explain-body");

    const ans = document.createElement("div");
    ans.className = "lt-answer";
    ans.innerHTML = '<div class="lt-answer-q"></div><div class="lt-md"></div>';
    body.appendChild(ans);
    ans.querySelector(".lt-answer-q").textContent = ltT("问：{q}", { q });
    const ansMd = ans.querySelector(".lt-md");
    ansMd.textContent = ltT("请求模型中…");
    try { ans.scrollIntoView({ block: "nearest" }); } catch (e) {  }

    let lastDraw = 0;
    let streamed = false;
    const res = await streamAsk("ask", q, (partial) => {
      if (seq !== explainSeq || !panel || !ansMd) return;
      const now = Date.now();
      if (now - lastDraw < DRAW_THROTTLE_MS) return;
      lastDraw = now;
      if (!streamed) { ansMd.textContent = ""; streamed = true; }
      ansMd.innerHTML = mdToHtml(partial);
    }, {
      original: curView.original,
      lastReply: curView.reply,
      history: (curView.history || []).slice()
    });

    if (seq !== explainSeq || !panel) return;
    askBtn.disabled = false;
    askBtn.textContent = label;
    if (res.error) {
      ansMd.textContent = ltT("出错：{err}", { err: res.error });
    } else if (String(res.text || "").trim()) {
      ansMd.innerHTML = mdToHtml(res.text);
      if (res.truncated) appendNote(ans, ltT("回答达到长度上限，可能不完整；可在设置中调大 max_tokens。"));
      curView.history = curView.history || [];
      curView.history.push({ q, a: res.text || "" });
      if (curView.history.length > 8) curView.history.shift();
    } else if (!streamed) {
      ansMd.textContent = ltT("（模型返回为空）");
    }
    askInput.value = "";
    rearmHover(150);
  }

  function clampFloatHeight(el, ratio, minH) {
    if (!el) return;
    if (el.style.height) { el.style.maxHeight = "none"; return; }
    const top = parseInt(el.style.top, 10);
    if (isNaN(top)) { el.style.maxHeight = ""; return; }
    const room = window.innerHeight - top - 12;
    el.style.maxHeight = Math.min(Math.round(window.innerHeight * ratio), Math.max(minH, room)) + "px";
  }

  function applyFloatPos(el, pos, size, def) {
    if (!el) return;
    if (size) {
      const maxW = Math.max(def.minW, window.innerWidth - 8);
      const maxH = Math.max(def.minH, window.innerHeight - 8);
      el.style.width = Math.min(maxW, Math.max(def.minW, Math.round(size.width))) + "px";
      el.style.height = Math.min(maxH, Math.max(def.minH, Math.round(size.height))) + "px";
      el.style.maxWidth = "none";
      el.style.maxHeight = "none";
    }
    if (!pos) { clampFloatHeight(el, def.ratio, def.clampMin); return; }
    const w = el.offsetWidth || def.w;
    const h = el.offsetHeight || def.h;
    const left = Math.max(4, Math.min(pos.left, window.innerWidth - w - 4));
    const top = Math.max(4, Math.min(pos.top, window.innerHeight - Math.min(h, 120) - 4));
    el.style.right = "auto";
    el.style.bottom = "auto";
    el.style.left = left + "px";
    el.style.top = top + "px";
    clampFloatHeight(el, def.ratio, def.clampMin);
  }

  function makeFloatDraggable(el, opt) {
    const head = el.querySelector(".lt-explain-head");
    if (!head) return;
    let sx = 0, sy = 0, ox = 0, oy = 0, dragging = false;

    const onMove = (e) => {
      if (!dragging) return;
      if (!el.isConnected) {
        dragging = false;
        document.removeEventListener("mousemove", onMove, true);
        document.removeEventListener("mouseup", onUp, true);
        return;
      }
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      let left = ox + (e.clientX - sx);
      let top = oy + (e.clientY - sy);
      left = Math.min(Math.max(2, left), Math.max(2, window.innerWidth - w - 2));
      top = Math.min(Math.max(2, top), Math.max(2, window.innerHeight - Math.min(h, 120) - 2));
      el.style.left = left + "px";
      el.style.top = top + "px";
      clampFloatHeight(el, opt.ratio, opt.clampMin);
      e.preventDefault();
    };

    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("mouseup", onUp, true);
      if (!el.isConnected) return;
      el.classList.remove("is-drag");
      const pos = { left: parseInt(el.style.left, 10) || 0, top: parseInt(el.style.top, 10) || 0 };
      if (opt.onMoveEnd) opt.onMoveEnd(pos);
    };

    head.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      if (e.target.closest && e.target.closest("button,input,textarea")) return;
      const r = el.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      dragging = true;
      el.style.right = "auto";
      el.style.bottom = "auto";
      el.style.left = r.left + "px";
      el.style.top = r.top + "px";
      el.classList.add("is-drag");
      document.addEventListener("mousemove", onMove, true);
      document.addEventListener("mouseup", onUp, true);
      e.preventDefault();
    });

    head.addEventListener("dblclick", (e) => {
      if (e.target.closest && e.target.closest("button,input,textarea")) return;
      el.style.left = "";
      el.style.top = "";
      el.style.right = "";
      el.style.bottom = "";
      el.style.width = "";
      el.style.height = "";
      el.style.maxWidth = "";
      el.style.maxHeight = "";
      if (opt.onReset) opt.onReset();
    });
  }

  function clampPanelHeight() {
    clampFloatHeight(panel, 0.78, 180);
  }

  function applyPanelPos() {
    applyFloatPos(panel, panelPos, panelSize, { minW: 360, minH: 240, w: 570, h: 400, ratio: 0.78, clampMin: 180 });
  }

  function makeDraggable() {
    makeFloatDraggable(panel, {
      ratio: 0.78,
      clampMin: 180,
      onMoveEnd: (pos) => {
        panelPos = pos;
        try { chrome.storage.local.set({ panelPos }); } catch (e) {  }
      },
      onReset: () => {
        panelPos = null;
        panelSize = null;
        try { chrome.storage.local.set({ panelPos: null, panelSize: null }); } catch (err) {  }
      }
    });
  }

  // 解析面板与翻译助手共用的头部骨架；两侧只提供按钮集合和标题内容
  function floatHead(leftHtml, titleHtml, toolsHtml) {
    return '<div class="lt-explain-head">' +
      '<div class="lt-head-l">' +
        leftHtml + titleHtml + '<span class="lt-sub"></span>' +
      '</div>' +
      '<span class="lt-tools">' + toolsHtml + '</span>' +
    '</div>';
  }

  function showPanel(titleKey) {

    const reuse = !!panel;
    destroyPanel();
    curView = null;
    panel = document.createElement("div");
    panel.className = "lt-explain" + (reuse ? " no-anim" : "");
    panel.dataset.ltTitle = titleKey;
    panel.innerHTML =
      floatHead(
        '<button class="lt-back" title="' + ltT("返回上一个解析") + '">' + ltT("返回") + '</button>',
        '<span class="lt-title"></span>',
        '<button class="lt-copy" title="' + ltT("复制全部内容") + '">' + ltT("复制") + '</button>' +
        '<button class="lt-close" title="' + ltT("关闭（Esc）") + '">' + ltT("关闭") + '</button>'
      ) +
      '<div class="lt-explain-body"></div>' +
      '<div class="lt-ask">' +
        '<input type="text" placeholder="' + ltT("就这段解析继续提问…") + '" />' +
        '<button class="lt-ask-btn">' + ltT("提问") + '</button>' +
      '</div>';
    panel.querySelector(".lt-title").textContent = ltT(titleKey);
    panel.querySelector(".lt-back").onclick = goBack;
    panel.querySelector(".lt-close").onclick = closePanel;
    panel.querySelector(".lt-ask-btn").onclick = askQuestion;
    panel.querySelector(".lt-ask input").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); askQuestion(); }
    });
    const copyBtn = panel.querySelector(".lt-copy");
    copyBtn.onclick = () => {
      const bodyEl = panel.querySelector(".lt-explain-body");
      if (!bodyEl) return;
      const txt = bodyEl.textContent;
      navigator.clipboard.writeText(txt).then(() => {
        if (panel && copyBtn.isConnected) copyBtn.textContent = ltT("已复制");
        setTimeout(() => {
          if (panel && copyBtn.isConnected) copyBtn.textContent = ltT("复制");
        }, 1200);
      }).catch(() => {});
    };
    const body = panel.querySelector(".lt-explain-body");

    body.addEventListener("click", (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      const pron = t.closest(".lt-pron-btn");
      if (pron && body.contains(pron)) { onPronClick(e, pron); return; }

      if (t.closest(".lt-pl-play")) { e.preventDefault(); togglePlay(); return; }
      if (t.closest(".lt-pl-rate")) { e.preventDefault(); cycleRate(); return; }
      const td = t.closest && t.closest(".lt-md-table tbody td");
      if (td) {
        const table = td.closest(".lt-md-table");
        const ths = table ? Array.from(table.querySelectorAll("thead th")).map((h) => h.textContent.trim()) : [];
        const srcDef = langDefOf(cfg.sourceLang);
        const srcName = srcDef ? srcDef.name : "";
        const idx = ths.findIndex((h) => (srcName && (h === srcName || h.includes(srcName))) ||
          /原文|original|source/i.test(h));
        if (idx >= 0 && td.cellIndex === idx) {
          const text = td.textContent.trim();
          if (text && /\p{L}/u.test(text)) {
            e.preventDefault();
            speak(text, speechTagFor(text), null, null);
          }
        }
        return;
      }
    });

    body.addEventListener("pointerdown", (e) => {
      const bar = e.target && e.target.closest && e.target.closest(".lt-pl-bar");
      if (!bar) return;
      if (e.button != null && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      draggingBar = true;
      bar.classList.add("is-drag");
      seekTo(e.clientX);
      const move = (ev) => { if (draggingBar) seekTo(ev.clientX); };
      const up = () => {
        draggingBar = false;
        bar.classList.remove("is-drag");
        document.removeEventListener("pointermove", move, true);
        document.removeEventListener("pointerup", up, true);
        document.removeEventListener("pointercancel", up, true);
        syncPlayerUI();
      };
      document.addEventListener("pointermove", move, true);
      document.addEventListener("pointerup", up, true);
      document.addEventListener("pointercancel", up, true);
    });

    document.documentElement.appendChild(panel);
    applyPanelPos();
    makeDraggable();
    makeResizable(panel, {
      minWidth: 360,
      minHeight: 240,
      onDone: (r) => {
        panelPos = { left: r.left, top: r.top };
        panelSize = { width: r.width, height: r.height };
        try { chrome.storage.local.set({ panelPos, panelSize }); } catch (e) {  }
        clampPanelHeight();
      }
    });
    syncBack();
    syncHoverBinding();
    return body;
  }

  function chatPageContext() {
    const title = document.title || "";
    return (title ? title.trim() + "\n" : "") + location.href;
  }

  function chatBody() {
    return chatEl ? chatEl.querySelector(".lt-chat-body") : null;
  }

  function scrollChat() {
    const body = chatBody();
    if (!body) return;
    requestAnimationFrame(() => { body.scrollTop = body.scrollHeight; });
  }

  function addChatMsg(role, text, asHtml) {
    const body = chatBody();
    if (!body) return null;
    const row = document.createElement("div");
    row.className = "lt-chat-msg " + role;
    const bubble = document.createElement("div");
    bubble.className = "lt-chat-bubble";
    if (asHtml) bubble.innerHTML = text;
    else bubble.textContent = text;
    row.appendChild(bubble);
    body.appendChild(row);
    scrollChat();
    return bubble;
  }

  function chatWelcomeText() {
    const srcDef = langDefOf(cfg.sourceLang);
    const src = srcDef ? srcDef.name : "自动检测";
    const tgtDef = langDefOf(cfg.targetLang);
    const tgt = tgtDef ? tgtDef.name : "中文";
    const rev = (src !== "自动检测" && src !== tgt)
      ? src
      : (tgt === "中文" || tgt === "繁体中文" ? "英文" : "中文");
    const pair = src === "自动检测"
      ? ltT("自动识别 → {tgt}", { tgt: ltLangLabel(tgt) })
      : ltLangLabel(src) + " → " + ltLangLabel(tgt);
    return ltT("你好，我是翻译助手。发来的内容默认直接翻译，按内容给几个版本，每个版本一句简短说明（当前 {pair}；{tgt}内容译回{rev}）；要解释或问答请先说「不要翻译」。左下角可选翻译风格。", {
      pair,
      tgt: ltLangLabel(tgt),
      rev: ltLangLabel(rev)
    });
  }

  function chatWelcome() {
    addChatMsg("bot",
      '<div class="lt-chat-welcome">' + chatWelcomeText() + '</div>',
      true);
  }

  function syncChatComposer() {
    if (!chatEl) return;
    const input = chatEl.querySelector(".lt-chat-input textarea");
    const styleSel = chatEl.querySelector(".lt-chat-style");
    if (input) input.style.height = chatInputHeight + "px";
    if (styleSel) {
      styleSel.value = chatStyle;
      if (!styleSel.value) {
        chatStyle = "natural";
        styleSel.value = chatStyle;
        try { chrome.storage.local.set({ chatStyle }); } catch (e) {  }
      }
    }
  }

  function makeChatResizable() {
    const grip = chatEl.querySelector(".lt-chat-grip");
    const input = chatEl.querySelector(".lt-chat-input textarea");
    if (!grip || !input) return;
    let sy = 0, sh = 0, dragging = false;

    const onMove = (e) => {
      if (!dragging) return;
      if (!chatEl || !chatEl.isConnected) {
        dragging = false;
        document.removeEventListener("mousemove", onMove, true);
        document.removeEventListener("mouseup", onUp, true);
        return;
      }
      const next = Math.max(CHAT_INPUT_MIN, Math.min(CHAT_INPUT_MAX, sh + (sy - e.clientY)));
      input.style.height = next + "px";
      e.preventDefault();
    };

    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("mouseup", onUp, true);
      if (!input.isConnected) return;
      chatInputHeight = Math.max(CHAT_INPUT_MIN, Math.min(CHAT_INPUT_MAX, Math.round(input.offsetHeight)));
      try { chrome.storage.local.set({ chatInputHeight }); } catch (e) {  }
    };

    grip.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      sy = e.clientY;
      sh = input.offsetHeight;
      dragging = true;
      document.addEventListener("mousemove", onMove, true);
      document.addEventListener("mouseup", onUp, true);
      e.preventDefault();
    });
  }

  function destroyChat() {
    chatSeq++;
    if (chatEl) { chatEl.remove(); chatEl = null; }
    chatBusy = false;
  }

  function clearChat() {
    chatSeq++;
    chatHistory = [];
    chatBusy = false;
    if (!chatEl) return;
    const body = chatBody();
    if (body) body.innerHTML = "";
    const input = chatEl.querySelector(".lt-chat-input textarea");
    const btn = chatEl.querySelector(".lt-chat-send");
    if (input) { input.value = ""; input.focus(); }
    if (btn) btn.disabled = false;
    chatWelcome();
  }

  function clampChatHeight() {
    clampFloatHeight(chatEl, 0.8, 240);
  }

  function applyChatPos() {
    applyFloatPos(chatEl, chatPos, chatSize, { minW: 320, minH: 380, w: 420, h: 520, ratio: 0.8, clampMin: 240 });
  }

  function makeChatDraggable() {
    makeFloatDraggable(chatEl, {
      ratio: 0.8,
      clampMin: 240,
      onMoveEnd: (pos) => {
        chatPos = pos;
        try { chrome.storage.local.set({ chatPos }); } catch (e) {  }
      },
      onReset: () => {
        chatPos = null;
        chatSize = null;
        try { chrome.storage.local.set({ chatPos: null, chatSize: null }); } catch (err) {  }
      }
    });
  }

  async function sendChat() {
    if (!chatEl || chatBusy) return;
    const input = chatEl.querySelector(".lt-chat-input textarea");
    const btn = chatEl.querySelector(".lt-chat-send");
    if (!input || !btn) return;

    const q = input.value.trim();
    if (!q) return;

    chatBusy = true;
    btn.disabled = true;
    input.value = "";

    addChatMsg("user", q, false);
    const bubble = addChatMsg("bot", '<span class="lt-chat-thinking">' + ltT("思考中…") + '</span>', true);

    const seq = ++chatSeq;
    const history = chatHistory.slice();
    let lastDraw = 0;
    let streamed = false;

    const res = await streamAsk("chat", q, (partial) => {
      if (seq !== chatSeq || !chatEl || !bubble) return;
      const now = Date.now();
      if (now - lastDraw < DRAW_THROTTLE_MS) return;
      lastDraw = now;
      streamed = true;
      bubble.innerHTML = mdToHtml(partial, { noTable: true });
      scrollChat();
    }, { history, page: chatPageContext(), style: chatStyle });

    if (seq !== chatSeq || !chatEl) return;

    chatBusy = false;
    btn.disabled = false;

    if (res.error) {
      bubble.textContent = ltT("出错：{err}", { err: humanize(res.error) });
    } else {
      const text = String(res.text || "");
      if (text.trim()) {
        bubble.innerHTML = mdToHtml(text, { noTable: true });
        if (res.truncated) {
          const note = document.createElement("div");
          note.className = "lt-note";
          note.textContent = ltT("回答达到长度上限，可能不完整；可在设置中调大 max_tokens。");
          bubble.appendChild(note);
        }
        chatHistory.push({ q, a: text });
        if (chatHistory.length > 8) chatHistory.shift();
      } else if (!streamed) {
        bubble.textContent = ltT("（模型返回为空）");
      }
    }
    scrollChat();
    try { input.focus(); } catch (e) {  }
  }

  function openAssistant() {
    if (chatEl) {
      const input = chatEl.querySelector(".lt-chat-input textarea");
      if (input) input.focus();
      return;
    }

    chatEl = document.createElement("div");
    chatEl.className = "lt-chat";
    chatEl.innerHTML =
      floatHead(
        '',
        '<span class="lt-title">' + ltT("翻译助手") + '</span>',
        '<button class="lt-chat-clear" title="' + ltT("清空对话") + '">' + ltT("清空") + '</button>' +
        '<button class="lt-chat-close" title="' + ltT("关闭（Esc）") + '">' + ltT("关闭") + '</button>'
      ) +
      '<div class="lt-chat-body"></div>' +
      '<div class="lt-chat-input">' +
        '<div class="lt-chat-grip" title="' + ltT("拖动调整输入框高度") + '"></div>' +
        '<div class="lt-chat-box">' +
          '<textarea rows="3" placeholder="' + ltT("输入要翻译的内容…（Enter 发送，Shift+Enter 换行）") + '"></textarea>' +
          '<div class="lt-chat-bar">' +
            '<select class="lt-chat-style" title="' + ltT("翻译风格") + '">' +
              '<option value="natural">' + ltT("自然流畅") + '</option>' +
              '<option value="formal">' + ltT("正式书面") + '</option>' +
              '<option value="casual">' + ltT("口语日常") + '</option>' +
            '</select>' +
            '<button class="lt-chat-send">' + ltT("发送") + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    const sub = chatEl.querySelector(".lt-sub");
    sub.textContent = location.host || ltT("当前页面");
    sub.title = location.href;

    chatEl.querySelector(".lt-chat-close").onclick = destroyChat;
    chatEl.querySelector(".lt-chat-clear").onclick = clearChat;

    const input = chatEl.querySelector(".lt-chat-input textarea");
    const sendBtn = chatEl.querySelector(".lt-chat-send");
    const styleSel = chatEl.querySelector(".lt-chat-style");
    sendBtn.onclick = sendChat;
    styleSel.addEventListener("change", () => {
      chatStyle = styleSel.value || "natural";
      try { chrome.storage.local.set({ chatStyle }); } catch (e) {  }
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendChat();
      }
    });

    document.documentElement.appendChild(chatEl);
    makeResizable(chatEl, {
      minWidth: 320,
      minHeight: 380,
      onDone: (r) => {
        chatPos = { left: r.left, top: r.top };
        chatSize = { width: r.width, height: r.height };
        try { chrome.storage.local.set({ chatPos, chatSize }); } catch (e) {  }
        clampChatHeight();
      }
    });
    syncChatComposer();
    applyChatPos();
    makeChatDraggable();
    makeChatResizable();
    if (chatHistory.length) {
      for (const turn of chatHistory) {
        addChatMsg("user", turn.q, false);
        addChatMsg("bot", mdToHtml(turn.a, { noTable: true }), true);
      }
    } else {
      chatWelcome();
    }
    try { input.focus(); } catch (e) {  }
  }

  const mdInline = (s) => String(s)

    .replace(/\\\(([^)]*)\\\)/g, "$1")
    .replace(/\\\[([^\]]*)\\\]/g, "$1")
    .replace(/\$([^$\n]*\\[a-zA-Z]+[^$\n]*)\$/g, "$1")

    .replace(/\\Rightarrow\b/g, "⇒")
    .replace(/\\Leftarrow\b/g, "⇐")
    .replace(/\\leftrightarrow\b/g, "↔")
    .replace(/\\rightarrow\b/g, "→")
    .replace(/\\to\b/g, "→")
    .replace(/\\leftarrow\b/g, "←")
    .replace(/\\times\b/g, "×")
    .replace(/\\cdot\b/g, "·")
    .replace(/\\ldots\b/g, "…")
    .replace(/\\cdots\b/g, "…")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");

  function mdToHtml(md, opt) {
    const noTable = !!(opt && opt.noTable);
    const esc = escapeHtml(md || "");
    const lines = esc.split("\n");
    const html = [];

    let stack = [];
    const inline = mdInline;

    const closeTo = (indent) => {
      while (stack.length && stack[stack.length - 1].indent >= indent) {
        const top = stack.pop();
        html.push(top.tag === "ol" ? "</ol>" : "</ul>");
      }
    };
    const closeAll = () => {
      while (stack.length) {
        const top = stack.pop();
        html.push(top.tag === "ol" ? "</ol>" : "</ul>");
      }
    };

    const tableRows = (rows) => rows.map((r) =>
      r.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim())
    );
    const isSepRow = (row) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(row);

    const renderTable = (rows) => {
      const cells = tableRows(rows);
      const headerIdx = cells.findIndex((_, i) => isSepRow(rows[i]));
      let out = '<table class="lt-md-table">';
      let hdr = headerIdx > 0 ? cells[headerIdx - 1] : null;
      if (hdr) {
        out += "<thead><tr>" + hdr.map((c) => "<th>" + inline(c) + "</th>").join("") + "</tr></thead>";
      }
      out += "<tbody>";
      for (let i = headerIdx + 1; i < rows.length; i++) {
        out += "<tr>" + cells[i].map((c) => "<td>" + inline(c) + "</td>").join("") + "</tr>";
      }
      out += "</tbody></table>";
      return out;
    };

    const renderTablePlain = (rows) => {
      const cells = tableRows(rows);
      const sepIdx = cells.findIndex((_, i) => isSepRow(rows[i]));
      const out = [];
      for (let i = 0; i < rows.length; i++) {
        if (i === sepIdx) continue;
        if (sepIdx > 0 && i === sepIdx - 1) continue;
        const cols = cells[i].filter((c) => c !== "");
        if (!cols.length) continue;
        out.push('<div class="lt-md-p">' + cols.map(inline).join("：") + "</div>");
      }
      return out.join("");
    };

    let i = 0;
    while (i < lines.length) {
      const line = lines[i].replace(/\r$/, "");

      if (/^\s*\|/.test(line)) {
        const rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i].replace(/\r$/, ""))) {
          rows.push(lines[i].replace(/\r$/, ""));
          i++;
        }
        closeAll();
        html.push(noTable ? renderTablePlain(rows) : renderTable(rows));
        continue;
      }
      i++;

      const h = line.match(/^(#{1,4})\s+(.*)$/);
      const ul = line.match(/^([ \t]*)[-*]\s+(.*)$/);
      const ol = line.match(/^([ \t]*)(\d+)[.)]\s+(.*)$/);

      if (h) {
        closeAll();
        const lv = h[1].length;
        html.push(`<div class="lt-md-h lv${lv}">${inline(h[2])}</div>`);
      } else if (ul) {
        const indent = ul[1].replace(/\t/g, "    ").length;
        if (!stack.length || stack[stack.length - 1].indent < indent) {
          html.push('<ul class="lt-md-ul">');
          stack.push({ tag: "ul", indent });
        } else if (stack[stack.length - 1].indent > indent) {
          closeTo(indent);
          html.push('<ul class="lt-md-ul">');
          stack.push({ tag: "ul", indent });
        } else if (stack[stack.length - 1].tag !== "ul") {
          closeTo(indent);
          html.push('<ul class="lt-md-ul">');
          stack.push({ tag: "ul", indent });
        }
        html.push(`<li>${inline(ul[2])}</li>`);
      } else if (ol) {
        const indent = ol[1].replace(/\t/g, "    ").length;
        if (!stack.length || stack[stack.length - 1].indent < indent) {
          html.push('<ol class="lt-md-ol">');
          stack.push({ tag: "ol", indent });
        } else if (stack[stack.length - 1].indent > indent) {
          closeTo(indent);
          html.push('<ol class="lt-md-ol">');
          stack.push({ tag: "ol", indent });
        } else if (stack[stack.length - 1].tag !== "ol") {
          closeTo(indent);
          html.push('<ol class="lt-md-ol">');
          stack.push({ tag: "ol", indent });
        }
        html.push(`<li>${inline(ol[3])}</li>`);
      } else if (line.trim() === "") {

      } else {
        closeAll();
        const plain = line.replace(/^\s{0,3}&gt;\s?/, "");
        html.push(`<div class="lt-md-p">${inline(plain)}</div>`);
      }
    }
    closeAll();
    return html.join("");
  }

  function splitSections(md) {
    const out = [];
    let cur = { title: "", body: [] };
    for (const raw of String(md || "").split("\n")) {
      const line = raw.replace(/\r$/, "");
      const m = line.match(/^##\s+(.+?)\s*$/);
      if (m) {
        if (cur.title || cur.body.join("").trim()) out.push(cur);
        cur = { title: m[1].replace(/[#*`]/g, "").trim(), body: [] };
      } else {
        cur.body.push(line);
      }
    }
    if (cur.title || cur.body.join("").trim()) out.push(cur);
    return out.map((s) => ({ title: s.title, body: s.body.join("\n").trim() }));
  }

  function showLoading(body) {
    body.innerHTML =
      '<div class="lt-loading">' +
        '<span class="lt-dot"></span><span class="lt-dot"></span><span class="lt-dot"></span>' +
        '<span class="lt-loading-t">' + ltT("模型解析中") + '</span>' +
      '</div>';
  }

  function showError(body, text, retry) {
    body.innerHTML = "";
    const err = document.createElement("div");
    err.className = "lt-err";
    const msg = document.createElement("div");
    msg.className = "lt-err-t";
    msg.textContent = text;
    err.appendChild(msg);
    if (typeof retry === "function") {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "lt-retry";
      b.textContent = ltT("重试");
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        b.disabled = true;
        b.textContent = ltT("重试中…");
        retry();
      });
      err.appendChild(b);
    }
    body.appendChild(err);
  }

  function appendNote(body, text) {
    if (!body || !text) return;
    const note = document.createElement("div");
    note.className = "lt-note";
    note.textContent = text;
    body.appendChild(note);
  }

  function formatIpaLine(mdEl) {
    const first = mdEl && mdEl.querySelector(":scope > .lt-md-p:first-child");
    if (!first) return;
    const raw = first.innerHTML;
    const next = raw.replace(
      /^\s*(?:<code>)?(\/[^/<>\n]{1,40}\/)(?:<\/code>)?(?:\s+|(?=[a-zA-Z\u4e00-\u9fff]))/,
      '<span class="lt-ipa">$1</span>'
    );
    if (next !== raw) first.innerHTML = next;
  }

  function buildSection(title, mdText) {
    const sec = document.createElement("div");
    sec.className = "lt-sec";
    if (title) {
      sec.dataset.sec = title;
      const h = document.createElement("div");
      h.className = "lt-sec-h";
      h.textContent = title;
      sec.appendChild(h);
    }
    const md = document.createElement("div");
    md.className = "lt-md";
    md.innerHTML = mdToHtml(mdText || "");
    if (title === "释义" || title === "Meaning") formatIpaLine(md);
    sec.appendChild(md);
    return sec;
  }

  // 音色来源：名称与说明随界面语言变化
  function voiceName(id) {
    if (id === "api") return ltT("接口发音");
    if (id === "local") return ltT("本机系统发音");
    return ltT("Edge 发音");
  }

  function voiceHint(id) {
    if (id === "api") return ltT("OpenAI 兼容 · /v1/audio/speech");
    if (id === "local") return ltT("离线 · 使用系统语音");
    return ltT("神经音色 · 在设置页按发音语言选择");
  }

  const VOICES = [{ id: "api", api: true }, { id: "edge" }, { id: "local" }];

  function voiceOf(id) {
    return VOICES.find((v) => v.id === id) ||
      VOICES.find((v) => v.id === "edge") || VOICES[0];
  }

  function curVoiceId() {
    const id = String(cfg.voiceId || (cfg.speechSource === "local" ? "local" : "edge"));
    if (id === "edge-warm" || id === "edge-deep") return "edge";
    return VOICES.some((v) => v.id === id) ? id : "edge";
  }

  let audioEl = null;
  let speakSeq = 0;
  // 单次朗读的字符上限：解析面板的长句只读前这么多，超出时提示一次
  const SPEAK_MAX = 500;
  let localUtter = null;
  let curPlayer = null;

  let playerAudio = null;
  let playerText = "";
  let draggingBar = false;
  let pendingSeek = null;
  let playerBusy = false;

  const RATES = [0.5, 0.75, 1, 1.25, 1.5];

  function ttsRate() {
    const r = Number(cfg.ttsRate);
    return r >= 0.5 && r <= 2 ? r : 1;
  }

  function ensureAudio() {
    if (audioEl) return audioEl;
    audioEl = blobMediaBlocked ? makeWaPlayer() : new Audio();
    try { audioEl.preload = "auto"; } catch (e) {  }
    return audioEl;
  }

  function ensurePlayerAudio() {
    if (playerAudio) return playerAudio;
    const a = blobMediaBlocked ? makeWaPlayer() : new Audio();
    try { a.preload = "auto"; } catch (e) {  }
    bindPlayerAudio(a);
    playerAudio = a;
    return a;
  }

  // 播放器的监听统一挂在这里：原生元素和 Web Audio 适配器的事件名一致，
  // 换后端时重新挂一遍就能继续用同一套 UI 同步逻辑
  function bindPlayerAudio(a) {
    a.addEventListener("timeupdate", syncPlayerUI);
    a.addEventListener("durationchange", syncPlayerUI);
    a.addEventListener("loadedmetadata", () => {

      if (pendingSeek != null && isFinite(a.duration) && a.duration > 0) {
        try { a.currentTime = Math.min(pendingSeek * a.duration, a.duration - 0.05); } catch (e) {  }
        pendingSeek = null;
      }
      syncPlayerUI();
    });
    a.addEventListener("play", () => setPlayIcon(true));
    a.addEventListener("playing", () => setPlayIcon(true));
    a.addEventListener("pause", () => setPlayIcon(false));
    a.addEventListener("ended", () => { setPlayIcon(false); syncPlayerUI(); });
    a.addEventListener("seeked", () => syncPlayerUI());
  }

  function playOn(a, url, withRate) {
    return new Promise((resolve, reject) => {
      try { a.pause(); } catch (e) {  }
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        a.removeEventListener("playing", onPlay);
        a.removeEventListener("error", onErr);
        if (err) { try { a.pause(); } catch (e2) {  } reject(err); }
        else resolve();
      };
      const onPlay = () => done(null);
      const onErr = () => done(new Error("net"));

      const timer = setTimeout(() => done(new Error("timeout")), 8000);
      a.addEventListener("playing", onPlay);
      a.addEventListener("error", onErr);
      a.src = url;
      try { a.playbackRate = withRate ? ttsRate() : 1; } catch (e) {  }
      const p = a.play();
      if (p && p.then) {
        p.then(() => done(null)).catch((err) => {
          const name = (err && err.name) || "";
          // 只有自动播放策略拦下来的才提示「再点一次」；加载失败统一按取不到音频处理，
          // 让上层能据此切到 Web Audio 再试一次
          const msg = name === "NotAllowedError" || name === "AbortError" ? "blocked"
            : (name === "NotSupportedError" ? "net" : ((err && err.message) || "net"));
          done(new Error(msg));
        });
      }
    });
  }

  // 朗读目标按调用位置区分，别把具体元素传进来：被 CSP 拦下切换后端后，
  // 需要重新按位置取（新后端是另一个对象），拿旧引用会播放到废弃的元素上。
  function speakTarget(slot) {
    if (slot === "player") return ensurePlayerAudio();
    if (slot === "mini") return miniAudioEl();
    return ensureAudio();
  }

  // 从原生元素切到 Web Audio 时丢掉旧元素；空出来的位置由 ensure* 重新创建
  function dropMediaEls() {
    for (const a of [audioEl, playerAudio, miniAudio]) {
      if (!a || a.ltWa) continue;
      try {
        a.pause();
        a.removeAttribute("src");
      } catch (e) {  }
    }
    audioEl = null;
    playerAudio = null;
    miniAudio = null;
  }

  // 页面 CSP 的 media-src 不含 blob: 时，<audio> 加载对象 URL 会立刻 error；
  // 这种失败在正常站点上几乎只可能是 CSP，改走 Web Audio 重播一次，用户听不到中断。
  async function playClip(clip, withRate, slot) {
    if (blobMediaBlocked) return playOn(speakTarget(slot), clip.url, withRate);
    try {
      return await playOn(speakTarget(slot), clip.url, withRate);
    } catch (e) {
      if (!e || e.message === "blocked") throw e;
      if (!clip.bytes || !/^blob:/i.test(clip.url)) throw e;
      blobMediaBlocked = true;
      dropMediaEls();
      return playOn(speakTarget(slot), clip.url, withRate);
    }
  }

  // 与设置页保持一致：本机音色过滤掉系统玩具音效；没指定音色时取该口音列表里第一个
  const LOCAL_NOVELTY = new Set([
    "albert", "bad news", "bahh", "bells", "boing", "bubbles", "cellos", "deranged",
    "good news", "hysterical", "jester", "organ", "pipe organ", "superstar",
    "trinoids", "whisper", "wobble", "zarvox"
  ]);

  function localBaseName(name) {
    return String(name || "")
      .replace(/^com\.apple\.speech\.synthesis\.voice\./i, "")
      .replace(/\s*[（(][^）)]*[）)]\s*$/, "")
      .trim()
      .toLowerCase();
  }

  // 过滤玩具音色、去重、排序的步骤两种列表完全一致，只把匹配条件交给调用方
  function pickLocalVoices(all, match) {
    const seen = new Set();
    const out = [];
    for (const v of all) {
      const name = String(v.name || "").trim();
      if (!name || LOCAL_NOVELTY.has(localBaseName(name))) continue;
      if (!match(v) || seen.has(name)) continue;
      seen.add(name);
      out.push(v);
    }
    out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return out;
  }

  function localVoiceList(lang, all) {
    const want = String(lang || "").replace("_", "-").toLowerCase();
    return pickLocalVoices(all, (v) => String(v.lang || "").replace("_", "-").toLowerCase() === want);
  }

  // 与设置页一致：把语言标签归到「翻译支持的语言」key（zh-TW 单独一档）
  function speechKeyOf(lang) {
    const t = String(lang || "").trim().toLowerCase().replace(/_/g, "-");
    if (!t) return "";
    const base = t.split("-")[0];
    if (!base) return "";
    if (base === "en") return "en";
    if (base === "zh" || base === "cmn" || base === "yue") {
      return /-(tw|hk|mo)($|-)/.test(t) || /-hant/.test(t) || base === "yue" ? "zh-TW" : "zh";
    }
    return base;
  }

  function localVoiceListByKey(key, all) {
    return pickLocalVoices(all, (v) => speechKeyOf(v.lang) === key);
  }

  function localVoiceFor(lang, all) {
    const key = speechKeyOf(lang);
    if (key && key !== "en") {
      const map = (cfg.localVoiceLangs && typeof cfg.localVoiceLangs === "object") ? cfg.localVoiceLangs : {};
      const saved = String(map[key] || "").trim();
      const hit = saved && !LOCAL_NOVELTY.has(localBaseName(saved))
        ? all.find((x) => x.name === saved)
        : null;
      return hit || localVoiceListByKey(key, all)[0] || null;
    }
    const want = String(lang || "").toLowerCase() === "en-gb";
    const saved = String((want ? cfg.localVoiceUK : cfg.localVoice) || "").trim();
    // 旧配置里存下来的玩具音色（如 Albert）也一并忽略，改取列表第一个
    const hit = saved && !LOCAL_NOVELTY.has(localBaseName(saved))
      ? all.find((x) => x.name === saved)
      : null;
    return hit || localVoiceList(lang, all)[0] || null;
  }

  function speakLocal(text, lang) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setStatus(ltT("这个浏览器不支持语音朗读，换 Chrome / Edge"));
      return;
    }
    const mySeq = speakSeq;
    const go = () => {
      if (mySeq !== speakSeq) return false;
      try {
        speechSynthesis.cancel();
        const wantUK = String(lang || "").toLowerCase() === "en-gb";
        const all = speechSynthesis.getVoices() || [];
        if (!all.length) {
          setStatus(ltT("本机语音不可用：没读到系统音色，请改用接口发音"));
          setPlayIcon(false);
          return false;
        }
        // 没指定音色（或旧音色已不存在）时用该口音列表第一个，避免落到难听的系统默认音色
        const key = speechKeyOf(lang);
        let v;
        if (key && key !== "en") {
          v = localVoiceFor(lang, all);
          if (!v) {
            const nm = (LANG_BY_KEY.get(key) || {}).name || key;
            setStatus(ltT("本机没有「{lang}」音色，建议改用 Edge 或接口发音", { lang: ltLangLabel(nm) }));
            setPlayIcon(false);
            return false;
          }
        } else {
          const usVoice = localVoiceFor("en-US", all);
          const ukVoice = localVoiceFor("en-GB", all);
          // 英音优先用英音音色；系统只有一种英语音色时两边互相兜底
          v = wantUK ? (ukVoice || usVoice) : (usVoice || ukVoice);
          if (!v) {
            setStatus(ltT("本机没有英文音色，建议改用 Edge 或接口发音"));
            setPlayIcon(false);
            return false;
          }
        }
        const u = new SpeechSynthesisUtterance(String(text).slice(0, SPEAK_MAX));
        u.lang = v ? (v.lang || lang) : lang;
        u.rate = ttsRate();
        u.pitch = 1;
        if (v) u.voice = v;

        // 保留引用：Chrome 里 utterance 被 GC 会把正在播放的语音截断
        localUtter = u;
        u.onend = () => {
          if (localUtter === u) { localUtter = null; setPlayIcon(false); }
        };
        u.onerror = () => {
          if (localUtter === u) { localUtter = null; setPlayIcon(false); }
        };
        speechSynthesis.speak(u);
        return true;
      } catch (e) {
        setStatus(ltT("发音失败：{err}", { err: e.message || e }));
        return false;
      }
    };

    if ((speechSynthesis.getVoices() || []).length) return go();
    // Chrome 的语音列表是异步加载的，列表为空时先等一小会儿，
    // 否则浏览器会退回默认音色（macOS 上常常是 Albert 这类玩具音色）
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { speechSynthesis.removeEventListener("voiceschanged", run); } catch (e) {  }
      go();
    };
    const timer = setTimeout(run, 800);
    try { speechSynthesis.addEventListener("voiceschanged", run); } catch (e) {  }
    try { speechSynthesis.getVoices(); } catch (e) {  }
  }

  const ttsCache = new Map();
  // 对象 URL 对应的原始字节：页面 CSP 拦掉 blob: 媒体时，Web Audio 要靠它本地解码
  const bytesByUrl = new Map();
  const TTS_CACHE_MAX = 24;

  // 有些站点（GitHub / MDN / npm / ReadTheDocs 等）的 CSP 把媒体源限死，
  // <audio src="blob:..."> 会被直接拦下。Web Audio 的 decodeAudioData 是本地解码，
  // 不产生资源加载，media-src 管不到它，所以被拦过的页面之后都改走这条路。
  let blobMediaBlocked = false;
  let waCtx = null;

  function audCtx() {
    if (!waCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { waCtx = new AC(); } catch (e) { waCtx = null; }
    }
    // 不在用户手势里建出来的上下文会被挂起，顺手恢复；点击路径上调用即可解锁
    if (waCtx && waCtx.state === "suspended") {
      try { waCtx.resume().catch(() => {  }); } catch (e) {  }
    }
    return waCtx;
  }

  // 浏览器拦下 blob: 音频时会派发 securitypolicyviolation，用它确认是页面的
  // media-src 在拦，而不是解码或网络问题，免得把故障归错地方
  document.addEventListener("securitypolicyviolation", (e) => {
    if (blobMediaBlocked || !e) return;
    const directive = String(e.violatedDirective || e.effectiveDirective || "");
    if (!/^media-src/.test(directive)) return;
    if (!/^blob:/i.test(String(e.blockedURI || ""))) return;
    blobMediaBlocked = true;
  }, true);

  // 用最小的媒体元素接口包一层 Web Audio，播放器 / 词卡 / 词句朗读都不用改：
  // duration、currentTime、paused、ended、playbackRate、play()、pause() 和事件照旧。
  function makeWaPlayer() {
    const listeners = {};
    let buf = null;
    let bufUrl = "";
    let src = "";
    let node = null;
    let rate = 1;
    let offset = 0;
    let startedAt = 0;
    let playing = false;
    let ended = false;
    let tick = null;

    const emit = (type) => {
      const list = listeners[type];
      if (!list || !list.length) return;
      for (const it of list.slice()) {
        if (it.once) p.removeEventListener(type, it.fn);
        try { it.fn({ type, target: p }); } catch (e) {  }
      }
    };

    const position = () => {
      if (!node) return offset;
      const ctx = audCtx();
      const raw = ctx ? (ctx.currentTime - startedAt) * rate + offset : offset;
      return buf ? Math.min(raw, buf.duration) : raw;
    };

    const stopTick = () => {
      if (!tick) return;
      clearInterval(tick);
      tick = null;
    };

    const stopNode = () => {
      const n = node;
      node = null;
      if (!n) return;
      n.onended = null;
      try { n.stop(); } catch (e) {  }
      try { n.disconnect(); } catch (e) {  }
    };

    const startNode = () => {
      const ctx = audCtx();
      if (!ctx || !buf) throw new Error("net");
      const n = ctx.createBufferSource();
      n.buffer = buf;
      n.playbackRate.value = rate;
      n.connect(ctx.destination);
      n.onended = () => {
        if (node !== n) return;
        node = null;
        playing = false;
        ended = true;
        offset = buf ? buf.duration : 0;
        stopTick();
        emit("ended");
      };
      startedAt = ctx.currentTime;
      n.start(0, Math.min(offset, Math.max(0, buf.duration - 0.01)));
      node = n;
    };

    const decode = (url) => {
      const ctx = audCtx();
      if (!ctx) return Promise.reject(new Error("net"));
      const bytes = bytesByUrl.get(url);
      if (!bytes) return Promise.reject(new Error("net"));
      return new Promise((resolve, reject) => {
        // decodeAudioData 会 detach 掉传进去的 ArrayBuffer，拷贝一份，缓存还要复用
        const ab = bytes.slice(0);
        try {
          const ret = ctx.decodeAudioData(ab, resolve, reject);
          if (ret && ret.then) ret.catch(reject);
        } catch (e) { reject(e); }
      }).then((b) => {
        buf = b;
        bufUrl = url;
        emit("loadedmetadata");
        emit("durationchange");
        return b;
      });
    };

    const p = {
      ltWa: true,
      preload: "auto",
      addEventListener(type, fn, opts) {
        if (!type || typeof fn !== "function") return;
        (listeners[type] || (listeners[type] = [])).push({ fn, once: !!(opts && opts.once) });
      },
      removeEventListener(type, fn) {
        const list = listeners[type];
        if (!list) return;
        const i = list.findIndex((it) => it.fn === fn);
        if (i >= 0) list.splice(i, 1);
      },
      removeAttribute(name) {
        if (String(name).toLowerCase() === "src") p.src = "";
      },
      load() {  },
      play() {
        if (playing && node) return Promise.resolve();
        const want = src;
        return (async () => {
          if (want && (!buf || bufUrl !== want)) await decode(want);
          if (src !== want) {
            const err = new Error("aborted");
            err.name = "AbortError";
            throw err;
          }
          if (!buf) throw new Error("net");
          // 上下文可能还挂起（悬停自动发音这类没有手势的场景），先尝试恢复
          const ctx = audCtx();
          if (ctx && ctx.state === "suspended") { try { await ctx.resume(); } catch (e) {  } }
          if (ended || offset >= buf.duration) offset = 0;
          ended = false;
          startNode();
          playing = true;
          stopTick();
          tick = setInterval(() => { if (node) emit("timeupdate"); }, 250);
          emit("play");
          emit("playing");
        })();
      },
      pause() {
        if (!playing) {
          if (node) { offset = position(); stopNode(); stopTick(); }
          return;
        }
        offset = position();
        stopNode();
        stopTick();
        playing = false;
        emit("pause");
      }
    };

    Object.defineProperties(p, {
      src: {
        get() { return src; },
        set(v) {
          const url = String(v || "");
          if (url === src) return;
          playing = false;
          ended = false;
          offset = 0;
          stopNode();
          stopTick();
          src = url;
          buf = null;
          bufUrl = "";
        }
      },
      duration: { get() { return buf ? buf.duration : 0; } },
      currentTime: {
        get() { return position(); },
        set(v) {
          const sec = Math.max(0, Number(v) || 0);
          const at = buf ? Math.min(sec, buf.duration) : sec;
          if (playing && node) {
            stopNode();
            offset = at;
            ended = false;
            startNode();
          } else {
            offset = at;
          }
          emit("seeked");
        }
      },
      paused: { get() { return !playing; } },
      ended: { get() { return ended; } },
      playbackRate: {
        get() { return rate; },
        set(v) {
          const r = Number(v) > 0 ? Number(v) : 1;
          if (r === rate) return;
          if (playing && node) {
            offset = position();
            stopNode();
            rate = r;
            startNode();
            return;
          }
          rate = r;
        }
      }
    });
    return p;
  }

  function clipFromB64(b64, type) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: type || "audio/mpeg" }));
    return { url, bytes: bytes.buffer };
  }

  function rememberAudio(key, clip) {
    ttsCache.set(key, clip);
    if (clip.bytes) bytesByUrl.set(clip.url, clip.bytes);
    if (ttsCache.size > TTS_CACHE_MAX) {
      const oldest = ttsCache.keys().next().value;
      const dead = ttsCache.get(oldest);
      ttsCache.delete(oldest);
      const deadUrl = dead && dead.url;
      const free = () => {
        bytesByUrl.delete(deadUrl);
        try { URL.revokeObjectURL(deadUrl); } catch (e) {  }
      };
      // 正在播放的音频不能立刻释放，否则会中断当前朗读；等它播完再回收
      const playing = [audioEl, playerAudio, miniAudio].find((a) => a && a.src === deadUrl);
      if (playing) {
        playing.addEventListener("ended", free, { once: true });
        setTimeout(free, 60000);
      } else {
        setTimeout(free, 8000);
      }
    }
  }

  // Chrome 下微软会按 UA 拒绝 Edge 朗读。扩展页 / Service Worker 的 WebSocket
  // 握手改不了 UA，content script 的可以，所以页面内的 Edge TTS 在这里建连接，
  // 由 background 的 DNR 规则（9102）把 UA 改成 Edge。
  // 协议与 background.edgeTTS 保持一致，只是音频不再转 base64 来回传。
  const EDGE_WS_BASE = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1";
  const EDGE_TRUSTED_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";

  function edgeRandomId() {
    const b = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(b);
    else for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256);
    return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  }

  function edgeSsml(text, voice, lang) {
    const esc = (v) => String(v == null ? "" : v).replace(/[<>&"']/g, (c) => (
      { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]
    ));
    return '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" ' +
      'xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="' + esc(lang) + '">' +
      '<voice name="' + esc(voice) + '"><prosody rate="default" pitch="default" volume="default">' +
      esc(text) + "</prosody></voice></speak>";
  }

  let edgeWs = null;
  let edgeConnecting = null;
  const edgePending = new Map();

  function edgeRejectAll(err) {
    for (const p of edgePending.values()) p.reject(err);
    edgePending.clear();
  }

  function edgeDrop() {
    const ws = edgeWs;
    edgeWs = null;
    edgeConnecting = null;
    if (ws) { try { ws.close(); } catch (e) {  } }
    edgeRejectAll(new Error(ltT("Edge 连接已断开")));
  }

  function edgeConnect() {
    if (edgeWs && edgeWs.readyState === 1) return Promise.resolve(edgeWs);
    if (edgeConnecting) return edgeConnecting;
    edgeConnecting = (async () => {
      const ticket = await send({ type: "edgeTicket" });
      if (!ticket || ticket.error || !ticket.gec) {
        throw new Error((ticket && ticket.error) || ltT("取不到 Edge 发音凭据"));
      }
      const url = EDGE_WS_BASE + "?TrustedClientToken=" + EDGE_TRUSTED_TOKEN +
        "&Sec-MS-GEC=" + encodeURIComponent(ticket.gec) +
        "&Sec-MS-GEC-Version=" + encodeURIComponent(ticket.version || "");
      const ws = new WebSocket(url);
      ws.binaryType = "arraybuffer";
      await new Promise((resolve, reject) => {
        let settled = false;
        const fail = (msg) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try { ws.close(); } catch (e) {  }
          reject(new Error(msg));
        };
        const timer = setTimeout(() => fail(ltT("Edge 连接超时")), 9000);
        ws.onopen = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        ws.onerror = () => fail(ltT("Edge 连不上"));
        ws.onclose = () => fail(ltT("Edge 握手被拒绝"));
      });

      ws.onmessage = (ev) => {
        const data = ev.data;
        if (typeof data === "string") {
          if (data.indexOf("Path:turn.end") >= 0) {
            const id = /X-RequestId:([0-9a-f]+)/i.exec(data);
            const p = id && edgePending.get(id[1]);
            if (p) { edgePending.delete(id[1]); p.resolve(); }
          }
          return;
        }
        const buf = new Uint8Array(data);
        if (buf.length < 2) return;
        const headLen = (buf[0] << 8) | buf[1];
        if (2 + headLen > buf.length) return;
        const head = String.fromCharCode.apply(null, buf.subarray(2, 2 + headLen));
        const id = /X-RequestId:([0-9a-f]+)/i.exec(head);
        const p = id && edgePending.get(id[1]);
        if (p) p.chunks.push(buf.subarray(2 + headLen));
      };
      ws.onclose = () => { edgeWs = null; edgeConnecting = null; edgeRejectAll(new Error(ltT("Edge 连接已断开"))); };
      ws.onerror = () => {  };

      ws.send('Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n' + JSON.stringify({
        context: { synthesis: { audio: {
          metadataoptions: { sentenceBoundaryEnabled: "false", wordBoundaryEnabled: "false" },
          outputFormat: "audio-24khz-48kbitrate-mono-mp3"
        } } }
      }));
      edgeWs = ws;
      return ws;
    })().finally(() => { edgeConnecting = null; });
    return edgeConnecting;
  }

  async function edgeTTSInPage(text, voice, lang) {
    const t = String(text || "").trim().slice(0, 2000);
    if (!t) throw new Error(ltT("没有要朗读的文本"));
    const ws = await edgeConnect();
    const id = edgeRandomId();
    const chunks = [];
    // 与 background 一致：SSML 的 xml:lang 跟着音色自己的地区走
    const m = String(voice || "").match(/^([a-z]{2,3})-([A-Za-z]{2})-/);
    const ssmlLang = m ? m[1] + "-" + m[2] : (lang || "en-US");
    const done = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        edgePending.delete(id);
        reject(new Error(ltT("Edge 合成超时")));
      }, 20000);
      edgePending.set(id, {
        chunks,
        resolve: () => { clearTimeout(timer); resolve(); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
    });
    done.catch(() => {  });
    try {
      ws.send("X-RequestId:" + id + "\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n" +
        edgeSsml(t, voice, ssmlLang));
      await done;
    } catch (e) {
      if (!edgeWs || edgeWs.readyState !== 1) edgeDrop();
      throw e;
    }

    let total = 0;
    for (const c of chunks) total += c.length;
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) { bytes.set(c, at); at += c.length; }
    if (!bytes.length) throw new Error(ltT("Edge 返回了空音频"));
    if (!(bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) &&
        !(bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) {
      throw new Error(ltT("Edge 返回的不是音频"));
    }
    return new Blob([bytes], { type: "audio/mpeg" });
  }

  async function edgeAudioUrl(text, voice, lang) {
    const key = "edge|" + voice + "|" + lang + "|" + text;
    const hit = ttsCache.get(key);
    if (hit) {
      ttsCache.delete(key);
      ttsCache.set(key, hit);
      return hit;
    }
    let blob;
    try {
      blob = await edgeTTSInPage(text, voice, lang);
    } catch (e) {
      // Edge 浏览器保留 background 的旧路径兜底；Chrome 下后台连接必被拒绝，
      // 不再多等一次。
      if (!/\bEdg\//i.test(String(navigator.userAgent || ""))) throw e;
      const res = await send({ type: "edgeTts", text, voice, lang });
      if (!res || res.error || !res.b64) throw new Error((res && res.error) || (e && e.message) || "empty");
      const clip = clipFromB64(res.b64, res.type || "audio/mpeg");
      rememberAudio(key, clip);
      return clip;
    }
    const clip = { url: URL.createObjectURL(blob), bytes: await blob.arrayBuffer() };
    rememberAudio(key, clip);
    return clip;
  }

  function apiReady() {
    if (!String(cfg.ttsModel || "").trim()) return false;
    const langs = (cfg.ttsVoiceLangs && typeof cfg.ttsVoiceLangs === "object")
      ? Object.keys(cfg.ttsVoiceLangs).length : 0;
    const catalog = (cfg.ttsVoiceCatalog && typeof cfg.ttsVoiceCatalog === "object")
      ? Object.keys(cfg.ttsVoiceCatalog).length : 0;
    return !!String(cfg.ttsVoice || "").trim() || !!String(cfg.ttsVoiceUK || "").trim() || langs > 0 || catalog > 0;
  }

  function apiVoiceFor(lang) {
    const tag = String(lang || "").trim();
    const key = speechKeyOf(tag);
    const map = (cfg.ttsVoiceLangs && typeof cfg.ttsVoiceLangs === "object") ? cfg.ttsVoiceLangs : {};
    const catalog = (cfg.ttsVoiceCatalog && typeof cfg.ttsVoiceCatalog === "object") ? cfg.ttsVoiceCatalog : {};
    if (key && key !== "en") {
      const picked = String(map[key] || map[tag] || "").trim();
      if (picked) return picked;
      // 设置页拉取过的候选音色按语言保存，自动检测时直接取该语言的第一个。
      for (const k of [key, tag]) {
        const list = catalog[k] || (k ? catalog[String(k).toLowerCase()] : null);
        if (!Array.isArray(list)) continue;
        for (const v of list) {
          const id = String(v || "").trim();
          if (id) return id;
        }
      }
      // 没有该语言音色时返回空，禁止拿英文音色去读日文/中文。
      return "";
    }
    const us = String(cfg.ttsVoice || "").trim();
    const uk = String(cfg.ttsVoiceUK || "").trim();
    return tag.toLowerCase() === "en-gb" ? (uk || us) : us;
  }

  const audioPending = new Map();

  function apiAudioUrl(text, lang) {
    const voice = apiVoiceFor(lang);
    const key = "api|" + (cfg.ttsEndpoint || "") + "|" + (cfg.ttsModel || "") + "|" +
      voice + "|" + text;
    const hit = ttsCache.get(key);
    if (hit) {
      ttsCache.delete(key);
      ttsCache.set(key, hit);
      return Promise.resolve(hit);
    }
    if (audioPending.has(key)) return audioPending.get(key);
    const task = (async () => {
      const res = await send({ type: "apiTts", text, lang });
      if (!res || res.error || !res.b64) throw new Error((res && res.error) || "empty");
      const clip = clipFromB64(res.b64, res.type || "audio/mpeg");
      rememberAudio(key, clip);
      return clip;
    })().finally(() => { audioPending.delete(key); });
    audioPending.set(key, task);
    return task;
  }

  // 预取与翻译并行，但走空闲调度且单并发：翻译 / 解析 / 助手的即时请求优先，
  // 预取只在浏览器空闲（或短暂延时）后逐条发送，不阻塞翻译链路。
  const prefetchQueue = [];
  const prefetchQueued = new Set();
  let prefetchArmed = false;

  function armPrefetch() {
    if (prefetchArmed) return;
    prefetchArmed = true;
    const busy = running || explaining || chatBusy;
    const run = () => { prefetchArmed = false; drainPrefetch(); };
    if (window.requestIdleCallback) {
      window.requestIdleCallback(run, { timeout: busy ? 3000 : 1500 });
    } else {
      setTimeout(run, busy ? 400 : 60);
    }
  }

  function drainPrefetch() {
    const job = prefetchQueue.shift();
    if (!job) return;
    prefetchQueued.delete(job.qkey);
    // 一次只发一个 TTS 请求；完成后再调度下一个，避免和翻译争抢带宽。
    apiAudioUrl(job.text, job.tag).catch(() => {  }).then(() => {
      if (prefetchQueue.length) armPrefetch();
    });
  }

  function prefetchSpeech(text, langOverride) {
    if (curVoiceId() !== "api" || !apiReady()) return;
    const t = String(text || "").trim().slice(0, SPEAK_MAX);
    if (!t || !/\p{L}/u.test(t)) return;
    // 语言口径与译文的 sourceLang 一致：英文预热英音+美音，其他语言只预热一个。
    const choices = pronChoices(t, langOverride);
    const key = speechKeyOf(speechTagFor(t, langOverride));
    const tags = key === "en" ? choices.map((c) => c.tag) : [choices[0].tag];
    for (const tag of tags) {
      if (!apiVoiceFor(tag)) continue;
      const qkey = tag + "\u0000" + t;
      if (prefetchQueued.has(qkey)) continue;
      prefetchQueued.add(qkey);
      prefetchQueue.push({ text: t, tag, qkey });
    }
    // 快速划词时只保留最近的一批，避免堆积无用的 TTS 请求。
    while (prefetchQueue.length > 12) {
      const dropped = prefetchQueue.shift();
      prefetchQueued.delete(dropped.qkey);
    }
    if (prefetchQueue.length) armPrefetch();
  }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return m + ":" + (s < 10 ? "0" + s : String(s));
  }

  function rateLabel(r) {
    return String(r).replace(/(\.\d)0$/, "$1") + "×";
  }

  function setPlayIcon(playing) {
    if (!curPlayer || playerBusy) return;
    curPlayer.btn.textContent = playing ? "❚❚" : "▶";
    curPlayer.btn.title = playing ? ltT("暂停") : ltT("播放");
    curPlayer.wrap.classList.toggle("is-playing", !!playing);
  }

  function setPlayerBusy(busy) {
    playerBusy = !!busy;
    if (!curPlayer) return;
    curPlayer.wrap.classList.toggle("is-loading", playerBusy);
    if (playerBusy) {
      curPlayer.btn.textContent = "…";
      curPlayer.btn.title = ltT("正在取语音");
    } else {
      syncPlayerUI();
    }
  }

  function isLocalVoice() {
    return curVoiceId() === "local";
  }

  function paintRatio(ratio) {
    if (!curPlayer) return;
    const pct = (Math.min(1, Math.max(0, ratio)) * 100).toFixed(2) + "%";
    curPlayer.fill.style.width = pct;
    curPlayer.dot.style.left = pct;
  }

  function syncPlayerUI() {
    if (!curPlayer) return;

    if (isLocalVoice()) {
      curPlayer.wrap.classList.add("is-local");
      curPlayer.fill.style.width = "0%";
      curPlayer.dot.style.left = "0%";
      curPlayer.time.textContent = ltT("本机语音 · 无进度");
      const ss = window.speechSynthesis;
      setPlayIcon(!!(ss && ss.speaking && !ss.paused));
      return;
    }
    curPlayer.wrap.classList.remove("is-local");
    const a = playerAudio;
    const dur = a && isFinite(a.duration) && a.duration > 0 ? a.duration : 0;
    const pos = a ? Math.min(a.currentTime || 0, dur || 0) : 0;

    if (!draggingBar) paintRatio(pendingSeek != null ? pendingSeek : (dur ? pos / dur : 0));
    if (a && a.src) {
      curPlayer.time.textContent = dur ? fmtTime(pos) + " / " + fmtTime(dur) : ltT("载入中…");
    } else {
      curPlayer.time.textContent = "0:00 / 0:00";
    }
    if (a) setPlayIcon(!a.paused && !a.ended);
  }

  function attachPlayer() {
    if (!panel) return null;
    const card = panel.querySelector(".lt-src-card");
    if (!card) return null;
    let wrap = card.querySelector(".lt-player");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "lt-player";
      wrap.innerHTML =
        '<button class="lt-pl-play" type="button" title="' + ltT("播放") + '">▶</button>' +
        '<div class="lt-pl-bar" role="slider" aria-label="' + ltT("播放进度") + '">' +
          '<div class="lt-pl-fill"></div><div class="lt-pl-dot"></div>' +
        '</div>' +
        '<span class="lt-pl-time">0:00 / 0:00</span>' +
        '<button class="lt-pl-rate" type="button" title="' + ltT("切换语速") + '"></button>';
      const en = card.querySelector(".lt-src-en");
      if (en) en.parentNode.insertBefore(wrap, en.nextSibling);
      else card.appendChild(wrap);
    }
    curPlayer = {
      wrap,
      btn: wrap.querySelector(".lt-pl-play"),
      bar: wrap.querySelector(".lt-pl-bar"),
      fill: wrap.querySelector(".lt-pl-fill"),
      dot: wrap.querySelector(".lt-pl-dot"),
      time: wrap.querySelector(".lt-pl-time"),
      rate: wrap.querySelector(".lt-pl-rate")
    };
    curPlayer.rate.textContent = rateLabel(ttsRate());
    wrap.classList.toggle("is-local", isLocalVoice());

    const text = String((curView && curView.original) || "").trim();
    if (playerText && playerText !== text) {
      try {
        if (playerAudio) { playerAudio.pause(); playerAudio.removeAttribute("src"); }
      } catch (e) {  }
      playerText = "";
      pendingSeek = null;
    }
    draggingBar = false;
    syncPlayerUI();
    return curPlayer;
  }

  function seekTo(clientX) {
    if (!curPlayer || isLocalVoice()) return;
    const r = curPlayer.bar.getBoundingClientRect();
    if (!r.width) return;
    const ratio = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    paintRatio(ratio);
    const a = playerAudio;
    const dur = a && isFinite(a.duration) && a.duration > 0 ? a.duration : 0;
    if (!dur) { pendingSeek = ratio; return; }
    pendingSeek = null;
    try { a.currentTime = Math.min(ratio * dur, Math.max(0, dur - 0.05)); } catch (e) {  }
    if (a.paused) curPlayer.time.textContent = fmtTime(a.currentTime) + " / " + fmtTime(dur);
  }

  async function togglePlay() {
    if (!curPlayer) return;
    const sample = String((curView && curView.original) || "").trim();

    if (isLocalVoice()) {
      const ss = window.speechSynthesis;
      if (!ss || !sample) return;
      if (ss.speaking) {
        if (ss.paused) { try { ss.resume(); } catch (e) {  } setPlayIcon(true); }
        else { try { ss.pause(); } catch (e) {  } setPlayIcon(false); }
        return;
      }
      if (speakLocal(sample, (curView && curView.lang) || lastLang) !== false) setPlayIcon(true);
      return;
    }

    const a = ensurePlayerAudio();

    if (a.src && playerText === sample) {
      if (a.paused || a.ended) {
        if (a.ended) { try { a.currentTime = 0; } catch (e) {  } }
        try { await a.play(); } catch (e) { setStatus(ltT("播放被浏览器拦下了，再点一次试试")); }
      } else {
        a.pause();
      }
      syncPlayerUI();
      return;
    }
    if (!sample) return;

    playerText = sample;

    setPlayerBusy(true);
    try {
      await speak(sample, (curView && curView.lang) || lastLang, null, "player");
    } catch (e) {  }
    setPlayerBusy(false);
    syncPlayerUI();
  }

  // 串行化设置读改写，避免快速连续切换时两次 get 拿到同一份旧快照互相覆盖
  let settingsChain = Promise.resolve();
  function patchSettings(patch) {
    settingsChain = settingsChain.then(() => new Promise((resolve) => {
      try {
        chrome.storage.local.get("settings", (r) => {
          const s = Object.assign({}, (r && r.settings) || {}, patch);
          try { chrome.storage.local.set({ settings: s }); } catch (e) { }
          resolve();
        });
      } catch (e) {
        resolve();
      }
    }));
    return settingsChain;
  }

  function cycleRate() {
    const i = RATES.findIndex((r) => Math.abs(r - ttsRate()) < 0.001);
    const next = RATES[(i + 1) % RATES.length];
    cfg.ttsRate = next;
    if (!isLocalVoice() && playerAudio) {
      try { playerAudio.playbackRate = next; } catch (e) {  }
    }
    if (curPlayer) curPlayer.rate.textContent = rateLabel(next);
    setStatus(ltT("语速 {rate} 倍", { rate: rateLabel(next).replace("×", "") }));
    patchSettings({ ttsRate: next });

    if (isLocalVoice()) {
      const sample = (curView && curView.original) || "";
      const ss = window.speechSynthesis;
      if (sample && ss && ss.speaking) speakLocal(sample, (curView && curView.lang) || lastLang);
    }
  }

  function stopAudio() {
    speakSeq++;
    if (speakBusyBtn) { try { speakBusyBtn.classList.remove("is-busy"); } catch (e) {  } speakBusyBtn = null; }
    curPlayer = null;
    playerText = "";
    pendingSeek = null;
    draggingBar = false;
    playerBusy = false;
    clearTimeout(voiceTryTimer);
    voiceTryTimer = null;
    try {
      if (window.speechSynthesis) speechSynthesis.cancel();
    } catch (e) {  }
    for (const a of [audioEl, playerAudio]) {
      if (!a) continue;
      try { a.pause(); a.removeAttribute("src"); } catch (e) {  }
    }
  }

  function syncPlayerPresence(original) {
    if (!panel) return;
    const text = String(original || (curView && curView.original) || "").trim();
    const want = !!text && !isWordLike(text);
    const has = !!panel.querySelector(".lt-player");
    if (want && !has) { attachPlayer(); return; }
    if (want) {
      panel.querySelectorAll(".lt-player").forEach((n) => n.classList.toggle("is-local", isLocalVoice()));
      syncPlayerUI();
      return;
    }
    if (has) {
      stopAudio();
      panel.querySelectorAll(".lt-player").forEach((n) => n.remove());
    }
  }

  function edgeVoiceFor(lang) {
    const us = String(cfg.edgeVoice || "").trim() || "en-US-JennyNeural";
    const uk = String(cfg.edgeVoiceUK || "").trim();
    // 英音留空时用英音音色，而不是拿美音的音色去读英音，否则两种口音听起来一样
    if (String(lang || "").toLowerCase() === "en-gb") return uk || "en-GB-SoniaNeural";
    const key = speechKeyOf(lang);
    if (key && key !== "en") {
      const map = (cfg.edgeVoiceLangs && typeof cfg.edgeVoiceLangs === "object") ? cfg.edgeVoiceLangs : {};
      const picked = String(map[key] || "").trim();
      if (picked) return picked;
      // 没配置该语言音色时用该语言的默认神经音色，不能拿英语音色去读
      return EDGE_DEFAULT[key] || us;
    }
    return us;
  }

  function ttsAttempts(text, lang, voiceId) {
    const v = voiceOf(voiceId);
    const vName = voiceName(v.id);
    if (v.api) {
      const key = speechKeyOf(lang);
      if (!apiReady() || !apiVoiceFor(lang)) {
        // 接口没有该语言音色时不能借用默认英文音色；改用该语言的 Edge 音色。
        const def = key && key !== "en" ? LANG_BY_KEY.get(key) : null;
        const edge = def ? edgeVoiceFor(lang) : "";
        return edge ? [{
          edge,
          name: "Edge " + def.name,
          note: ltT("接口发音没有「{lang}」音色，临时改用 Edge 发音", { lang: ltLangLabel(def.name) })
        }] : [];
      }
      return [{ api: true, name: vName }];
    }
    if (v.id !== "edge") return [];
    return [{ edge: edgeVoiceFor(lang), name: vName }];
  }

  let lastLang = "en-US";
  let speakBusyBtn = null;

  async function speak(text, lang, btn, slot) {
    const full = String(text || "").trim();
    const t = full.slice(0, SPEAK_MAX);
    if (!t) return;
    if (full.length > SPEAK_MAX) {
      setStatus(ltT("这段超过 {max} 字，只朗读前 {max} 字", { max: SPEAK_MAX }));
    }
    lastLang = lang || lastLang || "en-US";
    const seq = ++speakSeq;
    if (speakBusyBtn && speakBusyBtn !== btn) speakBusyBtn.classList.remove("is-busy");
    if (btn) btn.classList.add("is-busy");
    speakBusyBtn = btn || null;

    // 音频上下文要在点击的同步阶段解锁：取音频要等网络，回来时手势可能已过期
    if (blobMediaBlocked) audCtx();

    const isPlayer = slot === "player";
    if (isPlayer) {
      if (audioEl && !audioEl.paused) { try { audioEl.pause(); } catch (e) {  } }
    } else if (playerAudio && !playerAudio.paused) {
      try { playerAudio.pause(); } catch (e) {  }
    }

    const withRate = !isWordLike(t);
    try {
      const useId = curVoiceId();
      const v = voiceOf(useId);
      const want = voiceName(useId);
      if (useId !== "local") {
        const attempts = ttsAttempts(t, lang, useId);
        let failMsg = "";
        let fallbackNote = "";

        for (const c of attempts) {
          if (seq !== speakSeq) return;
          try {
            if (c.note) fallbackNote = c.note;
            const clip = c.api ? await apiAudioUrl(t, lastLang) : await edgeAudioUrl(t, c.edge, lang);
            await playClip(clip, withRate, slot);
            if (seq !== speakSeq) { try { speakTarget(slot).pause(); } catch (e) {  } return; }
            return;
          } catch (e) {
            if (e && e.message && e.message !== "blocked") failMsg = String(e.message);

            if (isPlayer && e && e.message === "blocked") {
              setStatus(ltT("浏览器拦下了自动播放，再点一次 ▶ 就开始"));
              return;
            }

          }
        }
        if (seq !== speakSeq) return;
        if (v.api) {
          setStatus(fallbackNote
            ? fallbackNote + "，也没取到音频，已改用本机语音"
            : (failMsg || (apiReady()
              ? ltT("「{voice}」没取到音频，已改用本机语音", { voice: want })
              : ltT("「{voice}」还没配置好发音模型或音色，已改用本机语音", { voice: want }))));
        } else {
          setStatus(ltT("「{voice}」没取到音频，已改用本机语音", { voice: want }));
        }
      }
      if (seq === speakSeq) speakLocal(t, lang);
    } finally {
      if (btn && seq === speakSeq) {
        btn.classList.remove("is-busy");
        if (speakBusyBtn === btn) speakBusyBtn = null;
      }
    }
  }

  let voiceMenu = null;
  let voiceBindTimer = null;
  let voiceTryTimer = null;

  function closeVoiceMenu() {
    clearTimeout(voiceBindTimer);
    voiceBindTimer = null;
    if (voiceMenu) { voiceMenu.remove(); voiceMenu = null; }
    document.removeEventListener("mousedown", onVoiceOutside, true);
    document.removeEventListener("scroll", closeVoiceMenu, true);
  }

  function onVoiceOutside(e) {
    if (!voiceMenu) return;
    if (voiceMenu.contains(e.target)) return;
    if (e.target.closest && e.target.closest(".lt-voice-btn")) return;
    closeVoiceMenu();
  }

  function chooseVoice(id) {
    closeVoiceMenu();
    if (curVoiceId() === id) return;
    cfg.voiceId = id;
    patchSettings({ voiceId: id, speechSource: id === "local" ? "local" : "online" });

    if (panel) {

      refreshPronLabels();

      syncPlayerPresence();
    }

    setStatus(ltT("音色已切到「{name}」，试听中…", { name: voiceName(id) }));
    const sample = curView && curView.original;
    if (sample) prefetchSpeech(sample, (curView && curView.lang) || lastLang);
    clearTimeout(voiceTryTimer);
    if (sample) voiceTryTimer = setTimeout(() => {
      voiceTryTimer = null;
      speak(sample, (curView && curView.lang) || lastLang, null);
    }, 80);
  }

  function openVoiceMenu(btn) {
    closeVoiceMenu();
    const menu = document.createElement("div");
    menu.className = "lt-voicemenu";
    for (const v of VOICES) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "lt-voiceitem" + (v.id === curVoiceId() ? " is-on" : "");
      const name = document.createElement("span");
      name.className = "lt-vi-name";
      name.textContent = voiceName(v.id);
      const hint = document.createElement("span");
      hint.className = "lt-vi-hint";
      let extra = "";
      if (v.api) {
        extra = apiReady() ? " · " + cfg.ttsModel
          : (!String(cfg.ttsModel || "").trim()
            ? ltT(" · 未配置模型，去设置页填写")
            : ltT(" · 未选音色，去设置页拉取音色列表"));
      }
      hint.textContent = voiceHint(v.id) + extra;
      item.appendChild(name);
      item.appendChild(hint);
      item.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        chooseVoice(v.id);
      });
      menu.appendChild(item);
    }
    document.documentElement.appendChild(menu);

    const r = btn.getBoundingClientRect();
    const mw = menu.offsetWidth || 178;
    const mh = menu.offsetHeight || 160;
    menu.style.left = Math.max(6, Math.min(window.innerWidth - mw - 6, r.right - mw)) + "px";
    let top = r.bottom + 6;
    if (top + mh > window.innerHeight - 6) top = Math.max(6, r.top - mh - 6);
    menu.style.top = top + "px";

    voiceMenu = menu;

    voiceBindTimer = setTimeout(() => {
      voiceBindTimer = null;
      if (!voiceMenu) return;
      document.addEventListener("mousedown", onVoiceOutside, true);
      document.addEventListener("scroll", closeVoiceMenu, true);
    }, 0);
  }

  function onPronClick(e, btn) {
    e.preventDefault();
    e.stopPropagation();
    if (btn.classList.contains("lt-voice-btn")) {
      if (voiceMenu) closeVoiceMenu();
      else openVoiceMenu(btn);
      return;
    }
    const lang = btn.dataset.lang || "";
    if (!lang) return;
    const card = btn.closest(".lt-src-card");
    const en = card && card.querySelector(".lt-src-en");
    const text = ((en && en.textContent) || (curView && curView.original) || "").trim();
    if (!text) return;

    if (curPlayer && !isWordLike(text) && !isLocalVoice()) {
      playerText = text;
      setPlayerBusy(true);

      Promise.resolve(speak(text, lang, btn, "player")).catch(() => {}).then(() => {
        setPlayerBusy(false);
        syncPlayerUI();
      });
      return;
    }
    speak(text, lang, btn);
  }

  function buildVoiceBtn() {
    const cur = voiceOf(curVoiceId());
    const b = document.createElement("button");
    b.type = "button";
    b.className = "lt-pron-btn lt-voice-btn";
    b.title = ltT("发音音色：{name}（点击切换）", { name: voiceName(cur.id) });
    const t = document.createElement("span");
    t.className = "lt-vt";
    t.textContent = voiceName(cur.id);
    const caret = document.createElement("span");
    caret.className = "lt-vcaret";
    caret.textContent = "▾";
    b.appendChild(t);
    b.appendChild(caret);

    return b;
  }

  function buildPron(original) {
    const wrap = document.createElement("div");
    wrap.className = "lt-pron";
    const v = voiceOf(curVoiceId());
    const mk = (label, lang, title) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "lt-pron-btn";
      b.textContent = label;
      b.title = title;
      b.dataset.lang = lang;
      return b;
    };
    for (const p of pronChoices(original)) {
      wrap.appendChild(mk(p.label, p.tag, pronTitle(p, voiceName(v.id))));
    }
    wrap.appendChild(buildVoiceBtn());
    return wrap;
  }

  function paintExplain(original, md) {
    if (!panel) return;
    const body = panel.querySelector(".lt-explain-body");
    body.innerHTML = "";

    const card = document.createElement("div");
    card.className = "lt-src-card";
    const head = document.createElement("div");
    head.className = "lt-src-head";
    const label = document.createElement("div");
    label.className = "lt-src-label";
    label.textContent = ltT("原文");
    head.appendChild(label);
    head.appendChild(buildPron(original));
    const en = document.createElement("div");
    en.className = "lt-src-en";
    en.textContent = original;
    card.appendChild(head);
    card.appendChild(en);
    body.appendChild(card);

    syncPlayerPresence(original);

    const secs = splitSections(md);
    if (!secs.length) {
      body.appendChild(buildSection("", md));
      if (isWordLike(original)) formatIpaLine(body.querySelector(".lt-md"));
      return;
    }

    for (const s of secs) {
      if (!s.title) {
        if (s.body) body.appendChild(buildSection("", s.body));
        continue;
      }

      body.appendChild(buildSection(s.title, s.body));
    }

    // 非中文目标语言的小节标题可能不是「释义」，单词解析仍要美化第一行音标
    if (isWordLike(original)) formatIpaLine(body.querySelector(".lt-md"));

    rearmHover(150);
  }

  function isWordLike(text) {
    const t = String(text || "").trim();
    if (!t || /\s/.test(t) || t.length > 40) return false;
    if (/[.!?;:,。！？；：、]/.test(t)) return false;
    if (!/^[\p{L}\p{M}\p{N}'’-]+$/u.test(t)) return false;
    if (/^[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+$/.test(t)) return t.length <= 8;
    return t.length <= 30;
  }

  async function runExplain(text, fresh, langSrc) {
    hideMini();

    clearSelection();
    if (fresh) {
      navStack = [];
    } else {
      const snap = captureView();
      if (snap) {
        navStack.push(snap);
        if (navStack.length > 20) navStack.shift();
      }
    }

    const ttl = isWordLike(text) ? "单词解析" : "句子解析";
    const body = showPanel(ttl);
    // showPanel 内部会销毁旧面板并递增 explainSeq，必须在它之后捕获当前序号
    const seq = explainSeq;
    const sub = panel.querySelector(".lt-sub");
    const askInput = panel.querySelector(".lt-ask input");
    const askBtn = panel.querySelector(".lt-ask-btn");
    const speech = speechTagFor(text, langSrc);
    // 统一语言口径：按钮、播放器、接口音色和本机音色都使用这次判定的语言，
    // 不用面板缓存里的旧语言（源语言设置与当前文本不符时尤其容易读错）。
    const choices = pronChoicesForTag(speech);
    const speakLang = (choices.find((p) => p.kind === "us") || choices[0]).tag;
    curView = {
      original: String(text).trim(),
      reply: "",
      history: [],
      langSrc: langSrc || cfg.sourceLang,
      lang: speakLang
    };
    lastLang = speakLang;

    askInput.disabled = true;
    askBtn.disabled = true;

    showLoading(body);
    sub.textContent = ltT("解析中");
    syncBack();

    explaining = true;
    cancelHover();
    // 与解析请求并行发起预取；此时 explaining=true，队列会按低优先级空闲调度。
    prefetchSpeech(text, speakLang);
    const t0 = Date.now();

    let streamMd = null;
    let pendingText = "";
    let lastDrawn = "";
    let lastDraw = 0;
    const drawStream = (partial) => {
      if (seq !== explainSeq || !panel) return;
      if (!streamMd) {
        paintExplain(text, "");
        streamMd = panel.querySelector(".lt-explain-body .lt-md");
        sub.textContent = ltT("生成中");
      }
      pendingText = partial;
      const viewText = pendingText.length > LIVE_RENDER_CAP
        ? pendingText.slice(0, LIVE_RENDER_CAP) + "\n" + ltT("…（流式预览已截断，完整内容见生成结果）")
        : pendingText;
      if (viewText === lastDrawn) return;
      const now = Date.now();
      if (now - lastDraw < DRAW_THROTTLE_MS) return;
      lastDraw = now;
      lastDrawn = viewText;
      if (streamMd) streamMd.innerHTML = mdToHtml(viewText);
    };
    const res = await streamAsk("explain", text, drawStream, {
      sourceLang: langSrc ? speechLangName(text, langSrc) : cfg.sourceLang,
      onRetry: () => {
        if (seq !== explainSeq || !panel) return;
        pendingText = "";
        lastDrawn = "";
        if (streamMd) streamMd.innerHTML = "";
        sub.textContent = ltT("重试中");
      },
      onLoop: () => {
        if (seq !== explainSeq || !panel) return;
        pendingText = "";
        lastDrawn = "";
        if (streamMd) streamMd.innerHTML = "";
        sub.textContent = ltT("检测到重复，重新生成中");
      }
    }).finally(() => {
      // 无论成功、失败还是被新解析取代都复位；被取代时由新解析持有该标志
      if (seq === explainSeq) explaining = false;
    });
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    if (seq !== explainSeq) return;
    if (!panel) return;

    if (res.error) {
      showError(body, ltT("出错：{err}", { err: res.error }), () => runExplain(text, fresh, langSrc));
      sub.textContent = ltT("失败");
      return;
    }

    curView.reply = res.text || "";
    if (!curView.reply.trim()) {
      showError(body, res.looping
        ? ltT("模型输出陷入重复，已自动重试仍失败。请重试，或在设置中降低 temperature、更换模型。")
        : ltT("模型没有返回内容。请重试；若频繁出现，可在设置中调大输出长度上限。"),
        () => runExplain(text, fresh, langSrc));
      sub.textContent = secs + "s";
      return;
    }

    paintExplain(text, curView.reply);
    if (res.inputTruncated) appendNote(body, ltT("原文超过 2000 字，只解析了前 2000 字。"));
    if (res.truncated) appendNote(body, ltT("输出达到长度上限，解析可能不完整；可调大 max_tokens 或缩短选段后重试。"));
    sub.textContent = (res.cached ? ltT("缓存 · ") : "") + secs + "s";
    askInput.disabled = false;
    askBtn.disabled = false;
    rearmHover(150);
  }

  async function runSelectionTranslate(text) {
    navStack = [];
    clearSelection();
    const body = showPanel("译文");
    const seq = explainSeq;
    const askBar = panel.querySelector(".lt-ask");
    if (askBar) askBar.style.display = "none";
    showLoading(body);
    panel.querySelector(".lt-sub").textContent = ltT("翻译中");

    const res = await send({ type: "translate", texts: [text], lang: cfg.targetLang, sourceLang: cfg.sourceLang, pageTitle: document.title || "" });
    if (seq !== explainSeq || !panel) return;
    if (res.error) { showError(body, ltT("出错：{err}", { err: res.error }), () => runSelectionTranslate(text)); return; }
    const out = (res.results || [])[0];
    body.innerHTML = '<div class="lt-plain"></div>';
    body.firstChild.textContent = out || ltT("（模型返回为空）");
    panel.querySelector(".lt-sub").textContent = "";
  }

  function hideSelBtn() {
    if (selBtn) { selBtn.remove(); selBtn = null; }
  }

  function showSelBtn(text, rect, inPanel, at) {
    hideSelBtn();
    selBtn = document.createElement("div");
    selBtn.className = "lt-selbtn";
    selBtn.textContent = "析";
    selBtn.title = ltT("用本地模型解析（点击）");

    const SIZE = 34;
    const GAP = 8;
    const pad = 6;
    let left, top;
    if (rect) {

      const nearRight = !at || at.x >= (rect.left + rect.right) / 2;
      left = nearRight ? rect.right + GAP : rect.left - SIZE - GAP;
      top = rect.bottom + GAP;

      if (left < pad || left + SIZE > window.innerWidth - pad) {
        left = nearRight ? Math.max(pad, rect.left - SIZE - GAP)
                         : Math.min(window.innerWidth - SIZE - pad, rect.right + GAP);
      }

      if (top + SIZE > window.innerHeight - pad) top = Math.max(pad, rect.top - SIZE - GAP);
    } else if (at) {

      left = at.x + GAP;
      top = at.y + GAP;
    } else {
      hideSelBtn();
      return;
    }
    left = Math.max(pad, Math.min(left, window.innerWidth - SIZE - pad));
    top = Math.max(pad, Math.min(top, window.innerHeight - SIZE - pad));
    selBtn.style.left = left + "px";
    selBtn.style.top = top + "px";

    selBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      hideSelBtn();

      runExplain(text, !inPanel, inPanel ? cfg.targetLang : "");
    });

    document.documentElement.appendChild(selBtn);
  }

  function clearSelection() {
    try {
      const s = window.getSelection();
      if (s && s.rangeCount && !s.isCollapsed) s.collapseToEnd();
      else if (s && s.empty) s.empty();
    } catch (e) {  }
  }

  function handleSelection() {

    const at = selPoint;
    selPoint = null;
    if (!cfg.selectionButton) { hideSelBtn(); return; }

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) { hideSelBtn(); return; }

    const text = sel.toString().replace(/\s+/g, " ").trim();
    if (!text || text.length > 800 || !/\p{L}/u.test(text)) { hideSelBtn(); return; }

    const node = sel.anchorNode;
    const host = node && (node.nodeType === 1 ? node : node.parentElement);
    if (host && host.closest && host.closest(".lt-selbtn,.lt-pill,.lt-hoverdot,.lt-mini,.lt-chat")) { hideSelBtn(); return; }
    const inPanel = !!(host && host.closest && host.closest(".lt-explain"));

    // 页面里选中的已经是目标语言、且明显不是源语言时，不显示「析」按钮；
    // 解析面板里的文字本来就是目标语言，仍允许继续解析
    const srcDef = langDefOf(cfg.sourceLang);
    const tgtDef = langDefOf(cfg.targetLang);
    if (!inPanel && srcDef && tgtDef && srcDef.key !== tgtDef.key &&
        srcDef.script !== tgtDef.script &&
        matchesScript(text, tgtDef.script) && !matchesScript(text, srcDef.script)) {
      hideSelBtn();
      return;
    }

    if (inPanel && host.closest(".lt-ask,.lt-explain-head")) { hideSelBtn(); return; }
    if (host && host.closest && host.closest("input,textarea,[contenteditable='true']")) {
      hideSelBtn();
      return;
    }

    const range = sel.getRangeAt(0);
    const rects = Array.from(range.getClientRects()).filter((r) => r && (r.width > 0 || r.height > 0));

    const rect = rects[rects.length - 1] || range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) { hideSelBtn(); return; }

    showSelBtn(text, rect, inPanel, at);
  }

  const HOVER_MS = 1100;
  let hoverTimer = null;
  let hoverDotTimer = null;
  let rearmTimer = null;
  let hoverDot = null;
  let hoverWord = "";
  let hoverInPanel = false;
  let hoverLangSrc = "";
  let hoverAt = { x: 0, y: 0 };

  let hoverSeen = false;

  let lastProbe = -Infinity;

  // 悬停词卡只认源语言：目标语言的文字不再触发（自动检测时只排除明确的目标文字系统）。
  // 日文假名/汉字、繁简汉字按同一文字系统放行。
  function isHoverSourceText(word) {
    const det = detectScript(word);
    if (!det) return false;
    const src = langDefOf(cfg.sourceLang);
    if (src && src.script) {
      if (src.script === det) return true;
      return src.script === "kana" && det === "han";
    }
    const tgt = langDefOf(cfg.targetLang);
    return !(tgt && tgt.script && tgt.script !== "latin" && det === tgt.script);
  }

  // caretRangeFromPoint 会把一行里的空白处吸附到最近的字符边界，
  // 用边界两侧字符的排版矩形确认指针确实落在文字上。
  function caretOnGlyph(x, y, node, offset) {
    try {
      const len = node.nodeValue ? node.nodeValue.length : 0;
      const start = Math.max(0, offset - 1);
      const end = Math.min(len, offset + 1);
      if (!len || start === end) return false;
      const r = document.createRange();
      r.setStart(node, start);
      r.setEnd(node, end);
      const rects = r.getClientRects();
      for (const rc of rects) {
        if (x >= rc.left - 1 && x <= rc.right + 1 && y >= rc.top - 1 && y <= rc.bottom + 1) return true;
      }
    } catch (e) {  }
    return false;
  }

  const segmenters = new Map();
  function segmenterFor(tag) {
    let seg = segmenters.get(tag);
    if (!seg) {
      seg = new Intl.Segmenter(tag, { granularity: "word" });
      segmenters.set(tag, seg);
    }
    return seg;
  }

  function wordAtPoint(x, y) {
    let node = null;
    let offset = 0;
    try {
      if (document.caretRangeFromPoint) {
        const r = document.caretRangeFromPoint(x, y);
        if (r) { node = r.startContainer; offset = r.startOffset; }
      } else if (document.caretPositionFromPoint) {
        const p = document.caretPositionFromPoint(x, y);
        if (p) { node = p.offsetNode; offset = p.offset; }
      }
    } catch (e) { return ""; }
    if (!node || node.nodeType !== 3) return "";
    if (!caretOnGlyph(x, y, node, offset)) return "";

    const text = node.nodeValue || "";
    const tag = speechTagFor(text);

    // 拉丁、西里尔等按空格分词；中日韩/泰文用 Intl.Segmenter 取词
    try {
      if (window.Intl && Intl.Segmenter) {
        const seg = segmenterFor(tag);
        let at = 0;
        for (const item of seg.segment(text)) {
          const end = at + item.segment.length;
          if ((offset >= at && offset < end) || (offset === end && !text[end])) {
            const w = String(item.segment).replace(/^['’\-\s]+|['’\-\s]+$/g, "").trim();
            if (item.isWordLike && w && w.length <= 40 && /\p{L}/u.test(w) &&
                isHoverSourceText(w)) return w;
            return "";
          }
          at = end;
        }
        return "";
      }
    } catch (e) {  }

    const isW = (c) => /[\p{L}\p{M}\p{N}'’-]/u.test(c);
    let s = offset;
    let e = offset;
    while (s > 0 && isW(text[s - 1])) s--;
    while (e < text.length && isW(text[e])) e++;

    let w = text.slice(s, e).replace(/^['’\-\s]+|['’\-\s]+$/g, "").trim();
    if (w.length > 12) {
      const rel = offset - s;
      w = w.slice(Math.max(0, rel - 3), Math.max(0, rel - 3) + 6);
    }
    if (!w || w.length > 40 || !/\p{L}/u.test(w)) return "";
    if (!isHoverSourceText(w)) return "";
    return w;
  }

  let prefetchedWord = "";
  function prefetchQuick(w) {
    const t = String(w || "").trim();
    if (!t || t === prefetchedWord) return;
    prefetchedWord = t;
    const src = cfg.sourceLang;
    // 词条查询与发音预取并行；预取走空闲队列，让 quickLook 请求先发出去。
    try {
      send({ type: "quickLook", text: t, lang: cfg.targetLang, sourceLang: src }).catch(() => {  });
    } catch (e) {  }
    prefetchSpeech(t, src);
  }

  function showDot(x, y) {
    if (!hoverDot) {
      hoverDot = document.createElement("div");
      hoverDot.className = "lt-hoverdot";
      document.documentElement.appendChild(hoverDot);
    }
    hoverDot.style.left = (x + 14) + "px";
    hoverDot.style.top = (y + 16) + "px";
    hoverDot.style.display = "block";
  }

  function hideDot() {
    if (hoverDot) hoverDot.style.display = "none";
  }

  function cancelHover() {
    clearTimeout(hoverTimer);
    clearTimeout(hoverDotTimer);
    clearTimeout(rearmTimer);
    hoverTimer = null;
    rearmTimer = null;
    hoverWord = "";
    hideDot();
  }

  let miniEl = null;
  let miniWord = "";
  let miniLangSrc = "";
  let miniSeq = 0;
  let miniHideTimer = null;
  let miniCloseTimer = null;
  let miniFadeTimer = null;
  let miniExpire = null;
  let miniOver = false;
  let miniAudio = null;

  function miniAudioEl() {
    if (!miniAudio) miniAudio = blobMediaBlocked ? makeWaPlayer() : new Audio();
    try { miniAudio.preload = "auto"; } catch (e) {  }
    return miniAudio;
  }

  function hideMini() {
    miniSeq++;
    clearTimeout(miniHideTimer);
    clearTimeout(miniCloseTimer);
    clearTimeout(miniFadeTimer);
    clearTimeout(miniExpire);
    miniHideTimer = null;
    miniCloseTimer = null;
    miniFadeTimer = null;
    miniExpire = null;
    miniOver = false;
    if (miniEl) { miniEl.remove(); miniEl = null; }
    miniWord = "";

    if (miniAudio) { try { miniAudio.pause(); } catch (e) {  } }
  }

  function scheduleHideMini(delay) {
    if (!miniEl || miniCloseTimer || miniFadeTimer) return;
    clearTimeout(miniHideTimer);
    miniHideTimer = setTimeout(() => {
      if (miniOver) return;
      hideMini();
    }, delay || 300);
  }

  function placeMini(el, x, y) {
    const pad = 8;
    const r = el.getBoundingClientRect();
    let left = x + 16;
    let top = y + 18;
    if (left + r.width > window.innerWidth - pad) left = Math.max(pad, x - r.width - 12);
    if (top + r.height > window.innerHeight - pad) top = Math.max(pad, y - r.height - 12);
    el.style.left = left + "px";
    el.style.top = top + "px";
  }

  function miniDefLine(text) {
    const row = document.createElement("div");
    row.className = "lt-mini-def";
    const m = /^((?:n|v|vt|vi|adj|adv|prep|conj|pron|num|art|phr|abbr)\.)\s*(.+)$/i.exec(text);
    if (m) {
      const pos = document.createElement("span");
      pos.className = "lt-mini-pos";
      pos.textContent = m[1].toLowerCase();
      row.appendChild(pos);
      row.appendChild(document.createTextNode(m[2]));
    } else {
      row.textContent = text;
    }
    return row;
  }

  function miniIpaLine(text) {
    const row = document.createElement("div");
    row.className = "lt-mini-ipa";
    row.textContent = text;
    return row;
  }

  function miniHookLine(text) {
    const row = document.createElement("div");
    row.className = "lt-mini-hook";
    const tag = document.createElement("span");
    tag.className = "lt-mini-hook-tag";
    tag.textContent = ltT("记");
    row.appendChild(tag);
    const val = document.createElement("span");
    val.className = "lt-mini-hook-text";
    val.textContent = text;
    row.appendChild(val);
    return row;
  }

  // 悬停词卡的发音按钮：标签（英/美/语言简称）与提示随界面语言变
  function buildMiniPron(word, langSrc, choices) {
    const pron = document.createElement("span");
    pron.className = "lt-mini-pron";
    const voice = voiceOf(curVoiceId());
    choices = choices || pronChoices(word, langSrc);
    for (const p of choices) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "lt-mini-pron-btn";
      b.textContent = p.short;
      b.dataset.lang = p.tag;
      b.title = pronTitle(p, voiceName(voice.id));
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (audioEl) {
          try { audioEl.pause(); setPlayIcon(false); } catch (err) {  }
        }
        speak(word, p.tag, b, "mini");
      });
      pron.appendChild(b);
    }
    return pron;
  }

  async function openMini(word, x, y, langSrc, inPanel) {
    hideMini();
    const seq = ++miniSeq;
    miniWord = word;
    // 词卡按原文语言处理；面板正文里出现的源语言文字也走同一套语言口径
    langSrc = langSrc || cfg.sourceLang;
    miniLangSrc = langSrc;
    const choices = pronChoices(word, langSrc);
    const speakLang = (choices.find((p) => p.kind === "us") || choices[0]).tag;
    lastLang = speakLang;

    const el = document.createElement("div");
    el.className = "lt-mini";

    const head = document.createElement("div");
    head.className = "lt-mini-head";
    const wEl = document.createElement("span");
    wEl.className = "lt-mini-word";
    wEl.textContent = word;
    head.appendChild(wEl);

    head.appendChild(buildMiniPron(word, langSrc, choices));
    el.appendChild(head);

    const body = document.createElement("div");
    body.className = "lt-mini-body";
    const load = document.createElement("div");
    load.className = "lt-mini-loading";
    load.textContent = ltT("查询中…");
    body.appendChild(load);
    el.appendChild(body);

    {
      const foot = document.createElement("div");
      foot.className = "lt-mini-foot";
      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "lt-mini-open";
      openBtn.textContent = ltT("完整解析");
      openBtn.title = ltT("在解析面板里打开「{word}」的完整解析", { word });

      openBtn.addEventListener("mousedown", (e) => e.preventDefault());
      openBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        hideMini();

        // 从解析面板引用的原文里打开单词完整解析时保留当前视图，「返回」可回到句子解析
        runExplain(word, !inPanel, langSrc);
      });
      foot.appendChild(openBtn);
      el.appendChild(foot);
    }

    el.addEventListener("mouseenter", () => {
      miniOver = true;
      clearTimeout(miniHideTimer);
      clearTimeout(miniCloseTimer);
      clearTimeout(miniFadeTimer);
      clearTimeout(miniExpire);
      miniCloseTimer = null;
      miniFadeTimer = null;
      el.classList.remove("is-closing");
    });
    el.addEventListener("mouseleave", () => {
      if (!miniEl || miniCloseTimer || miniFadeTimer) return;
      miniOver = false;
      miniCloseTimer = setTimeout(() => {
        miniCloseTimer = null;
        if (!miniEl) return;
        el.classList.add("is-closing");
        miniFadeTimer = setTimeout(() => hideMini(), 500);
      }, 700);
    });

    document.documentElement.appendChild(el);
    miniEl = el;
    placeMini(el, x, y);
    miniExpire = setTimeout(() => { if (!miniOver) hideMini(); }, 9000);

    // 词卡自动发音：卡片弹出后自动读一遍该词（设置页可关闭）；英语默认美音
    if (cfg.hoverSpeak && choices && choices.length) {
      try { speak(word, speakLang, null, "mini"); } catch (e) {  }
    }

    const paintMini = (txt) => {
      if (seq !== miniSeq || !miniEl) return 0;
      body.innerHTML = "";
      let n = 0;
      for (const line of String(txt || "").split("\n")) {
        const t = line.trim();
        if (!t) continue;
        if (/^音\s+/.test(t)) { body.appendChild(miniIpaLine(t.replace(/^音\s+/, ""))); n++; continue; }
        if (/^记\s+/.test(t)) { body.appendChild(miniHookLine(t.replace(/^记\s+/, ""))); n++; continue; }
        body.appendChild(miniDefLine(t.replace(/^义\s+/, "")));
        n++;
      }
      return n;
    };

    let lastDraw = 0;
    const res = await streamAsk("quickLook", word, (partial) => {
      if (seq !== miniSeq || !miniEl) return;
      const now = Date.now();
      if (now - lastDraw < MINI_DRAW_MS) return;
      lastDraw = now;
      if (paintMini(partial)) placeMini(el, x, y);
    }, { sourceLang: langSrc });
    if (seq !== miniSeq || !miniEl) return;

    if (res.error || !String(res.text || "").trim()) {
      body.innerHTML = "";
      const err = document.createElement("div");
      err.className = "lt-mini-err";
      // 原始错误单独存一份，切界面语言时按新语言重新拼提示
      err.dataset.ltErr = res.error ? String(res.error).slice(0, 36) : "";
      err.textContent = err.dataset.ltErr
        ? ltT("查询失败：{err}", { err: err.dataset.ltErr })
        : ltT("没查到释义");
      body.appendChild(err);
      return;
    }
    if (!paintMini(res.text)) {
      const err = document.createElement("div");
      err.className = "lt-mini-err";
      err.textContent = ltT("没查到释义");
      body.appendChild(err);
    }
    placeMini(el, x, y);
  }

  function hoverFire(word) {
    hoverTimer = null;
    hideDot();
    if (!word) return;

    if (!cfg.hoverExplain && !hoverInPanel) return;

    openMini(word, hoverAt.x, hoverAt.y, hoverLangSrc, hoverInPanel);
  }

  function onHoverMove(e) {
    hoverSeen = true;
    hoverAt.x = e.clientX;
    hoverAt.y = e.clientY;

    const t = e.target;
    const inPanel = !!(t && t.closest && t.closest(".lt-explain"));

    if (t && t.closest && t.closest(".lt-mini")) {
      clearTimeout(hoverTimer);
      clearTimeout(hoverDotTimer);
      clearTimeout(miniHideTimer);
      clearTimeout(miniCloseTimer);
      clearTimeout(miniFadeTimer);
      miniCloseTimer = null;
      miniFadeTimer = null;
      if (miniEl) miniEl.classList.remove("is-closing");
      hoverTimer = null;
      hoverWord = "";
      hideDot();
      return;
    }

    // 面板内也允许悬停：顶部引用原文与解析正文里出现的源语言文字都要能取词，
    // 目标语言本身由 wordAtPoint() 里的 isHoverSourceText() 按文字系统过滤掉。
    if (!cfg.hoverExplain && !inPanel) {
      if (hoverWord) cancelHover();
      if (miniEl) hideMini();
      return;
    }

    if (running || explaining) {
      if (!inPanel) { cancelHover(); if (miniEl) scheduleHideMini(300); return; }
    }

    if (t && t.closest) {
      if (t.closest(".lt-selbtn,.lt-pill,.lt-tr,.lt-hoverdot,.lt-chat")) { cancelHover(); return; }
      if (t.closest("input,textarea,select,option,button,[contenteditable='true']")) {
        cancelHover();
        if (miniEl) scheduleHideMini(300);
        return;
      }
    }

    const now = performance.now();
    if (now - lastProbe < HOVER_PROBE_MS) return;
    lastProbe = now;

    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) { cancelHover(); return; }

    const w = wordAtPoint(e.clientX, e.clientY);
    if (!w) {
      cancelHover();

      if (miniEl) scheduleHideMini(320);
      return;
    }

    if (w === hoverWord) {

      if (hoverDot && hoverDot.style.display === "block") showDot(e.clientX, e.clientY);
      return;
    }

    if (miniEl && miniWord !== w) scheduleHideMini(700);

    hoverWord = w;
    hoverInPanel = inPanel;
    hoverLangSrc = inPanel && curView && curView.langSrc ? curView.langSrc : cfg.sourceLang;
    clearTimeout(hoverTimer);
    clearTimeout(hoverDotTimer);
    hoverDotTimer = setTimeout(() => {
      showDot(hoverAt.x, hoverAt.y);
      prefetchQuick(w);
    }, 400);
    hoverTimer = setTimeout(() => hoverFire(w), HOVER_MS);
  }

  let hoverBound = false;
  function syncHoverBinding() {
    const want = !!cfg.hoverExplain || !!panel;
    if (want && !hoverBound) {
      document.addEventListener("mousemove", onHoverMove, { passive: true });
      hoverBound = true;
    } else if (!want && hoverBound) {
      document.removeEventListener("mousemove", onHoverMove);
      hoverBound = false;
      cancelHover();
    }
  }

  function rearmHover(delay) {
    if (!hoverSeen) return;
    clearTimeout(rearmTimer);
    rearmTimer = setTimeout(() => {
      rearmTimer = null;
      if (!panel || running || explaining) return;
      if (hoverTimer) return;
      if (!hoverSeen) return;
      const t = document.elementFromPoint ? document.elementFromPoint(hoverAt.x, hoverAt.y) : null;
      if (!t) return;
      lastProbe = -Infinity;
      hoverWord = "";
      onHoverMove({ clientX: hoverAt.x, clientY: hoverAt.y, target: t });
    }, delay || 80);
  }

  document.addEventListener("mouseup", (e) => {
    if (e.target && e.target.closest && e.target.closest(".lt-selbtn")) return;
    if (e.button !== 0) return;

    selPoint = { x: e.clientX, y: e.clientY };
    clearTimeout(selTimer);
    selTimer = setTimeout(handleSelection, 10);
  }, true);

  document.addEventListener("mousedown", (e) => {
    if (e.target && e.target.closest && e.target.closest(".lt-selbtn")) return;
    hideSelBtn();

    if (miniEl && !(e.target && e.target.closest && e.target.closest(".lt-mini"))) hideMini();
  }, true);

  let scrollRaf = 0;
  document.addEventListener("scroll", () => {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      hideSelBtn();
      cancelHover();
      hideMini();
      hoverSeen = false;
    });
  }, { capture: true, passive: true });

  let resizeRaf = 0;
  window.addEventListener("resize", () => {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      if (panel && panelPos) applyPanelPos();
      if (chatEl && chatPos) applyChatPos();
    });
  });

  window.addEventListener("blur", () => { hideSelBtn(); cancelHover(); hideMini(); hoverSeen = false; });

  document.documentElement.addEventListener("mouseleave", () => {
    cancelHover();
    hideMini();
    hoverSeen = false;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      hideSelBtn();
      cancelHover();
      if (voiceMenu) { closeVoiceMenu(); return; }
      if (miniEl) { hideMini(); return; }
      if (chatEl) { destroyChat(); return; }
      closePanel();
    }
  });

  let lastToggleAt = 0;
  function toggleTranslate(mode) {
    const now = Date.now();
    if (now - lastToggleAt < 400) return;
    lastToggleAt = now;

    if (mode) cfg.mode = normalizeMode(mode);

    if (document.querySelector(".lt-tr")) {
      const wasRunning = running;
      if (running) setAborted(true);
      clearAll();

      if (!wasRunning) setStatus(ltT("已恢复原文"));
    } else if (running) {
      setAborted(true);
    } else {

      runTranslate(cfg.mode);
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!sender || sender.id !== chrome.runtime.id) return;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "toggleTranslate") {
      toggleTranslate(msg.mode);
    } else if (msg.type === "openAssistant") {
      openAssistant();
    } else if (msg.type === "applyMode") {
      cfg.mode = normalizeMode(msg.mode);
      applyMode(msg.mode);
    } else if (msg.type === "explainSelection") {
      if (msg.text && msg.text.trim()) runExplain(msg.text.trim(), true);
    } else if (msg.type === "translateSelection") {
      if (msg.text && msg.text.trim()) runSelectionTranslate(msg.text.trim());
    } else if (msg.type === "queryPageState") {
      sendResponse({ translated: !!document.querySelector(".lt-tr") });
    }
  });

  reportPageState();
})();
