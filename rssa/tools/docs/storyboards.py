"""Builds docs/STORYBOARDS.md and docs/storyboards/*.jpg from stories.cjs output.

  python3 tools/docs/storyboards.py <frames-dir> [docs-dir]

Every guided story becomes a storyboard: one frame per step with its live caption,
exactly as the story plays in the app (? Guide -> Guided stories).
"""
import json
import os
import sys
from PIL import Image

FRAMES = sys.argv[1]
DOCS = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', '..', 'docs')
IMG = os.path.join(DOCS, 'storyboards')
os.makedirs(IMG, exist_ok=True)
caps = json.load(open(os.path.join(FRAMES, 'desktop-captions.json')))
VIDEOS = os.path.join(DOCS, 'videos')

out = ['# RSSA storyboards', '',
       'The guided stories of the app, frame by frame. Each one plays on live data in the app',
       '(**Guide → Guided stories**, or the links below); the captions are the ones shown on screen,',
       'with numbers from the data at capture time. Videos of the stories playing are in',
       '[`videos/`](videos/). Regenerate everything with the scripts in [`../tools/docs`](../tools/docs/README.md).', '']
out.append('| Story | Steps | Video | Play live |')
out.append('|---|---|---|---|')
for sid, s in caps.items():
    vid = f'[desktop](videos/desktop-{sid}.mp4)' if os.path.exists(os.path.join(VIDEOS, f'desktop-{sid}.mp4')) else ''
    if os.path.exists(os.path.join(VIDEOS, f'phone-{sid}.mp4')):
        vid += ' · [phone](videos/phone-' + sid + '.mp4)'
    out.append(f"| [{s['icon']} {s['title']}](#{sid}) | {len(s['steps'])} | {vid} | [play](https://rssa-tau.vercel.app/?tour={sid}) |")
out.append('')
for sid, s in caps.items():
    out += [f'<a name="{sid}"></a>', '', f"## {s['icon']} {s['title']}", '',
            f"*{s['summary']}* · about {s['minutes']} min · [play in the app](https://rssa-tau.vercel.app/?tour={sid})", '']
    if s.get('learn'):
        out.append('You learn: ' + ' · '.join(s['learn']) + '.')
        out.append('')
    for i, st in enumerate(s['steps'], 1):
        name = f'{sid}-{i:02d}.jpg'
        im = Image.open(os.path.join(FRAMES, st['file'])).convert('RGB')
        im = im.resize((1200, round(im.height * 1200 / im.width)), Image.LANCZOS)
        im.save(os.path.join(IMG, name), quality=74, optimize=True, progressive=True)
        text = st['text'].replace('\n\n', '<br>')
        out += [f"### {i}. {st['title']}", '', text, '', f'![{sid} step {i}](storyboards/{name})', '']
open(os.path.join(DOCS, 'STORYBOARDS.md'), 'w').write('\n'.join(out))
print(f'{sum(len(s["steps"]) for s in caps.values())} frames, {len(caps)} stories')
