# RSSA user manual

**RSSA (reverse space situational awareness)** answers one question: *which satellites could image a place, and when?* Pick any place on Earth and RSSA checks the whole public satellite catalogue. It shows every opportunity, with how sharp the image could be and from what angle. It covers the coming hours and past dates.

This manual is also inside the app: **Guide** (the **?** at the bottom of the left rail) **→ User manual**. Every chapter in *Guided stories* can be **played**: the app runs it for you on live data, with a cursor clicking the real controls.

> **Fastest way to learn:** sign in, press **Guide** (the **?** on the left rail), and play **Quick start** (1½ minutes).

![The RSSA screen](img/overview.jpg)

## 1. The screen at a glance

The map fills the screen. Everything else floats over it on frosted glass: two **icon rails** on the left and right edges, a **search pill** at the top and the **timeline** at the bottom. Panels open as glass popovers next to the rail button that opened them.

| # | Part | What it is for |
|---|---|---|
| 1 | **Search pill** | Find a place by name, type coordinates (`51.95, 4.1`), or find a satellite by name or NORAD number. Press **/** to jump into it. |
| 2 | **Logo** | Shows the name of every icon (click again to hide; the choice is remembered). |
| 3 | **Left rail: find** | Search · **Drop a pin** (a circle with a radius) · **Draw a box** · **Draw a polygon**. The area is what you ask about. |
| 4 | **Left rail: refine** | **Filters** (an amber dot means they differ from the defaults) · Zoom to the area · Clear the area. |
| 5 | **Left rail: help and settings** | **Guide** (stories, this manual, glossary) · **Display settings** · Sign out. |
| 6 | **Right rail: results and layers** | **Results** (with the number of passes) · **Satellites layer** · **Freshness map** · Day / night shading. |
| 7 | **Right rail: views and zoom** | **2D**, **3D**, **Globe**; zoom + / − with the zoom level at the bottom. |
| 8 | **Area chip and hints** | Under the search: your area (with its radius, zoom-to and clear) and one line that always says **what to do next**. |
| 9 | **Popovers** | Filters (left) and Results (right), Satellites layer and Display settings. Each closes with its ✕ or by clicking its rail button again. |
| 10 | **Timeline** | The time window searched. Each bar is a pass. The cyan line is the moment the map shows. |

### The rails

The rails show icons only, so they are easy to learn:

- **Move the pointer near a rail**: the icons near it grow like a dock and their **names appear**. The nearest icon slides out to meet the pointer, so you do not have to travel to the screen edge.
- **Click the logo** (top of the left rail) to show every name at once; click again to hide them.
- **Looking for something?** If the pointer moves up and down a rail, pauses on several icons, or goes from one rail to the other, RSSA notices you are searching and shows every name until you click.
- **On a phone or tablet**: press and hold any rail icon for half a second to see all names.

![The rails with every name shown](img/rails.jpg)

### The basic loop

1. **Pick a place.** Search it in the pill at the top, or press **Drop a pin** on the left rail and click the map.
2. **See who passes.** The results list and the timeline fill with opportunities.
3. **Inspect one.** Click a pass. The map jumps to that moment and shows the satellite, its line of sight and what it can reach. Double-click for every detail.

The hint under the search tells you which step you are on and offers buttons for the next one. You can switch it off in **Display settings**.

## 2. Signing in

Open the app and enter your operator ID and passphrase. Sessions last 12 hours. Sign out with the last button on the left rail. The first time, a short **welcome** screen offers the 1-minute tour. You can bring it back from **Guide → Guided stories** (the **?** on the left rail).

![Welcome screen](img/welcome.jpg)

## 3. Guided stories

Each story is a storyboard: a real use case played on live data, step by step. In the app: **Guide** (the **?** on the left rail) **→ Guided stories → ▶ Play** (or *Step by step* to advance yourself). The story's cursor drives the rails like your own pointer, so you also see them grow and name their icons. While a story plays:

- **‹ Back / Next ›** move between steps. **⏸ Pause / ▶ Play** stops or resumes autoplay. The dots jump to any step.
- **✕** (or Esc) stops the story and leaves the app as it is, so you can carry on from there.
- Keyboard: ← → to move, Space to pause.

The steps and screenshots below are the same storyboards. Your numbers will differ, because they use live data.

<a name="story-quick"></a>
### Story 1 · Quick start: who can image this place?

*Port of Rotterdam · 1½ min · [▶ Play in the app](https://rssa-tau.vercel.app/?tour=quick)*

| Step | What happens | What to notice |
|---|---|---|
| The rails | The cursor glides along the left rail and clicks the logo. | Icons grow near the pointer; the logo shows every name. |
| 1 · Find the place | "Rotterdam" is typed in the search pill and the first suggestion picked. | A place becomes your **area**: a 25 km circle. |
| Your area | The cyan circle on the map. | Resize with **radius** in the area chip, or draw a box or polygon from the left rail. ✕ removes it. |
| 2 · Who can see it | The Results popover opens. | Satellites and passes are counted for the visible window (±12 h). |
| The timeline | Bars appear on the timeline. | Bar colour = sensor type. The cyan line is the moment shown. |
| The passes | The **Passes** tab opens. | One row per opportunity, in time order. Click a header to sort. |
| 3 · Inspect one | **Next** in the summary is clicked. | The map jumps to closest approach. Ring = satellite, white line = line of sight, pale band = reach. |
| Every detail | The pass row is double-clicked. | Sensors, geometry, sky plot, orbit, TLE. |

![The rails](img/quick-rails.jpg)
![Find the place](img/quick-02.jpg)
![Results](img/quick-04.jpg)
![Inspect a pass](img/quick-07.jpg)
![Details](img/quick-08.jpg)

<a name="story-sharp"></a>
### Story 2 · Next sharp daytime photo

*Golden Gate Bridge · 1½ min · [▶ Play in the app](https://rssa-tau.vercel.app/?tour=sharp)*

1. **Drop a pin.** Press **Drop a pin** on the left rail, type **2** in *radius* (in the chip under the search: a bridge-sized area), click the bridge.
2. **Quick preset.** Open **Filters** (left rail): **Sharp daytime photos** keeps optical and video sensors of 1 m or better, in daylight only.
3. **Effective resolution.** *Effective GSD* is what you really get on a pass. Looking sideways from far away blurs the image: a 0.3 m camera at 30° off-nadir gives about 0.45 m.
4. **The answer.** The Passes tab and the summary's **Next** give the earliest opportunity.
5. **See it.** The map shows the satellite, its line of sight, and day/night shading at that moment.

![Pin and radius](img/sharp-02.jpg)
![Quick preset](img/sharp-03.jpg)
![The next sharp pass](img/sharp-06.jpg)

<a name="story-past"></a>
### Story 3 · Who could have imaged it yesterday?

*Suez Canal · 1½ min · [▶ Play in the app](https://rssa-tau.vercel.app/?tour=past)*

1. **Draw a box.** Press **Draw a box** on the left rail, then press and drag across the area.
2. **From / To.** At the left of the timeline, set *Search from* and *To* (UTC) to yesterday 00:00 → today 00:00. Press **Fit** to show that range on the timeline.
3. **Results.** All of yesterday's opportunities. For past dates RSSA automatically uses **orbit data archived for those dates** (Space-Track), so the timing stays right weeks back. The first search of an old date may say it is fetching archives. Run it again a few seconds later.
4. **Replay one.** Click **Latest** (or any row). The map, satellites and day/night shading move to that moment.
5. **Back to now.** **Use timeline** clears From / To. **Now** brings the playhead to the present.

![Draw a box](img/past-02.jpg)
![From / To](img/past-03.jpg)
![A pass yesterday](img/past-05.jpg)

<a name="story-radar"></a>
### Story 4 · Radar in the polar night

*Tromsø, Norway · 1½ min · [▶ Play in the app](https://rssa-tau.vercel.app/?tour=radar)*

1. **Coordinates.** Type `69.65, 18.96` in the search box and press Enter.
2. **Optical first.** With **Sharp daytime photos** there are no passes in winter: the sun does not rise.
3. **Radar.** With **Radar (SAR)** there are hundreds, at any hour. Radar works at night and through clouds.
4. **Radar geometry.** Radar looks *sideways*. **Incidence** (20–45° is typical) and **look side** (left / right) change what the image looks like. Filter them under **Filters → Viewing angle & light → Radar only**.
5. **A radar pass.** On the map, the strips beside the track show the radar's reach on each side.

![Optical: none](img/radar-03.jpg)
![Radar pass](img/radar-06.jpg)

<a name="story-fresh"></a>
### Story 5 · How fresh is the coverage?

*Europe and the Atlantic · 1½ min · [▶ Play in the app](https://rssa-tau.vercel.app/?tour=fresh)*

1. **Turn it on.** Press **Freshness map** (the hexagons) on the right rail. Hexagons colour the map: **green** = could have been imaged very recently, then yellow, orange, red = longer ago, grey = not in the last 72 h.
2. **Level of detail.** Hexagons get finer as you zoom in and coarser towards the horizon. *Coarse / normal / fine* in the legend sets the detail.
3. **Which satellites?** Click a hexagon. The popup lists the satellites that last (and next) could image it. **Search here** makes it your area.
4. **Until next.** Switch the legend to **Until next** to see how long until the next chance, everywhere.
5. **Narrow it down.** The map follows the filters. With **Sharp daytime photos**, the night side turns red. Selecting satellites in the results limits the map to those.

![Freshness on](img/fresh-02.jpg)
![Satellites for one hexagon](img/fresh-04.jpg)
![Only sharp daytime photos](img/fresh-06.jpg)

<a name="story-follow"></a>
### Story 6 · Follow one satellite

*Sentinel-2A · 1 min · [▶ Play in the app](https://rssa-tau.vercel.app/?tour=follow)*

1. **Find it.** Type its name (or NORAD number) in the search box and pick the 🛰 suggestion. It is selected and the map flies to it.
2. **Track and swath.** The ring is the satellite now. The line is its ground track over the timeline window. The pale band is where it could point its camera; the brighter strip is what it sees straight down.
3. **Play time.** Press **▶** on the timeline. The speed menu goes from real time to 4 hours per second.
4. **Details.** Open its details for sensors, operator, orbit and orbit data.

![Selected satellite](img/follow-03.jpg)

<a name="story-space"></a>
### Story 7 · Space around Earth

*Globe · 1 min · [▶ Play in the app](https://rssa-tau.vercel.app/?tour=space)*

1. **Everything up there.** Each dot is a satellite at the playhead, about 17,000 of them, coloured by mission: green communications (Starlink …), gold Earth observation, red military / intelligence, blue navigation, violet stations and science, cyan unidentified.
2. **Categories.** **Satellites layer** on the right rail opens the panel with a switch and a count per category.
3. **Hide the crowd.** Without communications, the low-orbit shell, the navigation ring and the geostationary belt stand out.
4. **Pick one.** Hover a dot for its name; click to select. A ring and a label mark it.
5. **Views.** 2D, 3D and Globe on the right rail. **Display settings** (left rail, bottom) sets the base map, altitude scale and labels.

![The whole catalogue](img/space-01.jpg)
![Categories](img/space-02.jpg)

## 4. Reference

### Search pill

- **Places** come from OpenStreetMap (Photon geocoder). Choosing one sets a 📍 area of the current radius around it and flies there.
- **Coordinates:** `lat, lon` in decimal degrees, e.g. `-33.86, 151.21`.
- **Satellites:** any part of the name (`SENTINEL-2`, `ISS`) or the NORAD number (`25544`). Choosing one selects it and flies to where it is.
- Keyboard: **/** focuses the search; ↑ ↓ and Enter pick; Esc closes.

