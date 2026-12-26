#!/usr/bin/env bash
# Capture one app-window screenshot for the Microsoft Store listing.
#
#   capture_app.sh <lang> <route> <slug> [out-dir] [query]
#     <lang>   zh-CN | en-US
#     <route>  /editor | /websites | /ai-copilot | /sftp | /agent | ...
#     <slug>   output file name without extension
#     [query]  extra query string for the harness URL (e.g. "newsite=1")
#
# The Vite shot harness reads the language and the route from
# /tmp/wc-shot/{lang,route}.txt on every request, so only the app has to be
# restarted — the harness keeps running.
set -uo pipefail

LANG_="$1"
ROUTE="$2"
SLUG="$3"
OUTDIR="${4:-/Volumes/HPFX900固态盘/GITHUB_PRO/web-craft/docs/store-listing/store-assets/screenshots-zh}"
QUERY="${5:-}"

ROOT="/Volumes/HPFX900固态盘/GITHUB_PRO/web-craft"
STATE="/tmp/wc-shot"
mkdir -p "$OUTDIR" "$STATE"

printf '%s' "$LANG_" > "$STATE/lang.txt"
printf '%s' "$ROUTE" > "$STATE/route.txt"
printf '%s' "$QUERY" > "$STATE/query.txt"

TAURI_WINDOW='{"app":{"windows":[{"title":"WebCraft","width":1920,"height":1000,"minWidth":800,"minHeight":600,"resizable":true,"fullscreen":false,"decorations":true,"transparent":false,"dragDropEnabled":false,"devtools":true,"center":true,"x":0,"y":25}]}}'

pkill -f "target/debug/web-craft" 2>/dev/null || true
sleep 2

cd "$ROOT"
TAURI_CONFIG="$TAURI_WINDOW" nohup ./target/debug/web-craft > "$STATE/app-$SLUG.log" 2>&1 &
sleep 16

WIN=$(/tmp/wc-listwin | grep -E "	web-craft	" | head -1 | cut -f1)
if [ -z "$WIN" ]; then echo "!! no web-craft window for $SLUG"; exit 1; fi
screencapture -x -l"$WIN" "$STATE/$SLUG-raw.png"

python3 - "$STATE/$SLUG-raw.png" "$OUTDIR/$SLUG.png" << 'PY'
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src)
w, h = im.size
pad, title = 34, 28
im2 = im.crop((pad, pad + title, w - pad, h - pad))
im2.save(dst, "PNG")
print(f"{dst} <- {im.size} -> {im2.size}")
PY
