"""Build the login-page background collage from public-domain imagery.

Downloads the images listed in SOURCES (NASA and a declassified CORONA frame from
Wikimedia Commons, all public domain), tints them into a tactical duotone, lays
them out as a mosaic and adds grid, scanline, reticle and label overlays.

    python tools/login_collage.py            # writes frontend/public/login/bg-{wide,tall}.jpg

Needs: httpx, Pillow, and a monospace TTF (JetBrains Mono or DejaVu Sans Mono).
"""

from __future__ import annotations

import io
import random
import sys
import time
from pathlib import Path

import httpx
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "frontend" / "public" / "login"
UA = {"User-Agent": "rssa-collage-builder/0.1 (https://github.com/nanda-1243/experiments)"}

# key: (url, tint, label, credit)
SOURCES = {
    "mcc_gemini": ("nasa:s65-45083", "teal",
                   "OPS FLOOR // TRACKING MAP", "NASA, Gemini V Mission Control Center, 1965 (s65-45083)"),
    "mcc_wide": ("nasa:41g-90111", "teal",
                 "FLIGHT CONTROL ROOM", "NASA, Mission Control flight control room (41g-90111)"),
    "mcc_orbit": ("nasa:jsc2009e121509", "teal",
                  "ORBIT PLOT // ENTRY", "NASA/JSC, STS-125 entry flight controllers (jsc2009e121509)"),
    "dsn_array": ("nasa:PIA26147", "green",
                  "SIGNALS // ARRAY 6", "NASA/JPL-Caltech, Deep Space Network antennas, Madrid (PIA26147)"),
    "dsn_echo": ("nasa:PIA21114", "green",
                 "TRACK // ECHO // STAR FIELD", "NASA/JPL, Goldstone tracking the Echo satelloon (PIA21114)"),
    "dsn_70m": ("nasa:PIA17792", "green",
                "DSS-14 // 70 M", "NASA/JPL-Caltech, Goldstone 70-m antenna (PIA17792)"),
    "radar_dc": ("nasa:PIA01303", "teal",
                 "SAR // 38.89N 077.03W", "NASA/JPL, SIR-C/X-SAR radar image of Washington, D.C. (PIA01303)"),
    "radar_bgd": ("nasa:PIA01839", "green",
                  "SAR // 44.82N 020.46E", "NASA/JPL, SIR-C/X-SAR radar image of Belgrade (PIA01839)"),
    "night_lights": ("nasa:iss040e091208", "amber",
                     "NIGHT PASS // ISS-040", "NASA, ISS Expedition 40 night Earth observation (iss040e091208)"),
    "nile_lights": ("nasa:GSFC_20171208_Archive_e001586", "amber", "VIIRS DNB // NILE", "NASA Earth Observatory, City lights illuminate the Nile"),
    "corona_kh4": ("https://upload.wikimedia.org/wikipedia/commons/thumb/0/0b/"
                   "Baikonur_Cosmodrome_imaged_by_a_KH-4_on_1962-05-30.jpg/"
                   "1920px-Baikonur_Cosmodrome_imaged_by_a_KH-4_on_1962-05-30.jpg", "teal", "KH-4 // 1962-05-30 // TYURATAM",
                   "CORONA KH-4 image of Baikonur Cosmodrome, 1962-05-30 (declassified, public domain; Wikimedia Commons)"),
}
COMMONS_TITLE = "File:Baikonur Cosmodrome imaged by a KH-4 on 1962-05-30.jpg"

TINTS = {
    "teal": ((2, 8, 14), (14, 116, 144), (190, 250, 255)),
    "green": ((2, 10, 6), (22, 128, 74), (200, 255, 210)),
    "amber": ((10, 5, 2), (180, 100, 20), (255, 230, 170)),
}


def font(size: int) -> ImageFont.FreeTypeFont:
    for p in ("/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Medium.ttf",
              "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"):
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def fetch(client: httpx.Client, key: str) -> Image.Image:
    url = SOURCES[key][0]
    if url.startswith("nasa:"):
        nid = url[5:]
        items = client.get(f"https://images-api.nasa.gov/asset/{nid}").json()["collection"]["items"]
        hrefs = [i["href"] for i in items]
        url = next((h for suffix in ("~large.jpg", "~medium.jpg", "~orig.jpg")
                    for h in hrefs if h.endswith(suffix)), hrefs[0])
        url = url.replace("http://", "https://")
    urls = [url]
    if "upload.wikimedia.org" in url:  # same file via the thumbnail host
        urls.append(url.replace("upload.wikimedia.org", "thumb.wikimedia.org"))
    last = None
    for attempt in range(6):
        for u in urls:
            r = client.get(u)
            if r.status_code == 200:
                return Image.open(io.BytesIO(r.content)).convert("RGB")
            last = r
        time.sleep(15 * (attempt + 1))  # Wikimedia rate limits anonymous clients
    last.raise_for_status()
    raise RuntimeError(f"could not fetch {key}")


