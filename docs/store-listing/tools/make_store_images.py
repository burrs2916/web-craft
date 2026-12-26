#!/usr/bin/env python3
"""Generate Microsoft Store listing images for AI-WebCraft (zh-CN / en-US).

Outputs (per language):
  poster-9x16-720x1080.png     Store logo, portrait  (Windows 10/11 main logo)
  boxart-1x1-1080x1080.png     Store logo, square
  hero-16x9-1920x1080.png      Super hero art (NO product title allowed)
  tile-300x300 / 150 / 71      App tile icons (icon only, no text)

Microsoft compliance rules baked in here (learn.microsoft.com
/windows/apps/publish/publish-your-app/msix/screenshots-and-images):
  * Poster art / Box art may carry the product name, but NOT marketing
    messaging or feature bullets -> the tagline was removed, name only.
  * If the name is rendered on the art it must meet 4.5:1 contrast, so the
    name sits on a deep-navy panel (measured ratio printed at the end).
  * Nothing goes in the bottom third (the Store overlays text/gradient there),
    so the name block ends at ~65% of the height.
  * Super hero art must not contain the product title or any other text,
    so it carries no wordmark, no letterform and no app UI.
  * App tile icons should avoid typography -> icon only, already compliant.

Usage:
  python3 docs/store-listing/tools/make_store_images.py
"""

from __future__ import annotations

import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
ICON_SRC = os.path.join(ROOT, "src-tauri", "icons", "icon.png")
OUT_ROOT = os.path.join(ROOT, "docs", "store-listing", "images")

# ---------------------------------------------------------------- brand tokens
TOP = (23, 162, 201)        # icon gradient head (teal)
BOTTOM = (30, 111, 217)     # icon gradient tail (blue)
INK = (7, 24, 38)           # deep navy for hero / tiles
WHITE = (255, 255, 255)

# Deep-navy name panel. White text on PANEL measures ~14.6:1, comfortably
# above the 4.5:1 accessibility floor Microsoft expects when the product
# name is rendered on poster art / box art.
PANEL = (10, 28, 50)

FONT_LATIN_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
FONT_LATIN_BLACK = "/System/Library/Fonts/Supplemental/Arial Black.ttf"

COPY = {
    # Microsoft requires the Store logo and Box art to carry the product
    # name only. A tagline ("AI Visual Website Builder" / "AI 可视化网站编辑器")
    # counts as marketing messaging and gets the listing rejected, so the
    # art carries the name and nothing else.
    "en-US": {"name": "AI-WebCraft"},
    "zh-CN": {"name": "AI-WebCraft"},
}


