// 扩展弹窗：翻译/恢复、模式、源/目标语言、音色、悬停开关、词卡自动发音开关。
// 弹窗只用到完整默认值中的一个子集
const DEFAULTS = {
  endpoint: LT_DEFAULTS.endpoint, model: LT_DEFAULTS.model,
  sourceLang: LT_DEFAULTS.sourceLang, targetLang: LT_DEFAULTS.targetLang,
  mode: LT_DEFAULTS.mode, hoverExplain: LT_DEFAULTS.hoverExplain,
  hoverSpeak: LT_DEFAULTS.hoverSpeak, voiceId: LT_DEFAULTS.voiceId,
  speechSource: LT_DEFAULTS.speechSource, uiLang: LT_DEFAULTS.uiLang
};

// 弹窗里几处设置开关共用的读改写：串行化，避免快速连续切换时两次 get
// 拿到同一份旧快照、后写的 set 覆盖先写的字段。
let popupSettingsChain = Promise.resolve();
function updateSettings(patch) {
  popupSettingsChain = popupSettingsChain.then(async () => {
    const got = await chrome.storage.local.get("settings");
    const s = Object.assign({}, DEFAULTS, got.settings || {}, patch);
    await chrome.storage.local.set({ settings: s });
  }).catch((e) => { console.warn("popup settings write failed", e); });
  return popupSettingsChain;
}

// 与设置页共用 i18n.js 的语言目录：值用规范中文名，源语言额外提供「自动检测」
const LANG_NAME_BY_KEY = {};
for (const r of LT_LANGS) LANG_NAME_BY_KEY[r[0]] = r[1];

function populateLangSelects() {
  const src = document.getElementById("sourceLang");
  const tgt = document.getElementById("targetLang");
  if (!src || !tgt) return;
  src.innerHTML = "";
  tgt.innerHTML = "";
  const add = (sel, value, text) => {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = text || value;
    sel.appendChild(opt);
  };
  add(src, "自动检测", ltT("源语言：{name}", { name: ltT("自动检测") }));
  for (const r of LT_LANGS) {
    add(src, r[1], ltT("源语言：{name}", { name: ltLangLabel(r[1]) }));
    add(tgt, r[1], ltT("目标：{name}", { name: ltLangLabel(r[1]) }));
  }
}

// 旧配置里的别名归一到目录名，口径与设置页一致，避免下拉框显示空值
function canonicalLang(name, isSource) {
  const raw = String(name || (isSource ? LT_DEFAULTS.sourceLang : LT_DEFAULTS.targetLang));
  if (isSource && raw === "自动检测") return raw;
  const key = ltLangKeyOf(raw);
  return (key && LANG_NAME_BY_KEY[key]) || raw;
}

let bgFailed = false;

async function load() {
  const res = await new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: "getSettings" }, (r) => {
        if (chrome.runtime.lastError) resolve({ error: true });
        else resolve(r || {});
      });
    } catch (e) {
      resolve({ error: true });
    }
  });
  if (res.error) {
    // 后台无响应时不要把模型/接口显示成「未设置」，给出可操作的恢复指引。
    bgFailed = true;
    setTabAvailable(false, ltT("扩展后台未响应。可到 chrome://extensions 点该扩展的「重新加载」，再刷新本页。"));
    document.getElementById("model").textContent = "—";
    document.getElementById("endpoint").textContent = "—";
    return {};
  }
  bgFailed = false;
  const s = Object.assign({}, DEFAULTS, res.settings || {});
  // 界面语言跟随设置；默认跟随浏览器
  ltSetLang(s.uiLang);
  ltApplyI18n(document);
  populateLangSelects();
  const source = canonicalLang(s.sourceLang, true);
  const target = canonicalLang(s.targetLang, false);
  s.sourceLang = source;
  s.targetLang = target;
  const srcSel = document.getElementById("sourceLang");
  const tgtSel = document.getElementById("targetLang");
  srcSel.value = source || "自动检测";
  tgtSel.value = target || "中文";
  // 存储值不在选项内时 select 会变空，回退到默认项
  if (srcSel.selectedIndex < 0) srcSel.value = "自动检测";
  if (tgtSel.selectedIndex < 0) tgtSel.value = "中文";
  // 归一结果写回，设置页与内容脚本读到的都是规范名
  const stored = res.settings || {};
  const migrated = {};
  if (source !== String(stored.sourceLang || "")) migrated.sourceLang = source;
  if (target !== String(stored.targetLang || "")) migrated.targetLang = target;
  if (Object.keys(migrated).length) {
    await chrome.storage.local.set({ settings: Object.assign({}, stored, migrated) });
  }
  document.getElementById("model").textContent = s.model || ltT("未设置");
  document.getElementById("endpoint").textContent = s.endpoint || ltT("未设置");
  document.getElementById("mode").value = s.mode || "dual";
  document.getElementById("voice").value = s.voiceId === "api" || s.voiceId === "local" ? s.voiceId : "edge";
  paintHover(!!s.hoverExplain);
  paintHoverSpeak(!!s.hoverSpeak);
  return s;
}

function paintHover(on) {
  const btn = document.getElementById("hover");
  btn.classList.toggle("on", on);
  btn.setAttribute("aria-pressed", on ? "true" : "false");
  document.getElementById("hoverLabel").textContent =
    ltT("页面悬停约 1 秒弹卡片：{state}", { state: on ? ltT("开") : ltT("关") });
}

