// Glass Dock Rails: magnification, slide-out and teaching labels for the icon rails.
//
// Ported from the "Glass Map Controls" reference (glass-dock-rails skill). Everything is
// driven by one requestAnimationFrame tick and written as transforms / opacity, from REST
// positions measured once (on start, resize and when React changes the rails).
//
//   1. Dock magnification: icons near the pointer grow in a Gaussian wave; the icon
//      under the pointer stays under the pointer (anchoring + wall drift correction).
//   2. Slide-out: near a rail (not on it) the nearest icon slides out to the pointer.
//   3. Labels: around the pointer always; all of them when the logo toggle is on, or
//      when the pointer moves like someone hunting for a button (hoverIntent-style
//      polling + direction reversals, after MacKenzie et al., CHI 2001).
//
// Real app differences from the reference: no stage scaling (client pixels); the guided
// stories feed their animated cursor in as a virtual pointer; popovers are React panels
// marked with .dock-pop (side-left / side-right).
import { prefs } from '../store';

const MAXS = 0.72;
const SIGMA = 44;
const NEAR = 150, FAR = 300;
const CATCH = 100, FADE = 160, GRAB = 0.3;
const TAU = 70, TAU_R = 90;
const SAMPLE = 100, SENS = 7, HYST = 40, WIN = 2500, ZONE = 240;

type P = { x: number; y: number } | null;

interface Item {
  el: HTMLElement;
  lbl: HTMLDivElement;
  g: number;
  seg: number;
  m: number; r: number; hv: number; lo: number;
  primary: boolean;
  x: number; top: number; w: number; h: number; c: number; lw: number;
  gap: number; minGap: number;
}
interface Group { el: HTMLElement; panel: HTMLElement; ia: number; ib: number; top: number }
interface Rail {
  el: HTMLElement; side: 'left' | 'right'; items: Item[]; groups: Group[];
  inner: number; wallTop: number; wallBottom: number; lastY: number; drift: number;
}

const smooth = (x: number) => {
  x = Math.min(1, Math.max(0, x));
  return x * x * (3 - 2 * x);
};

const FLOATS = '.dock-pop, .omni-list, .help-center, .welcome, .tour-card, .cell-pop, .menu-pop';

export class Dock {
  private root: HTMLElement | null = null;
  private layer: HTMLElement | null = null;
  private toastEl: HTMLElement | null = null;
  private logo: HTMLElement | null = null;
  private logoLbl: HTMLDivElement | null = null;
  private rails: Rail[] = [];
  private real: P = null;
  private virtual: P = null;
  private clock = 0;
  private raf = 0;
  private last = 0;
  private logoLo = 0;
  private toastT = 1e9;
  private presses = new Map<HTMLElement, number>();
  allLabels = false;
  /** labels shown by a guided story (never saved) */
  private tempLabels = false;
  private autoLabels = false;
  private autoFound = false;
  private holdUntil = 0;
  private tipShown = false;
  private lp: { t: number; x: number; y: number; fired: boolean } | null = null;
  private suppressUntil = 0;
  private det = {
    acc: 0, last: null as P, paused: false, slowN: 0, moved: 0, dir: 0, accY: 0, events: [] as { t: number; k: string }[],
    zoneT: 0, moveT: 0, path: 0, side: null as string | null, sideT: 0, travel: 0, looks: 0,
    leftAt: -1e9, leftSide: null as string | null, leftDwell: 0, leftTravel: 0, leftLooks: 0,
  };
  private floatRects: DOMRect[] = [];
  private popSide: { left: boolean; right: boolean } = { left: false, right: false };
  private listeners: (() => void)[] = [];
  onLabelsChange: ((on: boolean) => void) | null = null;