def duotone(im: Image.Image, tint: str, contrast: float = 1.35) -> Image.Image:
    g = ImageOps.autocontrast(ImageOps.grayscale(im), cutoff=1)
    g = ImageEnhance.Contrast(g).enhance(contrast)
    dark, mid, light = TINTS[tint]
    return ImageOps.colorize(g, black=dark, mid=mid, white=light)


def cover(im: Image.Image, w: int, h: int, focus=(0.5, 0.5)) -> Image.Image:
    s = max(w / im.width, h / im.height)
    r = im.resize((max(w, int(im.width * s + 0.5)), max(h, int(im.height * s + 0.5))), Image.LANCZOS)
    x = int((r.width - w) * focus[0])
    y = int((r.height - h) * focus[1])
    return r.crop((x, y, x + w, y + h))


def bracket(d: ImageDraw.ImageDraw, x0, y0, x1, y1, color, n=18, w=2):
    for (x, y, dx, dy) in ((x0, y0, 1, 1), (x1, y0, -1, 1), (x0, y1, 1, -1), (x1, y1, -1, -1)):
        d.line([(x, y), (x + dx * n, y)], fill=color, width=w)
        d.line([(x, y), (x, y + dy * n)], fill=color, width=w)


def reticle(d: ImageDraw.ImageDraw, cx, cy, r, color):
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=color, width=2)
    d.ellipse([cx - r * 0.35, cy - r * 0.35, cx + r * 0.35, cy + r * 0.35], outline=color, width=1)
    for a, b in (((cx - r * 1.5, cy), (cx - r * 0.5, cy)), ((cx + r * 0.5, cy), (cx + r * 1.5, cy)),
                 ((cx, cy - r * 1.5), (cx, cy - r * 0.5)), ((cx, cy + r * 0.5), (cx, cy + r * 1.5))):
        d.line([a, b], fill=color, width=2)


def compose(images: dict, layout: list, W: int, H: int, seed: int) -> Image.Image:
    rnd = random.Random(seed)
    canvas = Image.new("RGB", (W, H), (3, 6, 10))
    gap = 6
    for key, (fx, fy, fw, fh), focus in layout:
        x, y = int(fx * W) + gap // 2, int(fy * H) + gap // 2
        w, h = int(fw * W) - gap, int(fh * H) - gap
        tile = duotone(cover(images[key], w, h, focus), SOURCES[key][1])
        canvas.paste(tile, (x, y))
    over = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(over)
    # fine grid + coordinate ticks
    step = 64
    for gx in range(0, W, step):
        d.line([(gx, 0), (gx, H)], fill=(120, 220, 255, 16))
    for gy in range(0, H, step):
        d.line([(0, gy), (W, gy)], fill=(120, 220, 255, 16))
    f_small, f_label = font(13), font(17)
    for gx in range(0, W, step * 4):
        d.text((gx + 4, 6), f"{gx // step:03d}", font=f_small, fill=(150, 230, 255, 120))
    for gy in range(step * 4, H, step * 4):
        d.text((6, gy + 4), f"{gy // step:03d}", font=f_small, fill=(150, 230, 255, 120))
    # per-tile labels, brackets, a few reticles
    accent = (34, 211, 238, 230)
    amber = (251, 191, 36, 230)
    for i, (key, (fx, fy, fw, fh), _) in enumerate(layout):
        x0, y0 = int(fx * W) + 14, int(fy * H) + 14
        x1, y1 = int((fx + fw) * W) - 14, int((fy + fh) * H) - 14
        col = amber if SOURCES[key][1] == "amber" else accent
        bracket(d, x0, y0, x1, y1, col)
        label = f"[{i + 1:02d}] {SOURCES[key][2]}"
        tw = d.textlength(label, font=f_label)
        d.rectangle([x0 + 6, y1 - 30, x0 + 18 + tw, y1 - 6], fill=(0, 0, 0, 150))
        d.text((x0 + 12, y1 - 28), label, font=f_label, fill=col)
        if rnd.random() < 0.45:
            cx = rnd.uniform(x0 + 60, max(x0 + 61, x1 - 60))
            cy = rnd.uniform(y0 + 60, max(y0 + 61, y1 - 80))
            reticle(d, cx, cy, rnd.uniform(18, 34), (255, 80, 80, 200))
            d.text((cx + 40, cy - 8), f"TRK-{rnd.randint(100, 999)}", font=f_small, fill=(255, 120, 120, 220))
    # scanlines
    for sy in range(0, H, 3):
        d.line([(0, sy), (W, sy)], fill=(0, 0, 0, 38))
    canvas = Image.alpha_composite(canvas.convert("RGBA"), over)
    # vignette + grain
    vig = Image.new("L", (W, H), 0)
    ImageDraw.Draw(vig).ellipse([-W * 0.25, -H * 0.3, W * 1.25, H * 1.3], fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(min(W, H) * 0.12))
    dark = Image.new("RGBA", (W, H), (0, 0, 0, 255))
    canvas = Image.composite(canvas, dark, vig).convert("RGB")
    noise = Image.effect_noise((W, H), 22).convert("RGB")
    return Image.blend(canvas, noise, 0.05)