![Search suggestions](img/search.jpg)

### Areas

All on the left rail:

| Tool | How |
|---|---|
| **Drop a pin** | Click the centre. **radius** (km, in the chip under the search) sets the size; 0 = a single point. Changing the radius updates the current pin. |
| **Draw a box** | Press and drag. |
| **Draw a polygon** | Click each corner. Double-click, press Enter or click the first corner to finish. Backspace undoes a corner; Esc cancels. |
| **Zoom to the area** | Fit the map to the area. |
| **Clear the area** | Remove it (the ✕ in the area chip does the same). |

While drawing, the chip under the search explains the gesture and has a **Cancel** button.

### Views and display

- Right rail: **2D** flat map, **3D** tilted map with satellites at scaled altitude, **Globe** (the default); **+ / −** zoom with the current zoom level.
- **Display settings** (left rail, bottom): base map (dark, light, streets, satellite imagery), day/night shading, names of selected satellites, "what to do next" hints, **altitude scale** (default ×0.1 so the geostationary belt fits around the globe; 1 = true scale), and the age of the orbit data with a refresh button.
- Bottom left: the **cursor position** (degrees and decimal) and the map scale.

### Satellites layer

Every catalogued satellite as a dot at the playhead, coloured by category. Hover for name, NORAD number, category, altitude and operator; click to select (shift-click adds). **Satellites layer** on the right rail opens the category panel. *Earth observation* dots follow your filters; the other categories have on/off switches. Selected satellites get a ring, a label, their ground track and swath.