  /** Start (or restart) on a root that contains .rail elements, a label layer and a toast. */
  attach(root: HTMLElement, layer: HTMLElement, toastEl: HTMLElement | null) {
    this.detach();
    this.root = root;
    this.layer = layer;
    this.toastEl = toastEl;
    this.allLabels = prefs.get('rssa:labels') === '1';
    const on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      window.addEventListener(t, f as EventListener, o);
      this.listeners.push(() => window.removeEventListener(t, f as EventListener, o));
    };
    on('pointermove', (e) => {
      if (e.pointerType === 'mouse') this.real = { x: e.clientX, y: e.clientY };
      if (this.lp && Math.hypot(e.clientX - this.lp.x, e.clientY - this.lp.y) > 12) this.lp = null;
    });
    on('pointerdown', (e) => {
      const t = e.target as HTMLElement;
      if (e.pointerType !== 'mouse' && t.closest?.('.rail .btn')) this.lp = { t: 0, x: e.clientX, y: e.clientY, fired: false };
    });
    on('pointerup', () => {
      if (this.lp?.fired) this.suppressUntil = this.clock + 500;
      this.lp = null;
    });
    on('pointercancel', () => {
      this.lp = null;
    });
    on('resize', () => this.measure());
    const leave = () => {
      this.real = null;
    };
    document.documentElement.addEventListener('mouseleave', leave);
    this.listeners.push(() => document.documentElement.removeEventListener('mouseleave', leave));
    // swallow the click that ends a long-press; any other click means "found it"
    const onClick = (e: MouseEvent) => {
      if (this.clock < this.suppressUntil && (e.target as HTMLElement).closest?.('.rail')) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      this.noteClick();
      const b = (e.target as HTMLElement).closest?.('.rail .btn, .rail .logo') as HTMLElement | null;
      if (b) this.press(b);
    };
    root.addEventListener('click', onClick, true);
    this.listeners.push(() => root.removeEventListener('click', onClick, true));
    const ctx = (e: Event) => {
      if ((e.target as HTMLElement).closest?.('.rail')) e.preventDefault();
    };
    root.addEventListener('contextmenu', ctx);
    this.listeners.push(() => root.removeEventListener('contextmenu', ctx));
    this.rebuild();
    const frame = (ts: number) => {
      const dt = this.last ? Math.min(50, ts - this.last) : 16;
      this.last = ts;
      this.tick(dt);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  detach() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.last = 0;
    for (const f of this.listeners) f();
    this.listeners = [];
    for (const r of this.rails) for (const it of r.items) it.lbl.remove();
    this.logoLbl?.remove();
    this.rails = [];
  }

  /** Feed the guided-story cursor in as a pointer (null = back to the real mouse). */
  setVirtual(p: P) {
    this.virtual = p;
  }

  toast(text: string) {
    if (!this.toastEl) return;
    this.toastEl.textContent = text;
    this.toastT = 0;
  }

  /** Show every label for a while (guided stories); does not touch the saved preference. */
  setTempLabels(on: boolean) {
    this.tempLabels = on;
    this.logo?.classList.toggle('on', on || this.allLabels);
  }

  toggleLabels() {
    this.allLabels = !this.allLabels;
    prefs.set('rssa:labels', this.allLabels ? '1' : '0');
    this.applyLabels();
    this.toast(this.allLabels ? 'Labels shown · click the logo again to hide them' : 'Labels hidden');
  }

  /** Re-scan the rails (React changed them) and measure rest positions. */
  rebuild() {
    if (!this.root || !this.layer) return;
    for (const r of this.rails) for (const it of r.items) it.lbl.remove();
    this.rails = [];
    for (const el of Array.from(this.root.querySelectorAll<HTMLElement>('.rail'))) {
      const rail: Rail = { el, side: el.dataset.side === 'right' ? 'right' : 'left', items: [], groups: [], inner: 0, wallTop: 0, wallBottom: 0, lastY: window.innerHeight / 2, drift: 0 };
      let seg = 0;
      const groups = Array.from(el.querySelectorAll<HTMLElement>(':scope > .group:not(.zoom)'));
      groups.forEach((g, gi) => {
        if (gi > 0 && g.previousElementSibling?.classList.contains('spacer')) seg++;
        const items: Item[] = Array.from(g.querySelectorAll<HTMLElement>(':scope > .btn')).map((b) => {
          const lbl = document.createElement('div');
          lbl.className = 'lbl';
          lbl.textContent = b.dataset.label ?? '';
          this.layer!.appendChild(lbl);
          return { el: b, lbl, g: gi, seg, m: 0, r: 0, hv: 0, lo: 0, primary: b.classList.contains('primary'), x: 0, top: 0, w: 0, h: 0, c: 0, lw: 0, gap: 0, minGap: 0 };
        });
        const panel = g.querySelector<HTMLElement>(':scope > .gpanel')!;
        rail.groups.push({ el: g, panel, ia: rail.items.length, ib: rail.items.length + items.length - 1, top: 0 });
        rail.items.push(...items);
      });
      if (rail.items.length) this.rails.push(rail);
    }
    this.logo = this.root.querySelector<HTMLElement>('.rail .logo');
    if (!this.logoLbl) {
      this.logoLbl = document.createElement('div');
      this.logoLbl.className = 'lbl';
    }
    this.layer.appendChild(this.logoLbl);
    this.applyLabels();
    this.measure();
  }

