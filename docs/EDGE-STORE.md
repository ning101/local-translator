# Edge 加载项上架操作手册

面向本项目的实操清单。官方文档：<https://learn.microsoft.com/zh-cn/microsoft-edge/extensions/publish/publish-extension>

## 0. 本项目现状（提交前必须知道的四条）

| 项目 | 状态 | 说明 |
|---|---|---|
| 扩展图标 | ✅ 已补 | `icons/icon16/32/48/128.png`，manifest 已声明 `icons` 与 `action.default_icon` |
| 隐私政策 | ✅ 已写 | `PRIVACY.md`，推送到 GitHub 后即为可公开访问的 URL |
| 商店截图 | ✅ 已出 | `store/screenshot-1-sentence.png`、`store/screenshot-2-word.png`，均为 1280×800 |
| 商店 Logo | ✅ 已出 | `store/logo-300.png`（300×300，1:1） |
| 提交包 | ✅ 已打 | `dist/local-translator-1.12.7.zip`，92 KB / 13 文件，manifest.json 在根目录 |
| **测试接口** | ⚠️ 待你决定 | 扩展无内置 endpoint，审核员装上后**打不开任何功能**。见第 7 节 |

## 1. 注册开发者账号（免费）

1. 准备一个 **Microsoft 账户（MSA）**：Outlook / Live / Hotmail，或用 GitHub 账号登录自动创建。**不支持工作/学校账号**（Bosch 的账号不能用）。
2. 打开 <https://partner.microsoft.com/dashboard/microsoftedge/public/login>，或用 **Account settings → Programs → Microsoft Edge → Get started**。
3. 填三项，**后两项注册后不可更改**：
   - Account country/region：China
   - Account type：**Individual**（个人，验证快，只需核验发布者名称可用性；公司账号要营业执照/DUNS，可能接到核实电话，周期数天到数周）
   - Publisher display name：≤50 字符，会公开显示，例如 `本地模型翻译`
4. 勾选接受 App Developer Agreement → Finish。收到确认邮件即注册完成，验证期间可以先做包。

## 2. 上传扩展包

Partner Center → Home → **Edge** 卡片 → **Create new extension** → 拖入 `dist/local-translator-1.12.7.zip`。
平台会立即校验包，校验不过不能继续。改了 `manifest.json` 的 `name` 或 `description` 必须重打包再传——这两个字段在商店列表页是**只读**的。

## 3. Availability

| 字段 | 填什么 |
|---|---|
| Visibility | **Public**（公开可搜索）。想先小范围试用选 Hidden，只有拿到链接的人能装 |
| Markets | 默认全部。去掉某地区后，该地区用户仍保留已装版本但收不到更新 |

## 4. Properties

| 字段 | 填什么 |
|---|---|
| Category | **Productivity**（生产力）。面向开发者也可选 Developer tools |
| Website | `https://github.com/ning101/local-translator` |
| Support contact | `https://github.com/ning101/local-translator/issues` |
| Mature content | 不勾选 |

## 5. Privacy（审核重点，逐字贴）

### 5.1 Single purpose

```
本地模型翻译只做一件事：把当前网页的正文、或用户选中的英文句子与单词，发送到用户自己配置的模型接口，取回译文与语法解析并显示在网页上，同时提供朗读。扩展不自建服务器、不做任何与翻译和语言学习无关的功能。
```

### 5.2 权限说明（Partner Center 会按 manifest 逐条列出）

**storage**

```
保存用户填写的接口地址、模型名、API Key、源/目标语言、音色等设置，以及解析面板的位置和尺寸。全部存放在 chrome.storage.local，不上传。
```

**activeTab / contextMenus**

```
activeTab：用户点击工具栏图标或右键菜单时，读取当前标签页以进行翻译，不在后台主动读取任何页面。
contextMenus：提供「翻译当前页面 / 翻译选中内容 / 用本地模型解析这段」三项右键菜单。
```

**host_permissions: http://*/* 、 https://*/***

