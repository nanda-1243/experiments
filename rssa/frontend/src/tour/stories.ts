// The guided stories (storyboards). Each plays on the live app and doubles as a
// chapter of the user manual (same titles and steps).
import { latLngToCell } from 'h3-js';
import { globeFitZoom, mapBridge } from '../mapBridge';
import { passPasses, useStore } from '../store';
import { DAY, fmtGsd, fmtRelative, fmtUtc } from '../util';
import { dock } from '../dock/dock';
import { aoiRect, mapRect, registerStories, type Ctx, type Story } from './engine';

type S = ReturnType<typeof useStore.getState>;

const shownPasses = (s: S) => s.passes.filter((p) => passPasses(p, s.filters));
const satCount = (s: S) => new Set(shownPasses(s).map((p) => p.norad)).size;
const activeOf = (s: S) => s.passes.find((p) => p.id === s.activePass) ?? null;
const nextPass = (s: S) => shownPasses(s).filter((p) => p.tca >= Date.now() / 1000).sort((a, b) => a.tca - b.tca)[0] ?? null;
const resultsReady = (s: S) => !!s.aoi && !s.passesLoading && !!s.passesRes;

async function areaAt(c: Ctx, lon: number, lat: number, r: number, zoom: number) {
  c.set({ pinRadiusKm: r, aoi: { type: 'circle', center: [lon, lat], radius_km: r }, drawMode: null });
  await c.fly(lon, lat, zoom, 1600);
}

/** Search box → first matching suggestion; falls back to setting the area directly. */
async function searchPlace(c: Ctx, text: string, lon: number, lat: number, r: number, zoom: number) {
  c.set({ pinRadiusKm: r });
  await c.type('[data-tour=search] input', text);
  const item = await c.waitForEl('.omni-item', 4000);
  if (item) await c.click('.omni-item');
  await c.sleep(300);
  const a = useStore.getState().aoi;
  const ok = a?.center && Math.abs(a.center[0] - lon) < 1.5 && Math.abs(a.center[1] - lat) < 1.5;
  if (!ok) await areaAt(c, lon, lat, r, zoom);
  else await c.fly(lon, lat, zoom, 1200);
  // clear the box for the next search
  const clear = document.querySelector('[data-tour=search] .omni-clear') as HTMLElement | null;
  clear?.click();
  (document.activeElement as HTMLElement | null)?.blur?.();
}

async function showResults(c: Ctx, tab: 'sats' | 'passes' = 'sats') {
  await c.waitFor(resultsReady, 45000);
  await c.panel(c.phone ? 'right' : 'both');
  c.set({ tab });
}

async function inspectNext(c: Ctx) {
  const ok = await c.click('[data-tour=next-pass]');
  if (!ok) {
    const p = nextPass(useStore.getState()) ?? shownPasses(useStore.getState())[0];
    if (p) c.set({ activePass: p.id, playhead: p.tca, playing: false });
  }
  if (c.phone) await c.panel('none');
  await c.sleep(1200);
}

const passLine = (s: S) => {
  const p = activeOf(s);
  if (!p) return '';
  const look = p.sensor.type === 'sar' ? `${p.look ? `${p.look}-looking ` : ''}radar at ${p.incidence.toFixed(0)}° incidence` : `${p.off_nadir_min.toFixed(0)}° off-nadir`;
  return `**${p.sat.name}** (${p.sensor.id}) ${fmtRelative(p.tca, Date.now() / 1000)}, at ${fmtUtc(p.tca)} UTC: ${look}${p.gsd_eff != null ? `, about ${fmtGsd(p.gsd_eff)} per pixel` : ''}, ${p.sun_el >= 0 ? `sun ${p.sun_el.toFixed(0)}° above the horizon` : `sun ${(-p.sun_el).toFixed(0)}° below the horizon (dark)`}.`;
};