  /** Rest positions, with every transform cleared first (never measure the live layout). */
  measure() {
    for (const r of this.rails) {
      for (const it of r.items) it.el.style.transform = '';
      for (const g of r.groups) {
        g.panel.style.top = '0px';
        g.panel.style.height = '100%';
      }
    }
    for (const r of this.rails) {
      for (const it of r.items) {
        const b = it.el.getBoundingClientRect();
        it.x = b.left; it.top = b.top; it.w = b.width; it.h = b.height; it.c = b.top + b.height / 2;
        it.lw = it.lbl.offsetWidth;
      }
      for (const g of r.groups) g.top = g.el.getBoundingClientRect().top;
      r.items.forEach((a, i) => {
        const b = r.items[i + 1];
        if (!b) {
          a.gap = 0;
          a.minGap = 0;
          return;
        }
        a.gap = b.top - (a.top + a.h);
        a.minGap = a.g === b.g ? a.gap : Math.min(a.gap, 16);
      });
      const rb = r.el.getBoundingClientRect();
      if (r.side === 'left') {
        const lg = r.el.querySelector('.logo')?.getBoundingClientRect();
        r.wallTop = (lg ? lg.bottom + 6 : rb.top) + 5;
        r.wallBottom = rb.bottom - 5;
        r.inner = Math.max(...r.items.map((i) => i.x + i.w)) + 5;
      } else {
        const corner = r.el.querySelector('.dock-corner')?.getBoundingClientRect();
        r.wallTop = rb.top + 5;
        r.wallBottom = (corner ? corner.top - 12 : rb.bottom) - 5;
        r.inner = Math.min(...r.items.map((i) => i.x)) - 5;
      }
      r.lastY = window.innerHeight / 2;
      r.drift = 0;
    }
  }

  private applyLabels() {
    if (!this.logo) return;
    this.logo.classList.toggle('on', this.allLabels);
    this.logo.setAttribute('aria-pressed', String(this.allLabels));
    this.logo.setAttribute('aria-label', this.allLabels ? 'Hide labels' : 'Show all labels');
    if (this.logoLbl) this.logoLbl.textContent = this.allLabels ? 'Hide labels' : 'Show all labels';
    this.onLabelsChange?.(this.allLabels);
  }

  private press(el: HTMLElement) {
    this.presses.set(el, 0);
  }

  private overFloat(p: P): boolean {
    if (!p) return false;
    return this.floatRects.some((b) => p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom);
  }

  // ---------------------------------------------------------------- solver
  private solve(r: Rail, py: number, ym: number) {
    const its = r.items, n = its.length;
    const H = its.map((it) => it.h * (1 + MAXS * it.m));
    const top = new Array<number>(n), cN = new Array<number>(n);
    let i0 = 0;
    while (i0 < n) {
      let i1 = i0;
      while (i1 + 1 < n && its[i1 + 1].seg === its[i0].seg) i1++;
      cN[i0] = 0;
      for (let i = i0 + 1; i <= i1; i++) cN[i] = cN[i - 1] + H[i - 1] / 2 + its[i - 1].gap + H[i] / 2;
      let mapped: number;
      if (ym <= its[i0].c) mapped = cN[i0] - (its[i0].c - ym);
      else if (ym >= its[i1].c) mapped = cN[i1] + (ym - its[i1].c);
      else {
        let k = i0;
        while (its[k + 1].c < ym) k++;
        const t = (ym - its[k].c) / (its[k + 1].c - its[k].c);
        mapped = cN[k] + t * (cN[k + 1] - cN[k]);
      }
      const shift = py - mapped;
      for (let i = i0; i <= i1; i++) top[i] = cN[i] + shift - H[i] / 2;
      i0 = i1 + 1;
    }
    top[0] = Math.max(top[0], r.wallTop);
    for (let i = 1; i < n; i++) top[i] = Math.max(top[i], top[i - 1] + H[i - 1] + its[i - 1].minGap);
    top[n - 1] = Math.min(top[n - 1], r.wallBottom - H[n - 1]);
    for (let i = n - 2; i >= 0; i--) top[i] = Math.min(top[i], top[i + 1] - its[i].minGap - H[i]);
    return { top, H };
  }

