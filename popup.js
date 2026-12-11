// 弹窗只用到完整默认值中的一个子集；保持原来的写入字段集合不变
const DEFAULTS = {
  endpoint: LT_DEFAULTS.endpoint, model: LT_DEFAULTS.model,
  sourceLang: LT_DEFAULTS.sourceLang, targetLang: LT_DEFAULTS.targetLang,
  mode: LT_DEFAULTS.mode, hoverExplain: LT_DEFAULTS.hoverExplain,
  hoverSpeak: LT_DEFAULTS.hoverSpeak, voiceId: LT_DEFAULTS.voiceId,
  speechSource: LT_DEFAULTS.speechSource, uiLang: LT_DEFAULTS.uiLang
};

// 弹窗里几处设置开关共用的读改写，字段合并顺序与原来逐处手写时一致
async function updateSettings(patch) {
  const got = await chrome.storage.local.get("settings");
  const s = Object.assign({}, DEFAULTS, got.settings || {}, patch);
  await chrome.storage.local.set({ settings: s });
}

async function load() {
  const res = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "getSettings" }, (r) => resolve(r || {}));
  });
  const s = Object.assign({}, DEFAULTS, res.settings || {});
  // 界面语言跟随设置；默认跟随浏览器
  ltSetLang(s.uiLang);
  ltApplyI18n(document);
  document.getElementById("langPair").textContent =
    ltLangLabel(s.sourceLang || "英文") + " → " + ltLangLabel(s.targetLang || "中文");
  document.getElementById("model").textContent = s.model || ltT("未设置");
  document.getElementById("endpoint").textContent = s.endpoint || ltT("未设置");
  document.getElementById("mode").value = s.mode || "dual";
  document.getElementById("voice").value = s.voiceId === "api" || s.voiceId === "local" ? s.voiceId : "edge";
  paintHover(!!s.hoverExplain);
  return s;
}

function paintHover(on) {
  const btn = document.getElementById("hover");
  btn.classList.toggle("on", on);
  btn.setAttribute("aria-pressed", on ? "true" : "false");
  document.getElementById("hoverLabel").textContent =
    ltT("页面悬停约 1 秒弹卡片：{state}", { state: on ? ltT("开") : ltT("关") });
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
  await tellTab({ type: "toggleTranslate", mode });
  window.close();
});

document.getElementById("assistant").addEventListener("click", async () => {
  await tellTab({ type: "openAssistant" });
  window.close();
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

document.getElementById("hover").addEventListener("click", async () => {
  const got = await chrome.storage.local.get("settings");
  const on = !(got.settings && got.settings.hoverExplain);
  await updateSettings({ hoverExplain: on });
  paintHover(on);
});

document.getElementById("openOptions").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

// 界面语言改了就把弹窗重画一次，不用关掉重开
try {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.settings) return;
    const next = changes.settings.newValue || {};
    const prev = changes.settings.oldValue || {};
    if (String(next.uiLang || "") === String(prev.uiLang || "")) return;
    load().then(() => refreshState());
  });
} catch (e) { }

load().then(() => refreshState());
