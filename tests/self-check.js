#!/usr/bin/env node
"use strict";

// 零依赖自检：用 node:vm 在模拟浏览器环境里加载扩展脚本，
// 覆盖纯逻辑与一条 mock 模型服务的端到端翻译流程。
// 运行：node tests/self-check.js

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const http = require("http");
const assert = require("assert");

const ROOT = path.resolve(__dirname, "..");
const results = [];

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, err: e });
  }
}

function section(name) {
  console.log("\n== " + name + " ==");
}

function read(file) {
  // 统一换行符为 LF：仓库提交的是 LF，但 Windows 上 core.autocrlf=true
  // 会把工作区检出成 CRLF，导致下方按 "\n" 拼接的导出锚点匹配失败。
  return fs.readFileSync(path.join(ROOT, file), "utf8").replace(/\r\n/g, "\n");
}

function run(code, ctx, file) {
  vm.runInContext(code, ctx, { filename: file });
}

// ---- 最小 DOM ----

function makeEl(tag) {
  const el = {
    tagName: String(tag || "div").toUpperCase(),
    nodeType: 1,
    style: {
      setProperty() {},
      removeProperty() {},
      getPropertyValue() { return ""; }
    },
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    attributes: [],
    childNodes: [],
    children: [],
    options: [],
    value: "",
    checked: false,
    disabled: false,
    hidden: false,
    type: "",
    title: "",
    placeholder: "",
    textContent: "",
    isConnected: true,
    offsetWidth: 0,
    offsetHeight: 0,
    scrollTop: 0,
    scrollHeight: 0,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    appendChild(c) {
      this.children.push(c);
      if (this.tagName === "SELECT") this.options.push(c);
      return c;
    },
    insertBefore(c) { return this.appendChild(c); },
    insertAdjacentElement() {},
    remove() {},
    removeAttribute() {},
    setAttribute(k, v) { this.attributes.push([k, v]); },
    getAttribute(k) {
      const hit = this.attributes.find((a) => a[0] === k);
      return hit ? hit[1] : null;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    matches() { return false; },
    contains() { return false; },
    focus() {},
    scrollIntoView() {},
    cloneNode() { return makeEl(tag); },
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    }
  };
  let html = "";
  Object.defineProperty(el, "innerHTML", {
    get() { return html; },
    set(v) {
      html = String(v);
      if (el.tagName === "SELECT") el.options = [];
    }
  });
  return el;
}

function makeDocument() {
  const byId = new Map();
  const doc = {
    title: "Test page",
    documentElement: makeEl("html"),
    body: makeEl("body"),
    addEventListener() {},
    removeEventListener() {},
    createElement(t) { return makeEl(t); },
    createTextNode(t) { return { nodeType: 3, nodeValue: t, textContent: t }; },
    getElementById(id) {
      if (!byId.has(id)) byId.set(id, makeEl("input"));
      return byId.get(id);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    caretRangeFromPoint() { return null; },
    elementFromPoint() { return null; }
  };
  return doc;
}

function makeChrome(store) {
  const listeners = () => ({ addListener() {}, removeListener() {}, hasListener() { return false; } });
  const state = store || {};
  return {
    storage: {
      local: {
        get(keys, cb) {
          const out = {};
          if (typeof keys === "string") {
            if (keys in state) out[keys] = state[keys];
          } else if (Array.isArray(keys)) {
            for (const k of keys) if (k in state) out[k] = state[k];
          } else if (keys && typeof keys === "object") {
            for (const k of Object.keys(keys)) out[k] = k in state ? state[k] : keys[k];
          }
          if (cb) cb(out);
          return Promise.resolve(out);
        },
        set(obj, cb) {
          Object.assign(state, obj);
          if (cb) cb();
          return Promise.resolve();
        },
        remove(keys, cb) {
          for (const k of [].concat(keys)) delete state[k];
          if (cb) cb();
          return Promise.resolve();
        }
      },
      onChanged: listeners()
    },
    runtime: {
      id: "test-extension",
      getURL(p) { return "chrome-extension://test-extension/" + p; },
      sendMessage(msg, cb) {
        const res = msg && msg.type === "getSettings"
          ? { settings: Object.assign({}, state.settings || {}) }
          : {};
        if (cb) cb(res);
        return Promise.resolve(res);
      },
      connect() { throw new Error("ports are not available in self-check"); },
      onMessage: listeners(),
      onConnect: listeners(),
      onInstalled: listeners(),
      onStartup: listeners(),
      lastError: null,
      openOptionsPage() {}
    },
    declarativeNetRequest: { updateDynamicRules() { return Promise.resolve(); } },
    contextMenus: {
      removeAll(cb) { if (cb) cb(); },
      create(o, cb) { if (cb) cb(); },
      update() {},
      onClicked: listeners()
    },
    tabs: {
      query() { return Promise.resolve([]); },
      sendMessage() { return Promise.resolve(); },
      get() { return Promise.resolve(null); },
      onActivated: listeners(),
      onUpdated: listeners()
    },
    commands: { onCommand: listeners() }
  };
}

function makeContext(opts) {
  const o = opts || {};
  const ctx = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    fetch,
    URL,
    URLSearchParams,
    AbortController,
    AbortSignal,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    ArrayBuffer,
    DataView,
    Blob,
    crypto: globalThis.crypto,
    atob: (s) => Buffer.from(s, "base64").toString("binary"),
    btoa: (s) => Buffer.from(s, "binary").toString("base64"),
    Intl,
    performance: { now: () => Date.now() },
    indexedDB: undefined,
    WebSocket: globalThis.WebSocket,
    importScripts() {},
    chrome: makeChrome(o.store),
    document: makeDocument(),
    navigator: { language: "zh-CN", languages: ["zh-CN", "en"], userAgent: "node-self-check" },
    location: { href: "https://example.com/page", host: "example.com" },
    addEventListener() {},
    removeEventListener() {},
    innerWidth: 1200,
    innerHeight: 800,
    getSelection() {
      return {
        rangeCount: 0,
        isCollapsed: true,
        collapseToEnd() {},
        empty() {}
      };
    },
    requestAnimationFrame(fn) { return setTimeout(fn, 0); },
    cancelAnimationFrame(id) { clearTimeout(id); },
    requestIdleCallback(fn) { return setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 0 }), 0); },
    cancelIdleCallback(id) { clearTimeout(id); },
    Audio: class {
      constructor() { this.src = ""; this.paused = true; }
      addEventListener() {}
      removeEventListener() {}
      play() { return Promise.resolve(); }
      pause() {}
      removeAttribute() {}
    },
    AudioContext: undefined,
    SpeechSynthesisUtterance: class {
      constructor(text) { this.text = text; }
    },
    speechSynthesis: {
      speaking: false,
      paused: false,
      getVoices() { return []; },
      addEventListener() {},
      removeEventListener() {},
      cancel() {},
      speak() {}
    }
  };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  return ctx;
}