Positions are computed in your browser from the latest orbit data, so the dots move smoothly when you play time. Selected satellites use the server's archived orbit data for the exact time, so they line up with tracks and passes on past dates too.

### Freshness map

Press **Freshness map** on the right rail. Then:

- **Since last** / **Until next** (top of the legend) switch between time since the last opportunity and time until the next one.
- The **legend** (bottom right) gives the colour steps and the share of the view in each. *Scale* picks automatic, minutes or hours steps. *Detail* picks coarse / normal / fine hexagons. Opacity is adjustable. ✕ turns the layer off.
- Click a hexagon for its satellites; **Search here** makes it your area.
- It counts only satellites that match the filters (or only the selected satellites, if any).

### Filters

Open **Filters** on the left rail. Start with a **quick preset**:

| Preset | Keeps |
|---|---|
| 🛰 Any imaging | Every Earth-imaging sensor (default). |
| 📷 Sharp daytime photos | Optical and video, 1 m or better, daylight only. |
| 📡 Radar (SAR) | Radar: day and night, through clouds. |
| 🗺 Wide-area mapping | Multispectral and hyperspectral (Sentinel-2, Landsat …). |
| 🔥 Heat and fires | Thermal infrared. |

Then refine. Every label with an ⓘ explains itself on hover or tap.

