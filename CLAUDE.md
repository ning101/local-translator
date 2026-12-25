# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

本文件描述**当前仓库的真实架构**（版本 1.17.1）。修改代码后请同步更新本文档，使它继续与实现一致。

## 项目概览

零依赖的 Chrome / Edge Manifest V3 翻译扩展：原生 HTML/CSS/JS，无构建步骤、无 `package.json`。请求直连用户在选项页配置的 OpenAI 兼容模型接口，不经第三方中转。请求体与译文只发往用户自己配置的接口；发音可选择 Edge 在线音色、接口 TTS 或本机 `speechSynthesis`。

| 文件 | 职责 |
|---|---|
| `manifest.json` | MV3 入口、权限、`Alt+T` 快捷键、`<all_urls>` 内容脚本 |
| `i18n.js` | 共用界面语言表、语言目录、脚本默认值 `LT_DEFAULTS`、文字系统判定、语言交换助手 `ltSwapLangs`（设置页与弹窗共用）（经典脚本，多处加载） |
| `edge-tts.js` | 共用 Edge 朗读协议（`LT_EDGE`）：WebSocket 建连、`Sec-MS-GEC` 票据、SSML、分片收流 |
| `background.js` | Service Worker：模型协议兼容、SSE 流式响应、批量翻译与二分重试、缓存、Edge TTS、接口发音、DNR 规则、右键菜单、页面状态同步 |
| `content.js` / `content.css` | 页面文本采集与译文注入、解析面板、翻译助手、悬停小卡、播放器 |
| `popup.html` / `popup.js` | 扩展弹窗：翻译/恢复、模式、源/目标语言、音色、悬停开关、词卡自动发音开关 |
| `options.html` / `options.js` | 设置页：接口、模型、鉴权、语言、并发、发音（来源/音色/试听）、测试连接、清缓存 |
| `_locales/en`、`_locales/zh_CN` | 商店与工具栏的四条消息（appName/appDesc/actionTitle/cmdTranslatePage） |
| `tools/pack-edge.sh` | 生成商店提交用 zip：显式 `FILES` 数组、`zip`/python3 双路径、逐文件存在性与包内完整性自检 |
| `tests/self-check.js` | 零依赖自检（Node `vm` + mock HTTP 服务），覆盖 i18n、纯逻辑、SSE 翻译端到端与兼容重试 |

> 注意：仓库里**没有** `speech-plan.js`、`LT_SPEECH.decide()`、`/audio/capabilities` 能力探测、`probeTts`/`ttsPlan` 消息、`kind:"speech"` 流式代理端口、PCM/WAV 流式播放器。发音走的是上表的 `edge-tts.js` + 一次性 `apiTts`/`edgeTts`。不要按不存在的架构修改。

## 常用命令

开发安装：打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启开发者模式，选择本项目目录「加载已解压的扩展程序」。修改代码后必须在扩展卡片点击「重新加载」，**并刷新目标网页**。

语法检查与自检（仓库没有 `package.json`，用系统 Node）：

```bash
for f in i18n.js edge-tts.js background.js content.js options.js popup.js; do node --check "$f" || exit 1; done
node tests/self-check.js
```

`tests/self-check.js` 是零依赖自检：在 `vm` 里加载各脚本并断言纯逻辑（i18n 中英对照、apiUrls、缓存 TTL、`parseMarked`/`repairPh`、`usable`/`slimPlan`、`stripThinkLive`、`ltLangDir`、Edge 协议、内容脚本接线、popup 纯逻辑与设置写入）以及一条 mock 模型服务的端到端翻译与兼容重试。新增/修改纯逻辑或协议后必须让它保持全绿。`popup.js` 的 DOM 交互（点击关窗、语言下拉联动）未纳入自检，改动需手动验证；浏览器行为（设置页「测试连接」、面板交互、发音）同样需手动验证。

打包：

```bash
bash tools/pack-edge.sh
```

需要 `python3`（读取版本号、无 `zip` 时打包与自检）、`du`、`awk`；有 `zip` 就用 `zip`，否则退回 python3 的 `zipfile`（产物一致，Windows Git Bash 通常没有 `zip`）。版本号取自 `manifest.json`，输出到 `dist/local-translator-${VERSION}.zip`，`dist/` 已被 `.gitignore` 忽略。**新增运行时文件必须同时加进脚本的 `FILES` 数组**，否则打出来的包缺文件、装上报错。

CI（`.github/workflows/ci.yml`）在 push/PR 时跑上述语法检查与自检（Node 20）。

## 架构与消息协议

