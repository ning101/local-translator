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
    ttsVoiceLangs: {}
  };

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
      return "扩展刚重新加载过，这个页面还在用旧脚本。按 Ctrl+R / ⌘R 刷新页面后重试。";
    }
    if (/Receiving end does not exist|message port closed|Could not establish connection/i.test(msg)) {
      return "扩展后台未响应。可到 chrome://extensions 点该扩展的「重新加载」，再刷新本页。";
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

  function streamTranslate(texts, onItem) {
    return new Promise((resolve) => {
      let port = null;
      let settled = false;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        abortHooks.delete(onAbort);
        try { if (port) port.disconnect(); } catch (e) {  }
        resolve(v);
      };
      const onAbort = () => finish({ results: [] });
      abortHooks.add(onAbort);

      const fallback = () => {
        if (settled) return;
        settled = true;
        abortHooks.delete(onAbort);
        try { if (port) port.disconnect(); } catch (e) {  }
        send({
          type: "translate",
          texts,
          sourceLang: cfg.sourceLang,
          lang: cfg.targetLang,
          pageTitle: document.title || ""
        }).then((r) => resolve(r));
      };

      try {
        port = chrome.runtime.connect({ name: "lt-stream" });
      } catch (e) {
        fallback();
        return;
      }

      port.onMessage.addListener((m) => {
        if (!m || m.kind !== "translate") return;
        if (aborted) { finish({ results: [] }); return; }
        if (m.item && onItem) {
          try { onItem(m.item.idx, m.item.text, !!m.item.cached); } catch (e) {  }
          return;
        }
        if (m.error && !m.done) { finish({ error: humanize(m.error) }); return; }
        if (m.done) {
          finish({ results: m.results || [], error: m.error ? humanize(m.error) : "" });
        }
      });

      port.onDisconnect.addListener(() => {
        if (!settled && !aborted) fallback();
      });

      try {
        port.postMessage({
          kind: "translate",
          texts,
          sourceLang: cfg.sourceLang,
          lang: cfg.targetLang,
          pageTitle: document.title || ""
        });
      } catch (e) {
        fallback();
      }
    });
  }

  function streamAsk(kind, text, onDelta, extra) {
    return new Promise((resolve) => {
      let port = null;
      let settled = false;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        try { if (port) port.disconnect(); } catch (e) {  }
        resolve(v);
      };
      const ex = extra || {};
      const onRetry = typeof ex.onRetry === "function" ? ex.onRetry : null;
      const wireExtra = Object.assign({}, ex);
      delete wireExtra.onRetry;

      const fallbackMsg = kind === "ask"
        ? { type: "ask", original: ex.original, lastReply: ex.lastReply, question: text, lang: cfg.targetLang, history: ex.history }
        : kind === "chat"
          ? { type: "assistant", question: text, lang: cfg.targetLang, sourceLang: cfg.sourceLang, history: ex.history, page: ex.page, style: ex.style }
          : { type: kind, text, lang: cfg.targetLang, sourceLang: cfg.sourceLang };
      const fallback = () => {
        if (settled) return;
        settled = true;
        try { if (port) port.disconnect(); } catch (e) {  }
        send(fallbackMsg).then((r) => resolve(r));
      };

      try {
        port = chrome.runtime.connect({ name: "lt-stream" });
      } catch (e) {
        fallback();
        return;
      }

      port.onMessage.addListener((m) => {
        if (!m) return;
        if (m.retry) {
          if (onRetry) { try { onRetry(); } catch (e) {  } }
          return;
        }
        if (m.error) { finish({ error: m.error }); return; }
        if (m.done) {
          finish({
            text: m.text || "",
            cached: !!m.cached,
            truncated: !!m.truncated,
            inputTruncated: !!m.inputTruncated
          });
          return;
        }
        if (typeof m.text === "string" && onDelta) {
          try { onDelta(m.text); } catch (e) {  }
        }
      });

      port.onDisconnect.addListener(() => {

        if (!settled) fallback();
      });

      try {
        port.postMessage(Object.assign({ kind, text, lang: cfg.targetLang, sourceLang: cfg.sourceLang }, wireExtra));
      } catch (e) {
        fallback();
      }
    });
  }

  async function loadCfg() {
    const res = await send({ type: "getSettings" });
    if (res.settings) {
      cfg = Object.assign({}, cfg, res.settings);
      cfgLoaded = true;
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

        if (next.mode && normalizeMode(next.mode) !== displayMode &&
          document.querySelector(".lt-tr")) {
          applyMode(next.mode);
        }
        if (!cfg.selectionButton) hideSelBtn();
        syncHoverBinding();

        const vt = panel && panel.querySelector(".lt-voice-btn .lt-vt");
        if (vt) vt.textContent = voiceOf(curVoiceId()).name;
        if (next.voiceId === "api" && curView && curView.original) {
          prefetchSpeech(curView.original);
        }
      }
    });
  } catch (e) {  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  const ATTR_ESC = { "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" };
  const URL_ATTRS = new Set(["href", "src", "xlink:href", "action", "poster"]);
  function isSafeAttrUrl(v) {
    const clean = String(v || "").replace(/[\u0000-\u0020\u007F]+/g, "");
    if (/^(?:javascript|vbscript|data\s*:\s*text\/html|data\s*:\s*image\/svg\+xml)/i.test(clean)) return false;
    return true;
  }
  function openTagOf(el) {
    const tag = el.tagName.toLowerCase();
    let out = "<" + tag;
    for (const a of el.attributes) {
      const name = a.name;
      const lower = name.toLowerCase();
      if (/^on/i.test(lower) || lower === "srcdoc" || lower === "formaction") continue;
      let v = String(a.value);
      if (URL_ATTRS.has(lower) && !isSafeAttrUrl(v)) continue;
      if (lower === "style" && /expression\s*\(|javascript\s*:|vbscript\s*:/i.test(v.replace(/[\u0000-\u0020\u007F]+/g, ""))) continue;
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
    const src = String(cfg.sourceLang || "英文").trim();
    if (/^(中文|简体中文|繁体中文|日文|日语|韩文|韩语)$/.test(src)) return 4;
    if (/^(俄语|俄文|阿拉伯语|阿语|自动检测)$/.test(src)) return 6;
    return 12;
  }

  function matchesSourceLang(t) {
    const text = String(t || "").trim();
    const minLen = sourceMinLen();
    if (text.length < minLen) return false;
    const src = String(cfg.sourceLang || "英文").trim();
    const tgt = String(cfg.targetLang || "中文").trim();
    if (src === "英文" || src === "英语") return /[A-Za-z]{2,}/.test(text);
    if (src === "中文" || src === "简体中文" || src === "繁体中文") return /[\u3400-\u4dbf\u4e00-\u9fff]{2,}/.test(text);
    if (src === "日文" || src === "日语") return /[\u3040-\u30ff\u4e00-\u9fff]{2,}/.test(text);
    if (src === "韩文" || src === "韩语") return /[\uac00-\ud7af]{2,}/.test(text);
    if (src === "俄语" || src === "俄文") return /[\u0400-\u04ff]{2,}/.test(text);
    if (src === "阿拉伯语" || src === "阿语") return /[\u0600-\u06ff]{2,}/.test(text);
    if (!/\p{L}{2,}/u.test(text)) return false;
    if (src === "自动检测") {
      if (/^(中文|简体中文|繁体中文)$/.test(tgt) &&
          !/[A-Za-z\u3040-\u30ff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff]{2,}/.test(text) &&
          /[\u3400-\u4dbf\u4e00-\u9fff]/.test(text)) return false;
      if (tgt === "英文" &&
          !/[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff\u00c0-\u024f]/.test(text)) return false;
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
    if (aborted) { setStatus("已停止（成功 " + ok + " 段）"); return; }

    if (err) { setStatus("翻译中断：" + err + (ok ? "（已译 " + ok + " 段）" : "")); return; }
    if (!ok) {
      setStatus(failed
        ? "翻译没成功（" + failed + " 段都没有结果），可再点一次重试"
        : "没有需要翻译的内容");
      return;
    }
    setStatus("全部译完：" + ok + " 段" + (failed ? "（" + failed + " 段失败）" : "") +
      (morePending ? "，还有更多内容，再点一次继续" : ""), 1);
  }

  async function runTranslate(mode) {
    if (!cfgLoaded) await loadCfg();

    displayMode = normalizeMode(mode || cfg.mode);

    if (document.querySelector(".lt-tr")) applyMode(displayMode);

    if (running) {
      setStatus(prog.t
        ? "正在翻译 " + prog.d + "/" + prog.t + " 段，点状态条可停止"
        : "正在翻译，稍等一下…", prog.t ? prog.d / prog.t : 0);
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
        setStatus("这页已经全部译完了（" + already + " 段），没有新的段落");
        return;
      }
      setStatus("没找到符合源语言（" + (cfg.sourceLang || "英文") + "）的可翻译段落，可检查设置中的源语言或改用划词解析");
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
      setStatus("没有需要翻译的正文段落");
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
        setStatus("翻译中 " + done + "/" + total + "（点此停止）", total ? done / total : 0);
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

    setStatus("开始翻译：" + total + " 段（点此停止）");
    try {
      await translate(items, 0);

      if (!aborted && !hardErr && retryItems.length) {
        const again = retryItems.splice(0);
        for (const it of again) {
          settled.delete(it.el);
          bad.delete(it.el);
          memo.delete(it.text);
        }
        setStatus("补译 " + again.length + " 段…", 1);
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
      sub: sub.textContent,
      html: tmp.innerHTML,
      scrollTop: body.scrollTop,
      view: {
        original: curView.original,
        reply: curView.reply,
        history: (curView.history || []).slice()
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
        t.textContent = v.name;
        b.title = "发音音色：" + v.name + "（点击切换）";
        continue;
      }
      const label = b.textContent.trim();
      if (label === "英音" || label === "美音") {
        b.title = (label === "英音" ? "英式发音 · " : "美式发音 · ") + v.name;
      }
    }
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
    title.textContent = snap.title;
    sub.textContent = snap.sub;
    ask.style.display = snap.askVisible ? "" : "none";
    curView = snap.view;
    prefetchSpeech(curView.original);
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
    const askInput = panel.querySelector(".lt-ask input");
    const askBtn = panel.querySelector(".lt-ask-btn");
    const q = askInput.value.trim();
    if (!q || askBtn.disabled) return;

    askBtn.disabled = true;
    const label = askBtn.textContent;
    askBtn.textContent = "提问中…";

    const body = panel.querySelector(".lt-explain-body");

    const ans = document.createElement("div");
    ans.className = "lt-answer";
    ans.innerHTML = '<div class="lt-answer-q"></div><div class="lt-md"></div>';
    body.appendChild(ans);
    ans.querySelector(".lt-answer-q").textContent = "问：" + q;
    const ansMd = ans.querySelector(".lt-md");
    ansMd.textContent = "请求模型中…";
    try { ans.scrollIntoView({ block: "nearest" }); } catch (e) {  }

    let lastDraw = 0;
    let streamed = false;
    const res = await streamAsk("ask", q, (partial) => {
      if (!panel || !ansMd) return;
      const now = Date.now();
      if (now - lastDraw < 90) return;
      lastDraw = now;
      if (!streamed) { ansMd.textContent = ""; streamed = true; }
      ansMd.innerHTML = mdToHtml(partial);
    }, {
      original: curView.original,
      lastReply: curView.reply,
      history: (curView.history || []).slice()
    });

    if (!panel) return;
    askBtn.disabled = false;
    askBtn.textContent = label;
    if (res.error) {
      ansMd.textContent = "出错：" + res.error;
    } else if (String(res.text || "").trim()) {
      ansMd.innerHTML = mdToHtml(res.text);
      if (res.truncated) appendNote(ans, "回答达到长度上限，可能不完整；可在设置中调大 max_tokens。");
      curView.history = curView.history || [];
      curView.history.push({ q, a: res.text || "" });
      if (curView.history.length > 8) curView.history.shift();
    } else if (!streamed) {
      ansMd.textContent = "（模型返回为空）";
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

  function showPanel(title) {

    const reuse = !!panel;
    destroyPanel();
    curView = null;
    panel = document.createElement("div");
    panel.className = "lt-explain" + (reuse ? " no-anim" : "");
    panel.innerHTML =
      '<div class="lt-explain-head">' +
        '<div class="lt-head-l">' +
          '<button class="lt-back" title="返回上一个解析">返回</button>' +
          '<span class="lt-title"></span><span class="lt-sub"></span>' +
        '</div>' +
        '<span class="lt-tools">' +
          '<button class="lt-copy" title="复制全部内容">复制</button>' +
          '<button class="lt-close" title="关闭（Esc）">关闭</button>' +
        '</span>' +
      '</div>' +
      '<div class="lt-explain-body"></div>' +
      '<div class="lt-ask">' +
        '<input type="text" placeholder="就这段解析继续提问…" />' +
        '<button class="lt-ask-btn">提问</button>' +
      '</div>';
    panel.querySelector(".lt-title").textContent = title;
    panel.querySelector(".lt-back").onclick = goBack;
    panel.querySelector(".lt-close").onclick = closePanel;
    panel.querySelector(".lt-ask-btn").onclick = askQuestion;
    panel.querySelector(".lt-ask input").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); askQuestion(); }
    });
    const copyBtn = panel.querySelector(".lt-copy");
    copyBtn.onclick = () => {
      const bodyEl = panel.querySelector(".lt-explain-body");
      if (!bodyEl) return;
      const txt = bodyEl.textContent;
      navigator.clipboard.writeText(txt).then(() => {
        if (panel && copyBtn.isConnected) copyBtn.textContent = "已复制";
        setTimeout(() => {
          if (panel && copyBtn.isConnected) copyBtn.textContent = "复制";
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
        const idx = ths.indexOf("英文");
        if (idx >= 0 && td.cellIndex === idx) {
          const en = td.textContent.trim();
          if (en && /[A-Za-z]{2}/.test(en)) {
            e.preventDefault();
            speak(en, "en-US", null, null);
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

  function chatWelcome() {
    addChatMsg("bot",
      '<div class="lt-chat-welcome">你好，我是翻译助手。发来的内容默认直接翻译，按内容给几个版本，每个版本一句简短说明（中文→英文，英文等其它语言→中文）；要解释或问答请先说「不要翻译」。左下角可选翻译风格。</div>',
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
    const bubble = addChatMsg("bot", '<span class="lt-chat-thinking">思考中…</span>', true);

    const seq = ++chatSeq;
    const history = chatHistory.slice();
    let lastDraw = 0;
    let streamed = false;

    const res = await streamAsk("chat", q, (partial) => {
      if (seq !== chatSeq || !chatEl || !bubble) return;
      const now = Date.now();
      if (now - lastDraw < 90) return;
      lastDraw = now;
      streamed = true;
      bubble.innerHTML = mdToHtml(partial, { noTable: true });
      scrollChat();
    }, { history, page: chatPageContext(), style: chatStyle });

    if (seq !== chatSeq || !chatEl) return;

    chatBusy = false;
    btn.disabled = false;

    if (res.error) {
      bubble.textContent = "出错：" + humanize(res.error);
    } else {
      const text = String(res.text || "");
      if (text.trim()) {
        bubble.innerHTML = mdToHtml(text, { noTable: true });
        if (res.truncated) {
          const note = document.createElement("div");
          note.className = "lt-note";
          note.textContent = "回答达到长度上限，可能不完整；可在设置中调大 max_tokens。";
          bubble.appendChild(note);
        }
        chatHistory.push({ q, a: text });
        if (chatHistory.length > 8) chatHistory.shift();
      } else if (!streamed) {
        bubble.textContent = "（模型返回为空）";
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
      '<div class="lt-explain-head">' +
        '<div class="lt-head-l">' +
          '<span class="lt-title">翻译助手</span>' +
          '<span class="lt-sub"></span>' +
        '</div>' +
        '<span class="lt-tools">' +
          '<button class="lt-chat-clear" title="清空对话">清空</button>' +
          '<button class="lt-chat-close" title="关闭（Esc）">关闭</button>' +
        '</span>' +
      '</div>' +
      '<div class="lt-chat-body"></div>' +
      '<div class="lt-chat-input">' +
        '<div class="lt-chat-grip" title="拖动调整输入框高度"></div>' +
        '<div class="lt-chat-box">' +
          '<textarea rows="3" placeholder="输入要翻译的内容…（Enter 发送，Shift+Enter 换行）"></textarea>' +
          '<div class="lt-chat-bar">' +
            '<select class="lt-chat-style" title="翻译风格">' +
              '<option value="natural">自然流畅</option>' +
              '<option value="formal">正式书面</option>' +
              '<option value="casual">口语日常</option>' +
            '</select>' +
            '<button class="lt-chat-send">发送</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    const sub = chatEl.querySelector(".lt-sub");
    sub.textContent = location.host || "当前页面";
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
        '<span class="lt-loading-t">模型解析中</span>' +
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
      b.textContent = "重试";
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        b.disabled = true;
        b.textContent = "重试中…";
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

  const VOICES = [
    { id: "api", name: "接口发音", hint: "OpenAI 兼容 · /v1/audio/speech", api: true },
    { id: "edge", name: "Edge 发音", hint: "神经音色 · 美音/英音在设置页选择" },
    { id: "local", name: "本机系统发音", hint: "离线 · 使用系统语音" }
  ];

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
    const a = new Audio();
    a.preload = "auto";
    audioEl = a;
    return a;
  }

  function ensurePlayerAudio() {
    if (playerAudio) return playerAudio;
    const a = new Audio();
    a.preload = "auto";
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
    playerAudio = a;
    return a;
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
      if (p && p.then) p.then(() => done(null)).catch(() => done(new Error("blocked")));
    });
  }

  function playUrl(url, withRate, el) {
    return playOn(el || ensureAudio(), url, withRate);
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

  function localVoiceList(lang, all) {
    const want = String(lang || "").replace("_", "-").toLowerCase();
    const seen = new Set();
    const out = [];
    for (const v of all) {
      const name = String(v.name || "").trim();
      if (!name || LOCAL_NOVELTY.has(localBaseName(name))) continue;
      const l = String(v.lang || "").replace("_", "-").toLowerCase();
      if (l !== want || seen.has(name)) continue;
      seen.add(name);
      out.push(v);
    }
    out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return out;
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
    const seen = new Set();
    const out = [];
    for (const v of all) {
      const name = String(v.name || "").trim();
      if (!name || LOCAL_NOVELTY.has(localBaseName(name))) continue;
      if (speechKeyOf(v.lang) !== key || seen.has(name)) continue;
      seen.add(name);
      out.push(v);
    }
    out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return out;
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
      setStatus("这个浏览器不支持语音朗读，换 Chrome / Edge");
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
          setStatus("本机语音不可用：没读到系统音色，请改用接口发音");
          setPlayIcon(false);
          return false;
        }
        // 没指定音色（或旧音色已不存在）时用该口音列表第一个，避免落到难听的系统默认音色
        const key = speechKeyOf(lang);
        let v;
        if (key && key !== "en") {
          v = localVoiceFor(lang, all);
        } else {
          const usVoice = localVoiceFor("en-US", all);
          const ukVoice = localVoiceFor("en-GB", all);
          // 英音优先用英音音色，系统确实没有 en-GB 音色时才沿用美音
          v = wantUK ? (ukVoice || usVoice) : usVoice;
        }
        const u = new SpeechSynthesisUtterance(String(text).slice(0, 300));
        u.lang = v ? (v.lang || lang) : lang;
        u.rate = ttsRate();
        u.pitch = 1;
        if (v) u.voice = v;

        // 保留引用：Chrome 里 utterance 被 GC 会把正在播放的语音截断
        localUtter = u;
        u.onend = () => { localUtter = null; setPlayIcon(false); };
        u.onerror = () => { localUtter = null; setPlayIcon(false); };
        speechSynthesis.speak(u);
        return true;
      } catch (e) {
        setStatus("发音失败：" + (e.message || e));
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
  const TTS_CACHE_MAX = 24;

  function blobUrlOf(b64, type) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: type || "audio/mpeg" }));
  }

  function rememberAudio(key, objUrl) {
    ttsCache.set(key, objUrl);
    if (ttsCache.size > TTS_CACHE_MAX) {
      const oldest = ttsCache.keys().next().value;
      const dead = ttsCache.get(oldest);
      ttsCache.delete(oldest);
      setTimeout(() => { try { URL.revokeObjectURL(dead); } catch (e) {  } }, 8000);
    }
  }

  async function edgeAudioUrl(text, voice, lang) {
    const key = "edge|" + voice + "|" + lang + "|" + text;
    const hit = ttsCache.get(key);
    if (hit) {
      ttsCache.delete(key);
      ttsCache.set(key, hit);
      return hit;
    }
    const res = await send({ type: "edgeTts", text, voice, lang });
    if (!res || res.error || !res.b64) throw new Error((res && res.error) || "empty");
    const objUrl = blobUrlOf(res.b64, res.type || "audio/mpeg");
    rememberAudio(key, objUrl);
    return objUrl;
  }

  function apiReady() {
    return !!String(cfg.ttsModel || "").trim() && !!String(cfg.ttsVoice || "").trim();
  }

  function apiVoiceFor(lang) {
    const tag = String(lang || "").trim();
    const key = speechKeyOf(tag);
    if (key && key !== "en") {
      const map = (cfg.ttsVoiceLangs && typeof cfg.ttsVoiceLangs === "object") ? cfg.ttsVoiceLangs : {};
      const picked = String(map[key] || map[tag] || "").trim();
      if (picked) return picked;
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
      const objUrl = blobUrlOf(res.b64, res.type || "audio/mpeg");
      rememberAudio(key, objUrl);
      return objUrl;
    })().finally(() => { audioPending.delete(key); });
    audioPending.set(key, task);
    return task;
  }

  function prefetchSpeech(text) {
    if (running || explaining || chatBusy) return;
    if (curVoiceId() !== "api" || !apiReady()) return;
    const t = String(text || "").trim().slice(0, 300);
    if (!t || !/[A-Za-z]/.test(t)) return;
    for (const lang of ["en-GB", "en-US"]) {
      apiAudioUrl(t, lang).catch(() => {  });
    }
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
    curPlayer.btn.title = playing ? "暂停" : "播放";
    curPlayer.wrap.classList.toggle("is-playing", !!playing);
  }

  function setPlayerBusy(busy) {
    playerBusy = !!busy;
    if (!curPlayer) return;
    curPlayer.wrap.classList.toggle("is-loading", playerBusy);
    if (playerBusy) {
      curPlayer.btn.textContent = "…";
      curPlayer.btn.title = "正在取语音";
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
      curPlayer.time.textContent = "本机语音 · 无进度";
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
      curPlayer.time.textContent = dur ? fmtTime(pos) + " / " + fmtTime(dur) : "载入中…";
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
        '<button class="lt-pl-play" type="button" title="播放">▶</button>' +
        '<div class="lt-pl-bar" role="slider" aria-label="播放进度">' +
          '<div class="lt-pl-fill"></div><div class="lt-pl-dot"></div>' +
        '</div>' +
        '<span class="lt-pl-time">0:00 / 0:00</span>' +
        '<button class="lt-pl-rate" type="button" title="切换语速"></button>';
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
      if (speakLocal(sample, lastAccent) !== false) setPlayIcon(true);
      return;
    }

    const a = ensurePlayerAudio();

    if (a.src && playerText === sample) {
      if (a.paused || a.ended) {
        if (a.ended) { try { a.currentTime = 0; } catch (e) {  } }
        try { await a.play(); } catch (e) { setStatus("播放被浏览器拦下了，再点一次试试"); }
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
      await speak(sample, lastAccent, null, a);
    } catch (e) {  }
    setPlayerBusy(false);
    syncPlayerUI();
  }

  function cycleRate() {
    const i = RATES.findIndex((r) => Math.abs(r - ttsRate()) < 0.001);
    const next = RATES[(i + 1) % RATES.length];
    cfg.ttsRate = next;
    if (!isLocalVoice() && playerAudio) {
      try { playerAudio.playbackRate = next; } catch (e) {  }
    }
    if (curPlayer) curPlayer.rate.textContent = rateLabel(next);
    setStatus("语速 " + rateLabel(next).replace("×", " 倍"));
    try {
      chrome.storage.local.get("settings", (r) => {
        const s = Object.assign({}, (r && r.settings) || {}, { ttsRate: next });
        chrome.storage.local.set({ settings: s });
      });
    } catch (e) {  }

    if (isLocalVoice()) {
      const sample = (curView && curView.original) || "";
      const ss = window.speechSynthesis;
      if (sample && ss && ss.speaking) speakLocal(sample, lastAccent);
    }
  }

  function stopAudio() {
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
    if (lang === "en-GB") return uk || "en-GB-SoniaNeural";
    const key = speechKeyOf(lang);
    if (key && key !== "en") {
      const map = (cfg.edgeVoiceLangs && typeof cfg.edgeVoiceLangs === "object") ? cfg.edgeVoiceLangs : {};
      const picked = String(map[key] || "").trim();
      if (picked) return picked;
    }
    return us;
  }

  function ttsAttempts(text, lang, voiceId) {
    const v = voiceOf(voiceId);
    if (v.api) return apiReady() ? [{ api: true, name: v.name }] : [];
    if (v.id !== "edge") return [];
    return [{ edge: edgeVoiceFor(lang), name: v.name }];
  }

  let lastAccent = "en-US";

  async function speak(text, lang, btn, el) {
    const t = String(text || "").trim().slice(0, 300);
    if (!t) return;
    lastAccent = lang === "en-GB" ? "en-GB" : (lang || "en-US");
    const seq = ++speakSeq;
    if (btn) btn.classList.add("is-busy");

    if (el && el === playerAudio) {
      if (audioEl && !audioEl.paused) { try { audioEl.pause(); } catch (e) {  } }
    } else if (playerAudio && !playerAudio.paused) {
      try { playerAudio.pause(); } catch (e) {  }
    }

    const withRate = !isWordLike(t);
    try {
      const useId = curVoiceId();
      const v = voiceOf(useId);
      const want = v.name;
      if (useId !== "local") {
        const attempts = ttsAttempts(t, lang, useId);
        let failMsg = "";

        for (const c of attempts) {
          if (seq !== speakSeq) return;
          try {
            const url = c.api ? await apiAudioUrl(t, lastAccent) : await edgeAudioUrl(t, c.edge, lang);
            await playUrl(url, withRate, el);
            if (seq !== speakSeq) { try { (el || audioEl).pause(); } catch (e) {  } return; }
            return;
          } catch (e) {
            if (e && e.message && e.message !== "blocked") failMsg = String(e.message);

            if (el === playerAudio && e && e.message === "blocked") {
              setStatus("浏览器拦下了自动播放，再点一次 ▶ 就开始");
              return;
            }

          }
        }
        if (seq !== speakSeq) return;
        if (v.api) {
          setStatus(failMsg || (apiReady()
            ? "「" + want + "」没取到音频，已改用本机语音"
            : "「" + want + "」还没配置好发音模型或音色，已改用本机语音"));
        } else {
          setStatus("「" + want + "」没取到音频，已改用本机语音");
        }
      }
      if (seq === speakSeq) speakLocal(t, lang);
    } finally {
      if (btn && seq === speakSeq) btn.classList.remove("is-busy");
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
    try {
      chrome.storage.local.get("settings", (r) => {
        const s = Object.assign({}, (r && r.settings) || {}, {
          voiceId: id,
          speechSource: id === "local" ? "local" : "online"
        });
        chrome.storage.local.set({ settings: s });
      });
    } catch (e) {  }

    if (panel) {

      refreshPronLabels();

      syncPlayerPresence();
    }

    setStatus("音色已切到「" + voiceOf(id).name + "」，试听中…");
    const sample = curView && curView.original;
    if (sample) prefetchSpeech(sample);
    clearTimeout(voiceTryTimer);
    if (sample) voiceTryTimer = setTimeout(() => {
      voiceTryTimer = null;
      speak(sample, lastAccent, null);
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
      name.textContent = v.name;
      const hint = document.createElement("span");
      hint.className = "lt-vi-hint";
      let extra = "";
      if (v.api) {
        extra = apiReady() ? " · " + cfg.ttsModel
          : (!String(cfg.ttsModel || "").trim()
            ? " · 未配置模型，去设置页填写"
            : " · 未选音色，去设置页拉取音色列表");
      }
      hint.textContent = v.hint + extra;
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
    const label = btn.textContent.trim();
    const lang = label === "英音" ? "en-GB" : label === "美音" ? "en-US" : "";
    if (!lang) return;
    const card = btn.closest(".lt-src-card");
    const en = card && card.querySelector(".lt-src-en");
    const text = ((en && en.textContent) || (curView && curView.original) || "").trim();
    if (!text) return;

    if (curPlayer && !isWordLike(text) && !isLocalVoice()) {
      const a = ensurePlayerAudio();
      playerText = text;
      setPlayerBusy(true);

      Promise.resolve(speak(text, lang, btn, a)).catch(() => {}).then(() => {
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
    b.title = "发音音色：" + cur.name + "（点击切换）";
    const t = document.createElement("span");
    t.className = "lt-vt";
    t.textContent = cur.name;
    const caret = document.createElement("span");
    caret.className = "lt-vcaret";
    caret.textContent = "▾";
    b.appendChild(t);
    b.appendChild(caret);

    return b;
  }

  function buildPron() {
    const wrap = document.createElement("div");
    wrap.className = "lt-pron";
    const v = voiceOf(curVoiceId());
    const mk = (label, lang, title) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "lt-pron-btn";
      b.textContent = label;
      b.title = title;
      return b;
    };
    wrap.appendChild(mk("英音", "en-GB", "英式发音 · " + v.name));
    wrap.appendChild(mk("美音", "en-US", "美式发音 · " + v.name));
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
    label.textContent = "原文";
    head.appendChild(label);
    head.appendChild(buildPron());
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
      return;
    }

    for (const s of secs) {
      if (!s.title) {
        if (s.body) body.appendChild(buildSection("", s.body));
        continue;
      }

      body.appendChild(buildSection(s.title, s.body));
    }

    rearmHover(150);
  }

  function isWordLike(text) {
    const t = String(text || "").trim();
    return !/\s/.test(t) && /^[A-Za-z][A-Za-z'’-]{0,28}$/.test(t);
  }

  async function runExplain(text, fresh) {
    const seq = ++explainSeq;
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
    const sub = panel.querySelector(".lt-sub");
    const askInput = panel.querySelector(".lt-ask input");
    const askBtn = panel.querySelector(".lt-ask-btn");
    curView = { original: String(text).trim(), reply: "", history: [] };

    askInput.disabled = true;
    askBtn.disabled = true;

    showLoading(body);
    sub.textContent = "解析中";
    syncBack();

    explaining = true;
    cancelHover();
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
        sub.textContent = "生成中";
      }
      pendingText = partial;
      const viewText = pendingText.length > LIVE_RENDER_CAP
        ? pendingText.slice(0, LIVE_RENDER_CAP) + "\n…（流式预览已截断，完整内容见生成结果）"
        : pendingText;
      if (viewText === lastDrawn) return;
      const now = Date.now();
      if (now - lastDraw < 90) return;
      lastDraw = now;
      lastDrawn = viewText;
      if (streamMd) streamMd.innerHTML = mdToHtml(viewText);
    };
    const res = await streamAsk("explain", text, drawStream, {
      onRetry: () => {
        if (seq !== explainSeq || !panel) return;
        pendingText = "";
        lastDrawn = "";
        if (streamMd) streamMd.innerHTML = "";
        sub.textContent = "重试中";
      }
    });
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    if (seq !== explainSeq) return;
    explaining = false;
    if (!panel) return;

    if (res.error) {
      showError(body, "出错：" + res.error, () => runExplain(text, fresh));
      sub.textContent = "失败";
      return;
    }

    curView.reply = res.text || "";
    if (!curView.reply.trim()) {
      showError(body, "模型没有返回内容。请重试；若频繁出现，可在设置中调大输出长度上限。",
        () => runExplain(text, fresh));
      sub.textContent = secs + "s";
      return;
    }

    paintExplain(text, curView.reply);
    if (res.inputTruncated) appendNote(body, "原文超过 2000 字，只解析了前 2000 字。");
    if (res.truncated) appendNote(body, "输出达到长度上限，解析可能不完整；可调大 max_tokens 或缩短选段后重试。");
    sub.textContent = (res.cached ? "缓存 · " : "") + secs + "s";
    askInput.disabled = false;
    askBtn.disabled = false;
    prefetchSpeech(curView.original);
    rearmHover(150);
  }

  async function runSelectionTranslate(text) {
    navStack = [];
    clearSelection();
    const body = showPanel("译文");
    const askBar = panel.querySelector(".lt-ask");
    if (askBar) askBar.style.display = "none";
    showLoading(body);
    panel.querySelector(".lt-sub").textContent = "翻译中";

    const res = await send({ type: "translate", texts: [text], lang: cfg.targetLang, sourceLang: cfg.sourceLang, pageTitle: document.title || "" });
    if (!panel) return;
    if (res.error) { showError(body, "出错：" + res.error, () => runSelectionTranslate(text)); return; }
    const out = (res.results || [])[0];
    body.innerHTML = '<div class="lt-plain"></div>';
    body.firstChild.textContent = out || "（模型返回为空）";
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
    selBtn.title = "用本地模型解析（点击）";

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

      runExplain(text, !inPanel);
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

    const src = String(cfg.sourceLang || "英文").trim();
    if (src === "英文" || src === "英语") {
      const cjk = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) || []).length;
      const latin = (text.match(/[A-Za-z]/g) || []).length;
      if (!latin || cjk >= latin) { hideSelBtn(); return; }
    }

    const node = sel.anchorNode;
    const host = node && (node.nodeType === 1 ? node : node.parentElement);
    if (host && host.closest && host.closest(".lt-selbtn,.lt-pill,.lt-hoverdot,.lt-mini,.lt-chat")) { hideSelBtn(); return; }
    const inPanel = !!(host && host.closest && host.closest(".lt-explain"));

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
  let hoverDot = null;
  let hoverWord = "";
  let hoverInPanel = false;
  let hoverAt = { x: 0, y: 0 };

  let hoverSeen = false;

  let lastProbe = -Infinity;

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

    const text = node.nodeValue || "";
    const isW = (c) => /[A-Za-z'’-]/.test(c);
    let s = offset;
    let e = offset;
    while (s > 0 && isW(text[s - 1])) s--;
    while (e < text.length && isW(text[e])) e++;

    const w = text.slice(s, e).replace(/^['’-]+|['’-]+$/g, "");
    if (w.length < 2 || w.length > 28) return "";
    if (!/^[A-Za-z][A-Za-z'’-]*$/.test(w)) return "";
    return w;
  }

  let prefetchedWord = "";
  function prefetchQuick(w) {
    const t = String(w || "").trim();
    if (!t || t === prefetchedWord) return;
    prefetchedWord = t;
    try {
      send({ type: "quickLook", text: t, lang: cfg.targetLang })
        .then((r) => { if (r && !r.error) prefetchSpeech(t); })
        .catch(() => {  });
    } catch (e) {  }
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
    hoverTimer = null;
    hoverWord = "";
    hideDot();
  }

  let miniEl = null;
  let miniWord = "";
  let miniSeq = 0;
  let miniHideTimer = null;
  let miniCloseTimer = null;
  let miniFadeTimer = null;
  let miniExpire = null;
  let miniOver = false;
  let miniAudio = null;

  function miniAudioEl() {
    if (!miniAudio) {
      miniAudio = new Audio();
      miniAudio.preload = "auto";
    }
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
    tag.textContent = "记";
    row.appendChild(tag);
    const val = document.createElement("span");
    val.className = "lt-mini-hook-text";
    val.textContent = text;
    row.appendChild(val);
    return row;
  }

  async function openMini(word, x, y, inPanel) {
    hideMini();
    const seq = ++miniSeq;
    miniWord = word;

    const el = document.createElement("div");
    el.className = "lt-mini";

    const head = document.createElement("div");
    head.className = "lt-mini-head";
    const wEl = document.createElement("span");
    wEl.className = "lt-mini-word";
    wEl.textContent = word;
    head.appendChild(wEl);

    const pron = document.createElement("span");
    pron.className = "lt-mini-pron";
    const voice = voiceOf(curVoiceId());
    for (const [label, lang] of [["英", "en-GB"], ["美", "en-US"]]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "lt-mini-pron-btn";
      b.textContent = label;
      b.title = (lang === "en-GB" ? "英式发音 · " : "美式发音 · ") + voice.name;
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (audioEl) {
          try { audioEl.pause(); setPlayIcon(false); } catch (err) {  }
        }
        speak(word, lang, b, miniAudioEl());
      });
      pron.appendChild(b);
    }
    head.appendChild(pron);
    el.appendChild(head);

    const body = document.createElement("div");
    body.className = "lt-mini-body";
    const load = document.createElement("div");
    load.className = "lt-mini-loading";
    load.textContent = "查询中…";
    body.appendChild(load);
    el.appendChild(body);

    {
      const foot = document.createElement("div");
      foot.className = "lt-mini-foot";
      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "lt-mini-open";
      openBtn.textContent = "完整解析";
      openBtn.title = "在解析面板里打开「" + word + "」的完整解析";

      openBtn.addEventListener("mousedown", (e) => e.preventDefault());
      openBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        hideMini();

        runExplain(word, !inPanel);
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
      }, 1000);
    });

    document.documentElement.appendChild(el);
    miniEl = el;
    placeMini(el, x, y);
    miniExpire = setTimeout(() => { if (!miniOver) hideMini(); }, 9000);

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
      if (now - lastDraw < 80) return;
      lastDraw = now;
      if (paintMini(partial)) placeMini(el, x, y);
    });
    if (seq !== miniSeq || !miniEl) return;

    if (res.error || !String(res.text || "").trim()) {
      body.innerHTML = "";
      const err = document.createElement("div");
      err.className = "lt-mini-err";
      err.textContent = res.error ? "查询失败：" + String(res.error).slice(0, 36) : "没查到释义";
      body.appendChild(err);
      return;
    }
    if (!paintMini(res.text)) {
      const err = document.createElement("div");
      err.className = "lt-mini-err";
      err.textContent = "没查到释义";
      body.appendChild(err);
    }
    placeMini(el, x, y);
  }

  function hoverFire(word) {
    hoverTimer = null;
    hideDot();
    if (!word) return;

    if (!cfg.hoverExplain && !hoverInPanel) return;

    openMini(word, hoverAt.x, hoverAt.y, hoverInPanel);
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
    if (now - lastProbe < 60) return;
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

  let rearmTimer = null;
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

      if (!wasRunning) setStatus("已恢复原文");
    } else if (running) {
      setAborted(true);
    } else {

      runTranslate(cfg.mode);
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (sender && sender.id && sender.id !== chrome.runtime.id) return;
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