| Section | Filters |
|---|---|
| *Only satellites named…* | Text filter on name, NORAD number, operator. |
| **Which satellites to search** | Catalogued Earth observation (default); add unidentified payloads, communications, navigation, stations, science. *Changing this runs a new search*; all other filters apply instantly. |
| **Sensor types** | Optical, multispectral, hyperspectral, radar, thermal, video, and more. Recon (unattributed) and non-imaging types are off by default. |
| **Image quality** | Best resolution, effective resolution, swath, spec source (published or estimated), confidence. |
| **Viewing angle & light** | Max off-nadir, min elevation, daylight and sun elevation, *Radar only*: incidence and look side; direction (ascending / descending), area coverage, duration, local solar time, age of the orbit data. |
| **Orbit** | LEO / MEO / GEO / HEO, altitude. |
| **Country / owner, Operator, Constellation** | Pick from lists with counts. |

**Reset** (top of the panel) restores the defaults.

![Quick presets](img/presets.jpg)

### Results

- **Results** on the right rail opens this popover (it also opens by itself when you set an area). The number under its icon is the number of passes.
- The **summary** shows the area size, window, number of passes, satellites checked, and the **Latest** and **Next** pass. Click those to jump to them.
- **Satellites** tab: one row per satellite with next and last pass, best off-nadir, best effective resolution, sensors, country and more. Click a row to select the satellite (shift-click for several).
- **Passes** tab: one row per opportunity: closest approach, satellite, sensor, duration, off-nadir, elevation, azimuth, incidence, look side, direction, sun elevation, local time, effective resolution, area coverage… Click a row to show it on the map.
- **Columns ▾** shows or hides columns. Click a header to sort; shift-click to sort by several.
- **CSV / JSON** downloads the current table.
- Double-click any row for the **details** drawer.