function loadI18n(ctx) {
  run(read("i18n.js"), ctx, "i18n.js");
}

function loadBackground(store) {
  const ctx = makeContext({ store });
  loadI18n(ctx);
  run(read("edge-tts.js"), ctx, "edge-tts.js");
  run(read("background.js"), ctx, "background.js");
  return ctx;
}

function loadContent(store) {
  const ctx = makeContext({ store });
  loadI18n(ctx);
  run(read("edge-tts.js"), ctx, "edge-tts.js");
  let src = read("content.js");
  const marker = "  reportPageState();\n})();";
  if (src.indexOf(marker) < 0) throw new Error("content.js export marker not found");
  src = src.replace(
    marker,
    "  globalThis.__ltContent = {" +
      " mdToHtml, splitSections, escapeHtml, mdInline, speechTagFor, speechKeyOf," +
      " isWordLike, langDefOf, detectScript, matchesScript, countScript," +
      " localBaseName, pronChoicesForTag, shortLangName, makeStreamScope," +
      " decideParallel, stepDown429, deepCollectWanted, skipMarked, pageNotranslate };\n" +
      marker
  );
  run(src, ctx, "content.js");
  return ctx;
}

function loadPopup(store) {
  const ctx = makeContext({ store });
  run(read("i18n.js"), ctx, "i18n.js");
  run(read("popup.js"), ctx, "popup.js");
  run(
    "\nglobalThis.__ltPopup = { updateSettings, LANG_NAME_BY_KEY," +
    " LT_DEFAULTS: DEFAULTS };\n",
    ctx, "popup.js"
  );
  return ctx;
}

function loadOptions(store) {
  const ctx = makeContext({ store });
  loadI18n(ctx);
  let src = read("options.js");
  const marker = "\nload();\n";
  if (src.slice(-marker.length) !== marker) throw new Error("options.js export marker not found");
  src = src.slice(0, -marker.length) +
    "\nglobalThis.__ltOptions = {" +
    " voiceAccent, voiceLangKey, canonicalLang, apiSplit, availableLangKeys," +
    " langKeyOfName, sampleFor," +
    " setApiVoices: (list) => { apiVoices = list; }," +
    " save, withBusy, busyWrapped, __defaults: () => DEFAULTS };\n" +
    marker;
  run(src, ctx, "options.js");
  return ctx;
}

// ---- mock 模型服务 ----

function readBody(req) {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => resolve(body));
  });
}

function fakeReply(prompt) {
  const lines = String(prompt || "").split("\n");
  const body = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!/^@\d+\s/.test(lines[i])) break;
    body.unshift(lines[i]);
  }
  return body.map((line) => {
    const m = /^@(\d+)\s+(.*)$/.exec(line);
    const text = m[2];
    const zh = { Hello: "你好", World: "世界" }[text] || ("译:" + text);
    return "@" + m[1] + " " + zh;
  }).join("\n");
}

