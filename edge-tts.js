// Edge 朗读（Azure Speech 免费接口）协议的共享实现，background 与 content.js 共用。
// 这里只管协议：拼地址、建连接、发 SSML、收 MP3 分片。
// 「怎么拿到 Sec-MS-GEC」（后台本地计算 / 页面从后台取票据）与错误文案语言由调用方注入。

var LT_EDGE = (function () {
  var WS_BASE = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1";
  var TRUSTED_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
  var OUTPUT_FORMAT = "audio-24khz-48kbitrate-mono-mp3";
  var CONNECT_TIMEOUT = 9000;
  var SPEAK_TIMEOUT = 20000;

  var TOKEN_PREFIX = "Copyright (C) Microsoft Corporation. All rights reserved.";
  var COEFFICIENTS = [
    [0xE82E91B1, 0xB32700D0], [0x44DE24C6, 0x88DFF51D], [0x3BEB65BC, 0x29514038],
    [0xC89C5933, 0xB328CBDF], [0x8D1EC211, 0xD405B4D5], [0x314EF5D5, 0x26E55F3C],
    [0xE92491B1, 0x607801C6], [0xF0A5B9D5, 0x82B2C1FB], [0x06064CF3, 0xFA51A3DA],
    [0xDA79FA60, 0x207CC464], [0xBED20560, 0x3C3C74F3], [0x89F9C9F8, 0xD2D14B61],
    [0x35FA38C6, 0xBB04A2C1], [0xCB49E3C6, 0xC5626167]
  ];

  function rol16(x) {
    return ((x << 16) | (x >>> 16)) >>> 0;
  }

  function hexOf(u8) {
    var s = "";
    for (var i = 0; i < u8.length; i++) s += (u8[i] < 16 ? "0" : "") + u8[i].toString(16);
    return s.toUpperCase();
  }

  function randomId() {
    var b = new Uint8Array(16);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(b);
    else for (var i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256);
    return Array.from(b, function (x) { return x.toString(16).padStart(2, "0"); }).join("");
  }

  function esc(v) {
    return String(v == null ? "" : v).replace(/[<>&"']/g, function (c) {
      return { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c];
    });
  }

  function ssml(text, voice, lang) {
    return '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" ' +
      'xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="' + esc(lang) + '">' +
      '<voice name="' + esc(voice) + '"><prosody rate="default" pitch="default" volume="default">' +
      esc(text) + "</prosody></voice></speak>";
  }

  // SSML 的 xml:lang 跟着音色自己的地区走（zh-HK-xxx 就按 zh-HK 合成），lang 只作兜底
  function ssmlLangOf(voice, fallback) {
    var m = String(voice || "").match(/^([a-z]{2,3})-([A-Za-z]{2})-/);
    return m ? m[1] + "-" + m[2] : (fallback || "en-US");
  }

  function cs64(data, digest) {
    var dv = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
    var keyA = (dv.getUint32(0, true) | 1) >>> 0;
    var keyB = (dv.getUint32(4, true) | 1) >>> 0;
    var factors = [Math.imul(keyA, 0x82893933) >>> 0, Math.imul(keyB, 0x82893933) >>> 0];
    var terms = COEFFICIENTS.map(function (c, i) { return Math.imul(c[0], factors[i % 2]) >>> 0; });
    var offsets = COEFFICIENTS.map(function (c) { return c[1]; });

    var size = Math.ceil((data.length + 1) / 8) * 8;
    var padded = new Uint8Array(size);
    padded.set(data, 1);
    var pdv = new DataView(padded.buffer);
    for (var i = 0; i < size / 4; i++) {
      var word = pdv.getUint32(i * 4, true);
      var term = Math.imul(word, i % 2 === 0 ? keyA : keyB);
      var offset = Math.imul(rol16(word), i % 2 === 0 ? 0xEF0569FB : 0xC31713DB);
      if (i === 0) {
        term = (term + Math.imul(0xF2F90B1A, factors[0])) >>> 0;
        offset = (offset + 0x0B1A0000) >>> 0;
      }
      terms.push(term >>> 0);
      offsets.push(offset >>> 0);
    }

    var swapAcc = 0, swapLast = 0, state = 0, acc = 0;
    for (var j = 0; j < terms.length; j += 2) {
      var x = terms[j], y = terms[j + 1];
      var t = rol16((offsets[j] + x) >>> 0);
      var q = Math.imul(t, 0x76F50F34);
      swapAcc = (swapAcc + ((Math.imul(rol16(q), 0xC3EFEA97) + q) >>> 0)) >>> 0;
      t = rol16((offsets[j + 1] + y) >>> 0);
      q = Math.imul(t, 0x1881CE3C);
      swapLast = (Math.imul(rol16(q), 0x35BD1EC9) + q) >>> 0;
      swapAcc = (swapAcc + swapLast) >>> 0;

      state = (Math.imul(state, keyA) + x) >>> 0;
      for (var k = 0; k < 4; k++) {
        state = Math.imul(rol16(state), [0xCF98B111, 0x87085B9F, 0x12CEB96D, 0x257E1D83][k]) >>> 0;
      }
      acc = (acc + state) >>> 0;

      t = (Math.imul(state, keyB) + y) >>> 0;
      t = Math.imul(rol16(t), 0xA27416F5) >>> 0;
      t = Math.imul(rol16(t), 0xD38396FF) >>> 0;
      state = Math.imul(rol16(Math.imul(rol16(t), 0x7C932B89)), 0xBFA49F69) >>> 0;
      acc = (acc + state) >>> 0;
    }

    var out = new Uint8Array(8);
    var odv = new DataView(out.buffer);
    odv.setUint32(0, (swapLast ^ state) >>> 0, true);
    odv.setUint32(4, (swapAcc ^ acc) >>> 0, true);
    return out;
  }

  // 微软要求的 Sec-MS-GEC：5 分钟内的时间片 + 固定 token 的哈希再混淆
  async function secGec() {
    var unix = Math.floor(Date.now() / 1000) + 11644473600;
    var rounded = unix - (unix % 300);
    var ticks = BigInt(rounded) * 10000000n;
    var data = new TextEncoder().encode(ticks.toString() + TRUSTED_TOKEN);
    var prefix = new TextEncoder().encode(TOKEN_PREFIX);
    var joined = new Uint8Array(prefix.length + data.length);
    joined.set(prefix, 0);
    joined.set(data, prefix.length);
    var digest = new Uint8Array(await crypto.subtle.digest("SHA-256", joined));
    return hexOf(cs64(data, digest)) + "-" + hexOf(digest);
  }

  // 音频头判断：ID3 标签，或 MPEG 帧同步（0xFF + 高位 5 位为 1）
  function isAudioHeader(bytes) {
    return (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
           (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
  }

  // opts.url   : async () => WebSocket 地址（拼 Sec-MS-GEC / 取票据的差异都在这里）
  // opts.msg   : (中文原文) => 本地化文案
  function createClient(opts) {
    var o = opts || {};
    var msg = typeof o.msg === "function" ? o.msg : function (zh) { return zh; };
    var getUrl = o.url;
    var ws = null;
    var connecting = null;
    var pending = new Map();

    function rejectAll(err) {
      for (var p of pending.values()) p.reject(err);
      pending.clear();
    }

    function drop() {
      var sock = ws;
      ws = null;
      connecting = null;
      if (sock) { try { sock.close(); } catch (e) {  } }
      rejectAll(new Error(msg("Edge 连接已断开")));
    }

    function connect() {
      if (ws && ws.readyState === 1) return Promise.resolve(ws);
      if (connecting) return connecting;
      connecting = (async function () {
        var url = await getUrl();
        var sock = new WebSocket(url);
        sock.binaryType = "arraybuffer";
        await new Promise(function (resolve, reject) {
          var settled = false;
          var timer = setTimeout(function () { fail("Edge 连接超时"); }, CONNECT_TIMEOUT);
          function fail(zh) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try { sock.close(); } catch (e) {  }
            reject(new Error(msg(zh)));
          }
          sock.onopen = function () {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve();
          };
          sock.onerror = function () { fail("Edge 连不上"); };
          sock.onclose = function () { fail("Edge 握手被拒绝"); };
        });

        sock.onmessage = function (ev) {
          var data = ev.data;
          if (typeof data === "string") {
            if (data.indexOf("Path:turn.end") >= 0) {
              var tid = /X-RequestId:([0-9a-f]+)/i.exec(data);
              var p = tid && pending.get(tid[1]);
              if (p) { pending.delete(tid[1]); p.resolve(); }
            }
            return;
          }
          var buf = new Uint8Array(data);
          if (buf.length < 2) return;
          var headLen = (buf[0] << 8) | buf[1];
          if (2 + headLen > buf.length) return;
          var head = String.fromCharCode.apply(null, buf.subarray(2, 2 + headLen));
          var id = /X-RequestId:([0-9a-f]+)/i.exec(head);
          var entry = id && pending.get(id[1]);
          if (entry) entry.chunks.push(buf.subarray(2 + headLen));
        };
        sock.onclose = function () { ws = null; connecting = null; rejectAll(new Error(msg("Edge 连接被断开"))); };
        sock.onerror = function (e) { console.debug("edge-tts: ws error", e && e.message); };

        sock.send('Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n' + JSON.stringify({
          context: { synthesis: { audio: {
            metadataoptions: { sentenceBoundaryEnabled: "false", wordBoundaryEnabled: "false" },
            outputFormat: OUTPUT_FORMAT
          } } }
        }));
        ws = sock;
        return sock;
      })().finally(function () { connecting = null; });
      return connecting;
    }

    // 合成一段文本，返回 MP3 字节（调用方自己决定转 base64 还是 Blob URL）
    // msgFn：本次调用的错误文案函数（并发调用界面语言不同以免互相踩），缺省用客户端注入的 msg
    async function speak(text, voice, lang, msgFn) {
      var useMsg = typeof msgFn === "function" ? msgFn : msg;
      var t = String(text || "").trim().slice(0, 2000);
      if (!t) throw new Error(useMsg("没有要朗读的文本"));
      var sock = await connect();
      var id = randomId();
      var chunks = [];
      var done = new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
          pending.delete(id);
          // 超时后连接已不可信，关闭以免半死连接被下次 speak 复用
          try { sock.close(); } catch (e) {  }
          reject(new Error(useMsg("Edge 合成超时")));
        }, SPEAK_TIMEOUT);
        pending.set(id, {
          chunks: chunks,
          resolve: function () { clearTimeout(timer); resolve(); },
          reject: function (e) { clearTimeout(timer); reject(e); }
        });
      });
      done.catch(function () {  });
      try {
        sock.send("X-RequestId:" + id + "\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n" +
          ssml(t, voice, ssmlLangOf(voice, lang)));
        await done;
      } catch (e) {
        if (!ws || ws.readyState !== 1) drop();
        throw e;
      }

      var total = 0;
      for (var i = 0; i < chunks.length; i++) total += chunks[i].length;
      var bytes = new Uint8Array(total);
      var at = 0;
      for (var j = 0; j < chunks.length; j++) { bytes.set(chunks[j], at); at += chunks[j].length; }
      if (!bytes.length) throw new Error(useMsg("Edge 返回了空音频"));
      if (!isAudioHeader(bytes)) throw new Error(useMsg("Edge 返回的不是音频"));
      return bytes;
    }

    return {
      connect: connect,
      drop: drop,
      speak: speak,
      isOpen: function () { return !!ws && ws.readyState === 1; }
    };
  }

  return {
    WS_BASE: WS_BASE,
    TRUSTED_TOKEN: TRUSTED_TOKEN,
    randomId: randomId,
    ssml: ssml,
    ssmlLangOf: ssmlLangOf,
    secGec: secGec,
    createClient: createClient
  };
})();