  private paintBtn(it: Item) {
    const el = it.el, m = it.m, h = it.hv;
    if (it.primary) {
      el.style.boxShadow = `0 ${(4 + 5 * m).toFixed(1)}px ${(14 + 10 * m).toFixed(1)}px rgba(47,123,246,${(0.45 + 0.15 * m).toFixed(3)})`;
      el.style.filter = `brightness(${(1 + 0.12 * h).toFixed(3)})`;
      return;
    }
    const act = el.classList.contains('active') || el.classList.contains('open');
    const wa = (act ? 0.22 + 0.06 * h : 0.07 + 0.12 * h).toFixed(3);
    const solid = Math.max(m, Math.min(1, it.r / 14));
    el.style.backgroundColor = `rgba(30,38,52,${(solid * 0.9).toFixed(3)})`;
    el.style.backgroundImage = `linear-gradient(rgba(255,255,255,${wa}),rgba(255,255,255,${wa}))`;
    el.style.boxShadow = `0 8px 22px rgba(15,23,42,${(solid * 0.3).toFixed(3)}),inset 0 0 0 1px rgba(255,255,255,${(act ? 0.26 : solid * 0.14).toFixed(3)})`;
  }

  private updateRail(r: Rail, p: P, dt: number) {
    const k = 1 - Math.exp(-dt / TAU), kh = 1 - Math.exp(-dt / 50), kr = 1 - Math.exp(-dt / TAU_R);
    const over = !!p && this.overFloat(p);
    const left = r.side === 'left';
    let ap = 0;
    if (p && !over) {
      const dx = left ? p.x - r.inner : r.inner - p.x;
      ap = dx <= NEAR ? 1 : 1 - smooth((dx - NEAR) / (FAR - NEAR));
    }
    if (p) r.lastY = p.y;
    const py = r.lastY;
    const ym = py - r.drift * ap;
    for (const it of r.items) {
      const v = Math.exp(-0.5 * ((ym - it.c) / SIGMA) ** 2);
      it.m += (ap * v - it.m) * k;
      if (it.m < 1e-4) it.m = 0;
      let rt = 0;
      if (p && !over) {
        const W = it.w * (1 + MAXS * it.m);
        const nat = left ? it.x + W : it.x + it.w - W;
        const g = left ? p.x - nat : nat - p.x;
        const grab = GRAB * W;
        rt = g <= 0 ? 0 : g <= CATCH ? g + Math.min(g, grab) : (CATCH + grab) * (1 - smooth((g - CATCH) / FADE));
        rt *= v;
      }
      it.r += (rt - it.r) * kr;
      if (it.r < 0.05) it.r = 0;
    }
    const { top, H } = this.solve(r, py, ym);
    // drift correction near walls: re-centre the wave on the rest point really under the pointer
    {
      const its = r.items, n = its.length;
      let req = py;
      if (py <= top[0]) req = its[0].top - (top[0] - py);
      else if (py >= top[n - 1] + H[n - 1]) req = its[n - 1].top + its[n - 1].h + (py - top[n - 1] - H[n - 1]);
      else {
        for (let i = 0; i < n; i++) {
          if (py <= top[i] + H[i]) {
            req = its[i].top + (Math.max(0, py - top[i]) / H[i]) * its[i].h;
            break;
          }
          const g0 = top[i] + H[i], g1 = top[i + 1];
          if (py < g1) {
            const f = (py - g0) / Math.max(1e-6, g1 - g0);
            req = its[i].top + its[i].h + f * its[i].gap;
            break;
          }
        }
      }
      if (ap > 0.05) r.drift += ((py - req) / ap - r.drift) * (1 - Math.exp(-dt / 90));
      r.drift *= Math.exp(-dt / 500);
    }
    const popHere = left ? this.popSide.left : this.popSide.right;
    const showAll = this.allLabels || this.autoLabels || this.tempLabels;
    const hide = popHere || (over && !showAll);
    r.items.forEach((it, i) => {
      const s = 1 + MAXS * it.m, reach = it.r;
      const x0 = left ? it.x + reach : it.x + it.w - reach - it.w * s;
      const inside = !!p && p.x >= x0 && p.x <= x0 + it.w * s && p.y >= top[i] && p.y <= top[i] + H[i];
      it.hv += ((inside ? 1 : 0) - it.hv) * kh;
      it.el.style.transform = `translate(${(left ? reach : -reach).toFixed(2)}px,${(top[i] - it.top).toFixed(2)}px) scale(${s.toFixed(4)})`;
      it.el.style.zIndex = String(1 + Math.round(it.m * 20));
      this.paintBtn(it);
      const target = hide ? 0 : showAll ? 1 : Math.min(1, Math.max(0, (it.m - 0.42) / 0.4));
      it.lo += (target - it.lo) * kh;
      const L = it.lbl;
      if (it.lo < 0.01) {
        L.style.visibility = 'hidden';
        return;
      }
      const ks = 0.94 + 0.06 * it.m, cy = top[i] + H[i] / 2;
      const lx = left ? x0 + it.w * s + 12 : x0 - 12 - it.lw;
      L.style.visibility = 'visible';
      L.style.opacity = it.lo.toFixed(3);
      L.style.transformOrigin = left ? '0 50%' : '100% 50%';
      L.style.transform = `translate(${lx.toFixed(1)}px,${cy.toFixed(1)}px) translateY(-50%) scale(${ks.toFixed(3)})`;
    });
    for (const g of r.groups) {
      const t0 = top[g.ia] - 5, t1 = top[g.ib] + H[g.ib] + 5;
      g.panel.style.top = `${(t0 - g.top).toFixed(2)}px`;
      g.panel.style.height = `${(t1 - t0).toFixed(2)}px`;
    }
  }