function writeSse(res, text) {
  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache" });
  const mid = Math.max(1, Math.floor(text.length / 2));
  for (const part of [text.slice(0, mid), text.slice(mid)]) {
    if (!part) continue;
    res.write("data: " + JSON.stringify({ choices: [{ delta: { content: part } }] }) + "\n\n");
  }
  res.write("data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "\n\n");
  res.write("data: [DONE]\n\n");
  res.end();
}

async function withServer(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try {
    return await fn(port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function settingsFor(port) {
  return {
    endpoint: "http://127.0.0.1:" + port + "/v1",
    model: "mock-model",
    apiKey: "",
    maxTokens: 4096,
    temperature: 0,
    timeoutMs: 15000,
    streamMode: "auto",
    chunkChars: 6000,
    concurrency: 1,
    sourceLang: "英文",
    targetLang: "中文",
    extraRule: "",
    uiLang: "zh"
  };
}

// ---- 断言辅助 ----

function eq(actual, expected, msg) {
  if (msg === undefined) assert.deepEqual(actual, expected);
  else assert.deepEqual(actual, expected, msg);
}

function ok(value, msg) {
  assert.ok(value, msg);
}

// =====================================================================

(async function main() {
  section("i18n");

  {
    const ctx = makeContext();
    loadI18n(ctx);
    await test("中英文案与占位符", () => {
      eq(ctx.ltLang("auto"), "zh");
      eq(ctx.ltT("保存"), "保存");
      eq(ctx.ltSetLang("en"), "en");
      eq(ctx.ltT("保存"), "Save");
      eq(ctx.ltT("已停止（成功 {ok} 段）", { ok: 3 }), "Stopped (3 blocks translated)");
      eq(ctx.ltT("不存在的文案"), "不存在的文案");
      eq(ctx.ltLangLabel("日文"), "Japanese");
      eq(ctx.ltLangShort("繁体中文"), "ZH-T");
      ctx.ltSetLang("zh");
      eq(ctx.ltLangShort("繁体中文"), "繁");
    });

    // 新增文案最容易只写中文原文，这里按源码扫一遍：用到的中文 key 必须有英文译文，
    // 且中英文的 {占位符} 集合一致（否则英文界面会漏掉变量或露出 {x}）
    await test("源码里的中文文案都有英文译文且占位符一致", () => {
      const en = ctx.LT_EN;
      const re = /lt(?:T|Text)\(\s*(?:[A-Za-z_$][\w$.]*(?:\[[^\]]*\])?\s*,\s*)?"((?:[^"\\]|\\.)+)"/g;
      const missing = [];
      for (const f of ["background.js", "content.js", "options.js", "popup.js"]) {
        const src = read(f);
        let m;
        while ((m = re.exec(src))) {
          const key = m[1];
          if (!/[\u4e00-\u9fff]/.test(key)) continue;
          if (Object.prototype.hasOwnProperty.call(en, key)) continue;
          if (missing.indexOf(key) < 0) missing.push(key);
        }
      }
      eq(missing.join(" / "), "");
      const gaps = [];
      for (const key of Object.keys(en)) {
        const a = (key.match(/\{[a-zA-Z0-9_]+\}/g) || []).sort().join(",");
        const b = (String(en[key]).match(/\{[a-zA-Z0-9_]+\}/g) || []).sort().join(",");
        if (a !== b) gaps.push(key);
      }
      eq(gaps.join(" / "), "");
    });
  }

  section("background 纯逻辑");

  {
    const ctx = loadBackground({ settings: {} });

    await test("apiUrls 归一化", () => {
      eq(ctx.apiUrls("http://localhost:1234/v1"), {
        root: "http://localhost:1234/v1",
        chat: "http://localhost:1234/v1/chat/completions",
        models: "http://localhost:1234/v1/models",
        speech: "http://localhost:1234/v1/audio/speech"
      });
      eq(ctx.apiUrls("http://localhost:1234").chat, "http://localhost:1234/v1/chat/completions");
      eq(ctx.apiUrls("http://localhost:1234/api/v3").chat, "http://localhost:1234/api/v3/chat/completions");
      eq(ctx.apiUrls("https://x.test/v1/chat/completions").speech, "https://x.test/v1/audio/speech");
      eq(ctx.apiUrls("https://x.test/v1/audio/speech").models, "https://x.test/v1/models");
      eq(ctx.apiUrls("https://x.test/v1/?a=1").chat, "https://x.test/v1/chat/completions?a=1");
      eq(ctx.apiUrls(""), { root: "", chat: "", models: "", speech: "" });
    });

    await test("cacheKey 去重与分隔符转义", async () => {
      const a = await ctx.cacheKey("tr6|", ["a|b"]);
      const b = await ctx.cacheKey("tr6|", ["a|b"]);
      const c = await ctx.cacheKey("tr6|", ["a", "b"]);
      eq(a, b);
      ok(a !== c, "分隔符必须转义，避免不同输入共用缓存键");
    });

    // 测试环境没有 indexedDB，这里验证内存层的语义：读写、TTL 过期、容量上限
    await test("缓存：内存层读写 / TTL / 容量上限", async () => {
      const c = loadBackground({ settings: {} });
      let fake = 1700000000000;
      c.__fakeNow = fake;
      run("const __realNow = Date.now; Date.now = () => globalThis.__fakeNow;", c, "test-clock");
      const tick = (ms) => { fake += ms; c.__fakeNow = fake; };
      try {
        const g = async (k) => (await c.cacheGetMany([k]))[0];
        await c.cacheSet("k1", "v1", "tr");
        eq(await g("k1"), "v1");
        eq(await g("missing"), null);

        // tr 的 TTL 是 30 天：29 天后还在，31 天后过期
        tick(29 * 24 * 3600 * 1000);
        eq(await g("k1"), "v1");
        tick(2 * 24 * 3600 * 1000);
        eq(await g("k1"), null);

        // 解析类缓存 14 天过期
        await c.cacheSet("k2", "v2", "exp");
        tick(15 * 24 * 3600 * 1000);
        eq(await g("k2"), null);

        // 超过内存层上限后淘汰最旧的键
        for (let i = 0; i < 2100; i++) await c.cacheSet("bulk" + i, "x", "tr");
        eq(await g("bulk0"), null);
        eq(await g("bulk2099"), "x");
      } finally {
        run("Date.now = __realNow;", c, "test-clock");
      }
    });

    await test("parseMarked 各种标记", () => {
      eq(ctx.parseMarked("@1 Hello\n@2 World", 2), ["Hello", "World"]);
      eq(ctx.parseMarked("@@1 A\n@@2 B", 2), ["A", "B"]);
      eq(ctx.parseMarked("[#1#] A\n[#2#] B", 2), ["A", "B"]);
      eq(ctx.parseMarked("1. A\n2. B", 2), ["A", "B"]);
      eq(ctx.parseMarked("@1 Line one\ncontinued\n@2 B", 2), ["Line one\ncontinued", "B"]);
      eq(ctx.parseMarked("only one line", 1), ["only one line"]);
    });

    await test("stripThinkLive 截断未闭合推理，不泄漏到译文", () => {
      eq(ctx.stripThink("<think>reason</think>\n@1 Hi"), "@1 Hi"); // 闭合块整体移除
      eq(ctx.stripThinkLive("<think>reasoning not finished\n@1 你好"), "", "未闭合推理应整段截断");
      eq(ctx.stripThinkLive("<think>思考</think>\n@1 你好"), "@1 你好");
      // parseMarked 走 stripThinkLive，流式推理不应被当成译文行
      eq(ctx.parseMarked("<think>正在思考\n@1 不该出现", 1), [""]);
    });

    await test("usable 同文字语言识别（zh/ja/ko）", () => {
      // 中译日：原文纯汉字、译文一字未动（仍无假名），视为没翻
      ok(!ctx.usable("你好世界", "你好世界", "日文", "中文"));
      // 日译中：译文里带假名且源不是同语言，视为翻错语言
      ok(!ctx.usable("こんにちは世界", "こんにちは世界", "中文", "日文"));
      // 正常跨文字翻译仍放行
      ok(ctx.usable("Hello world", "你好世界", "中文", "英文"));
      // 同语言原样输出允许
      ok(ctx.usable("こんにちは", "こんにちは", "日文", "日文"));
    });

    await test("占位符修复与校验", () => {
      const src = "a〔1〕b〘2〙c〔/1〕";
      eq(ctx.pairIdsOf(src), new Set(["1"]));
      eq(ctx.atomIdsOf(src), new Set(["2"]));
      eq(ctx.stripPh(src), "abc");
      ok(ctx.phIntact(src, "a〔1〕b〘2〙c〔/1〕"));
      ok(!ctx.phIntact(src, "a〔1〕b〘2〙c"));
      ok(ctx.atomsIntact(src, "a b〘2〙c"));
      ok(!ctx.atomsIntact(src, "a b c"));
      eq(ctx.repairPh(src, "a〔1〕b c"), "a〔1〕b c〔/1〕");
      eq(ctx.repairPh(src, "a〔9〕b〘2〙c"), "ab〘2〙c");
    });

    await test("usable 过滤未翻译/错误文字系统", () => {
      const long = "This is a long english sentence that should not stay unchanged.";
      ok(!ctx.usable(long, long, "中文", "英文"));
      ok(ctx.usable("Hello", "你好", "中文", "英文"));
      ok(ctx.usable("こんにちは", "こんにちは", "日文", "日文"));
      ok(!ctx.usable("こんにちは", "hello", "日文", "日文"));
    });

    await test("slimPlan 不把配置错误误判为参数不兼容", () => {
      const err = (raw) => ({ res: { status: 400 }, raw });
      eq(ctx.slimPlan(err('{"error":{"message":"Invalid API key provided"}}'), null), null);
      eq(ctx.slimPlan(err('{"error":{"message":"The model `x` does not exist"}}'), null), null);
      const plan = ctx.slimPlan(err('{"error":{"message":"Unsupported parameter: reasoning_effort"}}'), null);
      ok(plan && plan.noReasoning === true);
      const sys = ctx.slimPlan(err('only one system message is allowed'), null);
      ok(sys && sys.noSystem === true);
    });

    await test("slimPlan 识别 500 的 Jinja 模板异常但不误判普通 5xx", () => {
      const err = (raw, status) => ({ res: { status: status || 500 }, raw });
      const jinja = err('{"error":{"code":500,"message":"\\n------------\\nWhile executing CallExpression at line 85, column 32 in source:\\n...first %}↵ {{- raise_exception(\'System message must be at the beginnin...\\n ^\\nError: Jinja Exception: System message must be at the beginning.","type":"server_error"}}');
      const plan = ctx.slimPlan(jinja, null);
      ok(plan && plan.noSystem === true);
      const effort = err('{"error":{"message":"Error: Jinja Exception: Unexpected reasoning effort high."}}');
      const p2 = ctx.slimPlan(effort, null);
      ok(p2 && p2.noReasoning === true);
      eq(ctx.slimPlan(err('{"error":{"message":"Internal server error"}}'), null), null);
      eq(ctx.slimPlan(err('{"error":{"message":"Invalid API key provided"}}', 400), null), null);
      const folded = ctx.foldSystemMessages([
        { role: "system", content: "A" },
        { role: "system", content: "B" },
        { role: "user", content: "Q" }
      ]);
      eq(folded.length, 1);
      ok(folded[0].content.indexOf("A\nB\n\nQ") >= 0);
    });

    await test("redactSecrets 抹掉 URL 查询串里的密钥", () => {
      eq(ctx.redactSecrets("https://x.test/v1?api_key=secret123&a=1"),
         "https://x.test/v1?api_key=***&a=1");
      eq(ctx.redactSecrets("Bearer abcdefghijkl"), "Bearer ***");
    });

    await test("ltLangDir 判定 RTL 语言", () => {
      eq(ctx.ltLangDir("阿拉伯语"), "rtl");
      eq(ctx.ltLangDir("he"), "rtl");
      eq(ctx.ltLangDir("fa-IR"), "rtl");
      eq(ctx.ltLangDir("英文"), "ltr");
      eq(ctx.ltLangDir("ur"), "rtl");
    });

    await test("buildPrompt / buildPlainPrompt", () => {
      const p = ctx.buildPrompt(["Hello 〔1〕world〔/1〕", "World"], "英文", "中文", "", "", "", "zh");
      ok(p.indexOf("@1 Hello") >= 0);
      ok(p.indexOf("@2 World") >= 0);
      ok(p.indexOf("〔n〕〔/n〕") >= 0);
      ok(p.indexOf("将以下 2 条英文内容译成中文") >= 0);
      const retry = ctx.buildPrompt(["A"], "英文", "中文", "", "retry", "", "zh");
      ok(retry.indexOf("上次输出有缺行") >= 0);
      const en = ctx.buildPrompt(["A"], "英文", "中文", "", "", "", "en");
      ok(en.indexOf("Translate the following 1") >= 0);
      const plain = ctx.buildPlainPrompt("Hello", "英文", "中文", "", "zh");
      ok(plain.indexOf("Hello") > 0 && plain.indexOf("只输出译文一行") >= 0);
    });

    await test("explainPromptFor 句子解析的重要表达最多 5 条", () => {
      const src = "Having deliberated for hours, the committee postponed the vote.";
      const zh = ctx.explainPromptFor(src, "中文", false, "英文", "zh");
      ok(zh.indexOf("【重要表达】最多 5 条") >= 0);
      const en = ctx.explainPromptFor(src, "English", false, "英文", "en");
      ok(en.indexOf("[Key Expressions] At most 5") >= 0);
    });

    await test("sanitizeQuick 解析音/义/记", () => {
      const out = ctx.sanitizeQuick("```\n音 /həˈloʊ/\n义 int. 你好\n记 联想 hello\n```", "中文");
      eq(out, "音 /həˈloʊ/\n义 int. 你好\n记 联想 hello");
      eq(ctx.sanitizeQuick("音 /x/\n例句：不要\n义 n. 测试", "中文"), "音 /x/\n义 n. 测试");
    });

    await test("日文词卡读音与声调", () => {
      const card = ctx.cardPromptFor("天気", "中文", "日文", "zh");
      ok(card.indexOf("音 假名读音") >= 0);
      ok(card.indexOf("てんき①") >= 0);
      eq(ctx.sanitizeQuick("音 てんき①\n义 名. 天气\n记 天与気会意，指头顶的天空", "中文"),
         "音 てんき①\n义 名. 天气\n记 天与気会意，指头顶的天空");
      const sec = ctx.learnSectionsFor("日文", true, "中文", false);
      ok(sec && sec.first.indexOf("## 释义") === 0);
      ok(sec.first.indexOf("假名读音") >= 0);
    });

    await test("isSingleWord / sectionsOk / 重复检测", () => {
      ok(ctx.isSingleWord("hello"));
      ok(ctx.isSingleWord("日本語"));
      ok(!ctx.isSingleWord("hello world"));
      ok(!ctx.isSingleWord("这是一个很长的句子"));
      ok(ctx.sectionsOk("## 释义\nx\n## 记忆\ny\n## 近义词\nz", true));
      ok(!ctx.sectionsOk("## 释义\nx", true));
      ok(ctx.replyLooping("abcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabc"));
      ok(!ctx.replyLooping("正常的一段解析内容，没有重复。"));
      eq(ctx.repeatedChunk("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", 4, 3), "aaaa");
    });

    await test("ltSpeechKeyOf / modelTypeOf / voiceEntriesOf", () => {
      eq(ctx.ltSpeechKeyOf("zh-HK"), "zh-TW");
      eq(ctx.ltSpeechKeyOf("en-GB"), "en");
      eq(ctx.ltSpeechKeyOf("ja-JP"), "ja");
      eq(ctx.modelTypeOf("tts-1").type, "speech");
      eq(ctx.modelTypeOf("gpt-4o").type, "chat");
      eq(ctx.modelTypeOf("text-embedding-3-small").type, "other");
      // 已知本地 TTS 引擎名按名字判定
      eq(ctx.modelTypeOf("piper").type, "speech");
      eq(ctx.modelTypeOf("sherpa-onnx").type, "speech");
      eq(ctx.modelTypeOf("kokoro-en").type, "speech");
      // 带 context_length / reasoning 字段的按 LLM 判定
      eq(ctx.modelTypeOf({ id: "llama-3.1-8b", context_length: 131072 }).type, "chat");
      eq(ctx.modelTypeOf({ id: "mymodel", reasoning: true }).type, "chat");
      // 以 speech 开头但带 LLM 提示字段的对话模型不得误归发音
      eq(ctx.modelTypeOf({ id: "speech-balance-7b", context_length: 8192 }).type, "chat");
      eq(ctx.modelTypeOf("speech-balance-7b").type, "speech");
      eq(ctx.voiceEntriesOf({ voices: [{ id: "a", lang: "en-US" }, { id: "a" }, "b"] }),
        [{ id: "a", lang: "en-US" }, { id: "b", lang: "" }]);
      eq(ctx.voiceEntriesOf({ voices: { x: "zh-CN" } }), [{ id: "x", lang: "zh-CN" }]);
    });

    await test("askRequest / chatRequest 结构", () => {
      const req = ctx.askRequest("原文", "已有解析", "为什么？", "中文", [{ q: "q1", a: "a1" }], false, "", "zh");
      ok(Array.isArray(req.messages));
      eq(req.messages[0].role, "system");
      ok(req.messages.some((m) => m.role === "user" && m.content.indexOf("原文") >= 0));
      ok(req.messages.some((m) => m.content === "q1"));
      const chat = ctx.chatRequest("你好", "英文", "中文", [], "页面", "natural", false, "", "zh");
      eq(chat.messages[0].role, "system");
      eq(chat.messages.filter((m) => m.role === "system").length, 1);
      ok(chat.messages[0].content.indexOf("当前页面") >= 0);
      ok(chat.messages[0].content.indexOf("页面") >= 0);
      const chatEn = ctx.chatRequest("Hello", "英文", "中文", [], "Page", "natural", false, "", "en");
      eq(chatEn.messages.filter((m) => m.role === "system").length, 1);
      ok(chatEn.messages[0].content.indexOf("Current page") >= 0);
    });

    await test("translateBatch 流式端到端", async () => {
      await withServer(async (req, res) => {
        if (req.url.indexOf("/chat/completions") < 0) { res.writeHead(404); res.end(); return; }
        const body = JSON.parse(await readBody(req));
        const prompt = body.messages.map((m) => m.content).join("\n");
        writeSse(res, fakeReply(prompt));
      }, async (port) => {
        const s = settingsFor(port);
        const seen = [];
        const res = await ctx.translateBatch(
          ["Hello", "World"], "中文", "", s, "英文", "",
          (idx, text) => seen.push([idx, text])
        );
        eq(res.results, ["你好", "世界"]);
        ok(seen.length >= 2, "流式增量应至少回传两次");
        ok(seen.some((x) => x[1].indexOf("你好") >= 0), "流式增量应包含第一行译文");
      });
    });

    await test("SSE 多行 data: 聚合为单一事件", async () => {
      await withServer((req, res) => {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        // 同一事件拆成两行 data:，按规范用换行拼接后才是合法 JSON
        res.write("data: {\"choices\": [{\"delta\": {\"content\": \"A\"\n");
        res.write("data: }}]}\n\n");
        res.write("data: [DONE]\n\n");
        res.end();
      }, async (port) => {
        const out = await ctx.postStreamJSON(
          "http://127.0.0.1:" + port + "/v1/chat/completions",
          { model: "m", messages: [] }, new AbortController(), "", null
        );
        eq(out.raw, "A");
      });
    });

    await test("translateBatch 非流式与兼容重试", async () => {
      let calls = 0;
      await withServer(async (req, res) => {
        const body = JSON.parse(await readBody(req));
        calls += 1;
        if (calls === 1 && body.reasoning_effort) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: "unsupported parameter: reasoning_effort" } }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          model: "mock",
          choices: [{ message: { role: "assistant", content: fakeReply(body.messages.map((m) => m.content).join("\n")) }, finish_reason: "stop" }]
        }));
      }, async (port) => {
        const s = settingsFor(port);
        const res = await ctx.translateBatch(["Retry me"], "中文", "", s, "英文", "");
        eq(res.results, ["译:Retry me"]);
        ok(calls >= 2, "应自动去掉被拒绝的 reasoning_effort 并重发");
      });
    });

    await test("二分重试两半并行", async () => {
      // 首包只回第 1 条 → 失败子组（5 条）重试时整组失败 → 拆成两半并行重试。
      // 服务端让每个请求在途停留 30ms，两半重叠时最大在途数应 ≥ 2。
      let calls = 0;
      let inFlight = 0;
      let maxInFlight = 0;
      await withServer(async (req, res) => {
        const body = JSON.parse(await readBody(req));
        calls += 1;
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const n = calls;
        await new Promise((r) => setTimeout(r, 30));
        inFlight -= 1;
        if (n === 2) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: "quota exploded" } }));
          return;
        }
        const prompt = body.messages.map((m) => m.content).join("\n");
        let reply = fakeReply(prompt);
        if (n === 1) {
          // 只保留第一行，制造 5 条失败
          reply = reply.split("\n").slice(0, 1).join("\n");
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          model: "mock",
          choices: [{ message: { role: "assistant", content: reply }, finish_reason: "stop" }]
        }));
      }, async (port) => {
        const s = settingsFor(port);
        const texts = ["a1", "a2", "a3", "a4", "a5", "a6"];
        const res = await ctx.translateBatch(texts, "中文", "", s, "英文", "");
        eq(res.results, texts.map((t) => "译:" + t));
        eq(calls, 4, "整包→失败子组→两半并行，共 4 次请求");
        ok(maxInFlight >= 2, "两半重试应并行在途");
      });
    });
  }

  section("content 纯逻辑");

  {
    const ctx = loadContent({ settings: {} });
    const t = ctx.__ltContent;

    await test("容量爬坡判定 decideParallel", () => {
      eq(t.decideParallel(1), 1);
      eq(t.decideParallel(2), 2);
      eq(t.decideParallel(3), 3);
      eq(t.decideParallel(4), 4);
      eq(t.decideParallel(0), 1, "无流也应判单并发");
      eq(t.decideParallel(6), 4, "自动档上限 4");
      eq(t.decideParallel(99), 4);
    });

    await test("429 降级 stepDown429", () => {
      eq(t.stepDown429(4, 4), { conc: 2, detected: 2 });
      eq(t.stepDown429(2, 2), { conc: 1, detected: 1 });
      eq(t.stepDown429(3, 4), { conc: 1, detected: 1 }, "降级后写回会话记忆取较小值");
      eq(t.stepDown429(1, 1), { conc: 1, detected: 1 }, "单并发不再降");
    });
    await test("div 汤兜底 deepCollectWanted", () => {
      eq(t.deepCollectWanted(2, 100, 5000), true, "块级结果过少");
      eq(t.deepCollectWanted(50, 200, 5000), true, "块级字数低于页面可见文本 30%");
      eq(t.deepCollectWanted(50, 2000, 5000), false, "块级字数足够");
      eq(t.deepCollectWanted(5, 10, 300), false, "短页面不触发兜底");
      eq(t.deepCollectWanted(1, 0, 0), true);
    });

    await test("采集跳过规则 notranslate/contenteditable", () => {
      const mk = (attrs, cls, parent) => {
        const el = {
          attributes: attrs || [],
          className: cls || "",
          parentElement: parent || null,
          getAttribute(k) { const h = this.attributes.find((a) => a[0] === k); return h ? h[1] : null; },
          closest(sel) {
            let n = el;
            while (n) {
              if (sel.indexOf('translate="no"') >= 0 && n.getAttribute && n.getAttribute("translate") === "no") return n;
              if (sel.indexOf(".notranslate") >= 0 && (n.className || "").split(/\s+/).indexOf("notranslate") >= 0) return n;
              n = n.parentElement;
            }
            return null;
          }
        };
        return el;
      };
      eq(t.skipMarked(mk([["translate", "no"]], "")), true, "translate=no 属性");
      eq(t.skipMarked(mk([], "foo notranslate")), true, "notranslate class");
      eq(t.skipMarked(mk([], "", mk([["translate", "no"]], ""))), true, "祖先链标记");
      eq(t.skipMarked(mk([], "normal")), false, "普通节点不跳过");
      eq(t.skipMarked(null), false);
      const doc = t.__doc || ctx.document;
      const orig = doc.querySelector;
      doc.querySelector = (s) => s.indexOf('meta[name="google"]') >= 0 ? { content: "notranslate" } : null;
      eq(t.pageNotranslate(), true, "整页 meta notranslate");
      doc.querySelector = () => null;
      eq(t.pageNotranslate(), false, "无 meta 不跳过整页");
      doc.querySelector = orig;
    });

    await test("mdToHtml 标题/列表/表格/代码", () => {
      const html = t.mdToHtml("## 标题\n- a\n- b\n\n| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n\n`code`");
      ok(html.indexOf('<div class="lt-md-h lv2">标题</div>') >= 0);
      ok(html.indexOf('<ul class="lt-md-ul"><li>a</li><li>b</li></ul>') >= 0);
      ok(html.indexOf('<table class="lt-md-table">') >= 0);
      ok(html.indexOf("<thead><tr><th>h1</th><th>h2</th></tr></thead>") >= 0);
      ok(html.indexOf("<code>code</code>") >= 0);
      const flat = t.mdToHtml("| a | b |\n| --- | --- |\n| 1 | 2 |", { noTable: true });
      ok(flat.indexOf('<div class="lt-md-p">1：2</div>') >= 0);
    });

    await test("mdToHtml 转义与数学符号", () => {
      const html = t.mdToHtml("<script>alert(1)</script>");
      ok(html.indexOf("&lt;script&gt;") >= 0);
      ok(html.indexOf("<script>") < 0);
      eq(t.mdInline("a \\to b"), "a → b");
      eq(t.mdInline("**bold**"), "<strong>bold</strong>");
    });

    await test("splitSections", () => {
      const secs = t.splitSections("前言\n## 释义\n内容\n## 记忆\n钩子");
      eq(secs.length, 3);
      eq(secs[0].title, "");
      eq(secs[0].body, "前言");
      eq(secs[1].title, "释义");
      eq(secs[1].body, "内容");
      eq(secs[2].title, "记忆");
    });

    await test("语言与文字系统", () => {
      eq(t.detectScript("hello"), "latin");
      eq(t.detectScript("こんにちは"), "kana");
      eq(t.detectScript("你好"), "han");
      ok(t.matchesScript("你好", "han"));
      ok(!t.matchesScript("こんにちは", "han"));
      eq(t.speechTagFor("こんにちは"), "ja-JP");
      eq(t.speechTagFor("你好", "中文"), "zh-CN");
      eq(t.speechTagFor("hello", "中文"), "en-US");
      // 默认源语言是「英文」：日文句子夹了 WTO 这类拉丁缩写时不能被带偏成英文发音
      eq(t.speechTagFor("中国のWTO加盟25周年に関連して記者会見を行った。"), "ja-JP");
      eq(t.speechKeyOf("zh-HK"), "zh-TW");
      eq(t.langDefOf("japanese").key, "ja");
    });

    await test("流式请求作用域：关闭面板时统一结束", () => {
      const sc = t.makeStreamScope();
      const got = [];
      const off = sc.track((v) => got.push(v));
      sc.track((v) => got.push(v));
      sc.abort();
      eq(got.length, 2);
      ok(got.every((v) => v && v.aborted));
      off();
      sc.abort();
      eq(got.length, 2);
    });

    await test("切语言不会把提示文字写进助手输入框", () => {
      const src = read("content.js");
      ok(src.indexOf("labelText(chatEl, \".lt-chat-input textarea\"") < 0);
      ok(src.indexOf("labelPh(chatEl, \".lt-chat-input textarea\"") >= 0);
    });

    await test("isWordLike / escapeHtml / localBaseName", () => {
      ok(t.isWordLike("hello"));
      ok(!t.isWordLike("hello world"));
      eq(t.escapeHtml("<a>&"), "&lt;a&gt;&amp;");
      eq(t.localBaseName("com.apple.speech.synthesis.voice.Albert"), "albert");
      eq(t.localBaseName("Samantha (en-US)"), "samantha");
    });
  }

  section("edge-tts 协议");

  {
    const ctx = makeContext();
    loadI18n(ctx);
    run(read("edge-tts.js"), ctx, "edge-tts.js");

    await test("SSML 转义与 xml:lang 跟随音色", () => {
      const e = ctx.LT_EDGE;
      const xml = e.ssml('a<b&"c"', "en-US-JennyNeural", "en-US");
      ok(xml.indexOf("&lt;b&amp;") > 0);
      ok(xml.indexOf('name="en-US-JennyNeural"') > 0);
      ok(xml.indexOf('xml:lang="en-US"') > 0);
      eq(e.ssmlLangOf("zh-HK-HiuGaaiNeural", "en-US"), "zh-HK");
      eq(e.ssmlLangOf("alloy", "ja-JP"), "ja-JP");
      eq(e.ssmlLangOf("alloy", ""), "en-US");
      eq(e.randomId().length, 32);
    });

    await test("createClient：建连、发 SSML、拼分片", async () => {
      const payloads = [];
      const urls = [];
      ctx.WebSocket = class {
        constructor(url) {
          this.url = url;
          this.readyState = 0;
          urls.push(url);
          setTimeout(() => { this.readyState = 1; if (this.onopen) this.onopen(); }, 0);
        }
        send(payload) {
          payloads.push(payload);
          if (/Path:speech\.config/.test(payload)) return;
          const id = /X-RequestId:([0-9a-f]+)/i.exec(payload)[1];
          const head = new TextEncoder().encode("X-RequestId:" + id + "\r\nPath:audio\r\n");
          const audioA = new Uint8Array([0x49, 0x44, 0x33]);
          const audioB = new Uint8Array([0x04, 0xff]);
          const frame = (audio) => {
            const out = new Uint8Array(2 + head.length + audio.length);
            out[0] = head.length >> 8;
            out[1] = head.length & 0xff;
            out.set(head, 2);
            out.set(audio, 2 + head.length);
            return out.buffer;
          };
          setTimeout(() => {
            this.onmessage({ data: frame(audioA) });
            this.onmessage({ data: frame(audioB) });
            this.onmessage({ data: "X-RequestId:" + id + "\r\nPath:turn.end\r\n" });
          }, 0);
        }
        close() { this.readyState = 3; }
      };

      const client = ctx.LT_EDGE.createClient({
        url: async () => "ws://edge.test/v1",
        msg: (zh) => zh
      });
      const bytes = await client.speak("hi & bye", "en-US-JennyNeural", "en-US");
      eq(bytes.length, 5);
      eq(bytes[0], 0x49);
      eq(bytes[3], 0x04);
      eq(urls[0], "ws://edge.test/v1");
      ok(payloads.some((p) => /Path:speech\.config/.test(p)));
      const ssml = payloads.find((p) => /Path:ssml/.test(p));
      ok(ssml.indexOf("hi &amp; bye") > 0);
    });
  }

  section("options 纯逻辑");

  {
    const ctx = loadOptions({ settings: {} });
    const o = ctx.__ltOptions;

    await test("声音口音与语言键", () => {
      eq(o.voiceAccent("en-US-JennyNeural"), "us");
      eq(o.voiceAccent("en-GB-SoniaNeural"), "uk");
      eq(o.voiceAccent("af_bella"), "us");
      eq(o.voiceAccent("bf_emma"), "uk");
      eq(o.voiceAccent("alloy"), "both");
      eq(o.voiceAccent("zh-CN-XiaoxiaoNeural"), "other");
      eq(o.voiceLangKey("ja-JP-NanamiNeural"), "ja");
      eq(o.voiceLangKey("af_bella"), "en");
      eq(o.voiceLangKey("alloy"), "");
      eq(o.voiceLangKey("anything", "cmn-Hans"), "zh");
      eq(o.canonicalLang("zh-HK"), "zh-TW");
      eq(o.canonicalLang("en-GB"), "en");
      eq(o.canonicalLang("xx-YY"), "");
      eq(o.langKeyOfName("japanese"), "ja");
      eq(o.sampleFor("ja"), "今日はいい天気ですね。");
    });

    await test("apiSplit 英文分美音/英音，非英文带通用音色", () => {
      o.setApiVoices([
        { id: "en-US-A", lang: "en-US" },
        { id: "en-GB-B", lang: "en-GB" },
        { id: "alloy", lang: "" },
        { id: "ja-JP-C", lang: "ja-JP" }
      ]);
      const en = o.apiSplit("en");
      ok(en.us.indexOf("en-US-A") >= 0);
      ok(en.us.indexOf("alloy") >= 0);
      ok(en.uk.indexOf("en-GB-B") >= 0);
      ok(en.uk.indexOf("alloy") >= 0);
      eq(en.usDefault, "en-US-A");
      eq(en.ukDefault, "en-GB-B");
      const ja = o.apiSplit("ja-JP");
      eq(ja.us[0], "ja-JP-C");
      ok(ja.us.indexOf("alloy") >= 0);
      ok(o.availableLangKeys("api").indexOf("ja") >= 0);

      // uk 是乌克兰语（ISO 639-1），不能当成英音；没有英音时 ukDefault 回退美音
      o.setApiVoices([
        { id: "supertonic:us", lang: "us" },
        { id: "supertonic:uk", lang: "uk" }
      ]);
      const enUa = o.apiSplit("en");
      eq(enUa.uk.length, 0);
      eq(enUa.usDefault, "supertonic:us");
      eq(enUa.ukDefault, "supertonic:us");
      eq(o.voiceLangKey("supertonic:uk", "uk"), "uk");
      eq(o.voiceAccent("supertonic:uk", "uk"), "other");
    });
  }

  section("popup 纯逻辑与设置写入");

  {
    const ctx = loadPopup({ settings: {} });
    const p = ctx.__ltPopup;

    await test("语言目录与悬停开关默认值", () => {
      ok(p.LANG_NAME_BY_KEY["zh"] === "中文" || p.LANG_NAME_BY_KEY["en"] === "英文");
      eq(p.LANG_NAME_BY_KEY["__none__"], undefined);
      eq(p.LT_DEFAULTS.hoverExplain, false);
      eq(p.LT_DEFAULTS.hoverSpeak, false);
    });

    await test("悬停开关写入存储（串行链）", async () => {
      const store = { settings: { hoverExplain: true } };
      const ctx2 = loadPopup(store);
      await ctx2.__ltPopup.updateSettings({ hoverExplain: false });
      await ctx2.__ltPopup.updateSettings({ hoverSpeak: false });
      eq(store.settings.hoverExplain, false);
      eq(store.settings.hoverSpeak, false);
    });
  }

  section("options 存储写入与按钮锁");

  {
    const store = { settings: { endpoint: "https://api.test/v1", concurrency: 9 } };
    const ctx = loadOptions(store);
    const o = ctx.__ltOptions;

    await test("save 合并默认值与旧设置并写回存储", async () => {
      const merged = await o.save();
      // 表单桩 element 的 value 为空 → collect 覆盖为空串，但默认值与旧设置仍在合并链中
      ok(merged && typeof merged === "object");
      eq(merged.endpoint, "");
      eq(merged.concurrency, 0);
      ok(merged.model === o.__defaults().model);
      ok(store.settings && store.settings.model === merged.model,
        "save 应把合并结果写回 store.settings");
    });

    await test("withBusy 锁住按钮并恢复", async () => {
      const btn = makeEl("button");
      const raw = async () => "ok";
      const fn = o.withBusy(btn, raw);
      const p1 = fn();
      eq(btn.disabled, true);
      const p2 = fn();
      eq(p2 && p2.then ? undefined : p2, undefined,
        "锁住期间的重复调用返回已完成的 undefined Promise");
      eq(await p1, "ok");
      eq(btn.disabled, false);
      ok(o.busyWrapped.has(raw), "原始函数应记录在 WeakSet 中，防止重复包装");
      eq(o.withBusy(btn, raw), raw, "同一原始函数再次包装应返回原函数（已记录在 WeakSet）");
    });
  }

  section("SSE 错误响应路径");

  {
    const ctx = loadBackground({ settings: {} });

    await test("HTTP 500 时 translateBatch 报错不悬挂", async () => {
      await withServer((req, res) => {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("boom");
      }, async (port) => {
        const s = settingsFor(port);
        const res = await ctx.translateBatch(["Hello"], "中文", "", s, "英文", "", null);
        ok(res.error, "500 应带错误信息");
        ok(String(res.error).length > 0);
      });
    });

    await test("坏 JSON 响应时 translateBatch 报错不悬挂", async () => {
      await withServer((req, res) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("{not json");
      }, async (port) => {
        const s = settingsFor(port);
        const res = await ctx.translateBatch(["Hello"], "中文", "", s, "英文", "", null);
        ok(res.error, "坏 JSON 应带错误信息");
      });
    });

    await test("chatAnswer 带页面上下文只发一条 system，不触发 Qwen 模板 500", async () => {
      await withServer(async (req, res) => {
        const body = JSON.parse(await readBody(req));
        const sysCount = body.messages.filter((m) => m.role === "system").length;
        if (sysCount > 1) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: {
            code: 500,
            message: "While executing CallExpression at line 85, column 32 in source:\n...first %}↵ {{- raise_exception('System message must be at the beginning.')\nError: Jinja Exception: System message must be at the beginning.",
            type: "server_error"
          } }));
          return;
        }
        writeSse(res, "你好");
      }, async (port) => {
        const r = await ctx.chatAnswer("Hello", "中文", settingsFor(port), [], "https://example.com", "natural", () => {}, "英文");
        eq(r.text, "你好");
      });
    });
  }

  // ---- 汇总 ----

  let failed = 0;
  for (const r of results) {
    if (r.ok) continue;
    failed += 1;
    console.error("\n✗ " + r.name);
    console.error(r.err && r.err.stack ? r.err.stack : r.err);
  }
  console.log("\n" + (results.length - failed) + " passed, " + failed + " failed, " + results.length + " total");
  process.exitCode = failed ? 1 : 0;
})();