```
翻译接口地址由用户自由填写，可能是本机（如 http://127.0.0.1:11434）、局域网地址或任意自建域名，扩展无法预先知道具体主机，因此需要通用主机权限才能向该接口发起请求。同一权限也用于把译文和解析面板注入到用户正在阅读的网页中（content script 匹配 <all_urls>），并在用户按下快捷键或点击菜单时向当前页面发送指令。扩展不会向除「用户所填接口」以外的任何服务器发送数据。
```

**declarativeNetRequestWithHostAccess**

```
仅针对用户自己填写的那一个接口域名，移除扩展发起请求时携带的 Origin 请求头。原因是很多自建/内网模型的 OpenAI 兼容服务端没有配置 CORS 响应头，带 Origin 的跨域请求会被拒绝。该规则只作用于扩展自身的请求，不修改任何网页的请求，也不拦截或读取响应内容。
```

### 5.3 Are you using remote code?

选 **No, I am not using remote code**。扩展只运行包内本地文件，不加载任何远程脚本。

### 5.4 Data usage

- 勾选与「用户内容」相关的项：扩展会处理网页文本与用户选中的文本，并**发送到用户自己配置的第三方接口**。申报时据实选择 `Website content` / `Personal communications`（用户输入）等与实际行为相符的项，不要为了过审而全部不勾——与隐私政策不一致是常见拒审原因。
- 认证声明（不出售、不用于无关用途、不用于信用评估等）全部勾选。

### 5.5 Privacy policy URL

```
https://github.com/ning101/local-translator/blob/main/PRIVACY.md
```

## 6. Store listing（每种语言一份）

| 字段 | 来源 / 填什么 |
|---|---|
| 扩展名称 | 取自 manifest：`本地模型翻译`（只读，要改就改 manifest 重打包） |
| 简短描述 | 取自 manifest 的 `description`（只读） |
| 详细描述 | 手动填，**250–10000 字符**，用下方文案 |
| 扩展徽标 | `store/logo-300.png`（300×300，最低 128×128） |
| 截图（最多 6 张） | `store/screenshot-1-sentence.png`、`store/screenshot-2-word.png`，1280×800 |
| 小促销图（可选） | 440×280 |
| 大促销图（可选） | 1400×560，PNG |
| 搜索词（可选，≤7 个） | `翻译` `网页翻译` `本地模型` `Ollama` `划词翻译` `语法解析` `英语学习` |

### 详细描述文案（可直接粘贴）

```
本地模型翻译是一个把翻译交给「你自己的模型」的浏览器扩展。它不依赖任何在线翻译服务，也不需要注册账号：你在设置页填入本机 Ollama、LM Studio、vLLM 的地址，或者任意 OpenAI 兼容接口（包括公司内网自建服务），扩展就把网页正文发过去，取回译文和解析，直接显示在原文下方。所有请求只发往你填写的那个地址，扩展自身没有任何服务器，也没有统计上报。

主要功能：

整页双语翻译。默认英译中，一键中英互换，也支持日、韩、法、德、西、俄等多语言与自动检测。优先翻译你正在看的区域，译文逐段上屏，可以中途点进度条立刻停下，也可以一键恢复原文。尽量保留网页原有的字体、字号和排版，读起来不像「被替换过的页面」。

划词解析。选中一段英文，点浮动按钮「析」，得到的不只是一句译文：还有逐条解释的重要表达、容易读错的难点、以及整句的主干与修饰结构。选中单个单词时，给出音标、释义、记忆钩子（拆前缀词根）、近义词、常见搭配和例句。面板可以拖动、缩放、接着追问，也能回退看之前的答案。

悬停小卡。鼠标停在英文单词上约一秒，弹出音标、简明释义和发音；点「完整解析」再展开全部细节。

翻译助手。页面内悬浮对话框，支持自然流畅、正式书面、口语日常三种风格，默认按语言对双向互译并附一句说明；什么时候只想问语法，说一句「不要翻译」它就切回讲解模式。

语音朗读。支持 Edge 神经音色（英音/美音）与完全离线的本机语音；句子可以倍速、可拖进度条。

本地缓存。译文与解析结果缓存在本机，重复访问同一页面几乎不发起新请求，随时可在设置页一键清空。

适合谁：用本地模型、在意隐私不想把网页内容发给在线翻译服务的人；需要精读英文材料、想看句子结构而不只是译文的人；也在准备英语考试、希望顺手记搭配和例句的人。

一点说明：这是一个「自带模型」的扩展，装好后需要你填一个可用的接口地址和模型名才能工作，安装后请先打开选项页完成配置并点「测试连接」。如果你没有本地模型，任何 OpenAI 兼容的在线接口也可以填。
```