  // ---------------------------------------------------------- hunting detector
  private zoneSide(p: P): string | null {
    if (!p || this.overFloat(p)) return null;
    for (const r of this.rails) {
      const dx = r.side === 'left' ? p.x - r.inner : r.inner - p.x;
      if (dx <= ZONE) return r.side;
    }
    return null;
  }

  private detReset() {
    Object.assign(this.det, { paused: false, slowN: 0, moved: 0, dir: 0, accY: 0, events: [], zoneT: 0, moveT: 0, path: 0, sideT: 0, travel: 0, looks: 0, leftAt: -1e9, leftSide: null });
  }

  private detUpdate(p: P, dt: number): boolean {
    const det = this.det;
    det.acc += dt;
    if (det.acc < SAMPLE) return false;
    det.acc %= SAMPLE;
    let hunting = false;
    const side = this.zoneSide(p);
    if (side !== det.side) {
      if (det.side) {
        det.leftAt = this.clock; det.leftSide = det.side; det.leftDwell = det.sideT; det.leftTravel = det.travel; det.leftLooks = det.looks;
      }
      if (side && det.leftSide && side !== det.leftSide && this.clock - det.leftAt < 3000 && det.leftDwell >= 800 && det.leftTravel >= 80 && det.leftLooks >= 1) hunting = true;
      det.side = side; det.sideT = 0; det.travel = 0; det.looks = 0; det.moved = 0; det.slowN = 0;
    }
    det.events = det.events.filter((e) => this.clock - e.t < WIN);
    if (!p || !side) {
      det.last = p ? { x: p.x, y: p.y } : null;
      det.zoneT = 0; det.moveT = 0; det.path = 0; det.paused = false;
      return hunting;
    }
    det.sideT += SAMPLE;
    det.zoneT += SAMPLE;
    const prev = det.last;
    det.last = { x: p.x, y: p.y };
    if (prev) {
      const d = Math.hypot(p.x - prev.x, p.y - prev.y);
      det.path += d;
      det.travel += Math.abs(p.y - prev.y);
      if (d < SENS) {
        det.slowN++;
        if (!det.paused && det.slowN >= 2 && det.moved >= 30) {
          det.paused = true;
          det.events.push({ t: this.clock, k: 'pause' });
          det.looks++;
          det.moved = 0;
        }
      } else {
        det.slowN = 0;
        det.paused = false;
        det.moved += d;
        det.moveT += SAMPLE;
      }
      det.accY += p.y - prev.y;
      if (Math.abs(det.accY) >= HYST) {
        const dir = Math.sign(det.accY);
        if (det.dir && dir !== det.dir) {
          det.events.push({ t: this.clock, k: 'rev' });
          det.looks++;
        }
        det.dir = dir;
        det.accY = 0;
      }
    }
    let revs = 0, pauses = 0;
    for (const e of det.events) {
      if (e.k === 'rev') revs++;
      else pauses++;
    }
    if (revs >= 2 || pauses >= 3 || (revs >= 1 && pauses >= 2) || (det.moveT >= 1800 && det.path >= 160)) hunting = true;
    return hunting;
  }

