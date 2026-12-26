#!/usr/bin/env bash
# Capture the running WebCraft window and crop to the client area.
#   wc-capture.sh <output.png>
set -euo pipefail
DST="$1"
mkdir -p "$(dirname "$DST")"
# main editor window only (skip preview / Preview windows)
WIN=$(/tmp/wc-listwin | awk -F"\t" '$2=="web-craft" && $3=="WebCraft" {print $1; exit}')
if [ -z "$WIN" ]; then echo "!! no WebCraft window"; exit 1; fi
screencapture -x -l"$WIN" /tmp/wc-capture-raw.png
python3 - /tmp/wc-capture-raw.png "$DST" << 'PY'
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src)
w, h = im.size
pad, title = 34, 28
im.crop((pad, pad + title, w - pad, h - pad)).save(dst, "PNG")
print(f"{dst} {im.size} -> cropped")
PY
sips -g pixelWidth -g pixelHeight "$DST" | tail -2
