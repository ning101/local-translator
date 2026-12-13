# Local Model Translator

[简体中文](./README.md) | English

A lightweight, zero-dependency Chrome / Edge (Manifest V3) translation extension. It connects to a local model (Ollama, LM Studio, vLLM, ...) or any OpenAI-compatible endpoint, and gives you **full-page bilingual translation**, **selection and hover explanations**, an **in-page translation assistant**, and **multilingual pronunciation**.

Every translation and explanation request goes straight to the endpoint you configure. Nothing is routed through a third-party proxy.

## Features

- **Full-page translation** — English to Chinese by default, with one-click swap, automatic source-language detection, and 36 languages including Chinese (Simplified/Traditional), English, Japanese, Korean, French, German, Spanish, Portuguese, Italian, Russian, Arabic, Hindi, Thai, Vietnamese, Indonesian, Malay, Dutch, Polish, Turkish, Ukrainian, Czech, Swedish, Danish, Norwegian, Finnish, Greek, Hebrew, Persian, Romanian, Hungarian, Catalan, Tamil, Bengali, Urdu and Filipino. Viewport-first extraction, streamed paragraph-by-paragraph rendering, adaptive concurrency, and the original fonts, sizes and layout are preserved as far as possible. Choose "bilingual" or "translation only", stop at any time by clicking the progress bar, and restore the original page in one click.
- **Translation assistant** — a floating chat window inside the page with three styles (natural / formal / conversational). By default it translates both ways for the current language pair and adds a short note; say "don't translate" to switch it to a grammar or word-choice Q&A.
- **Selection explanation** — select text and click the "析" button, or right-click "Explain with local model". You get a natural translation, key expressions, difficult points and sentence structure; for a single word, the sections follow the source language (English: phonetic spelling, definitions, a memory hook, synonyms, collocations and example sentences; Chinese: character makeup, word building, near synonyms, usage & examples; language-specific sets for others). The panel can be dragged, resized, asked follow-up questions, and navigated back through its history.
- **Hover card** — hover a word for about a second to see its phonetic spelling, a concise definition, a memory hook and audio. English is split on word boundaries; Chinese, Japanese, Korean and Thai use `Intl.Segmenter`. Click "Full explanation" to expand. Turn on "Speak automatically when the word card appears" in the options page to have the word read out as soon as the card pops up.
- **Text-to-speech** — Edge neural voices (automatically matched to the source text's language, with British/American accents for English; works in Chrome and Edge with an internet connection), an OpenAI-compatible `/v1/audio/speech` voice (with its own endpoint and model, plus per-language voice settings; audio is prefetched in the current language after the explanation or hover lookup finishes, so it never competes with translation requests, and clicks play instantly), or fully offline system voices, with playback speed and a draggable progress bar for sentences.
- **Local cache** — translations and explanations are cached in memory plus IndexedDB, and can be cleared from the options page in one click.
- **Interface language** — menus, the options page, the in-page panels and the prompts sent to the model follow the browser language (Chinese / English) by default, and can be pinned to either one in the first card of the options page. The choice takes effect immediately and is saved automatically: the options page, the context menu and any panel, hover card or translation assistant already open on a page switch language together.

## Quick start

Plain HTML/CSS/JS, no build step.

1. **Install** — open `chrome://extensions` (`edge://extensions` in Edge), enable Developer mode, click "Load unpacked" and select this project directory.
2. **Configure** — open the extension's options page and fill in the three fields below. None of them has a built-in default:
   - **Endpoint** — accepts `http://127.0.0.1:11434`, a root ending in `/v1`, `/api/v3`, `/v1beta/openai`, or a full `/chat/completions` URL.
   - **Model** — click "Fetch list" to load the available models, or type a model ID directly.
   - **API key** — only needed when your server requires authentication (without the `Bearer ` prefix). Leave empty for a local endpoint with no auth.
3. **Verify** — adjust source/target language and concurrency if needed (the default "adaptive" is recommended), click "Test connection" to check the whole chain, then "Save".

## Daily use

| Entry point | What it does |
|---|---|
| Extension popup | Translate this page / restore original, open the assistant, switch source language (with auto-detect) and target language, switch bilingual vs. translation-only, pick a voice, toggle hover cards; language changes stay in sync with the options page |
| `Alt+T` | Translate the current page / restore the original |
| Right-click menu | Translate this page, translate the selection, explain the selection with the local model |
| Explanation panel | Play the source text (British/American for English, the source language otherwise), ask follow-ups at the bottom, "Back" in the top-left to return to the previous view, `Esc` to close |

## Project structure

| File | Purpose |
|---|---|
| `manifest.json` | MV3 configuration, permissions and keyboard shortcut |
| `i18n.js` | Chinese/English string tables, settings defaults and the language catalog (interface language follows the browser by default) |
| `edge-tts.js` | Edge speech protocol (connection, SSML, chunked audio), shared by the worker and the page |
| `background.js` | Service worker: model protocol compatibility, streaming, cache, TTS and context menus |
| `content.js` / `content.css` | Page text extraction and translation injection, explanation panel, assistant, hover card and audio player (with dark mode) |
| `popup.html` / `popup.js` | Extension popup |
| `options.html` / `options.js` | Options page |

> **Development note**: after editing the code, click "Reload" on the extension card and refresh the target page. Syntax check and the zero-dependency self-check:
> ```bash
> for f in i18n.js edge-tts.js background.js content.js options.js popup.js; do node --check "$f" || exit 1; done
> node tests/self-check.js
> ```

## Privacy and caveats

- **Where data goes** — translation, explanation and model-list requests are sent only to the endpoint you configured. The `http://*/*` and `https://*/*` permissions exist to support localhost, LAN and self-hosted remote services, and `wss://speech.platform.bing.com/*` is used only for Edge voices. The background worker only strips the `Origin` header for that configured domain, to work around CORS; one extra rule rewrites the `User-Agent` of WebSocket requests to `speech.platform.bing.com` to an Edge UA (Microsoft validates the UA on read-aloud connections), and only that one domain is touched.
- **About the voices** — On the options page you first pick a source (API voice, Edge voice, or the local system voice), then a speech language (defaults to the source language; with auto-detect it follows the target language, staying English for English→Chinese), then a voice for that language: English is split into American and British, every other language uses a single voice, and each language is stored separately per source (Simplified and Traditional Chinese are configured apart). Leave the British field empty and it picks a British voice automatically (the API voice has no accent parameter, so there it can only reuse the American one). Both voices are picked from a dropdown (pick "Custom…" to type a voice name the server reports but the built-in list does not know). At playback time the language and voice follow the original text/source language (the buttons in the explanation panel and hover card switch between British/American or a single language button accordingly), and an unconfigured Edge language falls back to that language's default neural voice instead of an English one. Edge neural voices are called over a WebSocket to an unofficial endpoint (works in Chrome and Edge, needs internet; it may break if Microsoft changes the validation — the connection is opened inside the page and the extension rewrites its User-Agent to an Edge one, because Microsoft validates the UA) and only the voices currently available online are listed (the retired Alfie / Elliot / Noemi are mapped to Sonia automatically). The API voice synthesizes through an OpenAI-compatible `/v1/audio/speech` endpoint (with an optional separate endpoint, API key and speech model; the voice list can be fetched with one click, and languages and voices are matched from what the server returns, with language-neutral names such as `alloy` showing up under every language; with no list the dropdown stays empty and you can type a name). The local system voice filters the installed voices by the chosen language (Traditional Chinese also accepts `zh-TW` / `zh-HK`), with macOS novelty/sound-effect voices (Albert, Bells, Zarvox …) filtered out; when a voice is empty or no longer installed it falls back to the first voice of that list instead of the system default. Changing the source, the language, a voice or the speed previews it immediately; the check button only requests audio without playing it, so you can confirm the voice actually produces sound, and a voice that yields no audio is reported so you can switch to another. In Chrome the options page cannot preview Edge voices (the handshake from an extension page cannot carry an Edge UA and Microsoft rejects it), so it tells you to try the voice on a web page instead; Edge can preview right there. Sentence playback reads at most the first 500 characters and says so when the text is longer. Anything else, or a failed fetch, falls back to the system voice automatically.
- **Known limitation** — content loaded dynamically after a translation is not re-translated automatically. Click "Translate this page" again to pick up the new paragraphs (600 blocks per run).

## License

[MIT](./LICENSE)