运行时分为三侧：选项页/弹窗 → `chrome.storage.local.settings` + `chrome.runtime.sendMessage`；网页内 `content.js` ↔ 后台 `background.js`；后台 → 标签页 `chrome.tabs.sendMessage`。所有 `onMessage`/`onConnect` 处理器都拒绝外部扩展发送者（`sender.id !== chrome.runtime.id`）。

一次性消息由 `background.js` 的 `onMessage` 处理，沿用 `{type, ...}` 形状：

- 内容生成：`translate`（`texts/lang/extraRule/sourceLang/pageTitle`）、`explain`、`quickLook`、`ask`、`assistant`。
- 配置与工具：`listModels`（可带 `settings`/`purpose`，`purpose:"speech"` 走 `ttsEndpoint`/`ttsApiKey`）、`listVoices`（返回 `{voices, error, tried}`）、`edgeTicket`（给内容脚本算 `Sec-MS-GEC` 票据）、`edgeTts`、`apiTts`（可带 `settings`/`format`/`speed`）、`getSettings`、`clearCache`。
- 状态：`pageState`（内容脚本上报 `{translated}`；后台仅在发送方为活动标签时更新右键标题）。

后台 → 标签页：`toggleTranslate`、`translateSelection`、`explainSelection`、`queryPageState`、`openAssistant`、`applyMode`；快捷键 `translate-page` 仅转发 `toggleTranslate` 到活动标签。右键菜单随页面状态刷新标题。

流式通道使用 `chrome.runtime.connect({ name: "lt-stream" })`，字面量名称不可改：

- 内容脚本发送 `{kind:"translate", texts, sourceLang, lang, pageTitle}`；后台逐段回 `{kind:"translate", item:{idx,text,cached}}`，结束回 `{done:true, results, error}`。
- 解释/追问/助手/悬停卡发送 `{kind:"explain"|"ask"|"chat"|"quickLook", text, lang, sourceLang, ...}`；增量回 `{kind, text, streaming:true, retry}`，结束回 `{done:true, text, cached, truncated, inputTruncated}`。
- 端口断开时 `AbortController` 取消请求；内容脚本有 30 秒静默看门狗，无响应则降级到一次性 `sendMessage`。**修改协议时必须同时更新流式消息与 `content.js` 的一次性降级消息形状**。

## 设置与模型链路

- 权威默认设置是 `i18n.js` 的 `LT_DEFAULTS`（`endpoint/model/apiKey/maxTokens/temperature/timeoutMs/streamMode/chunkChars/concurrency/mode/sourceLang/targetLang/extraRule/selectionButton/hoverExplain/hoverSpeak/voiceId/speechSource/uiLang/ttsRate/ttsEndpoint/ttsModel/ttsVoice/ttsVoiceUK/ttsVoiceLangs/ttsVoiceCatalog/ttsApiKey/edgeVoice/edgeVoiceUK/edgeVoiceLangs/localVoice/localVoiceUK/localVoiceLangs`）。`background.js` 用 `Object.assign({}, LT_DEFAULTS)`；`options.js`、`popup.js` 各持有子集；`content.js` 的 `cfg` 按页面逻辑筛选后由 `getSettings` 合并。新增字段需同步各处默认值与选项页 `FIELDS`。
- 唯一设置键是 `chrome.storage.local.settings`。`getSettings()` 合并默认值并缓存 5 秒，用代号 `settingsGen` 防止 `storage.onChanged` 与在途读取竞态；迁移旧 `voiceId`、把 `voiceId==="local"` 派生为 `speechSource`，并把 `concurrency` 限制在 0–6（`0` = 自动探测）。
- 其余 `chrome.storage.local` 键是面板几何与助手状态：`panelPos/panelSize/chatPos/chatSize/chatStyle/chatInputHeight`，以及音色/模型列表缓存 `voiceCache`/`modelListCache`。
- `apiUrls()` 接受裸主机（追加 `/v1/chat/completions`）、`/v1`、`/api/v3`、`/v1beta/openai` 等根路径，或完整 `/chat/completions` URL；鉴权头自动补 `Bearer ` 并去除用户重复输入的前缀。
- `listModels()` 按 OpenAI 官方 Model 对象解析：优先读兼容服务附带的 `type/model_type/category` 提示，否则按 ID 约定兜底，返回 `models`（对话）、`speechModels`（发音）、`all`；`realtime`/`image`/`embedding` 等归为 `other`，不混入对话下拉。
- 请求层解析 SSE `data:`/`[DONE]`、字符串或数组的 delta 内容、`reasoning_content`、`finish_reason` 和 `usage`；收到 `[DONE]` 立即收敛并 `reader.cancel()`，不空等超时。兼容重试依据 `slimPlan()` 只识别「参数名 + 不兼容措辞」，不会把 Invalid API key / model 误判为参数问题；最多三次；另识别 HTTP 500 中的 `Jinja Exception` / `raise_exception`（llama.cpp 把 chat template 拒绝包装成 500），按拒绝内容给出 `noSystem`/`noReasoning` 方案直接重试。429/其余 5xx 做有限退避重试。翻译助手 `chatRequest()` 只发一条 system 消息（页面上下文并入其中），避免触发 Qwen 系模板「system 唯一且位于首位」的校验。
- 批量翻译使用 `〔n〕`/`〘n〙` 占位符保住行内标记（`serialize`/`restore` 在内容脚本，`repairPh/phIntact` 在后台），按编号解析模型输出，对失败分组二分重试（两半并行）并有**全局请求预算**防止系统性失败引发请求风暴。缓存键前缀 `tr8/exp30/qk13` 是**手动版本号**：提示词/键字段变化时须递增并同步 `CACHE_VER`（键含 endpoint、model、语言、规则；pageTitle 不进键，只作提示词软语境，保证同文跨页命中）。

