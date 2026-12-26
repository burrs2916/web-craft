#!/usr/bin/env bash
# Capture a WebCraft window screenshot for the Microsoft Store listing.
#   wc-shot.sh <lang> <route> <slug>
# - restarts the Vite harness with the given language/route
# - relaunches the app, activates it, captures the window, crops the client area
set -euo pipefail

LANG_="$1"        # zh-CN | en-US
ROUTE="$2"        # /editor | /agent | /published | ...
SLUG="$3"         # output file name (without extension)

ROOT="/Volumes/HPFX900固态盘/GITHUB_PRO/web-craft"
# en-US → screenshots-en, zh-CN → screenshots-zh
DIR="screenshots-zh"
[ "$LANG_" = "en-US" ] && DIR="screenshots-en"
OUT="$ROOT/docs/store-listing/store-assets/$DIR"
TMP="/tmp/wc-shot"
mkdir -p "$OUT" "$TMP"

echo "== kill old instances =="
pkill -f "target/debug/web-craft" 2>/dev/null || true
lsof -tiTCP:1521 -sTCP:LISTEN | xargs kill -TERM 2>/dev/null || true
sleep 2

echo "== start vite harness ($LANG_ $ROUTE) =="
cd "$ROOT"
SHOT_LANG="$LANG_" SHOT_ROUTE="$ROUTE" nohup npx vite --config vite.shot.config.ts > "$TMP/vite.log" 2>&1 &
for i in $(seq 1 40); do
  code=$(curl -s -o /dev/null -w "%{http_code}" "http://localhost:1521/" || true)
  [ "$code" = "302" ] && break
  sleep 1
done

echo "== launch app =="
cd "$ROOT"
nohup ./target/debug/web-craft > "$TMP/app-$SLUG.log" 2>&1 &
sleep 16

echo "== capture =="
WIN=$(/tmp/wc-listwin | grep -E "	web-craft	" | head -1 | cut -f1)
if [ -z "$WIN" ]; then echo "!! no WebCraft window found"; exit 1; fi
echo "window id: $WIN"
screencapture -x -l"$WIN" "$TMP/$SLUG-raw.png"

python3 - "$TMP/$SLUG-raw.png" "$OUT/$SLUG.png" << 'PY'
import sys
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src)
w, h = im.size
# strip the drop shadow (screencapture -l includes it) and the macOS title bar
pad = 34
title = 28
left, top, right, bottom = pad, pad + title, w - pad, h - pad
im2 = im.crop((left, top, right, bottom))
im2.save(dst, "PNG")
print(f"cropped {im.size} -> {im2.size} -> {dst}")
PY

sips -g pixelWidth -g pixelHeight "$OUT/$SLUG.png" | tail -2
echo "== done: $OUT/$SLUG.png =="