WIDE = [  # (key, (x, y, w, h) as fractions, crop focus)
    ("mcc_gemini", (0.00, 0.00, 0.38, 0.42), (0.5, 0.35)),
    ("corona_kh4", (0.38, 0.00, 0.34, 0.26), (0.55, 0.5)),
    ("dsn_array", (0.72, 0.00, 0.28, 0.34), (0.6, 0.6)),
    ("radar_dc", (0.38, 0.26, 0.17, 0.30), (0.5, 0.5)),
    ("night_lights", (0.55, 0.26, 0.17, 0.30), (0.5, 0.5)),
    ("dsn_70m", (0.72, 0.34, 0.28, 0.32), (0.45, 0.6)),
    ("mcc_wide", (0.00, 0.42, 0.38, 0.30), (0.5, 0.5)),
    ("radar_bgd", (0.00, 0.72, 0.22, 0.28), (0.5, 0.5)),
    ("mcc_orbit", (0.22, 0.72, 0.33, 0.28), (0.5, 0.3)),
    ("nile_lights", (0.38, 0.56, 0.17, 0.16), (0.5, 0.45)),
    ("corona_kh4", (0.55, 0.56, 0.17, 0.44), (0.2, 0.5)),
    ("dsn_echo", (0.72, 0.66, 0.28, 0.34), (0.5, 0.5)),
]
TALL = [
    ("mcc_gemini", (0.00, 0.00, 1.00, 0.20), (0.5, 0.35)),
    ("corona_kh4", (0.00, 0.20, 0.60, 0.15), (0.55, 0.5)),
    ("dsn_70m", (0.60, 0.20, 0.40, 0.15), (0.45, 0.6)),
    ("radar_dc", (0.00, 0.35, 0.50, 0.16), (0.5, 0.5)),
    ("night_lights", (0.50, 0.35, 0.50, 0.16), (0.5, 0.5)),
    ("mcc_wide", (0.00, 0.51, 1.00, 0.16), (0.5, 0.5)),
    ("dsn_array", (0.00, 0.67, 0.55, 0.16), (0.6, 0.6)),
    ("radar_bgd", (0.55, 0.67, 0.45, 0.16), (0.5, 0.5)),
    ("mcc_orbit", (0.00, 0.83, 0.62, 0.17), (0.5, 0.3)),
    ("nile_lights", (0.62, 0.83, 0.38, 0.17), (0.5, 0.45)),
]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    images = {}
    with httpx.Client(timeout=60, headers=UA, follow_redirects=True) as c:
        for key in SOURCES:
            print("fetch", key, file=sys.stderr)
            images[key] = fetch(c, key)
    compose(images, WIDE, 2400, 1350, seed=7).save(OUT / "bg-wide.jpg", quality=80, optimize=True, progressive=True)
    compose(images, TALL, 1200, 2133, seed=11).save(OUT / "bg-tall.jpg", quality=80, optimize=True, progressive=True)
    credits = ["Login background collage: public-domain imagery, tinted and composited.", ""]
    credits += [f"[{i + 1:02d}] {SOURCES[k][3]}" for i, k in enumerate(dict.fromkeys(k for k, _, _ in WIDE))]
    credits += ["", "NASA imagery: https://images.nasa.gov (not subject to copyright in the US).",
                "CORONA imagery: declassified 1995 (Executive Order 12951), public domain; "
                "https://commons.wikimedia.org/wiki/" + COMMONS_TITLE.replace(" ", "_")]
    (OUT / "CREDITS.txt").write_text("\n".join(credits) + "\n")
    for f in sorted(OUT.iterdir()):
        print(f.name, f.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
