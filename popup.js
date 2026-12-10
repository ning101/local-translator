const DEFAULTS = { endpoint: "", model: "", sourceLang: "英文", targetLang: "中文", mode: "dual", hoverExplain: false, voiceId: "edge", speechSource: "online" };

async function load() {
  const res = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "getSettings" }, (r) => resolve(r || {}));
  });
  const s = Object.assign({}, DEFAULTS, res.settings || {});
  document.getElementById("langPair").textContent = (s.sourceLang || "英文") + " → " + (s.targetLang || "中文");
  document.getElementById("model").textContent = s.model || "未设置";
  document.getElementById("endpoint").textContent = s.endpoint || "未设置";
  document.getElementById("mode").value = s.mode || "dual";
  document.getElementById("voice").value = s.voiceId === "api" || s.voiceId === "local" ? s.voiceId : "edge";
  paintHover(!!s.hoverExplain);
  return s;
}

function paintHover(on) {
  const btn = document.getElementById("hover");
  btn.classList.toggle("on", on);
  document.getElementById("hoverLabel").textContent = "页面悬停约 1 秒弹卡片：" + (on ? "开" : "关");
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
    hint.textContent = msg || "当前页面不支持注入（如浏览器内置页面），请切换到普通网页";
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
  btn.textContent = pageTranslated ? "恢复原文" : "翻译本页";
  btn.title = pageTranslated
    ? "撤销本页译文，恢复原文"
    : "整页一次性译完，进度条点一下可中途停止";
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
  const got = await chrome.storage.local.get("settings");
  const s = Object.assign({}, DEFAULTS, got.settings || {}, { mode });
  await chrome.storage.local.set({ settings: s });
  await tellTab({ type: "toggleTranslate", mode });
  window.close();
});

document.getElementById("assistant").addEventListener("click", async () => {
  await tellTab({ type: "openAssistant" });
  window.close();
});

document.getElementById("mode").addEventListener("change", async (e) => {
  const got = await chrome.storage.local.get("settings");
  const s = Object.assign({}, DEFAULTS, got.settings || {}, { mode: e.target.value });
  await chrome.storage.local.set({ settings: s });

  await tellTab({ type: "applyMode", mode: e.target.value });
});

document.getElementById("voice").addEventListener("change", async (e) => {
  const got = await chrome.storage.local.get("settings");
  const voiceId = e.target.value;
  const s = Object.assign({}, DEFAULTS, got.settings || {}, {
    voiceId,
    speechSource: voiceId === "local" ? "local" : "online"
  });
  await chrome.storage.local.set({ settings: s });
});

document.getElementById("hover").addEventListener("click", async () => {
  const got = await chrome.storage.local.get("settings");
  const s = Object.assign({}, DEFAULTS, got.settings || {});
  s.hoverExplain = !s.hoverExplain;
  await chrome.storage.local.set({ settings: s });
  paintHover(s.hoverExplain);
});

document.getElementById("openOptions").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

load();
refreshState();
