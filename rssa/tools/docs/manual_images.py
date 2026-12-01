"""Builds the user manual's images (frontend/public/manual/img) from captured screens.

  python3 tools/docs/manual_images.py <frames-dir> <screens-dir> [out-dir]

frames-dir   output of stories.cjs (desktop-<story>-NN.png)
screens-dir  output of screens.cjs (welcome, rails-raw, search, presets, overview-raw + rects, phone)
"""
import json
import os
import sys
from PIL import Image, ImageDraw, ImageFont

FRAMES, U = sys.argv[1], sys.argv[2]
OUT = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(__file__), '..', '..', 'frontend', 'public', 'manual', 'img')
os.makedirs(OUT, exist_ok=True)
def jpg(src, name, w=None, q=80):
    im = src if isinstance(src, Image.Image) else Image.open(src)
    im = im.convert('RGB')
    if w and im.width > w:
        im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    im.save(f'{OUT}/{name}', quality=q, optimize=True, progressive=True)
# story frames: manual name <- captured step (the quick story gained "The rails" as step 2)
frames = {
    'quick-rails': 'quick-02', 'quick-02': 'quick-03', 'quick-04': 'quick-05', 'quick-07': 'quick-08', 'quick-08': 'quick-09',
    'sharp-02': 'sharp-02', 'sharp-03': 'sharp-03', 'sharp-06': 'sharp-06',
    'past-02': 'past-02', 'past-03': 'past-03', 'past-05': 'past-05',
    'radar-03': 'radar-03', 'radar-06': 'radar-06',
    'fresh-02': 'fresh-02', 'fresh-04': 'fresh-04', 'fresh-06': 'fresh-06',
    'follow-03': 'follow-03', 'space-01': 'space-01', 'space-02': 'space-02',
}
for name, f in frames.items():
    jpg(f'{FRAMES}/desktop-{f}.png', f'{name}.jpg')
jpg(f'{U}/welcome.png', 'welcome.jpg')
jpg(f'{U}/search.png', 'search.jpg')
jpg(f'{U}/presets.png', 'presets.jpg')
# both rails with every label: left and right strips side by side
r = Image.open(f'{U}/rails-raw.png').convert('RGB')
W, H = r.size
cut = r.crop((0, 0, 330, H - 170)), r.crop((W - 330, 0, W, H - 170))
rails = Image.new('RGB', (680, H - 170), (7, 11, 20)); rails.paste(cut[0], (0, 0)); rails.paste(cut[1], (350, 0))
jpg(rails, 'rails.jpg')
# phone: two screens side by side
a = Image.open(f'{U}/phone.png').convert('RGB'); b = Image.open(f'{U}/phone-results.png').convert('RGB')
w, h = a.size
ph = Image.new('RGB', (w * 2 + 40, h), (7, 11, 20)); ph.paste(a, (0, 0)); ph.paste(b, (w + 40, 0))
jpg(ph.resize((ph.width * 2 // 5, ph.height * 2 // 5), Image.LANCZOS), 'phone.jpg')
# annotated overview: numbered callouts matching the table in the manual
shot = Image.open(f'{U}/overview-raw.png').convert('RGB')
M = 0
im = shot.copy()
R = json.load(open(f'{U}/overview-rects.json'))
d = ImageDraw.Draw(im, 'RGBA')
try:
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 15)
except OSError:
    font = ImageFont.load_default()
def badge(n, x, y):
    rr = 13
    d.ellipse((x - rr, y - rr, x + rr, y + rr), fill=(250, 204, 21, 255), outline=(10, 14, 24, 255), width=2)
    t = str(n); tw = d.textlength(t, font=font)
    d.text((x - tw / 2, y - 9), t, fill=(10, 14, 24, 255), font=font)
def box(rc, col=(250, 204, 21, 220)):
    d.rounded_rectangle((rc['x'] - 2, rc['y'] - 2, rc['x'] + rc['w'] + 2, rc['y'] + rc['h'] + 2), radius=10, outline=col, width=2)
def right_of(rc, n, dy=0):
    badge(n, rc['x'] + rc['w'] + 20, rc['y'] + rc['h'] / 2 + dy)
def left_of(rc, n, dy=0):
    badge(n, rc['x'] - 20, rc['y'] + rc['h'] / 2 + dy)
for k in ['search', 'logo', 'find', 'refine', 'help', 'layers', 'views', 'zoom', 'stack']:
    if R.get(k): box(R[k])
badge(1, R['search']['x'] - 20, R['search']['y'] + R['search']['h'] / 2)
right_of(R['logo'], 2)
right_of(R['find'], 3)
right_of(R['refine'], 4)
right_of(R['help'], 5)
left_of(R['layers'], 6)
left_of(R['views'], 7)
left_of(R['zoom'], 7)
badge(8, R['stack']['x'] - 20, R['stack']['y'] + 18)
badge(9, R['results']['x'] - 20, R['results']['y'] + 40)
badge(10, R['timeline']['x'] + 330, R['timeline']['y'] - 4)
im.save(f'{OUT}/overview.jpg', quality=82, optimize=True, progressive=True)
print('done')
