// Guided stories ("storyboards") that play on the live app.
//
// A story is a list of steps. Entering a step runs its actions on the real UI
// (an animated cursor moves to the control and clicks it, types into inputs,
// moves the map, waits for results), then shows the caption with a spotlight on
// the part of the screen it talks about. Autoplay advances after a reading delay;
// Back / Next / Pause are always available.
import { create } from 'zustand';
import { dock } from '../dock/dock';
import { flyTo, mapBridge, screenOf } from '../mapBridge';
import { DEFAULT_FILTERS, useStore, type Filters, type SpaceState } from '../store';
import { circlePolygon, HOUR } from '../util';

type AppState = ReturnType<typeof useStore.getState>;
export type Rect = { left: number; top: number; width: number; height: number };

export interface Step {
  title: string;
  /** caption; may use **bold** and blank lines; can read the live app state */
  text: string | ((s: AppState) => string);
  /** what to spotlight: a CSS selector or a function returning a screen rectangle */
  target?: string | (() => Rect | null);
  /** actions performed when the step starts */
  run?: (c: Ctx) => Promise<void>;
  /** reading time in ms for autoplay (default from the text length) */
  dwell?: number;
  /** darken everything except the target (default true when there is a target) */
  dim?: boolean;
}

export interface Story {
  id: string;
  title: string;
  summary: string;
  icon: string;
  minutes: number;
  /** what the user learns, for the story list and the manual */
  learn: string[];
  steps: Step[];
}

export interface Ctx {
  readonly phone: boolean;
  sleep(ms: number): Promise<void>;
  /** move the cursor to an element (scrolling it into view) */
  point(sel: string): Promise<HTMLElement | null>;
  click(sel: string): Promise<boolean>;
  dblclick(sel: string): Promise<boolean>;
  type(sel: string, text: string): Promise<void>;
  /** animate the cursor to a map position and "click" */
  tapMap(lon: number, lat: number): Promise<void>;
  fly(lon: number, lat: number, zoom: number, ms?: number): Promise<void>;
  set(p: Partial<AppState>): void;
  filters(p: Partial<Filters>): void;
  space(p: Partial<SpaceState>): void;
  waitFor(pred: (s: AppState) => boolean, ms?: number): Promise<boolean>;
  waitForEl(sel: string, ms?: number): Promise<HTMLElement | null>;
  panel(which: 'left' | 'right' | 'none' | 'both'): Promise<void>;
  /** put the app in a known state before a story */
  reset(o?: { view?: AppState['view']; panels?: 'left' | 'right' | 'none' | 'both' }): Promise<void>;
  hideCursor(): void;
}

interface TourState {
  story: Story | null;
  index: number;
  autoplay: boolean;
  busy: boolean;
  /** increments when a caption becomes readable (restarts the autoplay timer) */
  shown: number;
  cursor: { x: number; y: number; show: boolean; click: number };
  error: string | null;
}

export const useTour = create<TourState>(() => ({
  story: null,
  index: 0,
  autoplay: true,
  busy: false,
  shown: 0,
  cursor: { x: -100, y: -100, show: false, click: 0 },
  error: null,
}));

const STORIES = new Map<string, Story>();
export function registerStories(list: Story[]) {
  for (const s of list) STORIES.set(s.id, s);
}
export function allStories(): Story[] {
  return [...STORIES.values()];
}

class Aborted extends Error {}
const HOVER = typeof window !== 'undefined' && window.matchMedia('(hover: hover)').matches;
let token = 0;

const sleepRaw = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
export const isPhone = () => window.innerWidth < 900;

