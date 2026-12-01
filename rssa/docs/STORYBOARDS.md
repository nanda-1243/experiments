# RSSA storyboards

The guided stories of the app, frame by frame. Each one plays on live data in the app
(**Guide → Guided stories**, or the links below); the captions are the ones shown on screen,
with numbers from the data at capture time. Videos of the stories playing are in
[`videos/`](videos/). Regenerate everything with the scripts in [`../tools/docs`](../tools/docs/README.md).

| Story | Steps | Video | Play live |
|---|---|---|---|
| [🎯 Quick start: who can image this place?](#quick) | 10 | [desktop](videos/desktop-quick.mp4) · [phone](videos/phone-quick.mp4) | [play](https://rssa-tau.vercel.app/?tour=quick) |
| [📷 Next sharp daytime photo](#sharp) | 7 | [desktop](videos/desktop-sharp.mp4) | [play](https://rssa-tau.vercel.app/?tour=sharp) |
| [⏪ Who could have imaged it yesterday?](#past) | 6 | [desktop](videos/desktop-past.mp4) | [play](https://rssa-tau.vercel.app/?tour=past) |
| [📡 Radar in the polar night](#radar) | 7 | [desktop](videos/desktop-radar.mp4) | [play](https://rssa-tau.vercel.app/?tour=radar) |
| [🟩 How fresh is the coverage?](#fresh) | 7 | [desktop](videos/desktop-fresh.mp4) | [play](https://rssa-tau.vercel.app/?tour=fresh) |
| [🛰 Follow one satellite](#follow) | 6 | [desktop](videos/desktop-follow.mp4) | [play](https://rssa-tau.vercel.app/?tour=follow) |
| [🌐 Space around Earth](#space) | 6 | [desktop](videos/desktop-space.mp4) | [play](https://rssa-tau.vercel.app/?tour=space) |

<a name="quick"></a>

## 🎯 Quick start: who can image this place?

*The core loop in a minute: pick a place, see every satellite that could capture it, inspect one opportunity.* · about 1.5 min · [play in the app](https://rssa-tau.vercel.app/?tour=quick)

You learn: Search a place and set an area · Read the results list and the timeline · Inspect a pass on the map and in the details.

### 1. Welcome

RSSA answers one question: which satellites could image a place, and when?<br>Watch it on the Port of Rotterdam. Pause, go back, or press ✕ to take over at any time.

![quick step 1](storyboards/quick-01.jpg)

### 2. The rails

Tools live on two glass rails. Move the pointer near one and the icons grow like a dock; the name of each appears next to it.<br>Left: search, draw an area, filters, guide and settings. Right: results, map layers, views and zoom. The logo shows every name at once.

![quick step 2](storyboards/quick-02.jpg)

### 3. 1 · Find the place

Type a place, coordinates ("51.95, 4.1") or a satellite name in the search pill at the top (or press /) and pick a suggestion. A place becomes your area: a circle of 25 km around it.

![quick step 3](storyboards/quick-03.jpg)

### 4. Your area

The cyan circle is the area searched. Change its size with radius in the chip under the search, or draw a box or polygon from the left rail. The chip’s ✕ (or the eraser on the rail) removes it.

![quick step 4](storyboards/quick-04.jpg)

### 5. 2 · Who can see it

RSSA checked 1,134 imaging satellites and found 378 passes by 254 satellites in the visible time window (±12 h).<br>The Satellites tab has one row per satellite: when it comes next, how sharp it can image, from which country.

![quick step 5](storyboards/quick-05.jpg)

### 6. The timeline

Every coloured bar is a pass (colour = sensor type). The cyan line is the moment the map shows. Scroll or pinch to zoom in time, drag to move; the visible window is what gets searched.

![quick step 6](storyboards/quick-06.jpg)

### 7. The passes, in time order

The Passes tab lists every opportunity: satellite, sensor, start, how far it must look sideways (off-nadir), expected resolution, sun angle… Click a column header to sort.

![quick step 7](storyboards/quick-07.jpg)

### 8. 3 · Inspect one

Clicking a pass moves everything to its closest approach. YAOGAN-33 04 (SAR) in 8m 06s, at 2026-12-01 02:23:07 UTC: right-looking radar at 17° incidence, about 1.00 m per pixel, sun 45° below the horizon (dark).<br>The ringed dot is the satellite, the white line its line of sight, the pale band what it can reach by pointing.

![quick step 8](storyboards/quick-08.jpg)

### 9. Every detail

Double-click a row for the full picture: sensors and their specs, the geometry of the pass, a sky plot, the orbit, and the orbit data (TLE) used.

![quick step 9](storyboards/quick-09.jpg)

### 10. That is the whole loop

Place → passes → inspect. Everything else refines it: Filters on the left rail, the time window at the bottom, the freshness map and satellites layer on the right rail.<br>Next: try "Next sharp daytime photo", or open the manual with the ? at the bottom of the left rail.

![quick step 10](storyboards/quick-10.jpg)

<a name="sharp"></a>

## 📷 Next sharp daytime photo

*When is the next chance of a sub-metre daytime photo of the Golden Gate Bridge? Drop a pin, use a preset, read the answer.* · about 1.5 min · [play in the app](https://rssa-tau.vercel.app/?tour=sharp)

You learn: Drop a pin and set its radius · Use quick presets in the filters · Understand effective resolution and off-nadir.

### 1. The question

Goal: the next opportunity for a sharp (≤ 1 m) daytime photo of the Golden Gate Bridge.

![sharp step 1](storyboards/sharp-01.jpg)

### 2. Drop a pin

Press the pin on the left rail, set the radius in the chip under the search (2 km here: bridge-sized), then click the spot on the map.

![sharp step 2](storyboards/sharp-02.jpg)

### 3. A quick preset

Filters (left rail) start with quick presets for common questions. Sharp daytime photos keeps optical and video satellites that resolve 1 m or better and only counts passes in daylight.

![sharp step 3](storyboards/sharp-03.jpg)

### 4. Resolution, honestly

Effective GSD is the resolution you would really get on that pass: looking sideways from far away blurs the image. A 0.3 m camera at 30° off-nadir gives about 0.45 m.

![sharp step 4](storyboards/sharp-04.jpg)

### 5. The answer

72 sharp daytime passes by 64 satellites in this window. None ahead: widen the window with the 3d / 7d buttons on the timeline.

![sharp step 5](storyboards/sharp-05.jpg)

### 6. See it

VRSS-2 (HRC) 10h 03m ago, at 2026-11-30 16:12:34 UTC: 34° off-nadir, about 1.40 m per pixel, sun 10° above the horizon.<br>The day/night shading confirms the area is lit at that moment.

![sharp step 6](storyboards/sharp-06.jpg)

### 7. Tip

Want it even sharper? Set Effective GSD ≤ 0.5 m in the filters. Need a specific time of day? Use Local time from / to. Press Reset at the top of the filters to start over.

![sharp step 7](storyboards/sharp-07.jpg)

<a name="past"></a>

## ⏪ Who could have imaged it yesterday?

*Look back in time over the Suez Canal: draw a box, set From / To, and replay the passes of a past day.* · about 1.5 min · [play in the app](https://rssa-tau.vercel.app/?tour=past)

You learn: Draw a box area · Search a past date range · Jump the map to a past pass.

### 1. Looking back

RSSA also works backwards: which satellites could have imaged the Suez Canal yesterday?

![past step 1](storyboards/past-01.jpg)

### 2. Draw a box

Press the box on the left rail, then press and drag across the map. The polygon works the same way: click its corners, double-click to finish.

![past step 2](storyboards/past-02.jpg)

### 3. From / To

Set From and To (UTC) to search any period, past or future. Leave them empty and the search simply follows the visible timeline.

![past step 3](storyboards/past-03.jpg)

### 4. Yesterday’s opportunities

320 passes by 250 satellites yesterday.<br>For past dates RSSA automatically uses archived orbit data from the dates themselves (Space-Track), so the timing is right even weeks back.

![past step 4](storyboards/past-04.jpg)

### 5. Replay one

Clicking Latest (or any row) moves the map, the satellites and the day/night shading to that moment. STRIX-4 (StriX SAR) 2h 23m ago, at 2026-11-30 23:52:10 UTC: right-looking radar at 46° incidence, about 1.00 m per pixel, sun 59° below the horizon (dark).

![past step 5](storyboards/past-05.jpg)

### 6. Back to now

Press Use timeline to go back to the default (search the visible window) and Now to bring the playhead to the present.

![past step 6](storyboards/past-06.jpg)

<a name="radar"></a>

## 📡 Radar in the polar night

*In Tromsø the sun does not rise in winter. Compare optical and radar opportunities and learn the radar-specific settings.* · about 1.5 min · [play in the app](https://rssa-tau.vercel.app/?tour=radar)

You learn: Search by coordinates · Compare presets · Radar incidence angle and look side.

### 1. No daylight

In winter the sun stays below the horizon in Tromsø, Norway. Optical cameras see nothing there; radar (SAR) sees day and night, through clouds.

![radar step 1](storyboards/radar-01.jpg)

### 2. Coordinates work too

Type "lat, lon" in the search box and press Enter: here 69.65, 18.96 with a 15 km radius.

![radar step 2](storyboards/radar-02.jpg)

### 3. Optical, in daylight

With Sharp daytime photos: 0 passes. None: there is no daylight.

![radar step 3](storyboards/radar-03.jpg)

### 4. Radar

With Radar (SAR): 325 passes by 141 satellites, at any hour.

![radar step 4](storyboards/radar-04.jpg)

### 5. Radar geometry

Radar looks sideways. Incidence (angle from vertical at the ground, 20–45° is typical) and look side (left / right of the track) decide what the image looks like. Filter them here.

![radar step 5](storyboards/radar-05.jpg)

### 6. A radar pass

YAOGAN-33 03 (SAR) in 4m 16s, at 2026-12-01 02:20:57 UTC: left-looking radar at 52° incidence, about 1.00 m per pixel, sun 32° below the horizon (dark).<br>The strips beside the track show the radar's near-to-far range on each side.

![radar step 6](storyboards/radar-06.jpg)

### 7. Remember

For night, cloud or polar regions, start from the Radar (SAR) preset. Untick Passive sensors need daylight in the filters to see optical passes regardless of light.

![radar step 7](storyboards/radar-07.jpg)

<a name="fresh"></a>

## 🟩 How fresh is the coverage?

*The freshness map colours the whole world by how long ago any matching satellite could last have imaged it, or how long until the next chance.* · about 1.5 min · [play in the app](https://rssa-tau.vercel.app/?tour=fresh)

You learn: Turn the freshness map on and read the legend · Click a hexagon for its satellites · Since last vs until next; search a hexagon.

### 1. A map of time

Instead of one place, the freshness map answers for everywhere at once: how long since any satellite (matching your filters) could last have imaged each area?

![fresh step 1](storyboards/fresh-01.jpg)

### 2. Turn it on

Press Freshness map (the hexagons) on the right rail. Green = could have been imaged very recently; yellow, orange, red = longer ago; grey = not within 72 h. The legend shows the exact steps for the current view.

![fresh step 2](storyboards/fresh-02.jpg)

### 3. Level of detail

Hexagons get finer as you zoom in and coarser towards the horizon, so the map stays fast anywhere. The legend menu sets coarse / normal / fine detail.

![fresh step 3](storyboards/fresh-03.jpg)

### 4. Which satellites?

Click any hexagon: the popup lists the satellites that last (or next) could image it, with times. Search here turns the hexagon into your area.

![fresh step 4](storyboards/fresh-04.jpg)

### 5. Until next

Until next in the legend flips the question: how long until the next opportunity, everywhere. Useful for planning.

![fresh step 5](storyboards/fresh-05.jpg)

### 6. Narrow it down

The map follows the filters. With Sharp daytime photos, places now in darkness turn orange and red: no optical satellite can image them until morning. Selecting satellites in the results makes the map show just those.

![fresh step 6](storyboards/fresh-06.jpg)

### 7. Turn it off

Press Freshness map again (or ✕ on the legend) to hide it. It is off by default because it is computed for the whole view.

![fresh step 7](storyboards/fresh-07.jpg)

<a name="follow"></a>

## 🛰 Follow one satellite

*Find Sentinel-2A by name, see its ground track and imaging swath, play time forward and open its details.* · about 1 min · [play in the app](https://rssa-tau.vercel.app/?tour=follow)

You learn: Find a satellite by name or NORAD number · Read track and swath · Play the timeline.

### 1. One satellite

Sometimes the question is about one satellite: where is it, where will it go, what can it see? Let us follow Sentinel-2A, a European Earth-observation satellite.

![follow step 1](storyboards/follow-01.jpg)

### 2. Find it

Type its name or NORAD number in the search box and pick it. It is selected and the map flies to it.

![follow step 2](storyboards/follow-02.jpg)

### 3. Track and swath

The ring is the satellite now. The line is its ground track across the timeline window; the pale band is where it could point its camera, the brighter strip what it sees looking straight down.

![follow step 3](storyboards/follow-03.jpg)

### 4. Play time

Press ▶ to play time forward; the speed menu next to it goes from real time to 4 hours per second. Every satellite dot moves with it.

![follow step 4](storyboards/follow-04.jpg)

### 5. Its details

Everything about it: its sensors (resolution, swath, how far it can point), operator and country, orbit, and the latest orbit data.

![follow step 5](storyboards/follow-05.jpg)

### 6. Combine with a place

Selected satellites stay highlighted when you search an area: their passes are marked in the list and the freshness map shows only them. Click the satellite again, or ✕ selected in the results, to clear.

![follow step 6](storyboards/follow-06.jpg)

<a name="space"></a>

## 🌐 Space around Earth

*Every catalogued satellite on the globe, coloured by mission. Filter categories, pick one, change the view.* · about 1 min · [play in the app](https://rssa-tau.vercel.app/?tour=space)

You learn: Read the satellites layer · Switch categories on and off · 2D, 3D and globe views.

### 1. Everything up there

Each dot is a satellite at the moment of the playhead: 16,929 of them. Green are communication constellations such as Starlink, gold Earth observation, red military, blue navigation, violet stations and science, cyan unidentified.

![space step 1](storyboards/space-01.jpg)

### 2. Categories

Satellites layer on the right rail opens this panel: switch categories on and off, with counts. Earth observation follows your filters.

![space step 2](storyboards/space-02.jpg)

### 3. Hide the crowd

With Starlink and other comms hidden, the structure appears: Earth observation in low orbit, navigation satellites in the middle ring and the geostationary belt farthest out.

![space step 3](storyboards/space-03.jpg)

### 4. Pick one

Hover a dot for its name; click to select it. Here the International Space Station, found with the search box: a ring marks it and its name follows it.

![space step 4](storyboards/space-04.jpg)

### 5. Views

2D is a flat map, 3D tilts it with satellites at (scaled) altitude, Globe shows the whole Earth: all three on the right rail. Display settings (left rail, bottom) sets the base map, the altitude scale and labels.

![space step 5](storyboards/space-05.jpg)

### 6. Done

Turn categories back on in Satellites layer, or switch the whole layer off there if you only need the search results.

![space step 6](storyboards/space-06.jpg)
