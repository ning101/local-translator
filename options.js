const FIELDS = ["endpoint", "model", "apiKey", "sourceLang", "targetLang", "chunkChars",
  "concurrency", "maxTokens", "temperature", "timeoutMs", "extraRule", "selectionButton",
  "hoverExplain", "voiceId", "ttsRate", "ttsEndpoint", "ttsModel", "ttsVoice", "ttsVoiceUK",
  "ttsApiKey"];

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
  voiceId: "edge-warm",
  ttsRate: 1,
  ttsEndpoint: "",
  ttsModel: "",
  ttsVoice: "alloy",
  ttsVoiceUK: "",
  ttsApiKey: "",
  mode: "dual"
};

function $(id) { return document.getElementById(id); }

function status(text, isErr) {
  const el = $("status");
  el.textContent = text;
  el.className = isErr ? "err" : "";
}

function voiceTip(text, isErr) {
  const el = $("voiceTip");
  el.textContent = text;
  el.style.color = isErr ? "#b3261e" : "#1a6b3c";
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
  return out;
}

async function save() {
  const cur = await chrome.storage.local.get("settings");
  const picked = collect();

  picked.speechSource = picked.voiceId === "local" ? "local" : "online";
  const merged = Object.assign({}, DEFAULTS, cur.settings || {}, picked);
  await chrome.storage.local.set({ settings: merged });
  status("已保存");
  return merged;
}

function fillVoiceSelect(selId, inputId, voices, allowEmpty, autoFill) {
  const sel = $(selId);
  const inp = $(inputId);
  sel.innerHTML = "";
  if (allowEmpty) {
    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = "（与默认音色相同）";
    sel.appendChild(empty);
  }
  for (const v of voices) {
    const opt = document.createElement("option");
    opt.value = v;
    opt.textContent = v;
    sel.appendChild(opt);
  }

  const cur = inp.value.trim();
  if (cur) {
    if (voices.includes(cur)) sel.value = cur;
    else sel.selectedIndex = -1;
  } else if (allowEmpty) {
    sel.value = "";
  } else {
    sel.value = voices[0] || "";
    if (autoFill) inp.value = sel.value;
  }
  sel.style.display = "block";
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

  fillVoiceSelect("ttsVoiceList", "ttsVoice", voices, false, true);
  fillVoiceSelect("ttsVoiceUKList", "ttsVoiceUK", voices, true, false);

  if (res.source === "builtin") {
    voiceTip("接口未提供音色列表（" + (res.error || "无返回") +
      "），已填入 OpenAI 常用音色，可手动修改", true);
  } else {
    voiceTip("已拉取 " + voices.length + " 个音色，选中后会自动填入输入框");
  }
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

$("save").addEventListener("click", save);
$("test").addEventListener("click", test);
$("fetchModels").addEventListener("click", fetchModels);
$("fetchVoices").addEventListener("click", fetchVoices);
$("clear").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "clearCache" }, () => status("缓存已清空"));
});
$("modelList").addEventListener("change", (e) => { $("model").value = e.target.value; });
$("ttsVoiceList").addEventListener("change", (e) => { $("ttsVoice").value = e.target.value; });
$("ttsVoiceUKList").addEventListener("change", (e) => { $("ttsVoiceUK").value = e.target.value; });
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

const SAMPLE = "Beautiful morning, isn't it?";

const VOICE_NAMES = {
  "edge-warm": "Edge 温和", "edge-deep": "Edge 播音",
  api: "接口发音", local: "本机语音"
};

const EDGE_VOICES = {
  "edge-warm": { gb: "en-GB-LibbyNeural", us: "en-US-JennyNeural" },
  "edge-deep": { gb: "en-GB-ThomasNeural", us: "en-US-AndrewNeural" }
};

function previewTip(text, isErr) {
  const el = $("previewTip");
  el.textContent = text;
  el.style.color = isErr ? "#b3261e" : "#1a6b3c";
}

async function preview(lang) {
  let voiceId = $("voiceId").value || "edge-warm";
  if (!VOICE_NAMES[voiceId]) voiceId = "edge-warm";
  const rate = Number($("ttsRate").value) || 1;
  previewTip("试听中…");

  if (voiceId === "api") {
    if (!$("ttsModel").value.trim()) {
      previewTip("先填写下面的发音模型（如 tts-1 / gpt-4o-mini-tts）", true);
      return;
    }
    const res = await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { type: "apiTts", text: SAMPLE, lang, settings: collect() },
        (r) => resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : (r || {}))
      );
    });
    if (res.error || !res.b64) {
      previewTip("接口发音没取到音频：" + (res.error || "空音频"), true);
      return;
    }
    const bin = atob(res.b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const objUrl = URL.createObjectURL(new Blob([bytes], { type: res.type || "audio/mpeg" }));
    try {
      const a = new Audio(objUrl);
      a.playbackRate = rate;
      await a.play();
      const uk = $("ttsVoiceUK").value.trim();
      const voice = lang === "en-GB" && uk ? uk : ($("ttsVoice").value.trim() || "alloy");
      previewTip("已播放：" + (lang === "en-GB" ? "英音" : "美音") + " · 接口发音 · " +
        voice + " · " + rate + "×");
    } catch (e) {
      previewTip("播放失败：" + (e.message || e), true);
    } finally {
      setTimeout(() => { try { URL.revokeObjectURL(objUrl); } catch (e) {  } }, 3000);
    }
    return;
  }

  if (EDGE_VOICES[voiceId] && !/ Edg\//.test(navigator.userAgent || "")) {
    previewTip("Edge 音色需要 Microsoft Edge 浏览器（Chrome 会被微软拒），面板里会自动改用本机语音", true);
    return;
  }

  if (voiceId === "local") {
    if (!window.speechSynthesis) { previewTip("这个浏览器不支持本机语音", true); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(SAMPLE);
    u.lang = lang;
    u.rate = rate;
    speechSynthesis.speak(u);
    previewTip("本机语音（离线）" +
      (lang === "en-GB" ? " · 系统没有英音时会用美音" : ""));
    return;
  }

  const text = SAMPLE;

  const edge = EDGE_VOICES[voiceId];
  const res = await new Promise((resolve) => {
    const msg = { type: "edgeTts", text, voice: edge[lang === "en-GB" ? "gb" : "us"], lang };
    chrome.runtime.sendMessage(msg, (r) => {
      resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : (r || {}));
    });
  });
  if (res.error || !res.b64) {
    previewTip("没取到音频：" + (res.error || "空音频") + "（面板里会自动换源）", true);
    return;
  }
  const bin = atob(res.b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const objUrl = URL.createObjectURL(new Blob([bytes], { type: res.type || "audio/mpeg" }));
  try {
    const a = new Audio(objUrl);
    a.playbackRate = rate;
    await a.play();
    previewTip("已播放：" + (lang === "en-GB" ? "英音" : "美音") + " · " +
      (VOICE_NAMES[voiceId] || voiceId) + " · " + rate + "×" +
      (edge ? "（神经音色，首次要等约 1 秒）" : ""));
  } catch (e) {
    previewTip("播放失败：" + (e.message || e), true);
  } finally {
    setTimeout(() => { try { URL.revokeObjectURL(objUrl); } catch (e) {  } }, 3000);
  }
}

$("previewUK").addEventListener("click", () => preview("en-GB"));
$("previewUS").addEventListener("click", () => preview("en-US"));

load();