function visible(el: Element | null): el is HTMLElement {
  if (!el) return false;
  const r = (el as HTMLElement).getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

export function rectOf(target: Step['target']): Rect | null {
  if (!target) return null;
  if (typeof target === 'function') return target();
  const el = document.querySelector(target);
  if (!visible(el)) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/** Screen rectangle around the current area of interest. */
export function aoiRect(pad = 24): Rect | null {
  const a = useStore.getState().aoi;
  if (!a) return null;
  const ring = a.type === 'circle' ? circlePolygon(a.center![0], a.center![1], Math.max(a.radius_km ?? 0, 1), 32) : a.coordinates!;
  const pts = ring.map((p) => screenOf(p[0], p[1])).filter((p): p is { x: number; y: number } => !!p);
  if (!pts.length) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const l = Math.min(...xs) - pad;
  const t = Math.min(...ys) - pad;
  return { left: l, top: t, width: Math.max(...xs) + pad - l, height: Math.max(...ys) + pad - t };
}

/** Screen rectangle of the map area. */
export function mapRect(): Rect | null {
  const el = mapBridge.map?.getContainer();
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left + 8, top: r.top + 8, width: r.width - 16, height: r.height - 16 };
}

function makeCtx(my: number): Ctx {
  const check = () => {
    if (my !== token) throw new Aborted();
  };
  const sleep = async (ms: number) => {
    await sleepRaw(ms);
    check();
  };
  // the cursor glides (eased, slightly curved) and drives the dock rails like a real mouse
  const moveCursor = async (x: number, y: number) => {
    const c0 = useTour.getState().cursor;
    const sx = c0.show ? c0.x : x + 60, sy = c0.show ? c0.y : y + 40;
    const far = Math.hypot(sx - x, sy - y);
    const dur = c0.show ? Math.min(950, 380 + far * 0.6) : 450;
    const bend = Math.min(60, far * 0.12);
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const step = () => {
        if (my !== token) return resolve();
        const u = Math.min(1, (performance.now() - t0) / dur);
        const e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
        const nx = sx + (x - sx) * e - Math.sin(Math.PI * e) * bend * 0.4;
        const ny = sy + (y - sy) * e - Math.sin(Math.PI * e) * bend;
        useTour.setState({ cursor: { ...useTour.getState().cursor, x: nx, y: ny, show: true } });
        // like a real pointer, but only where there is one (touch screens have no hover)
        if (HOVER) dock.setVirtual({ x: nx, y: ny });
        if (u < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
    check();
    // let magnification settle, then aim at the element again (icons move as they grow)
    await sleep(120);
  };
  const ripple = async () => {
    const c = useTour.getState().cursor;
    useTour.setState({ cursor: { ...c, click: c.click + 1 } });
    await sleep(260);
  };
  const point = async (sel: string) => {
    check();
    const el = document.querySelector(sel);
    if (!visible(el)) return null;
    el.scrollIntoView({ block: 'nearest', inline: 'center' });
    await sleep(60);
    const r = el.getBoundingClientRect();
    await moveCursor(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2);
    if ((el as HTMLElement).closest('.rail')) {
      // a rail icon grows and moves under the pointer: home in on its live box
      for (let k = 0; k < 2; k++) {
        await sleep(160);
        const b = el.getBoundingClientRect();
        await moveCursor(b.left + b.width / 2, b.top + b.height / 2);
      }
    }
    return el;
  };
  const ctx: Ctx = {
    phone: isPhone(),
    sleep,
    point,
    async click(sel) {
      const el = await point(sel);
      if (!el) return false;
      await ripple();
      el.click();
      await sleep(250);
      return true;
    },
    async dblclick(sel) {
      const el = await point(sel);
      if (!el) return false;
      await ripple();
      el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await sleep(300);
      return true;
    },
    async type(sel, text) {
      const el = (await point(sel)) as HTMLInputElement | null;
      if (!el) return;
      await ripple();
      el.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      for (let i = 1; i <= text.length; i++) {
        setter.call(el, text.slice(0, i));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(55 + Math.random() * 45);
      }
      await sleep(300);
    },
    async tapMap(lon, lat) {
      check();
      const p = screenOf(lon, lat);
      if (!p) return;
      await moveCursor(p.x, p.y);
      await ripple();
    },
    async fly(lon, lat, zoom, ms = 1800) {
      check();
      await flyTo(lon, lat, zoom, ms);
      check();
    },
    set(p) {
      check();
      useStore.getState().set(p);
    },
    filters(p) {
      check();
      useStore.getState().setFilters(p);
    },
    space(p) {
      check();
      useStore.getState().setSpace(p);
    },
    waitFor(pred, ms = 30000) {
      check();
      return new Promise<boolean>((resolve, reject) => {
        if (pred(useStore.getState())) return resolve(true);
        let unsub = () => {};
        const timer = window.setTimeout(() => {
          unsub();
          resolve(false);
        }, ms);
        const poll = window.setInterval(() => {
          if (my !== token) {
            window.clearInterval(poll);
            window.clearTimeout(timer);
            unsub();
            reject(new Aborted());
          }
        }, 200);
        unsub = useStore.subscribe((s) => {
          if (pred(s)) {
            window.clearTimeout(timer);
            window.clearInterval(poll);
            unsub();
            resolve(true);
          }
        });
      });
    },
    async waitForEl(sel, ms = 8000) {
      const t0 = performance.now();
      while (performance.now() - t0 < ms) {
        const el = document.querySelector(sel);
        if (visible(el)) return el;
        await sleep(120);
      }
      return null;
    },
    async panel(which) {
      check();
      const phone = isPhone();
      const st = useStore.getState();
      let left = which === 'left' || which === 'both';
      let right = which === 'right' || which === 'both';
      if (phone && which === 'both') left = false;
      if (phone && left) right = false;
      if (st.leftOpen !== left || st.rightOpen !== right || st.displayOpen || st.space.panel) {
        st.set({ leftOpen: left, rightOpen: right, displayOpen: false, space: { ...st.space, panel: false } });
        await sleep(350);
      }
    },
    async reset(o = {}) {
      check();
      const now = Math.floor(Date.now() / 1000);
      const st = useStore.getState();
      st.set({
        aoi: null, drawMode: null, selected: [], activePass: null, hoverPass: null, detailNorad: null,
        classes: ['imaging'], filters: DEFAULT_FILTERS, searchFrom: null, searchTo: null, playing: false,
        playhead: now, viewStart: now - 12 * HOUR, viewEnd: now + 12 * HOUR, tab: 'sats', cellQuery: null,
        welcome: false, help: { ...st.help, open: false }, displayOpen: false,
        fresh: { ...st.fresh, enabled: false, mode: 'last' },
        space: { enabled: true, panel: false, cats: { eo: true, military: true, comms: true, nav: true, station: true, other: true } },
        ...(o.view ? { view: o.view } : {}),
      });
      await ctx.panel(o.panels ?? 'none');
      await sleep(400);
    },
    hideCursor() {
      useTour.setState({ cursor: { ...useTour.getState().cursor, show: false } });
      dock.setVirtual(null);
    },
  };
  return ctx;
}

async function enter(i: number) {
  const story = useTour.getState().story;
  if (!story) return;
  const my = ++token;
  useTour.setState({ index: i, busy: true, error: null });
  const step = story.steps[i];
  try {
    if (step.run) await step.run(makeCtx(my));
  } catch (e) {
    if (e instanceof Aborted) return;
    console.warn('tour step failed', e);
    useTour.setState({ error: 'This step could not run on the current data; you can continue.' });
  }
  if (my !== token) return;
  useTour.setState((s) => ({ busy: false, shown: s.shown + 1 }));
}

export function startStory(id: string, o: { autoplay?: boolean } = {}) {
  const story = STORIES.get(id);
  if (!story) return;
  useTour.setState({ story, index: 0, autoplay: o.autoplay ?? true, cursor: { x: window.innerWidth / 2, y: window.innerHeight / 2, show: false, click: 0 } });
  void enter(0);
}

export function stopStory() {
  token++;
  dock.setVirtual(null);
  useTour.setState({ story: null, busy: false, error: null, cursor: { ...useTour.getState().cursor, show: false } });
}

export function goStep(i: number) {
  const s = useTour.getState();
  if (!s.story) return;
  if (i < 0) return;
  if (i >= s.story.steps.length) {
    stopStory();
    return;
  }
  void enter(i);
}

export function setAutoplay(on: boolean) {
  useTour.setState({ autoplay: on });
}

/** Reading time for a caption. */
export function dwellOf(step: Step, text: string): number {
  return step.dwell ?? Math.max(5000, Math.min(14000, 2400 + text.length * 48));
}

// handle for scripted playback (screenshots for the manual, demos)
declare global {
  interface Window {
    __rssaTour?: { start: typeof startStory; stop: typeof stopStory; go: typeof goStep; state: () => TourState; stories: () => string[] };
  }
}
if (typeof window !== 'undefined') {
  window.__rssaTour = { start: startStory, stop: stopStory, go: goStep, state: () => useTour.getState(), stories: () => [...STORIES.keys()] };
}