### Satellite details

Sensors (type, resolution, swath, field of regard or incidence, light needs), operator, country, launch, orbit elements, the TLE (with a copy button), the element history, and every opportunity over the area with a **sky plot** of the pass seen from the area.

### Timeline

- The **visible window** is what gets searched, unless *Search from / To* are set. Presets: **1h, 6h, 1d, 3d, 7d, 30d** around the playhead.
- **Scroll or pinch** zooms in time; **drag** moves; **double-click** zooms in at that point.
- The **cyan line** (playhead) is the moment shown on the map. Drag it, or press **▶** to play. The speed menu runs from 1× to 4 h/s. **⏪ ⏩** move by half a window; **Now** jumps to the present.
- Bars are passes, coloured by sensor type. Hover for the satellite; click to inspect. Shading shows night at the area.

## 5. On a phone

- The search pill is at the top; the rails sit on both edges below it. **Press and hold** any rail icon to see every name.
- Popovers (Filters, Results, Satellites layer, Display settings) open full width over the map. Close them with ✕ or the rail button.
- Stories play the same way; the caption sits at the top or bottom of the screen, away from what it explains.
- Tap ⓘ for definitions, and tap a dot or hexagon instead of hovering.

![Phone](img/phone.jpg)

## 6. Glossary

<!-- mirrors frontend/src/help/glossary.ts -->

**Area (area of interest)** — The place you are asking about: a pin with a radius, a box or a polygon you draw. Every search is "which satellites could capture this area, and when". A radius of 0 km means a single point.

**Pass** — One opportunity: a time window during which a satellite could capture at least part of your area. A satellite in low orbit circles the Earth about every 90–100 minutes, so the same satellite can have several passes per day over one place.

**Closest approach (TCA)** — The moment in a pass when the satellite is closest to your area; the map shows this moment when you click a pass.

**Search window** — The time span searched. By default it is the visible part of the bottom timeline; From / To override it (also for the past).

**Playhead** — The cyan line on the timeline: the moment the map is showing. Drag it, or press ▶ to play time forward.

**GSD (resolution)** — Ground sample distance: the size of one image pixel on the ground. 0.5 m means a car is about 8 × 4 pixels. Smaller is sharper. The "best" GSD is for looking straight down. Looking sideways (off-nadir) makes it coarser; that is the effective GSD.

**Effective GSD** — Expected resolution for this pass, including the longer distance and slant when the satellite looks sideways.

**Swath** — Width of the strip the sensor images in one go, in km.

**Field of regard** — How far sideways a satellite can point its camera. A wide field of regard means it can reach your area from passes far away. On the map this is the wide pale band along the ground track; the narrower strip is the fixed swath when looking straight down.

**Off-nadir angle** — How far from straight down the sensor must look to see your area. 0° = straight down (best quality); 30°+ = oblique.

**Elevation** — How high the satellite appears above the horizon, seen from your area. 90° = directly overhead.

**Azimuth** — Compass direction of the satellite seen from your area (0° = north, 90° = east).

**Daylight / sun elevation** — Optical cameras need sunlight. Sun elevation is how high the sun is at your area; below 0° it is night.

**Radar (SAR)** — Synthetic aperture radar: makes images with microwaves, so it works at night and through clouds. Looks sideways.

**Incidence angle** — For radar: the angle between the radar beam and straight down at your area. Typical useful range 20–45°.

**Look side** — For radar: whether the satellite looks left or right of its direction of travel.

