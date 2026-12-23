#!/usr/bin/env bash
# 打包可提交到 Edge 加载项 / Chrome 应用店的 .zip
# 只包含运行所需文件：manifest.json 必须在压缩包根目录。
# 新增运行时文件必须加进下面的 FILES 数组，否则自检会漏、装上去会报错。
set -euo pipefail
cd "$(dirname "$0")/.."

command -v python3 >/dev/null 2>&1 || { echo "✗ 需要 python3（读取版本号与无 zip 时打包）" >&2; exit 1; }

VERSION=$(python3 -c "import json;print(json.load(open('manifest.json'))['version'])")
OUT="dist/local-translator-${VERSION}.zip"

# 需要进包的显式文件（目录单独列）；把运行时文件加在这里。
FILES=(
  manifest.json background.js content.js content.css i18n.js edge-tts.js
  popup.html popup.js options.html options.js
  _locales/en/messages.json _locales/zh_CN/messages.json
  icons/icon16.png icons/icon32.png icons/icon48.png icons/icon128.png
)

# 打包前确认每个文件都存在，避免在 Windows / CI 上打出一个缺文件的包
for f in "${FILES[@]}"; do
  if [ ! -f "$f" ]; then
    echo "✗ 待打包文件不存在：$f" >&2
    exit 1
  fi
done

mkdir -p dist
rm -f dist/*.zip

# 优先用 zip；Windows Git Bash 通常没有 zip，退回 python3 的 zipfile（内容一致）。
if command -v zip >/dev/null 2>&1; then
  zip -q -X "$OUT" "${FILES[@]}"
else
  python3 - "$OUT" "${FILES[@]}" <<'PY'
import sys, zipfile
out = sys.argv[1]
paths = sys.argv[2:]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for p in paths:
        z.write(p, p)
PY
fi

# 自检：manifest 在根目录，且每个 FILES 条目都确实进了包
list=$(python3 - "$OUT" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    for n in z.namelist():
        print(n)
PY
)
if ! printf '%s\n' "$list" | grep -qx 'manifest.json'; then
  echo "✗ manifest.json 不在压缩包根目录" >&2
  exit 1
fi
for f in "${FILES[@]}"; do
  if ! printf '%s\n' "$list" | grep -Fxq "$f"; then
    echo "✗ 缺少 $f" >&2
    exit 1
  fi
done

echo "✓ $OUT"
echo "  版本 $VERSION · $(printf '%s\n' "$list" | grep -c .) 个文件 · $(du -h "$OUT" | cut -f1)"
