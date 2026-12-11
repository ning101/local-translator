#!/usr/bin/env bash
# 打包可提交到 Edge 加载项 / Chrome 应用店的 .zip
# 只包含运行所需文件：manifest.json 必须在压缩包根目录
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(python3 -c "import json;print(json.load(open('manifest.json'))['version'])")
OUT="dist/local-translator-${VERSION}.zip"

mkdir -p dist
rm -f "$OUT"

zip -r -q "$OUT" \
  manifest.json \
  background.js \
  content.js \
  content.css \
  i18n.js \
  edge-tts.js \
  _locales \
  popup.html popup.js \
  options.html options.js \
  icons \
  -x '*.DS_Store'

# 自检：manifest 必须在根目录，图标必须齐
if ! unzip -l "$OUT" | grep -q ' manifest.json$'; then
  echo "✗ manifest.json 不在压缩包根目录" >&2
  exit 1
fi

for f in icons/icon16.png icons/icon32.png icons/icon48.png icons/icon128.png \
         i18n.js edge-tts.js _locales/en/messages.json _locales/zh_CN/messages.json; do
  if ! unzip -l "$OUT" | grep -q " $f$"; then
    echo "✗ 缺少 $f" >&2
    exit 1
  fi
done

echo "✓ $OUT"
echo "  版本 $VERSION · $(unzip -l "$OUT" | tail -1 | awk '{print $2}') 个文件 · $(du -h "$OUT" | cut -f1)"