## 缓存

内存 LRU（上限 2000）+ IndexedDB `lt-cache`/`kv`（上限 8000，每 10 分钟清理过期项），键为 SHA-256 前 12 字节。缓存写入不阻塞翻译完成消息（译文已逐条流式送达，持久层异步写）。翻译 TTL 30 天，解析/词卡 14 天；无服务端失效通道，只能由选项页 `clearCache` 清空。内容脚本另有最多 12 项的音频对象 URL 缓存（`rememberAudio`）。

`declarativeNetRequest` 动态规则两条：

- `9101` 仅对当前配置的翻译/发音接口域名移除 `Origin` 头（限定 `initiatorDomains:[chrome.runtime.id]`），兼容未配置 CORS 的自建服务；不要在调试 403/404 前删掉此规则。
- `9102` 把 Edge 朗读 WebSocket 的 `User-Agent` 改成 Edge（微软 2026-10 起按 UA 拒绝非 Edge）。发话前安装，限定到 `speech.platform.bing.com/consumer/speech/synthesize/readaloud/` 路径；因握手由内容脚本发起、发起方是网页域名，无法按扩展 ID 限定，只能收窄路径。

## 发音链路

三条来源，由 `voiceId` / `speechSource` 决定：

- **接口发音（api）**：`content.js` 直接 `fetch` 配置的 `/v1/audio/speech` 拿音频并播放；后台 `apiTts` 一次性版本用于设置页试听。
- **Edge 发音（edge）**：内容脚本用 `edge-tts.js` 的 `LT_EDGE.createClient` 建 WebSocket（拿不到 `crypto.subtle` 时向后台 `edgeTicket` 要票据），DNR `9102` 改 UA；音频为 mp3。后台 `edgeTts` 一次性版本供无页面上下文处使用。
- **本机发音（local）**：`window.speechSynthesis`，过滤系统玩具音色，按语言挑系统音色。

`ltLangDir()`（`i18n.js`）判定阿拉伯语/希伯来语/波斯语/乌尔都语为 RTL，译文容器注入时会设置 `dir`。

浏览器要求用户手势后才能出声，`content.js` 的 `unlockAudio()` 在首次 `pointerdown`/`keydown` 时解锁 `AudioContext`；改播放逻辑时不要移除它。页面 CSP 拦 `blob:` 时 `blobMediaBlocked` 触发，`playClip` 改走 Web Audio 解码回退。

## 内容脚本关键流程

`content.js` 是单个 IIFE，入口即有 `window.__ltLoaded` 双重注入保护。启动顺序：加载设置 → 恢复面板位置/助手状态 → 按配置绑定悬停 → 监听 `settings` 变化 → 上报页面状态。

