# 隐私政策 / Privacy Policy

**本地模型翻译（Local Model Translator）** · 最后更新：2026-12-11

---

## 中文

### 一句话概括

这个扩展没有自己的服务器。它不收集、不上报、不转售任何数据，也没有账号体系和分析统计。

### 数据流向

| 你触发的操作 | 数据发往哪里 | 由谁控制 |
|---|---|---|
| 整页翻译、划词解析、悬停小卡、翻译助手 | **你自己在设置页填写的接口地址**（如本机 `127.0.0.1:11434`、局域网服务或你自建的公网服务） | 你自己 |
| 拉取模型列表 | 同上，即你所填接口的 `/v1/models` | 你自己 |
| 使用 Edge 神经音色朗读 | 微软 Edge 的在线语音服务（`speech.platform.bing.com`） | 微软 |
| 使用「接口发音」朗读 | **你自己在设置页填写的发音接口**（`/v1/audio/speech`，可留空沿用翻译接口）；解析或悬停查询完成后会自动预取英音/美音音频 | 你自己 |
| 使用「离线本机语音」朗读 | 不发出请求，由浏览器本机的语音引擎合成 | 不出设备 |

翻译与解析时，被处理的文本（当前网页正文、你选中的句子或单词、你在助手里的输入，以及使用翻译助手时当前页面的标题与网址）会连同你的提示词一起发给上表中对应的接口。**扩展开发者不会收到这些内容**，也没有任何中转服务器。

### 本地保存的内容

均保存在你自己的浏览器里，不上传：

- `chrome.storage.local`：接口地址、模型名、API Key、语言与音色等设置。API Key 以明文存放在扩展的本地存储中，请勿在共用电脑上填写长期有效的密钥。
- IndexedDB（数据库 `lt-cache`）：译文与解析结果的缓存，可在设置页一键清空。

### 我们不做的事

- 不收集浏览历史、不读取与翻译无关的页面内容、不注入广告、不做用户画像。
- 不使用任何第三方统计或崩溃上报 SDK。
- 不包含远程加载的代码（Manifest V3 要求，扩展只运行包内的本地文件）。
- 不出售、不出租、不与任何第三方共享你的数据。

### 权限用途

- `storage`：保存上面的设置与界面位置。
- `activeTab`、`contextMenus`：响应你在弹窗、右键菜单和 `Alt+T` 上的操作。
- `host_permissions`（`http://*/*`、`https://*/*`）：翻译接口由你自由填写，可能是本机、局域网或任意自建域名，扩展无法预知，因此需要通用主机权限才能发起请求；同时用于在网页中注入译文与解析面板。
- `declarativeNetRequestWithHostAccess`：仅针对你填写的翻译接口与发音接口域名移除 `Origin` 请求头，用于兼容未配置 CORS 的自建服务端。

### 儿童隐私

本扩展不面向 13 岁以下儿童，也不收集任何年龄信息。

### 变更与联系

本政策更新会提交到本仓库，历史版本可在提交记录中查看。
如有疑问，请在此仓库提交 Issue：<https://github.com/ning101/local-translator/issues>

---

## English

### Summary

This extension has no server of its own. It does not collect, report, or resell any data, and it has no account system or analytics.

### Where your data goes

| What you do | Where the data is sent | Controlled by |
|---|---|---|
| Full-page translation, selection explanation, hover card, assistant | **The endpoint you enter in the options page** (for example `127.0.0.1:11434`, a LAN service, or a public service you host yourself) | You |
| Fetching the model list | The same endpoint, at `/v1/models` | You |
| Speaking with an Edge neural voice | Microsoft's online speech service (`speech.platform.bing.com`) | Microsoft |
| Speaking with the API voice | **The speech endpoint you enter in the options page** (`/v1/audio/speech`; falls back to your translation endpoint when left empty). British and American audio is prefetched after the explanation or hover lookup finishes | You |
| Speaking with the offline system voice | Nowhere — synthesized by the browser's local engine | Stays on your device |

When translating or explaining, the text being processed (page content, the sentence or word you selected, what you type into the assistant, and — when you use the assistant — the current page's title and URL) is sent to the endpoint above together with your prompt. **The developer never receives this content**, and there is no relay server in between.

### Stored locally, never uploaded

- `chrome.storage.local`: endpoint, model name, API key, language and voice settings. The API key is stored in plain text in the extension's local storage — avoid long-lived keys on a shared machine.
- IndexedDB (database `lt-cache`): cached translations and explanations, clearable from the options page.

### What we never do

- No browsing history collection, no reading of page content unrelated to translation, no ads, no profiling.
- No third-party analytics or crash-reporting SDKs.
- No remotely hosted code (a Manifest V3 requirement — only files packaged with the extension run).
- No selling, renting, or sharing of your data with anyone.

### Why the permissions are needed

- `storage`: to keep the settings above and the position of the floating panels.
- `activeTab`, `contextMenus`: to respond to your actions in the popup, the context menu and the `Alt+T` shortcut.
- `host_permissions` (`http://*/*`, `https://*/*`): the translation endpoint is user-supplied and may be localhost, a LAN address, or any self-hosted domain, so the extension cannot know it in advance; the same permission is used to inject translations and the explanation panel into the page.
- `declarativeNetRequestWithHostAccess`: strips the `Origin` header for your configured translation and speech endpoint domains only, to work with self-hosted servers that do not set CORS headers.

### Children

This extension is not directed at children under 13 and collects no age information.

### Changes and contact

Updates to this policy are committed to this repository; earlier versions remain in the commit history.
Questions? Open an issue: <https://github.com/ning101/local-translator/issues>