  private noteClick() {
    this.detReset();
    if (this.autoLabels) {
      this.autoFound = true;
      this.holdUntil = this.clock + 700;
    }
  }

  private updateAutoLabels(p: P, dt: number) {
    if (this.detUpdate(p, dt)) {
      if (!this.autoLabels && !this.allLabels && !this.tipShown && !this.virtual) {
        this.tipShown = true;
        this.toast('Showing all labels · click the logo to keep them on');
      }
      this.autoLabels = true;
      this.autoFound = false;
      this.holdUntil = Math.max(this.holdUntil, this.clock + 1200);
    }
    if (this.autoLabels && !this.autoFound && this.det.side) this.holdUntil = Math.max(this.holdUntil, this.clock + 1200);
    if (this.lp && !this.lp.fired) {
      this.lp.t += dt;
      if (this.lp.t >= 450) {
        this.lp.fired = true;
        this.autoLabels = true;
        this.autoFound = false;
      }
    }
    if (this.lp?.fired) this.holdUntil = Math.max(this.holdUntil, this.clock + 1500);
    if (this.autoLabels && this.clock > this.holdUntil) this.autoLabels = false;
    this.logo?.classList.toggle('nudge', this.autoLabels);
    this.root?.classList.toggle('labels-visible', this.allLabels || this.autoLabels || this.tempLabels);
  }

  // ------------------------------------------------------------------ frame
  private tick(dt: number) {
    this.clock += dt;
    if (!this.root) return;
    // panels the rails should ignore, and which side has a popover open
    this.floatRects = Array.from(document.querySelectorAll<HTMLElement>(FLOATS)).filter((e) => e.offsetParent !== null).map((e) => e.getBoundingClientRect());
    this.popSide = {
      left: !!this.root.querySelector('.dock-pop.side-left'),
      right: !!this.root.querySelector('.dock-pop.side-right'),
    };
    const p = this.virtual ?? this.real;
    this.updateAutoLabels(p, dt);
    for (const r of this.rails) this.updateRail(r, p, dt);
    // logo hover label
    if (this.logo && this.logoLbl) {
      const lb = this.logo.getBoundingClientRect();
      const onLogo = !!p && p.x >= lb.left - 2 && p.x <= lb.right + 2 && p.y >= lb.top - 2 && p.y <= lb.bottom + 2;
      this.logoLo += ((onLogo ? 1 : 0) - this.logoLo) * (1 - Math.exp(-dt / 50));
      this.logo.classList.toggle('hov', onLogo && !!this.virtual);
      this.logoLbl.style.visibility = this.logoLo < 0.01 ? 'hidden' : 'visible';
      this.logoLbl.style.opacity = this.logoLo.toFixed(3);
      this.logoLbl.style.transform = `translate(${(lb.right + 12).toFixed(1)}px,${(lb.top + lb.height / 2).toFixed(1)}px) translateY(-50%)`;
    }
    // press: the icon dips to 84% and back
    for (const [el, t] of this.presses) {
      const nt = t + dt;
      if (nt >= 200) {
        el.style.setProperty('--p', '1');
        this.presses.delete(el);
        continue;
      }
      el.style.setProperty('--p', (1 - 0.16 * Math.sin((Math.PI * nt) / 200)).toFixed(3));
      this.presses.set(el, nt);
    }
    // toast: 150 ms in, ~2.2 s readable, 250 ms out
    if (this.toastEl) {
      this.toastT += dt;
      const t = this.toastT;
      const o = t < 150 ? t / 150 : t < 2350 ? 1 : Math.max(0, 1 - (t - 2350) / 250);
      this.toastEl.style.opacity = o.toFixed(3);
      this.toastEl.style.transform = `translate(-50%,${((1 - o) * -6).toFixed(1)}px)`;
      this.toastEl.style.visibility = o < 0.01 ? 'hidden' : 'visible';
    }
  }
}

/** The app's single dock. */
export const dock = new Dock();
