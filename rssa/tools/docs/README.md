# Documentation tooling

Scripts that regenerate the user-facing docs from the running app, so screenshots,
storyboards and videos always show the current interface and live data.

| Output | Where | Made by |
|---|---|---|
| User manual images | `frontend/public/manual/img/` | `stories.cjs` + `screens.cjs` → `manual_images.py` |
| Storyboards (every step of every guided story, with its caption) | `docs/STORYBOARDS.md`, `docs/storyboards/` | `stories.cjs` → `storyboards.py` |
| Story videos | `docs/videos/` | `record.cjs` → ffmpeg |

## Requirements

* A running RSSA (local `./run.sh` / `vite` + backend, or the deployment) and its login.
* Node with [Playwright](https://playwright.dev) and Chromium (`npm i -D playwright && npx playwright install chromium`).
  WebGL runs headless through SwiftShader; no GPU needed.
* Python 3 with Pillow, and ffmpeg for the videos.

The password is read from `RSSA_PW` (user from `RSSA_USER`, default `admin`); it is never
written to the outputs. For an `https://` URL behind a proxy, `HTTPS_PROXY` is used.

## Regenerate

```bash
export RSSA_PW='…'
URL=http://127.0.0.1:5173/          # or https://rssa-tau.vercel.app/
TMP=$(mktemp -d)

# storyboard frames + live captions (≈ 8 min for the 7 stories)
node tools/docs/stories.cjs $URL $TMP/frames desktop all
python3 tools/docs/storyboards.py $TMP/frames          # → docs/STORYBOARDS.md, docs/storyboards/

# interface screenshots → manual images
node tools/docs/screens.cjs $URL $TMP/screens
python3 tools/docs/manual_images.py $TMP/frames $TMP/screens   # → frontend/public/manual/img/

# videos (≈ 2 min each), trimmed and converted to MP4
node tools/docs/record.cjs $URL $TMP/video all desktop
node tools/docs/record.cjs $URL $TMP/video quick phone
for f in $TMP/video/*.webm; do
  ffmpeg -y -v error -ss 9 -i "$f" -c:v libx264 -preset medium -crf 27 -pix_fmt yuv420p \
    -movflags +faststart -r 25 "docs/videos/$(basename "${f%.webm}").mp4"
done
```

`stories.cjs` and `record.cjs` drive the app through `window.__rssaTour` (start / go /
stop / state), the same player the **Guide → Guided stories** buttons use. The manual's
annotated overview (`overview.jpg`) is drawn by `manual_images.py` from the element
rectangles `screens.cjs` records, so the numbered callouts follow the layout.
