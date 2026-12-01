# RSSA — Reverse Space Situational Awareness

## Intent

Classic SSA answers "where is that satellite?". RSSA answers the reverse question,
from the ground: **"which satellites could have captured — or could capture — this
place, when, and how well?"**

You mark an area of interest (polygon, rectangle, or a dropped pin with a radius).
The app lists every satellite whose sensor could image (or otherwise collect over)
that area inside a time range, with the full geometry of each opportunity. It also
shows, for the whole map, how *fresh* the coverage is: how long ago something could
last have looked at each place, or how long until something next can.

## Goals

- Pull open orbit data (CelesTrak GP/OMM + SATCAT) and keep a local history of it.
- Answer "could capture" per satellite using its real sensor geometry where it is
  publicly known, and an explicit, labelled estimate where it is not.
- Show 2D flat, 3D tilted, and 3D globe maps (MapLibre + deck.gl).
- A bottom timeline whose visible window is the default search range; wheel /
  pinch zooms it, drag pans it, a playhead sets "as of" time.
- An explicit From/To date range that overrides the timeline window when set.
- Results fully filterable and sortable, grouped by satellite and by pass.
- Area freshness map driven by the playhead, plus coverage and freshness for just
  the selected satellites.

## Non-goals

- Not a conjunction / collision tool, not catalogue maintenance.
- Not a tasking system: "could capture" means the geometry and illumination allow
  it, not that the operator actually took an image.
- No classified or paid data sources.

## Anti-goals

- Presenting guessed sensor specs as fact. Every satellite carries a `spec_source`
  of `catalog` (public spec) or `estimated` (default for its class), and the UI
  shows it.
- Flooding results with communications constellations that cannot image
  (Starlink, OneWeb, Kuiper, …). They are classified and hidden by default.

## Decisions made on the user's behalf (marked so they can be changed)