**Ascending / descending** — Whether the satellite is moving north (ascending) or south (descending) during the pass. Many sun-synchronous satellites image in daylight on descending passes.

**Area coverage** — Share of your area that the satellite could reach during the pass.

**Local solar time** — Time of day at your area based on the sun (12:00 = sun highest), not the clock time zone.

**Optical (VHR)** — Ordinary cameras, like a photo. VHR = very high resolution (about 1 m or better).

**Multispectral** — Cameras that record several colour bands (incl. infrared), used for vegetation, water, land use.

**Hyperspectral** — Hundreds of narrow colour bands: identifies materials, minerals, gases.

**Thermal infrared** — Measures heat: fires, industrial activity, urban heat.

**Recon (unattributed)** — Military or intelligence satellites whose payload is not public; geometry is estimated. Off by default.

**RF / AIS / ELINT** — Satellites that listen for radio signals (ship transponders, radars, phones) instead of taking pictures.

**Estimated specs** — No public data sheet: the app assumes a typical 30° field of regard. Treat these results as indicative.

**Confidence** — How reliable the sensor numbers are: high = published by the operator, medium = secondary sources, low = open-source estimate.

**Freshness map** — Coloured hexagons showing, everywhere, how long ago any matching satellite could last have captured that spot ("Since last"), or how long until the next chance ("Until next").

**Orbit data (TLE / element set)** — The published orbit description of a satellite. The app downloads fresh sets from CelesTrak every few hours and older ones from Space-Track for past dates.

**Element age** — How old the orbit data used for a pass is. Older than a few days means the timing may be off by minutes.

**NORAD number** — The catalogue number every tracked object has (e.g. 25544 is the ISS).

**Orbit regime** — LEO: low Earth orbit (~200–2,000 km, most imaging satellites). MEO: navigation (~20,000 km). GEO: geostationary (35,786 km, stays over one spot). HEO: highly elliptical.

**Satellites layer** — Every catalogued satellite as a dot at the playhead, coloured by mission. Hover for its name; click to select it.

**Altitude scale (Alt×)** — Shrinks satellite heights in 3D and globe views so high orbits fit on screen. 1 = true scale.

## 7. FAQ and troubleshooting

**No results?** Widen the time window (timeline **3d** / **7d**), press **Reset** in the filters, or check that your sensor types are on. Optical passes need daylight unless you untick *Passive sensors need daylight*.

**The search is slow the first time.** After a while without use, the server starts cold and rebuilds its caches: the first search can take a few seconds. Later ones are fast.

**A past date says it is fetching archives.** For dates before the stored orbit data, RSSA downloads archived data in the background. Repeat the search a few seconds later.

**What does "estimated" mean?** There is no public data sheet for that payload, so the app assumes a typical 30° field of regard. Treat those results as indicative.

**How accurate are the times?** With fresh orbit data, a pass is usually right to within seconds. Accuracy drops as the orbit data ages; see *Orbit data age* in the filters. The *Elem. age* column shows it for each pass.

**Does a pass mean an image was taken?** No. A pass means a satellite *could* have imaged the area: it was in reach, with the right light. Whether an image was actually taken depends on the operator's tasking.

**How do I get rid of a panel or popup?** Every popover has **✕**, and its rail button closes it again. Popups close with ✕ or Esc. Stories stop with ✕ or Esc.

**What do the icons mean?** Move the pointer near a rail and the names appear, or click the logo to show them all (press and hold an icon on a phone).

## 8. Data, accuracy and privacy

- **Orbits:** public element sets from CelesTrak, refreshed every few hours; archives from Space-Track for past dates. Propagation uses the standard SGP4 model.
- **Sensors:** a catalogue of public specifications (operators, ESA eoPortal, WMO OSCAR and others), rounded to what matters for geometry. Each entry carries a confidence level.
- **Place search** sends what you type to the Photon geocoder (komoot, OpenStreetMap data). Satellite and coordinate searches stay in the app.
- **Map tiles:** CARTO and OpenStreetMap; satellite imagery basemap: Sentinel-2 cloudless by EOX.
