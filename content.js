// 内容脚本：页面文本采集与译文注入、解析面板、翻译助手、悬停小卡、播放器。
// 单个 IIFE，入口 __ltLoaded 防重复注入；与后台经消息/流式端口通信。
(() => {
  if (window.__ltLoaded) return;
  window.__ltLoaded = true;

  const ATOMIC_TAGS = new Set(["code", "kbd", "samp", "var"]);
  const INLINE_SEL = "a,b,strong,em,i,u,code,sup,sub,mark,kbd,samp,var,abbr,small,s,del,ins,cite,q";
  // 这些是常见的纯包裹型行内元素（无语义强调，但有 class/style）。serialize 原先
  // 只 walk 其子节点，文本保留、标签丢弃，导致高亮/配色等样式在译文里丢失。
  // 单列一个选择器，避免改动 INLINE_SEL 影响 unwrapOuterInline / inlineTextLen 的口径。
  const INLINE_WRAP_SEL = "span,font,time,data,bdi,bdo,dfn";
  const SKIP_TAGS = ["script", "style", "noscript", "svg", "button", "select", "textarea",
    "input", "img", "video", "audio", "iframe", "canvas"];
  const BLOCK_SEL = "p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,dd,dt,figcaption,summary";
  const OWN_UI_SEL = ".lt-tr,.lt-explain,.lt-chat,.lt-selbtn,.lt-pill,.lt-hoverdot,.lt-mini,.lt-voicemenu";
  const INNER_TAGS = ["td", "th", "li", "dd", "dt", "summary", "figcaption"];

  const BLOCK_CAP = 600;
  const SCAN_CAP = 1500;
  const FIRST_CHUNK_CHARS = 650;
  // 分块预算：并发探测阶段与单并发阶段的块上限、各阶段单块条目上限、重试块上限
  const PROBE_CHUNK_CAP = 600;
  const SERIAL_CHUNK_CAP = 4200;
  const SHARE_MIN = 800;
  const RETRY_ITEM_CAP = 16;
  const LIVE_RENDER_CAP = 6000;
  const DRAW_THROTTLE_MS = 90;   // 解析 / 追问 / 助手的流式预览节流
  const MINI_DRAW_MS = 80;       // 悬停词卡的流式预览节流
  const HOVER_PROBE_MS = 60;     // 悬停位置探测节流
  const STREAM_WATCHDOG_MS = 30000;   // 流式静默看门狗：超时降级到一次性消息
  const AUDIO_PLAY_TIMEOUT_MS = 8000; // 音频开始播放的等待上限
  const AUDIO_FREE_DELAY_MS = 8000;   // 未播放的音频对象 URL 延迟释放
  const AUDIO_PLAYING_FREE_MS = 60000; // 播放中音频的兜底释放

  // 容量爬坡判定：峰值同时流数 → 并发档（自动上限 4、下限 1）
  const decideParallel = (peak) => Math.max(1, Math.min(4, peak | 0));
  // 429 限流降级：本轮并发减半并写回会话记忆
  const stepDown429 = (conc, detected) => {
    const next = Math.max(1, Math.floor(conc / 2));
    return { conc: next, detected: Math.min(detected || next, next) };
  };
  // div 汤页面判定：块级结果过少，或块级字数远小于页面可见文本量 → 改细粒度采集
  const deepCollectWanted = (count, blockChars, pageChars) =>
    count < 3 || (pageChars > 400 && blockChars < pageChars * 0.3);

  // 面板几何等状态写 chrome.storage.local：写入失败不抛，避免拖垮交互
  function safeStorageSet(obj) {
    try {
      const p = chrome.storage.local.set(obj);
      // 配额/磁盘满时返回的 promise 被拒绝也要吞掉，避免 unhandledrejection
      if (p && typeof p.catch === "function") p.catch(() => { });
    } catch (e) {  }
  }

  let running = false;
  let aborted = false;
  let cfgLoaded = false;
  let detectedParallel = 0;
  // 并发探测结果的会话记忆键：配置（源/目标语言、每批字符数、手动并发）不变时
  // 沿用已探测的并发，避免每次点击都重新走首包独占 + 两批探测。
  let concMemKey = "";
  // 探测结果跨标签页复用：持久化在 chrome.storage.local，键含 endpoint/模型/语言对/每批字符数
  let lazyTeardown = null;
  async function readConcProbe(key) {
    try {
      const r = await chrome.storage.local.get(key);
      const v = Number(r && r[key]) || 0;
      return v >= 1 && v <= 4 ? v : 0;
    } catch (e) { return 0; }
  }
  function writeConcProbe(key, v) {
    safeStorageSet({ [key]: v });
  }

  const abortHooks = new Set();
  function setAborted(v) {
    aborted = v;
    if (!v) return;
    const hooks = Array.from(abortHooks);
    abortHooks.clear();
    for (const fn of hooks) { try { fn(); } catch (e) {  } }
  }

  // 一组在途流式请求的取消句柄。关闭面板 / 助手时统一结束：
  // openStream 的 finish 会断开端口，background 的 onDisconnect 随即中止 fetch，
  // 不会出现「面板已经关掉、请求还在跑并继续烧 token」的情况。
  function makeStreamScope() {
    const open = new Set();
    return {
      track(finish) {
        open.add(finish);
        return () => { open.delete(finish); };
      },
      abort() {
        const list = Array.from(open);
        open.clear();
        for (const fn of list) { try { fn({ aborted: true }); } catch (e) {  } }
      }
    };
  }
  const panelScope = makeStreamScope();
  const chatScope = makeStreamScope();
  const miniScope = makeStreamScope();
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

  // 语言目录与文字系统判定统一来自 i18n.js（LT_LANGS 与 lt* 工具函数），这里只留本地别名。
  const LANG_BY_KEY = LT_LANG_BY_KEY;
  const LANG_TAGS = LT_LANG_TAGS;
  const langDefOf = ltLangDefOf;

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

  const KEY_BY_SCRIPT = LT_KEY_BY_SCRIPT;
  const countScript = ltCountScript;
  const detectScript = ltDetectScript;

  // 判断文本是否属于某种文字系统；中文与日文共用汉字，用假名/谚文区分
  const matchesScript = ltMatchesScript;

  const scriptOfKey = ltScriptOfKey;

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
      // 源语言是拉丁文字、但这段文字的主体不是拉丁文字时按实际文字发音。
      // matchesScript(text,"latin") 只要出现任意一个拉丁字母就为真，日文句子里的
      // WTO / CPU 这类缩写会把整句误判成英文（译文由模型识别，不会犯这个错）。
      const latinMismatch = s === "latin" && !!effectiveScript && effectiveScript !== "latin";
      if (!strongMismatch && !latinMismatch && (!s || matchesScript(text, s))) {
        return LANG_TAGS[srcKey] || "en-US";
      }
      if (latinMismatch) {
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
      let watchdog = null;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        if (hooks.onFinish) hooks.onFinish();
        try { if (port) port.disconnect(); } catch (e) {  }
        resolve(v);
      };
      const fallback = () => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        if (hooks.onFinish) hooks.onFinish();
        try { if (port) port.disconnect(); } catch (e) {  }
        send(fallbackMsg).then((r) => resolve(r));
      };
      if (hooks.onReady) hooks.onReady(finish);

      // 端口保持打开但后台卡住不回消息时，UI 会永久停在 busy 状态。
      // 30 秒无任何消息就断开走一次性降级，保证界面一定能恢复；
      // 持续有增量消息（长页面分批翻译）时计时器会重置，不误伤长任务。
      const armWatchdog = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => {
          if (settled) return;
          try { if (port) port.disconnect(); } catch (e) {  }
          fallback();
        }, STREAM_WATCHDOG_MS);
      };
      armWatchdog();

      try {
        port = chrome.runtime.connect({ name: "lt-stream" });
      } catch (e) {
        fallback();
        return;
      }

      port.onMessage.addListener((m) => {
        // 有消息就说明后台还在推进，重置静默看门狗。
        clearTimeout(watchdog);
        armWatchdog();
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
    delete wireExtra.scope;
    const srcLang = ex.sourceLang || cfg.sourceLang;
    wireExtra.sourceLang = srcLang;

    const fallbackMsg = kind === "ask"
      ? { type: "ask", original: ex.original, lastReply: ex.lastReply, question: text, lang: cfg.targetLang, history: ex.history }
      : kind === "chat"
        ? { type: "assistant", question: text, lang: cfg.targetLang, sourceLang: srcLang, history: ex.history, page: ex.page, style: ex.style }
        : { type: kind, text, lang: cfg.targetLang, sourceLang: srcLang };

    let untrack = null;
    return openStream(
      Object.assign({ kind, text, lang: cfg.targetLang, sourceLang: srcLang }, wireExtra),
      fallbackMsg,
      {
        onReady: (finish) => {
          if (ex.scope) untrack = ex.scope.track(finish);
        },
        onFinish: () => {
          if (untrack) { untrack(); untrack = null; }
        },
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
  // id/name 必须丢弃：原文节点被保留，译文副本再带上同一个 id 会产生重复 ID，
  // 让宿主的 #id 选择器和脚本误命中译文节点。
  const DROP_ATTRS = new Set(["srcdoc", "formaction", "ping", "srcset", "id", "name"]);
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
          } else if (child.matches(INLINE_WRAP_SEL) && child.textContent.trim()) {
            // span/font 等包裹元素：文本要译，但开闭标签必须保留，
            // 否则页面的高亮、配色、data-* 语义会随译文一起丢失。
            n += 1;
            map[n] = { open: openTagOf(child), close: "</" + tag + ">" };
            parts.push("〔" + n + "〕");
            walk(child);
            parts.push("〔/" + n + "〕");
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
    const stack = [];
    const body = safe.replace(/〔\s*(\/?)\s*(\d+)\s*〕|〘\s*(\d+)\s*〙/g, (m, slash, pairId, atomId) => {
      if (atomId) {
        const a = map[atomId];
        // 未知原子编号与成对占位符口径一致：保留字面量，不静默吞掉
        return (a && a.atom) || m;
      }
      const item = map[pairId];
      // 未知编号：保留字面量（已转义），不再吞掉内容。
      if (!item) return m;
      if (!slash) {
        // 重复开标签：忽略，避免嵌套错乱。
        if (stack.indexOf(pairId) >= 0) return "";
        stack.push(pairId);
        return item.open;
      }
      // 闭合标签必须匹配栈顶，否则忽略。
      if (stack[stack.length - 1] !== pairId) return "";
      stack.pop();
      return item.close;
    });
    // 模型漏写的闭合标签在末尾补齐，避免未闭合标签吞掉后续页面内容。
    let tail = "";
    while (stack.length) {
      const item = map[stack.pop()];
      if (item && item.close) tail += item.close;
    }
    return (it.wrapOpen || "") + body + tail + (it.wrapClose || "");
  }

  function visibleRect(el) {
    if (typeof el.checkVisibility === "function") {
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true })) return null;
    } else {
      const st = getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden") return null;
      if (st.opacity === "0" || st.contentVisibility === "hidden") return null;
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
    if (entries.length <= 1) return entries;
    entries.sort((a, b) => a.tier - b.tier);
    return entries.slice(0, BLOCK_CAP);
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

  function visiblePageChars() {
    const body = document.body;
    if (!body) return 0;
    let t = "";
    try { t = body.innerText || ""; } catch (e) { t = ""; }
    if (!t) t = body.textContent || "";
    return t.length;
  }

  // 站点跳过约定（与沉浸式翻译 / Google 同构）：translate="no" 属性、notranslate class
  // （均沿祖先链判定），以及整页 meta name="google" content="notranslate"。
  const NOTRANSLATE_SEL = '[translate="no"],.notranslate';
  function pageNotranslate() {
    return !!document.querySelector('meta[name="google"][content="notranslate"]');
  }
  function skipMarked(el) {
    if (!el || !el.closest) return false;
    return !!el.closest(NOTRANSLATE_SEL);
  }

  function collect() {
    if (pageNotranslate()) return finishCollect([]);
    const all = document.querySelectorAll(BLOCK_SEL);
    const entries = [];
    const minLen = sourceMinLen();
    const vh = window.innerHeight || 800;

    for (const el of all) {
      if (entries.length >= SCAN_CAP) break;
      // 不只跳过已标记元素本身，还要跳过其后代：原文节点仍在 DOM 里
      // （only 模式只是用 CSS 隐藏），二次翻译时嵌套块会被重复选中并再注入一次。
      if (el.closest("[data-lt-done]")) continue;
      if (el.closest(OWN_UI_SEL)) continue;
      if (el.closest("[data-lt-queued]")) continue;
      if (skipMarked(el)) continue;

      const t = el.textContent;
      if (!matchesSourceLang(t)) continue;

      if (el.closest("pre,code,textarea,[contenteditable]:not([contenteditable='false'])")) continue;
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
    if (pageNotranslate()) return finishCollect([]);
    const sel = "div,span,p,li,td,th,blockquote,section,article,aside,dd,dt," +
      "figcaption,summary,h1,h2,h3,h4,h5,h6,label,font";
    const entries = [];
    const pickedSet = new Set();
    const minLen = sourceMinLen();
    const vh = window.innerHeight || 800;
    for (const el of document.querySelectorAll(sel)) {
      if (entries.length >= SCAN_CAP) break;
      if (el.closest("[data-lt-done]")) continue;
      if (el.closest("[data-lt-queued]")) continue;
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
      if (skipMarked(el)) continue;
      if (el.closest("pre,code,textarea,[contenteditable]:not([contenteditable='false'])")) continue;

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
    // 阿拉伯语/希伯来语等 RTL 目标：译文容器必须显式设 dir，否则会按宿主页面方向左对齐。
    holder.setAttribute("dir", ltLangDir(cfg.targetLang));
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
      const parent = el.parentElement;
      const pd = parent ? getComputedStyle(parent).display : "";
      if (parent && (pd.indexOf("flex") >= 0 || pd.indexOf("grid") >= 0)) {
        // flex/grid 父容器：译文作兄弟插入会成为新的 flex/grid 项撑坏横排布局，
        // 把原文与译文一起包进 wrapper 原位替换，wrapper 接管原文在父容器中的位置。
        const wrap = document.createElement("div");
        wrap.className = "lt-wrap";
        el.replaceWith(wrap);
        wrap.appendChild(el);
        wrap.appendChild(holder);
      } else {
        el.insertAdjacentElement("afterend", holder);
      }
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
    if (lazyTeardown) { const fn = lazyTeardown; lazyTeardown = null; fn(); }
    document.querySelectorAll(".lt-tr").forEach((n) => n.remove());
    document.querySelectorAll("[data-lt-done]").forEach((n) => {
      delete n.dataset.ltDone;
      showOrig(n);
    });
    document.querySelectorAll(".lt-wrap").forEach((w) => {
      const orig = w.firstElementChild;
      if (orig && w.children.length === 1) orig.replaceWith(w);
      else w.remove();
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

    // div 汤页面（正文在 div 里）：块级结果过少，或块级字数远小于页面可见文本量，改细粒度采集
    const blockChars = blocks.reduce((n, b) => n + b.el.textContent.length, 0);
    if (deepCollectWanted(blocks.length, blockChars, visiblePageChars())) {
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
    for (const b of blocks) {
      const s = serialize(b.el);
      const plainCheck = s.text.replace(/〔\s*\/?\s*\d+\s*〕|〘\s*\d+\s*〙/g, "").trim();
      if (plainCheck.length < 2 || !/\p{L}/u.test(plainCheck)) continue;
      items.push({ el: b.el, tier: b.tier, text: s.text, map: s.map, wrapOpen: s.wrapOpen, wrapClose: s.wrapClose });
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
    let runConcKey = "";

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
      scheduleInject(it.el, html);
      okCount += 1;
      return true;
    };

    // 注入批量化：译文逐段到达时只入队，DOM 写入按帧合并冲刷，避免 600 段
    // 各自触发一次宿主页面样式重算。done 计数与 settled/memo 标记保持即时，
    // 进度条语义不变；停止与完成前强制冲刷，保证不丢译文。
    const pendingInject = [];
    let injectRaf = 0;
    const flushInject = () => {
      injectRaf = 0;
      const list = pendingInject.splice(0);
      for (const p of list) injectTranslation(p.el, p.html, p.mode);
    };
    const scheduleInject = (el, html) => {
      pendingInject.push({ el, html, mode: displayMode });
      if (!injectRaf) injectRaf = requestAnimationFrame(flushInject);
    };
    const flushInjectAll = () => {
      if (injectRaf) { cancelAnimationFrame(injectRaf); injectRaf = 0; }
      flushInject();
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
      // 并发探测结果会话级记忆：配置变化才重新探测；补译（带 retryCap）沿用
      // 已探测值，不再被清零锁死在单并发。
      const concKey = [cfg.endpoint, cfg.model, cfg.sourceLang, cfg.targetLang, Number(cfg.chunkChars) || 6000, configuredConc].join("|");
      if (concKey !== concMemKey) { concMemKey = concKey; detectedParallel = 0; }
      runConcKey = concKey;
      // 跨标签页复用：配置不变且无内存值时读取持久化的探测结果
      if (configuredConc === 0 && !detectedParallel) {
        const stored = await readConcProbe("concProbe|" + concKey);
        if (concMemKey === concKey && stored) detectedParallel = stored;
      }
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
          itemCap = RETRY_ITEM_CAP;
        } else if (chunkIdx === 0) {
          cap = Math.min(chunkChars, FIRST_CHUNK_CHARS);
          itemCap = 6;
        } else if (probing) {
          cap = Math.min(chunkChars, PROBE_CHUNK_CAP);
          itemCap = 8;
          minItems = 2;
        } else if (effectiveConc <= 1) {
          cap = Math.min(chunkChars, SERIAL_CHUNK_CAP);
          itemCap = 30;
        } else {
          const share = Math.ceil(remainingChars() / effectiveConc);
          cap = Math.min(chunkChars, 3000, Math.max(SHARE_MIN, share));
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
          const errStr = String(res.error);
          // 429 限流：本轮并发减半并写回会话记忆，后续翻译不再硬顶原档
          if (/429/.test(errStr) && effectiveConc > 1) {
            const sd = stepDown429(effectiveConc, detectedParallel);
            effectiveConc = sd.conc;
            detectedParallel = sd.detected;
            writeConcProbe("concProbe|" + concKey, sd.detected);
          }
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
        // 容量爬坡：先发两个小探测批测峰值同时流数；见到重叠再补两批测真实容量档。
        // 探测与首包尾部重叠进行：首包一旦起流即触发探测，不等它完全结束。
        let peakStreams = 0;
        let activeStreams = 0;
        let probeSpawned = 0;
        let probeFinished = 0;
        let extraSpawned = false;
        let rampDone = false;
        let firstNetSeen = false;
        let resolveRamp;
        const rampP = new Promise((res) => { resolveRamp = res; });

        const finishProbe = () => {
          if (rampDone) return;
          rampDone = true;
          detectedParallel = decideParallel(peakStreams);
          writeConcProbe("concProbe|" + concKey, detectedParallel);
          effectiveConc = detectedParallel;
          while (!aborted && !hardErr && activeWorkers < effectiveConc && cursor < uniqueTexts.length) {
            const b = pullChunk();
            if (!b) break;
            spawnWorker(b, null);
          }
          resolveRamp();
        };

        const spawnProbeBatch = () => {
          if (aborted || hardErr || cursor >= uniqueTexts.length) return;
          probing = true;
          const b = pullChunk();
          probing = false;
          if (!b) return;
          probeSpawned += 1;
          spawnWorker(b, probeHooks);
        };

        const probeHooks = {
          onNetStream: () => {
            activeStreams += 1;
            if (activeStreams > peakStreams) peakStreams = activeStreams;
            // 前两个探测批见到重叠 → 补两批继续爬坡
            if (!extraSpawned && probeSpawned >= 2 && activeStreams >= 2) {
              extraSpawned = true;
              spawnProbeBatch();
              setTimeout(() => spawnProbeBatch(), 25);
            }
          },
          onFinish: (wasNet) => {
            if (wasNet) activeStreams = Math.max(0, activeStreams - 1);
            probeFinished += 1;
            if (rampDone || probeFinished < probeSpawned) return;
            if (extraSpawned) { finishProbe(); return; }
            // 没有补批：前两批（或全部）结束仍没见到重叠 → 单并发
            if (probeSpawned >= 2 || cursor >= uniqueTexts.length) finishProbe();
          }
        };

        const firstHooks = {
          onNetStream: () => {
            if (firstNetSeen) return;
            firstNetSeen = true;
            spawnProbeBatch();
            setTimeout(() => spawnProbeBatch(), 25);
          },
          onFinish: () => {
            // 首包全程没起流（全命中缓存）：结束后仍需探测
            if (!firstNetSeen) {
              spawnProbeBatch();
              setTimeout(() => spawnProbeBatch(), 25);
            }
          }
        };

        const ok0 = await execBatch(firstBatch, firstHooks);
        if (!ok0 || aborted || hardErr) return false;
        if (cursor < uniqueTexts.length && !rampDone) await rampP;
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

    // 长页懒译：视口内段落先译；视口外段落挂 IntersectionObserver，接近视口再入队翻译，
    // 省 token 且避免一次性打出全部请求。data-lt-queued 标记防止第二次点击重复采集。
    const lazyItems = items.filter((it) => it.tier > 0);
    const firstWave = items.filter((it) => it.tier === 0);
    const lazyByEl = new Map();
    for (const it of lazyItems) lazyByEl.set(it.el, it);
    let lazyObs = null;
    let lazyPending = [];
    let lazyTimer = 0;
    let lazyChain = Promise.resolve();

    const flushLazy = () => {
      lazyTimer = 0;
      if (!lazyPending.length || aborted) return;
      const list = lazyPending.splice(0);
      lazyChain = lazyChain.then(() => translate(list, 0)).catch(() => { });
    };
    const scheduleLazy = () => {
      if (lazyTimer || !lazyPending.length) return;
      lazyTimer = setTimeout(flushLazy, 120);
    };

    prog = { d: 0, t: total };

      const onAbort = () => {
        if (statusRaf) { cancelAnimationFrame(statusRaf); statusRaf = 0; }
        flushInjectAll();
        finishTranslate(okCount, bad.size, hardErr);
      };
      abortHooks.add(onAbort);

    setStatus(ltT("开始翻译：{total} 段（点此停止）", { total }));
    try {
      await translate(firstWave.length ? firstWave : items, 0);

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
      // 系统性失败（hardErr）不保留探测结果：下次点击重新探测，
      // 避免一次故障把整个标签页锁死在错误并发上。
      if (hardErr) {
        detectedParallel = 0; concMemKey = "";
        if (runConcKey) safeStorageSet({ ["concProbe|" + runConcKey]: null });
      }
      flushInjectAll();

      // 长页：视口外段落等滚动接近再懒译；首屏已完成，本轮先结束。
      if (!aborted && !hardErr && lazyItems.length) {
        const pending = lazyItems.filter((it) => !settled.has(it.el));
        if (pending.length) {
          lazyObs = new IntersectionObserver((ens, obs) => {
            for (const en of ens) {
              if (!en.isIntersecting) continue;
              obs.unobserve(en.target);
              const it = lazyByEl.get(en.target);
              if (!it || settled.has(it.el) || it.el.dataset.ltQueued) continue;
              it.el.dataset.ltQueued = "1";
              lazyPending.push(it);
            }
            scheduleLazy();
          }, { rootMargin: "0px 0px 150% 0px" });
          for (const it of pending) lazyObs.observe(it.el);
          lazyTeardown = () => {
            if (lazyObs) { lazyObs.disconnect(); lazyObs = null; }
            if (lazyTimer) { clearTimeout(lazyTimer); lazyTimer = 0; }
            for (const it of lazyItems) delete it.el.dataset.ltQueued;
            lazyPending = [];
          };
          abortHooks.add(lazyTeardown);
          running = false;
          setStatus(ltT("首屏已译 {ok} 段，滚动自动翻译其余 {n} 段", { ok: okCount, n: pending.length }));
          reportPageState();
          return;
        }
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
    // 关闭面板即作废所有在途解析/追问，避免旧响应写进随后打开的新面板；
    // 同时断开流式端口，让 background 中止还在跑的模型请求。
    explainSeq++;
    panelScope.abort();
    explaining = false;
    if (panel) { panel.remove(); panel = null; }
    stopAudio();
    // 面板关掉后状态条进度归零；翻译还在跑时不能抹掉它的实时进度
    if (!running && pill) pill.style.setProperty("--lt-pct", "0%");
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
  function labelPh(root, sel, key, vars) {
    const el = root.querySelector(sel);
    if (el) el.placeholder = ltT(key, vars);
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
      if (titleKey) {
        labelText(panel, ".lt-title", titleKey);
        panel.setAttribute("aria-label", ltT(titleKey));
      }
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
      chatEl.setAttribute("aria-label", ltT("翻译助手"));
      labelText(chatEl, ".lt-title", "翻译助手");
      labelPair(chatEl, ".lt-chat-clear", "清空", "清空对话");
      labelPair(chatEl, ".lt-chat-close", "关闭", "关闭（Esc）");
      labelTitle(chatEl, ".lt-chat-grip", "拖动调整输入框高度");
      labelPh(chatEl, ".lt-chat-input textarea", "输入要翻译的内容…（Enter 发送，Shift+Enter 换行）");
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

    if (selBtn) {
      selBtn.title = ltT("用本地模型解析（点击）");
      selBtn.textContent = selBtnLabel();
    }
  }

  // 划词「解析」按钮的短标签：中文界面用「析」，英文界面用短拉丁字母，
  // 按钮只有 34px，放不下完整单词。
  function selBtnLabel() {
    return ltLang() === "en" ? "Ex" : "析";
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
      history: (curView.history || []).slice(),
      scope: panelScope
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

  // 统一的手势样板：按下后把 move / up 挂到 document 捕获阶段，抬手或 pointercancel
  // 会自动解绑，不会在页面里留下监听器。usePointer=false 时退回鼠标事件（拖动浮窗）。
  function beginPointerDrag(onMove, onUp, usePointer) {
    const ptr = usePointer !== false;
    const mv = ptr ? "pointermove" : "mousemove";
    const up = ptr ? "pointerup" : "mouseup";
    const end = (ev) => {
      document.removeEventListener(mv, onMove, true);
      document.removeEventListener(up, end, true);
      if (ptr) document.removeEventListener("pointercancel", end, true);
      if (onUp) { try { onUp(ev); } catch (e) {  } }
    };
    document.addEventListener(mv, onMove, true);
    document.addEventListener(up, end, true);
    if (ptr) document.addEventListener("pointercancel", end, true);
    return end;
  }

  function makeFloatDraggable(el, opt) {
    const head = el.querySelector(".lt-explain-head");
    if (!head) return;
    let sx = 0, sy = 0, ox = 0, oy = 0, dragging = false;
    let stopDrag = null;

    const onMove = (e) => {
      if (!dragging) return;
      if (!el.isConnected) {
        dragging = false;
        if (stopDrag) stopDrag();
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
      stopDrag = null;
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
      // 已经开始拖动即视为已入场：松手移除 is-drag 时不重播 lt-panel-in，避免窗口闪一下
      el.classList.add("no-anim");
      el.classList.add("is-drag");
      stopDrag = beginPointerDrag(onMove, onUp, false);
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
        safeStorageSet({ panelPos })
      },
      onReset: () => {
        panelPos = null;
        panelSize = null;
        safeStorageSet({ panelPos: null, panelSize: null })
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
    // 语义：这是一个非模态对话框（页面其余部分仍可操作），读屏能报出用途
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "false");
    panel.setAttribute("aria-label", ltT(titleKey));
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
        syncPlayerUI();
      };
      beginPointerDrag(move, up, true);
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
        safeStorageSet({ panelPos, panelSize })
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
        safeStorageSet({ chatStyle })
      }
    }
  }

  function makeChatResizable() {
    const grip = chatEl.querySelector(".lt-chat-grip");
    const input = chatEl.querySelector(".lt-chat-input textarea");
    if (!grip || !input) return;
    let sy = 0, sh = 0, dragging = false;
    let stopDrag = null;

    const onMove = (e) => {
      if (!dragging) return;
      if (!chatEl || !chatEl.isConnected) {
        dragging = false;
        if (stopDrag) stopDrag();
        return;
      }
      const next = Math.max(CHAT_INPUT_MIN, Math.min(CHAT_INPUT_MAX, sh + (sy - e.clientY)));
      input.style.height = next + "px";
      e.preventDefault();
    };

    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      stopDrag = null;
      if (!input.isConnected) return;
      chatInputHeight = Math.max(CHAT_INPUT_MIN, Math.min(CHAT_INPUT_MAX, Math.round(input.offsetHeight)));
      safeStorageSet({ chatInputHeight })
    };

    grip.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      sy = e.clientY;
      sh = input.offsetHeight;
      dragging = true;
      stopDrag = beginPointerDrag(onMove, onUp, false);
      e.preventDefault();
    });
  }

  function destroyChat() {
    chatSeq++;
    chatScope.abort();
    if (chatEl) { chatEl.remove(); chatEl = null; }
    chatBusy = false;
  }

  function clearChat() {
    chatSeq++;
    chatScope.abort();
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
        safeStorageSet({ chatPos })
      },
      onReset: () => {
        chatPos = null;
        chatSize = null;
        safeStorageSet({ chatPos: null, chatSize: null })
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
    }, { history, page: chatPageContext(), style: chatStyle, scope: chatScope });

    if (seq !== chatSeq || !chatEl) return;

    chatBusy = false;
    btn.disabled = false;

    if (res.error) {
      bubble.textContent = ltT("出错：{err}", { err: res.error });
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
    chatEl.setAttribute("role", "dialog");
    chatEl.setAttribute("aria-modal", "false");
    chatEl.setAttribute("aria-label", ltT("翻译助手"));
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
      safeStorageSet({ chatStyle })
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
        safeStorageSet({ chatPos, chatSize })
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

  const mdInline = (s) => {
    // 代码段先抽成占位符，避免里面的 * / _ 被后面的粗体、斜体正则误伤
    const codes = [];
    let t = String(s).replace(/`([^`]+)`/g, (m, c) => {
      codes.push(c);
      return "\u0000" + (codes.length - 1) + "\u0000";
    });
    t = t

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
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    return t.replace(/\u0000(\d+)\u0000/g, (m, i) => "<code>" + codes[+i] + "</code>");
  };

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
      // 源列与点击处理同一套判定（表头名匹配），渲染时打标，CSS 不再写死列号
      const srcDef = langDefOf(cfg.sourceLang);
      const srcName = srcDef ? srcDef.name : "";
      const srcIdx = hdr ? hdr.findIndex((h) => {
        const t = String(h || "").trim();
        return (srcName && t.includes(srcName)) || /原文|original|source/i.test(t);
      }) : -1;
      out += "<tbody>";
      for (let i = headerIdx + 1; i < rows.length; i++) {
        out += "<tr>" + cells[i].map((c, ci) =>
          "<td" + (ci === srcIdx ? ' class="lt-src"' : "") + ">" + inline(c) + "</td>").join("") + "</tr>";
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
      } else if (ul || ol) {
        const isOl = !!ol;
        const indent = (isOl ? ol[1] : ul[1]).replace(/\t/g, "    ").length;
        const top = stack[stack.length - 1];
        if (!stack.length || top.indent < indent || top.tag !== (isOl ? "ol" : "ul")) {
          if (top && top.indent > indent) closeTo(indent);
          html.push(isOl ? '<ol class="lt-md-ol">' : '<ul class="lt-md-ul">');
          stack.push({ tag: isOl ? "ol" : "ul", indent });
        }
        html.push(`<li>${inline(isOl ? ol[3] : ul[2])}</li>`);
      } else if (line.trim() !== "") {
        closeAll();
        // 模型可能输出实体 &gt; 或原始 > 作为引用前缀，两者都要剥掉
        const plain = line.replace(/^\s{0,3}(?:&gt;|>)\s?/, "");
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
  // 单次朗读的字符上限：解析面板的长句只读前这么多，每次超出时都提示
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

      const timer = setTimeout(() => done(new Error("timeout")), AUDIO_PLAY_TIMEOUT_MS);
      a.addEventListener("playing", onPlay);
      a.addEventListener("error", onErr);
      a.src = url;
      try { a.playbackRate = withRate ? ttsRate() : 1; } catch (e) {  }
      const p = a.play();
      if (p && p.then) {
        p.then(() => done(null)).catch((err) => {
          const name = (err && err.name) || "";
          // 只有自动播放策略拦下来的才提示「再点一次」；加载失败与换 src 中断
          // 统一按取不到音频处理，让上层能据此切到 Web Audio 再试一次
          const msg = name === "NotAllowedError" ? "blocked"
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
  // 玩具音色过滤与名称归一化与设置页共用 i18n.js 的实现
  const LOCAL_NOVELTY = LT_NOVELTY_VOICES;
  const localBaseName = ltLocalBaseName;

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
  const speechKeyOf = ltSpeechKeyOf;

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

  function speakLocal(text, lang, stale) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setStatus(ltT("这个浏览器不支持语音朗读，换 Chrome / Edge"));
      return;
    }
    const mySeq = speakSeq;
    const go = () => {
      // stale 是 speak() 传入的过期判定：等音色期间词卡关了，本机发音也跟着作废
      if (mySeq !== speakSeq || (stale && stale())) return false;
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
        setPlayIcon(false);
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
          // 加载途中点暂停：图标可能还停在播放态，补一次 pause 事件
          emit("pause");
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
    // bytes 无条件存一份：CSP 拦截标志可能在 clip 建好之后才翻转，
    // 只按当时标志存会让第一个被拦的 clip 回退时取不到音频。
    if (clip.bytes) bytesByUrl.set(clip.url, clip.bytes);
    if (ttsCache.size > TTS_CACHE_MAX) {
      const oldest = ttsCache.keys().next().value;
      const dead = ttsCache.get(oldest);
      ttsCache.delete(oldest);
      const deadUrl = dead && dead.url;
      let freed = false;
      let timer = null;
      const free = () => {
        if (freed) return;
        freed = true;
        if (timer) clearTimeout(timer);
        bytesByUrl.delete(deadUrl);
        try { URL.revokeObjectURL(deadUrl); } catch (e) {  }
      };
      // 正在播放的音频不能立刻释放，否则会中断当前朗读；等它播完再回收。
      // ended 与兜底定时器都可能触发，用 freed 保证只释放一次并清掉悬挂定时器。
      const playing = [audioEl, playerAudio, miniAudio].find((a) => a && a.src === deadUrl);
      if (playing) {
        playing.addEventListener("ended", free, { once: true });
        timer = setTimeout(free, AUDIO_PLAYING_FREE_MS);
      } else {
        timer = setTimeout(free, AUDIO_FREE_DELAY_MS);
      }
    }
  }

  // Chrome 下微软会按 UA 拒绝 Edge 朗读。扩展页 / Service Worker 的 WebSocket
  // 握手改不了 UA，content script 的可以，所以页面内的 Edge TTS 在这里建连接，
  // 由 background 的 DNR 规则（9102）把 UA 改成 Edge。
  // 协议本身（建连、SSML、分片收流）在 edge-tts.js 里，与 background 共用；
  // 页面侧只需要向后台要票据（crypto.subtle 在 http 页面上不可用）。
  const edgeClient = LT_EDGE.createClient({
    url: async () => {
      const ticket = await send({ type: "edgeTicket" });
      if (!ticket || ticket.error || !ticket.gec) {
        throw new Error((ticket && ticket.error) || ltT("取不到 Edge 发音凭据"));
      }
      return LT_EDGE.WS_BASE + "?TrustedClientToken=" + LT_EDGE.TRUSTED_TOKEN +
        "&Sec-MS-GEC=" + encodeURIComponent(ticket.gec) +
        "&Sec-MS-GEC-Version=" + encodeURIComponent(ticket.version || "");
    },
    msg: (zh) => ltT(zh)
  });

  // 页面侧只把字节包成 Blob：不经过 base64，也不用把音频传回后台
  async function edgeTTSInPage(text, voice, lang) {
    const bytes = await edgeClient.speak(text, voice, lang);
    return new Blob([bytes], { type: "audio/mpeg" });
  }

  const audioPending = new Map();

  // 统一音频缓存入口：命中即重排返回；同键并发共享在途任务；成功后写双缓存。
  function cachedClip(key, produce) {
    const hit = ttsCache.get(key);
    if (hit) {
      ttsCache.delete(key);
      ttsCache.set(key, hit);
      return Promise.resolve(hit);
    }
    if (audioPending.has(key)) return audioPending.get(key);
    const task = produce().then((clip) => { rememberAudio(key, clip); return clip; })
      .finally(() => { audioPending.delete(key); });
    audioPending.set(key, task);
    return task;
  }

  async function edgeAudioUrl(text, voice, lang) {
    const key = "edge|" + voice + "|" + lang + "|" + text;
    return cachedClip(key, async () => {
      let blob;
      try {
        blob = await edgeTTSInPage(text, voice, lang);
      } catch (e) {
        // Edge 浏览器保留 background 的旧路径兜底；Chrome 下后台连接必被拒绝，
        // 不再多等一次。
        if (!/\bEdg\//i.test(String(navigator.userAgent || ""))) throw e;
        const res = await send({ type: "edgeTts", text, voice, lang });
        if (!res || res.error || !res.b64) throw new Error((res && res.error) || (e && e.message) || "empty");
        return clipFromB64(res.b64, res.type || "audio/mpeg");
      }
      return { url: URL.createObjectURL(blob), bytes: await blob.arrayBuffer() };
    });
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
    // 与后台 speechTTS / 设置页试听同一份选择规则（i18n.js ltApiVoiceFor）
    return ltApiVoiceFor(cfg, lang);
  }

  function apiAudioUrl(text, lang) {
    const voice = apiVoiceFor(lang);
    const key = "api|" + (cfg.ttsEndpoint || cfg.endpoint || "") + "|" + (cfg.ttsModel || "") +
      voice + "|" + text;
    return cachedClip(key, async () => {
      const res = await send({ type: "apiTts", text, lang });
      if (!res || res.error || !res.b64) throw new Error((res && res.error) || "empty");
      return clipFromB64(res.b64, res.type || "audio/mpeg");
    });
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
    // 排队期间音色来源被切走时丢弃任务，不再发旧的 api TTS 请求
    if (curVoiceId() !== "api" || !apiReady()) {
      if (prefetchQueue.length) armPrefetch();
      return;
    }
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
    if (curPlayer.bar) curPlayer.bar.setAttribute("aria-valuenow", String(Math.round(Math.min(1, Math.max(0, ratio)) * 100)));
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
        '<div class="lt-pl-bar" role="slider" aria-label="' + ltT("播放进度") + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">' +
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
      // speakLocal 同步路径失败返回 false；异步路径返回 undefined，
      // 此时先置图标、由播放回调纠正（现行为契约，勿改）
      if (speakLocal(sample, (curView && curView.lang) || lastLang) !== false) setPlayIcon(true);
      return;
    }

    const a = ensurePlayerAudio();

    if (a.src && playerText === sample) {
      if (a.paused || a.ended) {
        if (a.ended) { try { a.currentTime = 0; } catch (e) {  } }
        try {
          await a.play();
        } catch (e) {
          // 可能是元素创建后 CSP 才判定 blob 不可用（原生 <audio> 缓存了 src）。
          // 清掉旧源重新走 speak()，让 playClip 切到 Web Audio 后端再播一次。
          if (blobMediaBlocked && !a.ltWa) {
            try { a.removeAttribute("src"); a.load(); } catch (e2) {  }
            playerText = "";
            dropMediaEls();
            setPlayerBusy(true);
            try { await speak(sample, (curView && curView.lang) || lastLang, null, "player"); } catch (e2) {  }
            setPlayerBusy(false);
            syncPlayerUI();
            return;
          }
          setStatus(ltT("播放被浏览器拦下了，再点一次试试"));
        }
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
    // 存储里可能有超出 RATES 的旧值（如 2），先归位再循环
    const next = i >= 0 ? RATES[(i + 1) % RATES.length]
      : (RATES.find((r) => r > ttsRate()) || RATES[0]);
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
    stopGen++;
    if (speakBusyBtn) { try { speakBusyBtn.classList.remove("is-busy"); } catch (e) {  } speakBusyBtn = null; }
    // 进度条归零，并清掉共享 audio 的位置：Web Audio 适配器的 pause() 会保留 offset，
    // 不清的话下次打开面板时 syncPlayerUI() 又把旧进度画回进度条
    if (curPlayer) {
      paintRatio(0);
      curPlayer.time.textContent = "0:00 / 0:00";
    }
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
    // 含悬停词卡的播放器：否则关掉词卡后之前点过的发音还在响
    for (const a of [audioEl, playerAudio, miniAudio]) {
      if (!a) continue;
      try { a.pause(); a.removeAttribute("src"); a.load(); } catch (e) {  }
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
    // 别名（tl → 菲律宾、iw → 希伯来、no → 挪威…）先归到规范 key，再查默认音色表
    const key = ltLangKeyOf(lang) || speechKeyOf(lang);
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
  let speakBusySeq = 0;
  // 各播放槽位在途发音的 seq；过期发音收尾时只暂停自己仍占着的槽位，
  // 同槽位已有新发音接手时不能再暂停，否则会把刚点出来的声音停掉
  const slotOwner = { player: 0, mini: 0, audio: 0 };
  // 各槽位独立世代号：只有同槽位的新发音、stopAudio() 或词卡关卡能作废
  // 一次在途发音。别的槽位（如悬停词卡自动发音）递增 speakSeq 不再
  // 误伤面板发音按钮——否则翻译进行中词卡弹出取音频时，点出来的
  // 句子朗读会被静默丢弃，只能重新点击
  const slotGen = { player: 0, mini: 0, audio: 0 };
  // stopAudio() 递增：停掉一切在途发音（它本就暂停全部播放元素）
  let stopGen = 0;

  async function speak(text, lang, btn, slot) {
    const full = String(text || "").trim();
    const t = full.slice(0, SPEAK_MAX);
    if (!t) return;
    if (full.length > SPEAK_MAX) {
      setStatus(ltT("这段超过 {max} 字，只朗读前 {max} 字", { max: SPEAK_MAX }));
    }
    lastLang = lang || lastLang || "en-US";
    const seq = ++speakSeq;
    const ownerKey = slot || "audio";
    slotOwner[ownerKey] = seq;
    const myGen = ++slotGen[ownerKey];
    const myStop = stopGen;
    // 词卡世代号：关卡/换卡时 miniSeq 递增，只作废该卡自己的在途发音；
    // 面板发音按钮（player 槽位）不受词卡开关影响——否则翻译进行中
    // 词卡恰好开着，点击发音按钮取回的音频会被关卡动作暂停掉
    const myMiniSeq = miniSeq;
    const stale = () => slotGen[ownerKey] !== myGen || stopGen !== myStop || (slot === "mini" && myMiniSeq !== miniSeq);
    if (speakBusyBtn && speakBusyBtn !== btn) speakBusyBtn.classList.remove("is-busy");
    if (btn) btn.classList.add("is-busy");
    speakBusyBtn = btn || null;
    speakBusySeq = btn ? seq : 0;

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
          if (stale()) return;
          try {
            if (c.note) fallbackNote = c.note;
            const clip = c.api ? await apiAudioUrl(t, lang || lastLang) : await edgeAudioUrl(t, c.edge, lang);
            if (stale()) return;
            await playClip(clip, withRate, slot);
            if (stale()) {
              // 只有这次发音仍占着自己的槽位才暂停；同槽位的新发音已接管
              // 播放元素，这里再暂停会把刚点出来的声音停掉
              if (slotOwner[ownerKey] === seq) { try { speakTarget(slot).pause(); } catch (e) {  } }
              return;
            }
            return;
          } catch (e) {
            if (e && e.message && e.message !== "blocked") failMsg = String(e.message);

            if (isPlayer && e && e.message === "blocked") {
              setStatus(ltT("浏览器拦下了自动播放，再点一次 ▶ 就开始"));
              return;
            }

          }
        }
        if (stale()) return;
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
      if (!stale()) speakLocal(t, lang, stale);
    } finally {
      // 不论这次发音是否中途作废，都清掉按钮忙状态，
      // 但只清自己登记的那次（speakBusySeq），避免误清同按钮上新发音的忙状态
      if (btn && speakBusySeq === seq) {
        btn.classList.remove("is-busy");
        if (speakBusyBtn === btn) speakBusyBtn = null;
        speakBusySeq = 0;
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

  // 发音按钮：面板用完整标签，悬停词卡用一两个字缩写；只有样式类与文案不同
  function pronButton(cls, text, tag, title) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = text;
    b.dataset.lang = tag;
    if (title) b.title = title;
    return b;
  }

  function buildPron(original) {
    const wrap = document.createElement("div");
    wrap.className = "lt-pron";
    const v = voiceOf(curVoiceId());
    for (const p of pronChoices(original)) {
      wrap.appendChild(pronButton("lt-pron-btn", p.label, p.tag, pronTitle(p, voiceName(v.id))));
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
      // 没有小节标题的回复也要恢复悬停取词，否则面板开着时悬停再也不响应
      rearmHover(150);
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
      scope: panelScope,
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
    const secsTotal = ((Date.now() - t0) / 1000).toFixed(1);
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
      sub.textContent = secsTotal + "s";
      return;
    }

    paintExplain(text, curView.reply);
    if (res.inputTruncated) appendNote(body, ltT("原文超过 2000 字，只解析了前 2000 字。"));
    if (res.truncated) appendNote(body, ltT("输出达到长度上限，解析可能不完整；可调大 max_tokens 或缩短选段后重试。"));
    sub.textContent = (res.cached ? ltT("缓存 · ") : "") + secsTotal + "s";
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
    selBtn.textContent = selBtnLabel();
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
    if (host && host.closest && host.closest("input,textarea,[contenteditable]:not([contenteditable='false'])")) {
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
    let end = offset;
    while (s > 0 && isW(text[s - 1])) s--;
    while (end < text.length && isW(text[end])) end++;

    let w = text.slice(s, end).replace(/^['’\-\s]+|['’\-\s]+$/g, "").trim();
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
    // 贴右/下边缘时往回钳一点，避免小点出屏（点本身只有 7px）
    hoverDot.style.left = Math.min(x + 14, window.innerWidth - 15) + "px";
    hoverDot.style.top = Math.min(y + 16, window.innerHeight - 15) + "px";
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
    // 允许移开后再次悬停同一词时重新预取（首次预取失败也能重试）。
    prefetchedWord = "";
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
    // 词卡关闭时作废该卡自己的在途发音：speak() 捕获词卡世代号，取回音频后
    // 靠它拦截过期请求，不递增的话关闭后再打开新卡，旧卡的异步发音会突然
    // 响起并抢占 miniAudio。注意不能递增 speakSeq——那会连面板发音按钮的
    // 在途请求一起作废（翻译进行中词卡开着时点发音按钮就会哑掉）。
    miniScope.abort();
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
      const b = pronButton("lt-mini-pron-btn", p.short, p.tag, pronTitle(p, voiceName(voice.id)));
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
    // 句子播放器正在读时不抢读：卡片照常弹出显示释义，句子继续读，
    // 否则解析完成瞬间重探悬停弹出的词卡会把正在朗读的句子掐断
    if (cfg.hoverSpeak && choices && choices.length && !(playerAudio && !playerAudio.paused)) {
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

    // 词卡错误节点：原始错误存 dataset，切界面语言时按新语言重新拼提示
    const renderMiniError = (rawErr) => {
      body.innerHTML = "";
      const err = document.createElement("div");
      err.className = "lt-mini-err";
      err.dataset.ltErr = rawErr ? String(rawErr).slice(0, 36) : "";
      err.textContent = err.dataset.ltErr
        ? ltT("查询失败：{err}", { err: err.dataset.ltErr })
        : ltT("没查到释义");
      body.appendChild(err);
    };

    let lastDraw = 0;
    const res = await streamAsk("quickLook", word, (partial) => {
      if (seq !== miniSeq || !miniEl) return;
      const now = Date.now();
      if (now - lastDraw < MINI_DRAW_MS) return;
      lastDraw = now;
      if (paintMini(partial)) placeMini(el, x, y);
    }, { sourceLang: langSrc, scope: miniScope });
    if (seq !== miniSeq || !miniEl) return;

    if (res.error || !String(res.text || "").trim()) {
      renderMiniError(res.error);
      return;
    }
    if (!paintMini(res.text)) renderMiniError("");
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
      clearTimeout(miniExpire);
      miniCloseTimer = null;
      miniFadeTimer = null;
      miniExpire = null;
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
      if (t.closest("input,textarea,select,option,button,[contenteditable]:not([contenteditable='false'])")) {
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

  let lastStartAt = 0;
  function toggleTranslate(mode) {
    const now = Date.now();

    if (mode) cfg.mode = normalizeMode(mode);

    if (document.querySelector(".lt-tr")) {
      const wasRunning = running;
      if (running) setAborted(true);
      clearAll();

      if (!wasRunning) setStatus(ltT("已恢复原文"));
    } else if (running) {
      setAborted(true);
    } else {
      // 只防抖「发起新一轮」；停止/恢复必须立即响应，否则连按两次快捷键
      // 想停止时会把第二次吞掉，用户只能等翻译跑完。
      if (now - lastStartAt < 400) return;
      lastStartAt = now;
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