| Topic | Decision |
|---|---|
| Stack | Python 3 + FastAPI backend, DuckDB store, `sgp4` (C++) for propagation, `numba` for geometry kernels. React + TypeScript + Vite frontend, MapLibre GL v5 + deck.gl 9 (interleaved overlay). |
| Orbit data | CelesTrak `GROUP=active` in OMM CSV form (5-digit-catalog-safe), SATCAT CSV. Refreshed at most every 2 h (CelesTrak's request), default every 4 h. Every download is kept, so history accumulates. |
| Past searches | For any instant the app propagates from the stored element set whose epoch is nearest. Optional Space-Track login (`SPACETRACK_USER`/`SPACETRACK_PASS`) backfills `gp_history` for dates older than the local history. Without it, results far from an element set epoch carry an age warning (TLE age column). |
| "Could capture" | Satellite has the area inside its field of regard: off-nadir ≤ max off-nadir (agile optical), inside the fixed swath (non-agile), or inside the incidence-angle band on its look side (SAR). Optical needs the sun above a threshold at the target (default 10°, editable). |
| Unknown payloads | Default field of regard 30° off-nadir (LEO), 15° MEO, 10° HEO, full disk GEO, no illumination constraint, flagged `estimated`, off by default. Unattributed military payloads (type `recon`) are also off by default. |
| Several sensors per satellite | Each sensor is an "asset" with its own geometry (Landsat OLI + TIRS, Terra MODIS + ASTER + MISR …). Passes are per asset; the satellite table aggregates. |
| SAR geometry | Incidence band on the look side and within ±10° of broadside (zero-Doppler), not the whole incidence ring. |
| Pass edges | Searched with a 30 min margin so a pass that straddles the window edge keeps its true closest approach; such passes are marked ◂/▸. |
| Freshness | H3 hexagons with screen-space level of detail (below). Six buckets, green → yellow → orange → red → maroon with decreasing lightness, then grey for older / none. Scale **auto** (minutes 10m–6h if the median age is under 30 min, else hours 1h–3d), or fixed minutes / hours / custom. Mode "last capture" or "next capture". Counts only satellites that pass the current filters, or only the selected satellites when any are selected; geometric pass filters (max off-nadir, min elevation, daylight, sun elevation) also apply. |
| Freshness compute | Per UTC day, a per-cell bitset of 10-minute bins (18 bytes/cell/day) in which any filtered asset could capture the cell; the client derives last/next for any playhead from the bitsets, so scrubbing is instant. The ground track is processed in 60 s segments tested as capsules (cone sensors) or broadside strips (SAR) against cells in 8° buckets. Clicking a cell asks the server for the exact opportunities. |

## Architecture

```
CelesTrak / Space-Track ──► ingest ──► DuckDB (gp history, satcat, sensors)
                                         │
                                 ephemeris cache (day chunks, ECEF @60 s, float32)
                                         │
                ┌────────────────────────┼────────────────────────┐
         AOI pass kernel          freshness kernel           tracks/swaths
          (numba)                    (numba, H3)               positions
                └────────────── FastAPI JSON / binary ────────────┘
                                         │
              React app: MapLibre (mercator/globe) + deck.gl layers,
              timeline, filters, results tables, detail drawer
```

### Geometry

- SGP4 gives TEME; rotate by GMST (IAU-82) to Earth-fixed. Polar motion ignored
  (tens of metres).
- Off-nadir η: angle at the satellite between geocentric nadir and the target.
- Elevation / azimuth: in the target's local ENU frame on the WGS-84 ellipsoid.
- Incidence θ = 90° − elevation (spherical-Earth local vertical at the target).
- Earth central angle reachable for off-nadir η at radius r:
  λ = asin((r / Rₑ) sin η) − η.
- Look side: sign of (target − sat) · (v̂ × r̂); positive = right of track.
- Effective GSD for optical at a slant: GSD₀ · (R / h) / √cos θ (matches published
  WorldView-3 figures: 0.31 m nadir → 0.34 m at 20° off-nadir).
- Nadir swath half-angle from swath width and current altitude.

### Pass = contiguous access window over the AOI

The AOI is sampled (centroid, vertices, interior grid). A pass is a maximal interval
during which any sample is accessible. Reported per pass: start / end / TCA
(minimum off-nadir to the AOI), duration, min off-nadir, max elevation, azimuth and
elevation at start / TCA / end, slant range, altitude, incidence, look side,
ascending / descending, ground-track heading, sun elevation and azimuth at the
target, local solar time, effective GSD, % of AOI inside the field of regard,
% of AOI inside the fixed (nadir) swath, element-set age.

### Freshness

For every filtered satellite and time step, the H3 cells whose footprint touches
the reachable region (cap or SAR strip, plus cell radius) get the bit for that time
bin set. Optical satellites only set bits for cells in daylight. A cell therefore
means "at least one satellite could capture some part of this region", so larger
cells read fresher; the legend always shows the resolution in use.

### Freshness level of detail

The client decides which H3 cells to show from the camera, like a terrain/tile LOD:

1. **Screen samples.** A 17 × ~10 grid of screen points is unprojected to the
   ground; each sample carries its local scale (km per pixel, from unprojecting a
   1-px offset). On the globe, samples that land on the far hemisphere are dropped.
2. **Tile walk.** Starting from the 122 resolution-0 cells, a tile is on screen if a
   sample falls inside it or its centre projects into the viewport. Its on-screen
   hexagon size is `2 · edge_km(res) / km_per_px`. A tile is refined into its seven
   children until its cells, requested `k` levels finer (k = 1…3 → 7, 49 or 343
   cells), would be about `targetPx` wide (coarse 26, normal 15, fine 9 px).
   Foreshortening makes far tiles in a tilted 3D view, and tiles near the globe's
   limb, coarse; tiles off screen or on the far side are never requested.
3. **Budget.** Cells per view are capped (15k / 26k / 45k). Over budget, the target
   size grows with distance from the view centre (foveated), then uniformly.
4. **Server.** `POST /api/freshness/tiles` takes up to 64 `h3:k` tiles, groups them
   by child resolution (one kernel run per resolution, viewport cap = the tiles'
   bounding cap) and caches each (filters, tile, k, UTC day). The request window is
   snapped to whole days, so panning and zooming only compute new tiles.
5. **Client.** Tiles are fetched nearest-first in batches (≤ 24 tiles / 9k cells, two
   requests in flight) and kept in an LRU cache. While a tile loads, the map shows
   the same tile at another depth, a cached coarser ancestor (clipped to the tile),
   or cached finer children, so zooming never blanks the layer. Each resolution
   is drawn by its own instanced `H3HexagonLayer` (exact polygons on the globe).

### Space tracking layer

The whole catalogue is drawn as category-coloured dots (the look of map dashboards
such as OSIRIS): small camera-facing points, a ring-and-core reticle for selected
satellites.

* **Positions.** The client already holds the latest mean elements of every
  satellite (`/api/satellites`). A Web Worker builds SGP4 records with satellite.js
  and propagates all ≈17k objects at t and t + 60 s (≈45 ms each on a desktop); the
  main thread interpolates to the playhead and asks for a new pair when the playhead
  leaves the window. Streaming server positions for the full catalogue would be ≈6 MB
  per hour of timeline and take seconds to compute, so it is not done.
* **Selected satellites** keep using `/api/positions` (server ephemeris with the
  element set nearest in time), so their markers sit on their tracks and swaths for
  past dates too; they are left out of the worker cloud.
* **Categories** are derived on the client: navigation class → navigation; military
  name series (USA, NROL, Yaogan, Kosmos, WGS, AEHF, …), military operators or
  reconnaissance payloads → military / intel; then imaging → Earth observation,
  communications, stations + science, and the rest → unidentified. Earth-observation
  dots follow the search filters; the other categories only have on/off switches.
* **Globe rendering.** MapLibre leaves back-face culling on and resets the style's
  projection right after `style.load`, so the overlay disables culling for deck
  layers and the view is re-applied a tick later. Flat layers (area, swath strips,
  ground tracks, footprints) z-fight with the globe surface at city zoom, so on the
  globe they are drawn over its depth buffer (`depthCompare: 'always'`) and anything
  on the far side is culled on the CPU with MapLibre's `isLocationOccluded`
  (recomputed when the camera stops). Strips are also split into lanes ≤ 150 km and
  densified along track so their triangles follow the curvature; footprints are
  outlines only on the globe. Altitudes are scaled by Alt× (default 0.1, so the GEO
  belt sits at ≈1.56 Earth radii).

## Interface: Glass Dock Rails

The map fills the screen; every control floats over it on frosted glass
(`rgba(18,24,34,.62)`, `blur(18px) saturate(160%)`), following the glass-dock-rails
pattern: no sidebars and no top bar.

* **Rails** (`components/Rails.tsx`). Left: logo (show all labels) · search, pin,
  box, polygon · filters, zoom to area, clear area · (spacer) · guide, display
  settings, sign out. Right: results (pass count under the icon), satellites layer,
  freshness, day/night · 2D, 3D, globe · (spacer) · zoom group (not magnified).
  Rails stop above the timeline bar. Buttons stay in the DOM when unavailable
  (dimmed) so rest positions do not jump.
* **Dock controller** (`dock/dock.ts`), one `requestAnimationFrame` tick writing
  transforms only, from rest positions measured once (start, resize, when React
  changes a rail):
  * Gaussian magnification (×1.72 under the pointer, σ = 44 px) over each rail's items
    as one list, laid out per segment (groups split by the spacer), anchored so the
    rest point under the pointer stays under it, pushed off walls (logo, corner
    widget, rail ends) with a drift correction that re-centres the wave on the icon
    really under the pointer;
  * slide-out: within 100 px the nearest icon travels to the pointer, farther ones
    lean out and fade;
  * labels in their own layer: around the pointer always; all of them when the logo
    is on (saved in localStorage) or while the pointer is *hunting*. Hunting is a
    port of hoverIntent polling (100 ms, < 7 px = stopped) plus direction reversals
    along the rail (MacKenzie et al., CHI 2001): 2 reversals, 3 looks, 1 + 2, 1.8 s
    moving near a rail, or a real look at one rail followed by the other. Any click
    resets it; labels hold while the pointer stays near a rail. Touch: a 450 ms
    long-press shows all labels and swallows the click that follows.
  * Over popovers, the search list, the guide and the story card the rails ignore
    the pointer; labels on a side with an open popover are hidden.
* **Search pill** (top centre, `/`), and under it the **area chip** (radius, zoom-to,
  clear, or the drawing instructions with Cancel) and the **next-step hint**, centred
  in the space the open popovers leave.
* **Popovers**: Filters and Display (left), Results and Satellites layer (right),
  66 px from their rail, one per side; on screens < 900 px they open full width over
  the rails. Results opens by itself when an area is set (desktop) and when details
  are requested.
* **Bottom**: the timeline is a glass bar; above it the cursor-coordinates chip and
  scale (left), the freshness legend (right) and the toast.
* **Phones** (deliberate difference from the pattern's letterboxed desktop stage):
  the app stays full-screen and interactive; rails sit under the search pill, there
  is no hover so magnification does not run, and long-press shows the names.
* Inter (bundled via @fontsource) and Tabler Icons; one blue accent `#2f7bf6`.

## Guided stories, manual and help

* **Story player** (`tour/engine.ts`, `tour/TourPlayer.tsx`). A story is a list of
  steps; each step runs actions on the live UI through a small context (`click`,
  `dblclick`, `type`, `tapMap`, `fly`, `waitFor`, `panel`, `reset` …), then shows a
  caption card with a spotlight on its target. An eased, slightly curved cursor moves
  to every control before clicking it and, on devices with hover, is fed to the dock
  as a virtual pointer, so stories show the rails magnifying and naming icons.
  Autoplay waits a reading time based on the caption length; Back / Next / Pause,
  keyboard (← → Space Esc), and a step can be jumped to from its dot. Stopping keeps
  the app as it is. Deep links `?tour=<id>`; automation handle `window.__rssaTour`.
* **Stories** (`tour/stories.ts`): quick start (Rotterdam), next sharp daytime photo
  (Golden Gate), yesterday's passes (Suez Canal), radar in the polar night (Tromsø),
  freshness map, follow one satellite (Sentinel-2A), space around Earth. Captions
  read the live state (counts, the next pass, its geometry).
* **Manual**: one Markdown file (`frontend/public/manual/USER_MANUAL.md`) rendered in
  the app (Guide → User manual, with a table of contents and play links) and on
  GitHub. Its screenshots and the storyboards (`docs/STORYBOARDS.md`) are captured by
  playing the stories (`tools/docs`), so they stay in step with the interface.
* **Help in place**: a welcome card on first sign-in; the next-step hint (pick a place
  → N passes, show the next one → inspect / details / replay); ⓘ tips and the
  glossary from one source (`help/glossary.ts`); quick presets in the filters;
  friendly empty states; shortcuts `?` and `/`.

## Performance (4-core container, 1,134 imaging satellites)

| Operation | Time |
|---|---|
| Ephemeris for one day (60 s, cached) | ~1.2 s, pre-warmed ±3 days at start-up |
| Passes over a 160-point polygon, 1 day | ~0.6 s |
| Passes, 4.5 days | ~3 s |
| Freshness, global H3 r3, one day | ~0.8 s (then cached) |
| Freshness, regional r5 | < 0.1 s per day |
| Freshness tiles, typical view (~8k cells, 4 days) | 0.3–0.9 s cold, ~20 ms cached |

## Left to the builder

- Exact sensor values in the catalogue (public sources, marked approximate).
- UI layout details, colours, and panel arrangement.
