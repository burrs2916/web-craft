#!/usr/bin/env bash
# Capture one Store screenshot of the running WebCraft app.
#   wc-shot-one.sh <lang> <route> <slug>
# Writes the state files the Vite harness reads, restarts the app so it
# boots in the requested language + route, then captures the window.
set -uo pipefail

LANG_="$1"
ROUTE="$2"
SLUG="$3"

ROOT="/Volumes/HPFX900固态盘/GITHUB_PRO/web-craft"
# en-US → screenshots-en, zh-CN → screenshots-zh
DIR="screenshots-zh"
[ "$LANG_" = "en-US" ] && DIR="screenshots-en"
OUT="$ROOT/docs/store-listing/store-assets/$DIR"
STATE="/tmp/wc-shot"
mkdir -p "$OUT" "$STATE"

echo "$LANG_" > "$STATE/lang.txt"
echo "$ROUTE" > "$STATE/route.txt"

# restart app so the webview re-requests "/" and picks up lang + route
pkill -f "target/debug/web-craft" 2>/dev/null || true
sleep 2

cd "$ROOT"
nohup ./target/debug/web-craft > "/tmp/wc-shot/app-$SLUG.log" 2>&1 &
sleep 17

WIN=$(/tmp/wc-listwin | grep -E "	web-craft	" | head -1 | cut -f1)
if [ -z "$WIN" ]; then echo "!! no window for $SLUG"; exit 1; fi
screencapture -x -l"$WIN" /tmp/wc-capture-raw.png

python3 - /tmp/wc-capture-raw.png "$OUT/$SLUG.png" << 'PY'
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src)
w, h = im.size
pad, title = 34, 28
im.crop((pad, pad + title, w - pad, h - pad)).save(dst, "PNG")
print(f"{dst} <- {im.size}")
PY
