#!/usr/bin/env python3
"""Rasterize draw ops from render-shots.mjs into a JPEG screenshot.
Usage: node tools/render-shots.mjs beacon | python3 tools/raster.py screenshots/3-beacon.jpg
"""
import json, math, sys
from PIL import Image, ImageDraw, ImageFont

W, H = 960, 600
ops = json.load(sys.stdin)
img = Image.new("RGB", (W, H), (121, 178, 100))
overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
d = ImageDraw.Draw(overlay, "RGBA")

def parse_color(c, alpha=1.0):
    if isinstance(c, dict):  # gradient: use its first stop, alpha scaled
        stops = c.get("stops") or [[0, "#ffffff"]]
        return parse_color(stops[0][1], alpha * 0.55)
    c = str(c)
    if c.startswith("rgba"):
        parts = [float(p) for p in c[5:-1].split(",")]
        return (int(parts[0]), int(parts[1]), int(parts[2]), int(parts[3] * alpha * 255))
    if c.startswith("rgb"):
        parts = [int(float(p)) for p in c[4:-1].split(",")]
        return (*parts, int(alpha * 255))
    c = c.lstrip("#")
    if len(c) == 3:
        c = "".join(ch * 2 for ch in c)
    return (int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16), int(alpha * 255))

FONTS = {}
def font(size, bold=False, italic=False):
    key = (int(size), bold, italic)
    if key not in FONTS:
        names = []
        if bold and italic: names = ["DejaVuSerif-BoldItalic.ttf"]
        elif bold: names = ["DejaVuSerif-Bold.ttf"]
        elif italic: names = ["DejaVuSerif-Italic.ttf"]
        else: names = ["DejaVuSerif.ttf"]
        f = None
        for base in ("/usr/share/fonts/truetype/dejavu/", "/usr/share/fonts/"):
            try:
                f = ImageFont.truetype(base + names[0], max(8, int(size))); break
            except OSError:
                continue
        FONTS[key] = f or ImageFont.load_default()
    return FONTS[key]

def lerp_color(c1, c2, t):
    return tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(4))

def draw_gradient(op, a):
    """Approximate canvas gradients: radial = concentric rings, linear = bands."""
    style = op["style"]; stops = style.get("stops") or [[0, "#ffffff"], [1, "rgba(255,255,255,0)"]]
    cols = [(s[0], parse_color(s[1], a)) for s in stops]
    def col_at(t):
        for i in range(len(cols) - 1):
            if cols[i][0] <= t <= cols[i + 1][0]:
                span = max(1e-6, cols[i + 1][0] - cols[i][0])
                return lerp_color(cols[i][1], cols[i + 1][1], (t - cols[i][0]) / span)
        return cols[-1][1]
    if style.get("grad") == "radial":
        cx, cy, _r0, _x1, _y1, r1 = style["coords"]
        steps = 16
        for i in range(steps, 0, -1):
            r = r1 * i / steps
            c = col_at((i - 0.5) / steps)
            # annulus only (outline), so layers never stack into a solid disc
            d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=c,
                      width=max(1, int(r1 / steps) + 1))
    else:
        x0, y0, x1, y1 = style["coords"]
        steps = 24
        for i in range(steps):
            t0, t1 = i / steps, (i + 1) / steps
            if abs(y1 - y0) >= abs(x1 - x0):
                ya, yb = y0 + (y1 - y0) * t0, y0 + (y1 - y0) * t1
                d.rectangle([0, min(ya, yb), W, max(ya, yb) + 1], fill=col_at((t0 + t1) / 2))
            else:
                xa, xb = x0 + (x1 - x0) * t0, x0 + (x1 - x0) * t1
                d.rectangle([min(xa, xb), 0, max(xa, xb) + 1, H], fill=col_at((t0 + t1) / 2))

def flush():
    """Composite the overlay onto the base and start a fresh overlay.
    PIL alpha-blending onto a transparent overlay distorts colours when a
    translucent full-screen wash lands on it, so flush before such ops."""
    global img, overlay, d
    img = Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay, "RGBA")

for idx, op in enumerate(ops):
    a = op.get("alpha", 1)
    if idx and idx % 220 == 0:
        flush()
    for sub in op.get("path", []):
        if sub:
            xs = [p[0] for p in sub]; ys = [p[1] for p in sub]
            if max(xs) - min(xs) > W * 0.9 and max(ys) - min(ys) > H * 0.9:
                flush(); break
    if op["op"] == "fill" and isinstance(op.get("style"), dict):
        # gradient annuli must land on a fresh overlay: PIL alpha-blending
        # them over a translucent wash erases the wash's alpha (bright disc)
        flush(); draw_gradient(op, a); flush(); continue
    if op["op"] in ("fill", "stroke"):
        col = parse_color(op.get("style", "#000"), a)
        for sub in op.get("path", []):
            pts = [(p[0], p[1]) for p in sub]
            if len(pts) < 2:
                continue
            if op["op"] == "fill" and len(pts) >= 3:
                d.polygon(pts, fill=col)
            else:
                d.line(pts, fill=col, width=max(1, int(op.get("width", 1))), joint="curve")
    elif op["op"] == "text":
        f = font(op["size"], op.get("bold"), op.get("italic"))
        col = parse_color(op.get("style", "#fff"), a)
        x, y = op["at"]
        anchor = {"left": "ls", "center": "ms", "right": "rs"}.get(op.get("align", "left"), "ls")
        d.text((x, y), op["text"], font=f, fill=col, anchor=anchor)

img = Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")
out = sys.argv[1]
img.save(out, quality=86)
print(out, img.size)