> 更短更冲的 `description`（会变成商店的简短描述，需要改 manifest 重打包）：
> `整页双语翻译与划词解析，直连本地模型或任意 OpenAI 兼容接口。请求只发往你自己配置的地址，不经过任何第三方。`

## 7. Notes for certification（决定能不能过审的一段）

审核员看不到你的模型服务，装上扩展点任何按钮都会提示「请先在设置页配置接口」。**如果这段写不清楚，大概率以「功能无法验证」被拒。** 三种做法，按可行性排序：

**方案 A（推荐）提供临时测试接口**：在 Notes 里给一个可用的 OpenAI 兼容地址 + 临时 API Key（限额度、审完就删），并写清要填哪三项。

```
This extension has no built-in translation service. It sends text to an
OpenAI-compatible endpoint configured by the user. To verify the features,
please use this test endpoint:

  Endpoint : <填一个可用的 https 地址，例如某个云厂商的 /v1>
  Model    : <模型名，例如 gpt-4o-mini 或 deepseek-chat>
  API key  : sk-<临时 key，仅用于本次审核，通过后会立刻吊销>

Steps:
1. Install the extension, click the toolbar icon, choose "选项/Options".
2. Fill Endpoint, Model, API key above, click "测试连接" (Test connection).
   It should report success.
3. Open any English article, press Alt+T. The page is translated paragraph
   by paragraph; a progress pill appears in the corner; clicking the pill
   stops the run. Clicking the toolbar icon offers "恢复原文" (restore).
4. Select an English sentence, a small "析" button appears. Click it to open
   the explanation panel (translation / key expressions / difficulties /
   structure).
5. Hover an English word for about one second to see the hover card.
6. Permission rationale: host permissions are required because the endpoint
   is user-supplied and unknown in advance (localhost, LAN or self-hosted).
   The declarativeNetRequest rule only strips the Origin header for that
   configured endpoint, to work with self-hosted servers without CORS.
   No remote code is used; all scripts are bundled.
```

**方案 B**：如果不想给出 key，就在 Notes 里明确写「需要自备模型，无内置服务」，并附上录制好的操作视频链接（YouTube，未列出也可）。这种方式仍有被拒风险。

**方案 C**：先以 **Hidden（不公开）** 提交，审核员通常仍会验证功能，问题相同。

## 8. 提交与后续

1. 各语言 Store listing 显示 Complete → 右上角 **Publish**。
2. 认证周期官方说法是**最多 7 个工作日**（经验值：几小时到 3–5 天）；结果邮件通知，被拒会写明原因，改完可重新提交，进入新一轮队列。
3. 通过后状态变 **In the Store**，可在 `https://microsoftedge.microsoft.com/addons` 搜到。
4. 更新版本：改 `manifest.json` 的 `version` → `./tools/pack-edge.sh` → Partner Center 该扩展 **Packages → 上传新包** → 重新走一遍列表页（内容会保留）→ Publish。

## 9. 常见被拒原因与本项目的对应处理

| 常见原因 | 本项目的处理 |
|---|---|
| 功能无法验证 | 见第 7 节，必须提供测试接口 |
| 权限说明不充分 | 第 5.2 节已逐条写明，尤其 `http://*/*` 与 DNR 的理由 |
| 单一用途不清晰 | 第 5.1 节一句话限定为「翻译与语言解析」 |
| 隐私声明与实际行为不符 | `PRIVACY.md` 已写明数据发往用户自配接口、Edge 音色会连微软服务 |
| 描述过短或含绝对化用语 | 第 6 节文案 ≥250 字符，无「最强」「全网第一」类表述 |
| 使用远程代码 | 无，选 No |

## 10. 顺带：Chrome 应用店

同一份 zip 可直接上传到 <https://chrome.google.com/webstore/devconsole>，字段基本一致，区别是注册要一次性 **5 美元**，截图同样 1280×800，隐私政策与权限说明可直接复用本文。