def relative_luminance(rgb: tuple[int, int, int]) -> float:
    """WCAG relative luminance of an sRGB colour."""
    def ch(c: int) -> float:
        c = c / 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (ch(x) for x in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast_ratio(fg: tuple[int, int, int], bg: tuple[int, int, int]) -> float:
    l1, l2 = relative_luminance(fg), relative_luminance(bg)
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def font(path: str, size: int, index: int | None = None) -> ImageFont.FreeTypeFont:
    if index is None:
        return ImageFont.truetype(path, size)
    return ImageFont.truetype(path, size, index=index)


def gradient(size: tuple[int, int], top: tuple, bottom: tuple, diagonal: bool = True) -> Image.Image:
    w, h = size
    base = Image.new("RGB", (w, h), top)
    draw = ImageDraw.Draw(base)
    span = (w + h) if diagonal else h
    for i in range(span):
        t = i / max(span - 1, 1)
        color = tuple(int(top[c] + (bottom[c] - top[c]) * t) for c in range(3))
        if diagonal:
            draw.line([(i, 0), (0, i)], fill=color, width=2)
        else:
            draw.line([(0, i), (w, i)], fill=color)
    return base


def blueprint(base: Image.Image, spacing: int = 46, alpha: int = 26) -> Image.Image:
    """Overlay a faint technical grid to read as a design/engineering tool."""
    w, h = base.size
    grid = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(grid)
    for x in range(0, w, spacing):
        d.line([(x, 0), (x, h)], fill=(255, 255, 255, alpha))
    for y in range(0, h, spacing):
        d.line([(0, y), (w, y)], fill=(255, 255, 255, alpha))
    return Image.alpha_composite(base.convert("RGBA"), grid)


def vignette(base: Image.Image, strength: int = 120) -> Image.Image:
    w, h = base.size
    mask = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(mask)
    d.ellipse([-w * 0.35, -h * 0.35, w * 1.35, h * 1.35], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(min(w, h) * 0.22))
    shade = Image.new("RGBA", (w, h), (0, 0, 0, strength))
    inv = mask.point(lambda v: 255 - v)
    shade.putalpha(inv.point(lambda v: int(v * strength / 255)))
    return Image.alpha_composite(base.convert("RGBA"), shade)


def rounded_icon(size: int) -> Image.Image:
    """Source app icon, trimmed to its rounded square, resized."""
    img = Image.open(ICON_SRC).convert("RGBA")
    return img.resize((size, size), Image.LANCZOS)


def soft_shadow(img: Image.Image, radius: int = 34, offset: int = 18, opacity: int = 110) -> Image.Image:
    alpha = img.split()[-1]
    shadow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    shadow.putalpha(alpha.filter(ImageFilter.GaussianBlur(radius)).point(lambda v: int(v * opacity / 255)))
    canvas = Image.new("RGBA", img.size, (0, 0, 0, 0))
    canvas.paste(shadow, (0, offset), shadow)
    canvas.paste(img, (0, 0), img)
    return canvas


def text_center(draw: ImageDraw.ImageDraw, xy: tuple[int, int], text: str,
                f: ImageFont.FreeTypeFont, fill) -> None:
    l, t, r, b = draw.textbbox((0, 0), text, font=f)
    draw.text((xy[0] - (r + l) / 2, xy[1] - (b + t) / 2), text, font=f, fill=fill)


def build_poster(lang: str, scale: int = 1) -> Image.Image:
    """720x1080 (or 2x) store logo — product name only, bottom third empty."""
    W, H = 720 * scale, 1080 * scale
    copy = COPY[lang]

    base = gradient((W, H), TOP, BOTTOM).convert("RGBA")
    base = blueprint(base, spacing=40 * scale, alpha=22)
    base = vignette(base, strength=140)

    icon = soft_shadow(rounded_icon(340 * scale), radius=26 * scale, offset=14 * scale, opacity=130)
    base.alpha_composite(icon, ((W - 340 * scale) // 2, 140 * scale))

    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    # name panel: 545..700 of 1080 -> ends at 65%, bottom third stays clean
    panel = (40 * scale, 545 * scale, W - 40 * scale, 700 * scale)
    d.rounded_rectangle(panel, radius=18 * scale, fill=PANEL + (238,))
    d.rounded_rectangle(panel, radius=18 * scale, outline=(255, 255, 255, 46), width=2 * scale)

    f_title = font(FONT_LATIN_BLACK, 84 * scale)
    text_center(d, (W // 2, 622 * scale), copy["name"], f_title, WHITE)

    base = Image.alpha_composite(base, overlay)
    return base.convert("RGB")


def build_boxart(lang: str, scale: int = 1) -> Image.Image:
    """1080x1080 (or 2x) square store logo — product name only."""
    W = 1080 * scale
    copy = COPY[lang]

    base = gradient((W, W), TOP, BOTTOM).convert("RGBA")
    base = blueprint(base, spacing=54 * scale, alpha=20)
    base = vignette(base, strength=130)

    icon = soft_shadow(rounded_icon(380 * scale), radius=30 * scale, offset=16 * scale, opacity=130)
    base.alpha_composite(icon, ((W - 380 * scale) // 2, 130 * scale))

    overlay = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    # name panel ends at ~65% of 1080 -> bottom third stays clean
    panel = (50 * scale, 560 * scale, W - 50 * scale, 700 * scale)
    d.rounded_rectangle(panel, radius=18 * scale, fill=PANEL + (238,))
    d.rounded_rectangle(panel, radius=18 * scale, outline=(255, 255, 255, 46), width=2 * scale)

    f_title = font(FONT_LATIN_BLACK, 112 * scale)
    text_center(d, (W // 2, 630 * scale), copy["name"], f_title, WHITE)

    base = Image.alpha_composite(base, overlay)
    return base.convert("RGB")


def build_hero() -> Image.Image:
    """16:9 super hero art.

    Microsoft: "the image must not contain the product title or any other
    text". So no wordmark, no letterform (the 'M' emblem is a letter), no
    app UI. Abstract light/geometry only, with the focal weight kept in the
    centre because some Store layouts crop the edges.
    """
    W, H = 1920, 1080
    base = gradient((W, H), INK, (13, 62, 108)).convert("RGBA")
    base = blueprint(base, spacing=60, alpha=16)

    # soft colour glows (cyan + indigo), pure abstract light
    glow_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow_layer)
    gd.ellipse([W - 820, H - 560, W + 160, H + 320], fill=(56, 189, 248, 130))
    gd.ellipse([-300, -360, 660, 600], fill=(129, 140, 248, 105))
    gd.ellipse([W // 2 - 330, H // 2 - 330, W // 2 + 330, H // 2 + 330],
               fill=(56, 189, 248, 60))
    glow_layer = glow_layer.filter(ImageFilter.GaussianBlur(200))
    base = Image.alpha_composite(base, glow_layer)

    # NOTE: translucent shapes must be drawn on their own RGBA layer and then
    # alpha-composited. Drawing straight onto `base` replaces the alpha channel
    # instead of blending, and the final convert("RGB") would then show them
    # as solid white.
    art = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(art)

    # concentric arcs radiating from the centre
    cx, cy = W // 2, H // 2
    for r, a in ((250, 70), (390, 52), (540, 38), (700, 26)):
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(255, 255, 255, a), width=2)

    # abstract layout blocks — a generic wireframe composition, not app UI
    blocks = [
        (150, 150, 620, 300, 26), (150, 330, 620, 470, 18), (150, 500, 620, 640, 14),
        (690, 150, 1160, 300, 22), (690, 330, 1160, 470, 30), (690, 500, 1160, 640, 16),
        (1230, 150, 1700, 300, 18), (1230, 330, 1700, 470, 26), (1230, 500, 1700, 640, 20),
        (150, 700, 880, 930, 14), (950, 700, 1700, 930, 18),
    ]
    for x0, y0, x1, y1, a in blocks:
        d.rounded_rectangle([x0, y0, x1, y1], radius=16, fill=(255, 255, 255, a),
                            outline=(255, 255, 255, min(a + 26, 90)), width=2)

    # one accent block to lead the eye
    d.rounded_rectangle([690, 330, 1160, 470], radius=16, fill=(56, 189, 248, 70),
                        outline=(56, 189, 248, 190), width=3)

    base = Image.alpha_composite(base, art)

    # diagonal light sweep
    sweep = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sweep)
    sd.polygon([(0, H), (W * 0.62, 0), (W * 0.92, 0), (W * 0.30, H)],
               fill=(255, 255, 255, 18))
    sweep = sweep.filter(ImageFilter.GaussianBlur(40))
    base = Image.alpha_composite(base, sweep)

    # vignette to keep the centre bright and edges calm
    base = vignette(base, strength=120)
    return base.convert("RGB")


def build_tiles() -> dict[str, Image.Image]:
    out = {}
    for size in (300, 150, 71):
        img = rounded_icon(size).convert("RGB")
        out[str(size)] = img
    return out


def main() -> None:
    # store-assets/logos holds the brand art, one folder per language
    # (same convention as sight-folio): the poster carries a language-specific
    # tagline, so en-US / zh-CN must never overwrite each other.
    #
    #   logos/<lang>/poster-9x16-720x1080.png    ← upload (Windows 10/11 logo)
    #   logos/<lang>/boxart-1x1-1080x1080.png    ← upload (square)
    #   logos/<lang>/hero-16x9-1920x1080.png     ← upload (super hero art)
    #   logos/<lang>/tile-{300,150,71}.png       ← upload (app tiles)
    #   logos/<lang>/2x/poster-1440x2160.png      ← print / future master
    #   logos/<lang>/2x/box-art-2160x2160.png
    assets = os.path.abspath(os.path.join(HERE, "..", "store-assets", "logos"))
    os.makedirs(assets, exist_ok=True)

    for lang in ("en-US", "zh-CN"):
        lang_dir = os.path.join(assets, lang)
        os.makedirs(lang_dir, exist_ok=True)

        build_poster(lang).save(os.path.join(lang_dir, "poster-9x16-720x1080.png"), "PNG")
        build_boxart(lang).save(os.path.join(lang_dir, "boxart-1x1-1080x1080.png"), "PNG")
        build_hero().save(os.path.join(lang_dir, "hero-16x9-1920x1080.png"), "PNG")
        for size, img in build_tiles().items():
            img.save(os.path.join(lang_dir, f"tile-{size}x{size}.png"), "PNG")
        print(f"[ok] {lang} -> {lang_dir}")

        # 2x masters for print / future use (same names as sight-folio)
        master = os.path.join(lang_dir, "2x")
        os.makedirs(master, exist_ok=True)
        build_poster(lang, scale=2).save(os.path.join(master, "poster-1440x2160.png"), "PNG")
        build_boxart(lang, scale=2).save(os.path.join(master, "box-art-2160x2160.png"), "PNG")
        print(f"[ok] {lang} 2x masters -> {master}")

    ratio = contrast_ratio(WHITE, PANEL)
    verdict = "PASS" if ratio >= 4.5 else "FAIL"
    print(f"[check] product-name contrast on the navy panel: "
          f"white on rgb{PANEL} = {ratio:.2f}:1 (Microsoft floor 4.5:1) -> {verdict}")


if __name__ == "__main__":
    main()