function paintHoverSpeak(on) {
  const btn = document.getElementById("hoverSpeak");
  btn.classList.toggle("on", on);
  btn.setAttribute("aria-pressed", on ? "true" : "false");
  document.getElementById("hoverSpeakLabel").textContent =
    ltT("词卡自动发音：{state}", { state: on ? ltT("开") : ltT("关") });
}

function setTabAvailable(ok, msg) {
  const hint = document.getElementById("tabHint");
  const trBtn = document.getElementById("translate");
  const asBtn = document.getElementById("assistant");
  trBtn.disabled = !ok;
  asBtn.disabled = !ok;
  if (ok) {
    hint.style.display = "none";
    hint.textContent = "";
  } else {
    hint.style.display = "block";
    hint.textContent = msg || ltT("当前页面不支持注入（如浏览器内置页面），请切换到普通网页");
  }
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function tellTab(payload) {
  const tab = await activeTab();
  if (!tab?.id) return false;
  try {
    await chrome.tabs.sendMessage(tab.id, payload);
    setTabAvailable(true);
    return true;
  } catch (e) {
    setTabAvailable(false);
    return false;
  }
}

let pageTranslated = false;
function paintTranslate() {
  const btn = document.getElementById("translate");
  // 只改按钮里的文案节点，保留 span 供 ltApplyI18n() 后续切语言使用
  const label = btn.querySelector("span[data-i18n]");
  if (label) label.textContent = pageTranslated ? ltT("恢复原文") : ltT("翻译本页");
  else btn.textContent = pageTranslated ? ltT("恢复原文") : ltT("翻译本页");
  btn.title = pageTranslated
    ? ltT("撤销本页译文，恢复原文")
    : ltT("整页一次性译完，进度条点一下可中途停止");
}

async function refreshState() {
  const tab = await activeTab();
  pageTranslated = false;
  if (tab?.id) {
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { type: "queryPageState" });
      pageTranslated = !!(res && res.translated);
      setTabAvailable(true);
    } catch (e) {
      setTabAvailable(false);
    }
  }
  paintTranslate();
}

document.getElementById("translate").addEventListener("click", async () => {
  const mode = document.getElementById("mode").value;
  await updateSettings({ mode });
  const ok = await tellTab({ type: "toggleTranslate", mode });
  if (ok) window.close();
});

document.getElementById("assistant").addEventListener("click", async () => {
  // 发送失败时不关窗，让用户能看到提示重试
  const ok = await tellTab({ type: "openAssistant" });
  if (ok) window.close();
});

document.getElementById("mode").addEventListener("change", async (e) => {
  await updateSettings({ mode: e.target.value });

  await tellTab({ type: "applyMode", mode: e.target.value });
});

document.getElementById("voice").addEventListener("change", async (e) => {
  const voiceId = e.target.value;
  await updateSettings({
    voiceId,
    speechSource: voiceId === "local" ? "local" : "online"
  });
});

document.getElementById("sourceLang").addEventListener("change", async (e) => {
  await updateSettings({ sourceLang: e.target.value });
});

document.getElementById("targetLang").addEventListener("change", async (e) => {
  await updateSettings({ targetLang: e.target.value });
});

// 与设置页的「⇄」同口径；自动检测不能换成目标语言，只能展开成具体语言
document.getElementById("swapLang").addEventListener("click", async () => {
  const src = document.getElementById("sourceLang");
  const tgt = document.getElementById("targetLang");
  const curSrc = src.value;
  const curTgt = tgt.value;
  if (curSrc === "自动检测") {
    src.value = curTgt === "繁体中文" ? "中文" : curTgt;
    tgt.value = curTgt === "中文" || curTgt === "繁体中文" ? "英文" : "中文";
  } else if (Array.from(tgt.options).some((o) => o.value === curSrc) &&
             Array.from(src.options).some((o) => o.value === curTgt)) {
    src.value = curTgt;
    tgt.value = curSrc;
  } else {
    return;
  }
  await updateSettings({ sourceLang: src.value, targetLang: tgt.value });
});

document.getElementById("hover").addEventListener("click", async () => {
  // 在同一个串行任务里读当前值再翻转，避免连点时两次都读到 old=false。
  let on = false;
  popupSettingsChain = popupSettingsChain.then(async () => {
    const got = await chrome.storage.local.get("settings");
    on = !(got.settings && got.settings.hoverExplain);
    const s = Object.assign({}, DEFAULTS, got.settings || {}, { hoverExplain: on });
    await chrome.storage.local.set({ settings: s });
  });
  await popupSettingsChain;
  paintHover(on);
});

document.getElementById("hoverSpeak").addEventListener("click", async () => {
  // 与悬停开关同一串行链：连点时每次都能读到上一次写入的值再翻转。
  let on = false;
  popupSettingsChain = popupSettingsChain.then(async () => {
    const got = await chrome.storage.local.get("settings");
    on = !(got.settings && got.settings.hoverSpeak);
    const s = Object.assign({}, DEFAULTS, got.settings || {}, { hoverSpeak: on });
    await chrome.storage.local.set({ settings: s });
  });
  await popupSettingsChain;
  paintHoverSpeak(on);
});

document.getElementById("openOptions").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

// 设置页改了界面语言或翻译语言就把弹窗重画一次，不用关掉重开，两边始终同步
try {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.settings) return;
    const next = changes.settings.newValue || {};
    const prev = changes.settings.oldValue || {};
    const watched = ["uiLang", "sourceLang", "targetLang"];
    if (!watched.some((k) => String(next[k] || "") !== String(prev[k] || ""))) return;
    load().then(() => { if (!bgFailed) refreshState(); });
  });
} catch (e) { }

load().then(() => { if (!bgFailed) refreshState(); });
