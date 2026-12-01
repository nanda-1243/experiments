# RSSA: reverse space situational awareness

Pick a place on Earth and RSSA lists **every satellite that could capture it**: when,
from where in the sky and at what resolution. It also maps, for the whole globe,
**how fresh coverage is**: how long since something could last have looked at each
place, or how long until something next can.

| Freshness (VHR optical, last capture) | Level of detail in a tilted 3D view | Pass detail with sky plot | Selected satellite on the globe |
|---|---|---|---|
| ![](docs/freshness-vhr.png) | ![](docs/lod-3d.png) | ![](docs/pass-detail.png) | ![](docs/globe-selected.png) |

**New here?** Read the **[user manual](frontend/public/manual/USER_MANUAL.md)**, flip through the
**[storyboards](docs/STORYBOARDS.md)** or watch the **[story videos](docs/videos/)**. In the app, press **Guide** (the **?** on the
left rail) to play seven guided stories on live data; a cursor clicks the real controls while captions explain each step:

| Story | Place | Video | Live link |
|---|---|---|---|
| Quick start: who can image this place? | Port of Rotterdam | [watch](docs/videos/desktop-quick.mp4) · [phone](docs/videos/phone-quick.mp4) | [play](https://rssa-tau.vercel.app/?tour=quick) |
| Next sharp daytime photo | Golden Gate Bridge | [watch](docs/videos/desktop-sharp.mp4) | [play](https://rssa-tau.vercel.app/?tour=sharp) |
| Who could have imaged it yesterday? | Suez Canal | [watch](docs/videos/desktop-past.mp4) | [play](https://rssa-tau.vercel.app/?tour=past) |
| Radar in the polar night | Tromsø | [watch](docs/videos/desktop-radar.mp4) | [play](https://rssa-tau.vercel.app/?tour=radar) |
| How fresh is the coverage? | Europe | [watch](docs/videos/desktop-fresh.mp4) | [play](https://rssa-tau.vercel.app/?tour=fresh) |
| Follow one satellite | Sentinel-2A | [watch](docs/videos/desktop-follow.mp4) | [play](https://rssa-tau.vercel.app/?tour=follow) |
| Space around Earth | the globe | [watch](docs/videos/desktop-space.mp4) | [play](https://rssa-tau.vercel.app/?tour=space) |

## Quick start

```bash
cd rssa
./run.sh            # needs Python ≥ 3.11 and Node ≥ 20
# open http://127.0.0.1:8765
```

The first start downloads the CelesTrak active satellite catalogue and the SATCAT
(about 10 MB) into `backend/data/`. After that the server refreshes them every 4 h
(never more often than every 2 h, as CelesTrak requests) and keeps every download,
so the local orbit history grows over time.

### Docker

```bash
cd rssa
docker build -t rssa .
docker run -p 8765:8765 rssa                     # http://localhost:8765
# optional: historical backfill from Space-Track
docker run -p 8765:8765 -e SPACETRACK_USER=... -e SPACETRACK_PASS=... rssa
# optional: keep the database (element history) across restarts
docker run -p 8765:8765 -v rssa-data:/tmp/rssa rssa
```

One image serves the API and the web app on `$PORT` (default 8765). The database is
an embedded DuckDB file, so there is no separate database container. The build runs
the test suite and bakes the compiled kernels into the image, so a fresh container is
ready in a few seconds (plus about 10 s to download CelesTrak data when the data volume
is empty). Use about 1 GB of RAM or more.

### Vercel (live: https://rssa-tau.vercel.app)

The app runs on Vercel's **Container runtime**, which builds this `Dockerfile`
(project `rssa`, team `tng1243`, framework `container`). Project environment
variables: `SPACETRACK_USER` / `SPACETRACK_PASS` (sensitive), `RSSA_WORKERS=1`,
`RSSA_EPHEM_CACHE_MB=700`.

Things to know about running it as a scale-to-zero function:

* Each image carries a CelesTrak snapshot taken at build time; an instance refreshes
  from CelesTrak once the snapshot is older than 4 h. Redeploy to refresh the baked
  snapshot.
* Caches (ephemeris, freshness tiles) live in the instance's memory, so the first
  request after a cold start is slower (a few seconds).
* Space-Track backfill runs in the background after the request that needs it;
  rerun the search a few seconds later.

The project is connected to this GitHub repository (root directory `rssa`, production
branch `rssa`): every push to `rssa` builds and deploys to production, and pushes to
other branches get preview deployments. `vercel deploy --prod` from `rssa/` still
works for one-off deploys.

### Login

Authentication is optional and switched on by environment variables:

| Variable | |
|---|---|
| `RSSA_AUTH_USER` | operator name |
| `RSSA_AUTH_PASSWORD_HASH` | PBKDF2 hash from `python -m rssa hash-password` (or `RSSA_AUTH_PASSWORD` in plain text for local use) |
| `RSSA_SESSION_SECRET` | random string that signs the session cookie; required when several instances serve the app |
| `RSSA_SESSION_HOURS` | session length, default 12 |

When enabled, every `/api` route except `/api/auth/*` and `/api/health` needs the
HttpOnly session cookie, and the web app shows a login page until you sign in. Eight
failed attempts from one address in 10 minutes lock that address out for the rest of the
window. The public Vercel deployment has login enabled.

The login background is a collage of public-domain NASA imagery and a declassified
CORONA KH-4 frame, built by `tools/login_collage.py` (sources and credits in
`frontend/public/login/CREDITS.txt`).

### Development

```bash
# backend (API on :8765)
cd backend && python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m rssa serve

# frontend with hot reload (proxies /api to :8765)
cd frontend && npm ci && npm run dev       # http://127.0.0.1:5173

# tests
cd backend && .venv/bin/python -m pytest -q
cd frontend && npm run typecheck
```

Other CLI commands: `python -m rssa refresh` (download now), `python -m rssa import
--gp file.csv --satcat satcat.csv` (offline seeding), `python -m rssa status`.

## Using it

| Where | What |
|---|---|
| Layout | Full-screen map with **Glass Dock Rails**: frosted-glass icon rails on both edges whose icons grow like a dock near the pointer, slide out to meet it and show their names (all names via the logo, automatically when the pointer is hunting, long-press on touch). Search pill on top; panels open as glass popovers next to their rail; the timeline is a glass bar at the bottom. |
| Left rail | **Search** (also `/`): places (OpenStreetMap via Photon), `lat, lon`, satellites by name / NORAD · **Drop a pin** (radius in the chip under the search; 0 km = single point), **Draw a box**, **Draw a polygon** · **Filters** · zoom to / clear the area · **Guide** (stories, manual, glossary, shortcuts) · **Display settings** (base map, day/night, labels, altitude scale, hints, data age) · sign out. |
| Right rail | **Results** (number of passes) · **Satellites layer** · **Freshness map** (off by default; *Since last / Until next* in its legend) · day/night · **2D / 3D / Globe** · zoom. |
| Under the search | The area chip (radius, zoom-to, clear) and one line that always says what to do next, with buttons for it. |
| Bottom timeline | Its visible window is the default search range. **Scroll or pinch to zoom**, drag to pan, drag the cyan playhead, click a pass bar to inspect it, double-click to zoom in. Play at 1× to 4 h/s. Lanes show passes by sensor type; shading shows night at the area. **From / To** (UTC) override the window for searches, including the past. |
| Left panel | Population (catalogued imagers, unidentified payloads, comms, nav, …), sensor types, best and effective GSD, swath, spec confidence, off-nadir, elevation, daylight & sun elevation, SAR incidence, pass direction, look side, AOI coverage, duration, local solar time, element-set age, orbit regime and altitude, country, operator, constellation, text search. Everything except the population applies instantly. |
| Right panel | **Satellites** (one row each: next/last pass relative to the playhead, best off-nadir, best effective GSD, …) and **Passes** (one row per opportunity, 35 columns). Sort (shift-click for multi-sort), choose columns, export CSV/JSON. Click selects, double-click opens full details: every sensor, orbit elements, TLE, element history, a sky plot of the pass and all its metrics. |
| Space tracking | Every catalogued satellite (≈17k) as a dot at the playhead, coloured by mission category: Earth observation (gold, follows the search filters), military / intel (red), Starlink / comms (green), GPS / navigation (blue), stations / science (violet), unidentified (cyan). The panel toggles each category and shows counts. Hover a dot for name, NORAD, category, altitude and operator; click to select (shift-click adds). Selected satellites get a target reticle and label. Positions come from SGP4 in a Web Worker using the latest element sets, so the cloud animates during playback without network traffic; selected satellites use the server's ephemeris (with historical element sets) so they sit exactly on their tracks. The globe is the default view. |
| Map | Freshness hexagons (H3) with screen-space level of detail: cells are sized to about 15 px on screen, so near areas are fine and the horizon or globe limb coarse, with a coarse / normal / fine control in the legend. Tiles load nearest-first and are cached; coarser data stands in while finer tiles arrive. Hover for the age, click for the satellites that last / next could capture that cell ("Search here" turns it into the area). Selected satellites show ground tracks, orbit paths in 3D, the band they can reach by pointing, their fixed swath, SAR near/far strips, and the footprint at the playhead; freshness then counts only them. The clicked pass shows its track and a line of sight. Panels close with ✕ (or the edge tabs); the freshness legend's ✕ turns the layer off. |

## What "could capture" means

For each sensor on each satellite (one satellite can carry several; Landsat has OLI + TIRS):

* **Optical / multispectral / hyperspectral / video / thermal:** the area is inside
  the field of regard (maximum off-nadir angle the satellite can point to) or, for
  non-agile sensors, inside the fixed swath. Passive reflective sensors also need the
  sun at least 10° above the horizon at the area (adjustable; thermal works at night).
* **SAR:** local incidence angle within the instrument's range, on its look side,
  near broadside (±10° squint, zero-Doppler imaging). Day or night.
* **RF / AIS / ELINT:** satellite above a minimum elevation (off by default).

Sensor specifications come from `backend/rssa/data/sensors.yaml`: about 190 families
(roughly 1,100 active satellites) compiled from operator data sheets, ESA eoPortal and
WMO OSCAR, each with a confidence level. Satellites without an entry get a labelled
estimate (30° field of regard in LEO). Comms constellations are classified and hidden
by default.

Per pass: start, end, closest approach, duration, off-nadir (at TCA and best over the
area), maximum elevation, azimuth at rise / TCA / set, slant range, altitude, incidence,
look side, ascending / descending, ground-track heading, sun elevation and azimuth,
local solar time, effective GSD (GSD₀ · R/h / √cos θ), % of the area reachable, % in
the nadir swath, sub-satellite point and element-set age.

## Accuracy and limits

* SGP4 with the element set nearest each day, rotated to Earth-fixed coordinates with
  GMST. Checked against Skyfield (≤ 0.05° elevation) and an independent brute-force
  evaluation (pass edges within 2 s); see `backend/tests`.
* Element sets lose accuracy days to weeks from their epoch. The **Elem. age** column
  shows this. For dates before the local history, set `SPACETRACK_USER` /
  `SPACETRACK_PASS` (free account) and RSSA backfills `gp_history` from Space-Track
  automatically; without it, older searches are extrapolated.
* "Could capture" is geometry and lighting, not a record of acquisitions. Cloud cover,
  tasking priority, duty cycle and downlink limits are not modelled.
* Military and unattributed payloads (types *Recon (unattributed)* and *Unknown*) carry
  open-source estimates and are off by default.
* Freshness uses 10-minute bins. A cell counts as captured if any part of it is in reach,
  so coarser cells (zoomed out, or "coarse" detail) read fresher; the legend shows the
  H3 resolution in use. See "Freshness level of detail" in the design doc.

## Configuration (environment variables)

| Variable | Default | |
|---|---|---|
| `RSSA_DATA_DIR` | `backend/data` | DuckDB file and raw downloads |
| `RSSA_REFRESH_HOURS` | `4` | CelesTrak refresh interval (min 2) |
| `RSSA_AUTO_REFRESH` | `1` | `0` disables background refresh |
| `RSSA_EPHEM_CACHE_MB` | `1500` | in-memory ephemeris cache |
| `RSSA_WORKERS` | CPU count | processes for propagation |
| `SPACETRACK_USER`, `SPACETRACK_PASS` | — | enables historical backfill |
| `HOST`, `PORT` | `127.0.0.1`, `8765` | for `run.sh` |

## Data and attributions

Orbital elements and SATCAT: [CelesTrak](https://celestrak.org) (and optionally
[Space-Track](https://www.space-track.org)). Basemaps: © OpenStreetMap contributors,
© CARTO, OpenFreeMap, and Sentinel-2 cloudless by EOX IT Services GmbH (contains
modified Copernicus Sentinel data). Hexagons: Uber H3.

See [docs/DESIGN.md](docs/DESIGN.md) for the design and the decisions behind it.