const STORIES: Story[] = [
  // ------------------------------------------------------------------ quick start
  {
    id: 'quick',
    icon: '🎯',
    title: 'Quick start: who can image this place?',
    minutes: 1.5,
    summary: 'The core loop in a minute: pick a place, see every satellite that could capture it, inspect one opportunity.',
    learn: ['Search a place and set an area', 'Read the results list and the timeline', 'Inspect a pass on the map and in the details'],
    steps: [
      {
        title: 'Welcome',
        text: 'RSSA answers one question: **which satellites could image a place, and when?**\n\nWatch it on the Port of Rotterdam. Pause, go back, or press ✕ to take over at any time.',
        run: (c) => c.reset({ view: 'globe' }),
        dwell: 7000,
      },
      {
        title: 'The rails',
        target: '.rail.left',
        text: () => `Tools live on two glass **rails**. ${window.matchMedia('(hover: hover)').matches ? 'Move the pointer near one and the icons grow like a dock; the name of each appears next to it.' : 'Press and hold any icon to see every name.'}\n\n**Left**: search, draw an area, filters, guide and settings. **Right**: results, map layers, views and zoom. The **logo** shows every name at once.`,
        run: async (c) => {
          await c.point('[data-tour=search-btn]');
          await c.point('[data-tour=polygon]');
          await c.point('[data-tour=filters]');
          await c.point('[data-tour=logo]');
          dock.setTempLabels(true);
          await c.sleep(300);
        },
        dwell: 10000,
      },
      {
        title: '1 · Find the place',
        target: '[data-tour=search]',
        text: 'Type a place, coordinates ("51.95, 4.1") or a satellite name in the **search pill** at the top (or press **/**) and pick a suggestion. A place becomes your **area**: a circle of 25 km around it.',
        run: async (c) => {
          dock.setTempLabels(false);
          await searchPlace(c, 'Rotterdam', 4.1, 51.95, 25, 7.4);
        },
      },
      {
        title: 'Your area',
        target: () => aoiRect(30),
        text: 'The cyan circle is the area searched. Change its size with **radius** in the chip under the search, or draw a **box** or **polygon** from the left rail. The chip’s ✕ (or the eraser on the rail) removes it.',
      },
      {
        title: '2 · Who can see it',
        target: '.panel.right',
        text: (s) => `RSSA checked ${s.passesRes?.satellites_considered.toLocaleString() ?? 'all'} imaging satellites and found **${shownPasses(s).length} passes by ${satCount(s)} satellites** in the visible time window (±12 h).\n\nThe **Satellites** tab has one row per satellite: when it comes next, how sharp it can image, from which country.`,
        run: (c) => showResults(c, 'sats'),
      },
      {
        title: 'The timeline',
        target: '.timeline',
        text: 'Every coloured bar is a **pass** (colour = sensor type). The **cyan line** is the moment the map shows. Scroll or pinch to zoom in time, drag to move; the visible window is what gets searched.',
        run: async (c) => {
          if (c.phone) await c.panel('none');
        },
      },
      {
        title: 'The passes, in time order',
        target: '.panel.right',
        text: 'The **Passes** tab lists every opportunity: satellite, sensor, start, how far it must look sideways (off-nadir), expected resolution, sun angle… Click a column header to sort.',
        run: async (c) => {
          await c.panel(c.phone ? 'right' : 'both');
          await c.click('[data-tour=tab-passes]');
        },
      },
      {
        title: '3 · Inspect one',
        target: mapRect,
        dim: false,
        text: (s) => `Clicking a pass moves everything to its closest approach. ${passLine(s)}\n\nThe ringed dot is the satellite, the white line its line of sight, the pale band what it can reach by pointing.`,
        run: inspectNext,
        dwell: 11000,
      },
      {
        title: 'Every detail',
        target: '.drawer',
        text: 'Double-click a row for the full picture: sensors and their specs, the geometry of the pass, a sky plot, the orbit, and the orbit data (TLE) used.',
        run: async (c) => {
          await c.panel(c.phone ? 'right' : 'both');
          const ok = await c.dblclick('.panel.right .dt-tr.active');
          if (!ok) {
            const p = activeOf(useStore.getState());
            if (p) c.set({ detailNorad: p.norad });
          }
          if (c.phone) await c.panel('none');
          await c.waitForEl('.drawer', 4000);
        },
      },
      {
        title: 'That is the whole loop',
        text: '**Place → passes → inspect.** Everything else refines it: **Filters** on the left rail, the time window at the bottom, the freshness map and satellites layer on the right rail.\n\nNext: try **"Next sharp daytime photo"**, or open the **manual** with the **?** at the bottom of the left rail.',
        run: async (c) => {
          c.set({ detailNorad: null });
          c.hideCursor();
        },
      },
    ],
  },

  // ------------------------------------------------------------------ sharp photo
  {
    id: 'sharp',
    icon: '📷',
    title: 'Next sharp daytime photo',
    minutes: 1.5,
    summary: 'When is the next chance of a sub-metre daytime photo of the Golden Gate Bridge? Drop a pin, use a preset, read the answer.',
    learn: ['Drop a pin and set its radius', 'Use quick presets in the filters', 'Understand effective resolution and off-nadir'],
    steps: [
      {
        title: 'The question',
        text: 'Goal: the **next opportunity for a sharp (≤ 1 m) daytime photo** of the Golden Gate Bridge.',
        run: async (c) => {
          await c.reset({ view: '2d' });
          await c.fly(-122.4783, 37.8199, 10.5, 2000);
        },
        dwell: 6000,
      },
      {
        title: 'Drop a pin',
        target: '[data-tour=pin]',
        text: 'Press the **pin** on the left rail, set the **radius** in the chip under the search (2 km here: bridge-sized), then click the spot on the map.',
        run: async (c) => {
          await c.click('[data-tour=pin]');
          await c.waitForEl('[data-tour=radius] input', 2000);
          await c.type('[data-tour=radius] input', '2');
          await c.tapMap(-122.4783, 37.8199);
          c.set({ aoi: { type: 'circle', center: [-122.4783, 37.8199], radius_km: 2 }, drawMode: null });
          await c.sleep(500);
        },
      },
      {
        title: 'A quick preset',
        target: '[data-tour=presets]',
        text: '**Filters** (left rail) start with **quick presets** for common questions. **Sharp daytime photos** keeps optical and video satellites that resolve 1 m or better and only counts passes in daylight.',
        run: async (c) => {
          await c.click('[data-tour=filters]');
          await c.waitForEl('[data-tour=presets]', 3000);
          await c.click('[data-tour=preset-sharp]');
        },
      },
      {
        title: 'Resolution, honestly',
        target: '[data-tour=gsd-eff]',
        text: '**Effective GSD** is the resolution you would really get on that pass: looking sideways from far away blurs the image. A 0.3 m camera at 30° off-nadir gives about 0.45 m.',
        run: async (c) => {
          await c.point('[data-tour=gsd-eff]');
        },
      },
      {
        title: 'The answer',
        target: '.panel.right',
        text: (s) => {
          const n = nextPass(s);
          return `**${shownPasses(s).length} sharp daytime passes** by ${satCount(s)} satellites in this window.${n ? ` The next one is **${n.sat.name}** ${fmtRelative(n.tca, Date.now() / 1000)}.` : ' None ahead: widen the window with the 3d / 7d buttons on the timeline.'}`;
        },
        run: (c) => showResults(c, 'passes'),
      },
      {
        title: 'See it',
        target: mapRect,
        dim: false,
        text: (s) => `${passLine(s)}\n\nThe day/night shading confirms the area is lit at that moment.`,
        run: async (c) => {
          await inspectNext(c);
          const p = activeOf(useStore.getState());
          if (p) await c.fly(p.sub_lon, (p.sub_lat + 37.82) / 2, 5.2, 1400);
        },
        dwell: 11000,
      },
      {
        title: 'Tip',
        text: 'Want it even sharper? Set **Effective GSD ≤ 0.5 m** in the filters. Need a specific time of day? Use **Local time from / to**. Press **Reset** at the top of the filters to start over.',
        run: async (c) => c.hideCursor(),
      },
    ],
  },

  // ------------------------------------------------------------------ the past
  {
    id: 'past',
    icon: '⏪',
    title: 'Who could have imaged it yesterday?',
    minutes: 1.5,
    summary: 'Look back in time over the Suez Canal: draw a box, set From / To, and replay the passes of a past day.',
    learn: ['Draw a box area', 'Search a past date range', 'Jump the map to a past pass'],
    steps: [
      {
        title: 'Looking back',
        text: 'RSSA also works **backwards**: which satellites could have imaged the Suez Canal **yesterday**?',
        run: async (c) => {
          await c.reset({ view: '2d' });
          await c.fly(32.33, 30.58, 8.4, 2000);
        },
        dwell: 5500,
      },
      {
        title: 'Draw a box',
        target: () => aoiRect(20),
        text: 'Press the **box** on the left rail, then press and drag across the map. The **polygon** works the same way: click its corners, double-click to finish.',
        run: async (c) => {
          await c.click('[data-tour=box]');
          await c.tapMap(32.2, 30.72);
          await c.tapMap(32.47, 30.42);
          c.set({ aoi: { type: 'polygon', coordinates: [[32.2, 30.42], [32.47, 30.42], [32.47, 30.72], [32.2, 30.72]] }, drawMode: null });
          await c.sleep(600);
        },
      },
      {
        title: 'From / To',
        target: '[data-tour=from-to]',
        text: 'Set **From** and **To** (UTC) to search any period, past or future. Leave them empty and the search simply follows the visible timeline.',
        run: async (c) => {
          const today = Math.floor(Date.now() / 1000 / DAY) * DAY;
          await c.point('[data-tour=from-to] input');
          c.set({ searchFrom: today - DAY, searchTo: today });
          await c.sleep(500);
          await c.click('[data-tour=fit]');
        },
      },
      {
        title: 'Yesterday’s opportunities',
        target: '.panel.right',
        text: (s) => `**${shownPasses(s).length} passes** by ${satCount(s)} satellites yesterday.\n\nFor past dates RSSA automatically uses **archived orbit data** from the dates themselves (Space-Track), so the timing is right even weeks back.`,
        run: (c) => showResults(c, 'passes'),
      },
      {
        title: 'Replay one',
        target: mapRect,
        dim: false,
        text: (s) => `Clicking **Latest** (or any row) moves the map, the satellites and the day/night shading to that moment. ${passLine(s)}`,
        run: async (c) => {
          const ok = await c.click('[data-tour=latest-pass]');
          if (!ok) {
            const ps = shownPasses(useStore.getState()).sort((a, b) => b.tca - a.tca);
            if (ps[0]) c.set({ activePass: ps[0].id, playhead: ps[0].tca });
          }
          if (c.phone) await c.panel('none');
          await c.sleep(1000);
        },
        dwell: 10000,
      },
      {
        title: 'Back to now',
        target: '[data-tour=from-to]',
        text: 'Press **Use timeline** to go back to the default (search the visible window) and **Now** to bring the playhead to the present.',
        run: async (c) => {
          await c.click('[data-tour=use-timeline]');
          await c.click('[data-tour=now]');
          c.hideCursor();
        },
      },
    ],
  },

  // ------------------------------------------------------------------ radar
  {
    id: 'radar',
    icon: '📡',
    title: 'Radar in the polar night',
    minutes: 1.5,
    summary: 'In Tromsø the sun does not rise in winter. Compare optical and radar opportunities and learn the radar-specific settings.',
    learn: ['Search by coordinates', 'Compare presets', 'Radar incidence angle and look side'],
    steps: [
      {
        title: 'No daylight',
        text: 'In winter the sun stays below the horizon in **Tromsø, Norway**. Optical cameras see nothing there; **radar (SAR)** sees day and night, through clouds.',
        run: (c) => c.reset({ view: '2d' }),
        dwell: 6500,
      },
      {
        title: 'Coordinates work too',
        target: '[data-tour=search]',
        text: 'Type **"lat, lon"** in the search box and press Enter: here 69.65, 18.96 with a 15 km radius.',
        run: (c) => searchPlace(c, '69.65, 18.96', 18.96, 69.65, 15, 8),
      },
      {
        title: 'Optical, in daylight',
        target: '[data-tour=presets]',
        text: (s) => `With **Sharp daytime photos**: **${shownPasses(s).length} passes**. ${shownPasses(s).length === 0 ? 'None: there is no daylight.' : 'Only around the brief twilight.'}`,
        run: async (c) => {
          await c.panel('left');
          await c.click('[data-tour=preset-sharp]');
          await c.waitFor(resultsReady, 45000);
          await c.sleep(400);
        },
      },
      {
        title: 'Radar',
        target: '[data-tour=presets]',
        text: (s) => `With **Radar (SAR)**: **${shownPasses(s).length} passes** by ${satCount(s)} satellites, at any hour.`,
        run: async (c) => {
          await c.click('[data-tour=preset-radar]');
          await c.waitFor(resultsReady, 45000);
          await c.sleep(400);
        },
      },
      {
        title: 'Radar geometry',
        target: '[data-tour=sar]',
        text: 'Radar looks **sideways**. **Incidence** (angle from vertical at the ground, 20–45° is typical) and **look side** (left / right of the track) decide what the image looks like. Filter them here.',
        run: async (c) => {
          const el = document.querySelector('[data-tour=sar]');
          el?.scrollIntoView({ block: 'center' });
          await c.point('[data-tour=sar]');
        },
      },
      {
        title: 'A radar pass',
        target: mapRect,
        dim: false,
        text: (s) => `${passLine(s)}\n\nThe strips beside the track show the radar's near-to-far range on each side.`,
        run: async (c) => {
          await showResults(c, 'passes');
          await inspectNext(c);
        },
        dwell: 10000,
      },
      {
        title: 'Remember',
        text: 'For night, cloud or polar regions, start from the **Radar (SAR)** preset. Untick **Passive sensors need daylight** in the filters to see optical passes regardless of light.',
        run: async (c) => c.hideCursor(),
      },
    ],
  },

  // ------------------------------------------------------------------ freshness
  {
    id: 'fresh',
    icon: '🟩',
    title: 'How fresh is the coverage?',
    minutes: 1.5,
    summary: 'The freshness map colours the whole world by how long ago any matching satellite could last have imaged it, or how long until the next chance.',
    learn: ['Turn the freshness map on and read the legend', 'Click a hexagon for its satellites', 'Since last vs until next; search a hexagon'],
    steps: [
      {
        title: 'A map of time',
        text: 'Instead of one place, the **freshness map** answers for everywhere at once: how long since any satellite (matching your filters) could last have imaged each area?',
        run: async (c) => {
          await c.reset({ view: '2d', panels: c.phone ? 'none' : 'none' });
          await c.fly(8, 49, 3.6, 1800);
        },
        dwell: 7000,
      },
      {
        title: 'Turn it on',
        target: '.legend',
        text: 'Press **Freshness map** (the hexagons) on the right rail. Green = could have been imaged very recently; yellow, orange, red = longer ago; grey = not within 72 h. The legend shows the exact steps for the current view.',
        run: async (c) => {
          await c.click('[data-tour=freshness-toggle]');
          await c.waitFor((s) => !!s.fresh.data && !s.fresh.loading, 40000);
          await c.waitForEl('.legend', 3000);
        },
      },
      {
        title: 'Level of detail',
        target: mapRect,
        dim: false,
        text: 'Hexagons get **finer as you zoom in** and coarser towards the horizon, so the map stays fast anywhere. The legend menu sets coarse / normal / fine detail.',
      },
      {
        title: 'Which satellites?',
        target: '.cell-pop',
        text: 'Click any hexagon: the popup lists the satellites that last (or next) could image it, with times. **Search here** turns the hexagon into your area.',
        run: async (c) => {
          await c.tapMap(2.35, 48.86);
          const d = useStore.getState().fresh.data;
          const map = mapBridge.map;
          if (d && map) {
            const set = new Set(d.cells);
            for (let r = 0; r <= 9; r++) {
              const h = latLngToCell(48.86, 2.35, r);
              if (set.has(h)) {
                const p = map.project([2.35, 48.86]);
                c.set({ cellQuery: { h3: h, x: p.x, y: p.y } });
                break;
              }
            }
          }
          await c.waitForEl('.cell-pop', 6000);
          await c.sleep(1200);
        },
      },
      {
        title: 'Until next',
        target: '[data-tour=freshness]',
        text: '**Until next** in the legend flips the question: how long until the next opportunity, everywhere. Useful for planning.',
        run: async (c) => {
          c.set({ cellQuery: null });
          await c.click('[data-tour=fresh-next]');
          await c.waitFor((s) => !s.fresh.loading, 20000);
        },
      },
      {
        title: 'Narrow it down',
        target: mapRect,
        dim: false,
        text: 'The map follows the **filters**. With **Sharp daytime photos**, places now in darkness turn orange and red: no optical satellite can image them until morning. Selecting satellites in the results makes the map show just those.',
        run: async (c) => {
          await c.panel('left');
          await c.click('[data-tour=preset-sharp]');
          if (c.phone) await c.panel('none');
          await c.fly(-20, 35, 2.2, 1500);
          await c.waitFor((s) => !s.fresh.loading, 30000);
          await c.sleep(800);
        },
        dwell: 10000,
      },
      {
        title: 'Turn it off',
        target: '[data-tour=freshness-toggle]',
        text: 'Press **Freshness map** again (or ✕ on the legend) to hide it. It is off by default because it is computed for the whole view.',
        run: async (c) => {
          await c.click('[data-tour=fresh-last]');
          c.filters({ ...useStore.getState().filters });
          await c.click('[data-tour=freshness-toggle]');
          c.hideCursor();
        },
      },
    ],
  },

  // ------------------------------------------------------------------ one satellite
  {
    id: 'follow',
    icon: '🛰',
    title: 'Follow one satellite',
    minutes: 1,
    summary: 'Find Sentinel-2A by name, see its ground track and imaging swath, play time forward and open its details.',
    learn: ['Find a satellite by name or NORAD number', 'Read track and swath', 'Play the timeline'],
    steps: [
      {
        title: 'One satellite',
        text: 'Sometimes the question is about **one satellite**: where is it, where will it go, what can it see? Let us follow **Sentinel-2A**, a European Earth-observation satellite.',
        run: (c) => c.reset({ view: 'globe' }),
        dwell: 6000,
      },
      {
        title: 'Find it',
        target: '[data-tour=search]',
        text: 'Type its **name or NORAD number** in the search box and pick it. It is selected and the map flies to it.',
        run: async (c) => {
          await c.type('[data-tour=search] input', 'SENTINEL-2A');
          const ok = await c.waitForEl('.omni-item', 3000);
          if (ok) await c.click('.omni-item');
          else {
            const sat = useStore.getState().satellites.find((x) => x.name.toUpperCase().startsWith('SENTINEL-2A'));
            if (sat) c.set({ selected: [sat.norad] });
          }
          const clear = document.querySelector('[data-tour=search] .omni-clear') as HTMLElement | null;
          clear?.click();
          await c.waitFor((s) => s.tracks.length > 0, 15000);
          await c.sleep(1800);
        },
      },
      {
        title: 'Track and swath',
        target: mapRect,
        dim: false,
        text: 'The **ring** is the satellite now. The line is its **ground track** across the timeline window; the pale band is where it could point its camera, the brighter strip what it sees looking straight down.',
        dwell: 10000,
      },
      {
        title: 'Play time',
        target: '[data-tour=play]',
        text: 'Press **▶** to play time forward; the speed menu next to it goes from real time to 4 hours per second. Every satellite dot moves with it.',
        run: async (c) => {
          c.set({ speed: 300 });
          await c.click('[data-tour=play]');
        },
        dwell: 9000,
      },
      {
        title: 'Its details',
        target: '.drawer',
        text: 'Everything about it: its sensors (resolution, swath, how far it can point), operator and country, orbit, and the latest orbit data.',
        run: async (c) => {
          c.set({ playing: false });
          const n = useStore.getState().selected[0];
          if (n) c.set({ detailNorad: n });
          await c.waitForEl('.drawer', 4000);
        },
      },
      {
        title: 'Combine with a place',
        text: 'Selected satellites stay highlighted when you search an area: their passes are marked in the list and the freshness map shows only them. Click the satellite again, or **✕ selected** in the results, to clear.',
        run: async (c) => {
          c.set({ detailNorad: null });
          c.hideCursor();
        },
      },
    ],
  },

  // ------------------------------------------------------------------ space
  {
    id: 'space',
    icon: '🌐',
    title: 'Space around Earth',
    minutes: 1,
    summary: 'Every catalogued satellite on the globe, coloured by mission. Filter categories, pick one, change the view.',
    learn: ['Read the satellites layer', 'Switch categories on and off', '2D, 3D and globe views'],
    steps: [
      {
        title: 'Everything up there',
        target: mapRect,
        dim: false,
        text: (s) => `Each dot is a satellite at the moment of the playhead: **${s.satellites.length.toLocaleString()}** of them. Green are communication constellations such as Starlink, gold Earth observation, red military, blue navigation, violet stations and science, cyan unidentified.`,
        run: async (c) => {
          await c.reset({ view: 'globe', panels: 'none' });
          await c.fly(10, 25, globeFitZoom() + 0.25, 1800);
        },
        dwell: 9000,
      },
      {
        title: 'Categories',
        target: '.space-panel',
        text: '**Satellites layer** on the right rail opens this panel: switch categories on and off, with counts. Earth observation follows your filters.',
        run: async (c) => {
          await c.click('[data-tour=sats]');
          await c.waitForEl('.space-panel', 2000);
        },
      },
      {
        title: 'Hide the crowd',
        target: mapRect,
        dim: false,
        text: 'With Starlink and other comms hidden, the structure appears: Earth observation in low orbit, **navigation** satellites in the middle ring and the **geostationary** belt farthest out.',
        run: async (c) => {
          await c.click('.space-panel [data-cat=comms]');
          await c.sleep(300);
          c.space({ panel: false });
        },
        dwell: 9000,
      },
      {
        title: 'Pick one',
        target: mapRect,
        dim: false,
        text: 'Hover a dot for its name; click to select it. Here the **International Space Station**, found with the search box: a ring marks it and its name follows it.',
        run: async (c) => {
          await c.type('[data-tour=search] input', 'ISS (ZARYA)');
          const ok = await c.waitForEl('.omni-item', 3000);
          if (ok) await c.click('.omni-item');
          else c.set({ selected: [25544] });
          const clear = document.querySelector('[data-tour=search] .omni-clear') as HTMLElement | null;
          clear?.click();
          await c.sleep(2000);
        },
        dwell: 9000,
      },
      {
        title: 'Views',
        target: '[data-tour=views]',
        text: '**2D** is a flat map, **3D** tilts it with satellites at (scaled) altitude, **Globe** shows the whole Earth: all three on the right rail. **Display settings** (left rail, bottom) sets the base map, the altitude scale and labels.',
        run: async (c) => {
          await c.click('[data-tour=view-3d]');
          await c.sleep(1800);
          await c.click('[data-tour=view-globe]');
          await c.sleep(800);
        },
      },
      {
        title: 'Done',
        text: 'Turn categories back on in **Satellites layer**, or switch the whole layer off there if you only need the search results.',
        run: async (c) => {
          c.space({ cats: { eo: true, military: true, comms: true, nav: true, station: true, other: true } });
          c.hideCursor();
        },
      },
    ],
  },
];

registerStories(STORIES);
export default STORIES;