整页翻译：`collect()`/`collectDeep()` 从块级选择器采集（扫描上限 1500、单次上限 600 段，按视口层级排序，`morePending` 提示需再次点击；块级结果不足 3 或块级字数低于页面可见文本 30% 时改走 `collectDeep()` 细粒度采集，覆盖正文在 div 里的页面；两条路径都跳过 `translate="no"`、`notranslate` class（沿祖先链）与 `contenteditable`/密码框/代码块，整页 `<meta name="google" content="notranslate">` 时不译）；`serialize()` 把行内标签转成占位符（含 `span/font` 等包裹元素），`restore()` 还原（带栈校验，未知编号保留字面量）；译文经 `innerHTML` 注入，因此 `openTagOf()`/`isSafeAttrUrl()` 的属性白名单不可移除，`id`/`name` 必须丢弃以免宿主 DOM 出现重复 ID。原文不删除：通过 `holder.ltOrig`、`data-lt-done="1"` 标记，「只显示译文」靠 CSS class 隐藏原文；采集时会跳过 `[data-lt-done]` 的所有后代避免二次翻译。`concurrency===0` 时先独占发首批保证首屏；探测与首包尾部重叠进行（首包一起流即触发，不等它结束），发小探测批（`PROBE_CHUNK_CAP` 600 字/8 段）测峰值同时流数，见到重叠再补两批爬坡，按峰值定真实并发档（`decideParallel`，1–4，自动上限 4）；探测结果按配置键（endpoint、模型、源/目标语言、每批字符数、手动并发）记忆并持久化到 `chrome.storage.local.concProbe` 跨标签页复用，配置不变时后续翻译跳过探测直接复用，补译（带重试上限）也沿用已探测并发而非锁死单并发；遇 429 限流则本轮并发减半并写回会话记忆（`stepDown429`）；整轮以系统性错误（hardErr）结束时重置探测结果。译文注入按帧（rAF）合并冲刷，停止/完成前强制冲刷。`aborted`/`abortHooks`/`settled`/`memo` 负责取消与去重；`toggleTranslate()` 只对新任务防抖，停止/恢复立即响应。

面板与交互：解析面板、翻译助手、悬停小卡都通过 `chatSeq`/`explainSeq`/`miniSeq` 递增序列号隔离过期异步结果；发音用按槽位独立的世代号 `slotGen`（player/mini/audio）加全局 `stopGen`（仅 `stopAudio()` 递增）作废在途发音——别的槽位发音不作废本槽位在途请求；关闭词卡时递增 `miniSeq` 作废该卡自己的在途发音；词卡自动发音在句子播放器正在读时跳过，不抢读。面板挂载到 `document.documentElement` 并使用接近最大值的 z-index 规避宿主页面层叠上下文。

## 修改时需保留的约束

- **没有 `MutationObserver`、没有 iframe 注入、没有 Shadow DOM 遍历**：动态新增内容不会自动重译，需再次点击翻译；`SKIP_TAGS` 明确排除 `iframe`，`manifest.json` 未设 `all_frames`。
- 提高 600 段上限需同时调整 `BLOCK_CAP` 与 `SCAN_CAP`，并顾及 `morePending` 提示逻辑。
- 修改占位符协议、提示词编号格式或 `parseMarked()` 时需同步 `serialize()`/`restore()` 与后台的 `repairPh()/phIntact()`。
- 新增设置字段要同步 `LT_DEFAULTS` 与 `background.js`/`options.js`/`popup.js`/`content.js` 的默认值片段；修改消息类型要同步流式、降级和 `onMessage` 三处分发。
- `i18n.js`、`edge-tts.js` 是经典脚本（无 `import`/`export`），被 service worker（`importScripts`）、内容脚本（manifest 注入）、设置页/弹窗（`<script>`）多处加载；新增共用脚本要登记 `manifest.json` 的 `content_scripts.js`、`background.js` 的 `importScripts`、`options.html` 与 `popup.html` 的 `<script>`（均排在业务脚本前）、`tools/pack-edge.sh` 的 `FILES`、`tests/self-check.js` 的加载器。少登记一处会在真实页面抛 `XXX is not defined`，而自检可能仍全绿。
- 更换模型/接口后缓存键里的 endpoint/model 会变化自动失效；改提示词模板必须手动递增 `tr8/exp30/qk13` 与 `CACHE_VER`。
- 解析/词卡的小节标题由 `background.js` 的按语言注册表 `LEARN_PROFILES`/`LEARN_PROFILE_OF`/`learnSectionsFor()` 驱动：目标语言有 profile 时输出对应小节，否则回退英文/中文结构。日文（`ja`）的词卡与单词解析带假名读音与声调标记（平板/頭高/中高/尾高）；`cardPromptFor()` 对带 `card`/`cardEx` 字段的 profile 生成「音/义/记」三行卡，`sanitizeQuick()` 识别不带斜杠的假名读音行。改这些提示词须同步递增 `exp30/qk13`。
- 选项页「测试连接」用当前表单值发一条 `{type:"translate"}` 消息，不会写存储；「拉取列表」会保存模型选择。
