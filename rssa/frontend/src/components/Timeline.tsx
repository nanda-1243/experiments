import { useEffect, useMemo, useRef, useState } from 'react';
import { passPasses, searchRange, useStore } from '../store';
import { DAY, fmtDuration, fmtUtc, fromInputUtc, HOUR, SENSOR_TYPES, toInputUtc, TYPE_COLOR } from '../util';

const TICK_STEPS = [60, 300, 600, 900, 1800, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 14 * DAY];
const SPEEDS = [1, 10, 60, 300, 900, 3600, 4 * 3600];
const PRESETS: [string, number][] = [['1h', HOUR], ['6h', 6 * HOUR], ['1d', DAY], ['3d', 3 * DAY], ['7d', 7 * DAY], ['30d', 30 * DAY]];

function sunElevation(t: number, lon: number, lat: number): number {
  const jd = t / 86400 + 2440587.5;
  const n = jd - 2451545.0;
  const D = Math.PI / 180;
  const L = (280.46 + 0.9856474 * n) * D;
  const g = (357.528 + 0.9856003 * n) * D;
  const lam = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D;
  const eps = (23.439 - 0.0000004 * n) * D;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const gmst = ((280.46061837 + 360.98564736629 * n) % 360) * D;
  const H = gmst + lon * D - ra;
  return Math.asin(Math.sin(lat * D) * Math.sin(dec) + Math.cos(lat * D) * Math.cos(dec) * Math.cos(H)) / D;
}

export default function Timeline() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<{ x: number; t: number; pass?: number } | null>(null);
  const viewStart = useStore((s) => s.viewStart);
  const viewEnd = useStore((s) => s.viewEnd);
  const playhead = useStore((s) => s.playhead);
  const playing = useStore((s) => s.playing);
  const speed = useStore((s) => s.speed);
  const searchFrom = useStore((s) => s.searchFrom);
  const searchTo = useStore((s) => s.searchTo);
  const passes = useStore((s) => s.passes);
  const filters = useStore((s) => s.filters);
  const passesRes = useStore((s) => s.passesRes);
  const activePass = useStore((s) => s.activePass);
  const aoi = useStore((s) => s.aoi);
  const set = useStore((s) => s.set);
  const setTimeWindow = useStore((s) => s.setTimeWindow);
  const H = 78;

  const shown = useMemo(() => passes.filter((p) => passPasses(p, filters)), [passes, filters]);
  const lanes = useMemo(() => {
    const types = SENSOR_TYPES.filter((t) => filters.types.includes(t.id)).map((t) => t.id);
    return types.length ? types : ['optical'];
  }, [filters.types]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const centroid = passesRes?.aoi.centroid ?? (aoi?.type === 'circle' ? aoi.center : aoi?.coordinates?.[0]) ?? null;

  // ------------------------------------------------------------- drawing
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(width * dpr);
    cv.height = Math.round(H * dpr);
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const span = viewEnd - viewStart;
    const x = (t: number) => ((t - viewStart) / span) * width;
    ctx.clearRect(0, 0, width, H);
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, width, H);
    // night at the AOI
    if (centroid) {
      for (let px = 0; px < width; px += 2) {
        const t = viewStart + (px / width) * span;
        const el = sunElevation(t, centroid[0], centroid[1]);
        if (el < 0) {
          ctx.fillStyle = el < -12 ? 'rgba(0,0,0,0.55)' : el < -6 ? 'rgba(0,0,0,0.4)' : 'rgba(0,0,0,0.25)';
          ctx.fillRect(px, 0, 2, H - 18);
        }
      }
    }
    // search range
    if (searchFrom != null || searchTo != null) {
      const [a, b] = searchRange({ searchFrom, searchTo, viewStart, viewEnd });
      ctx.fillStyle = 'rgba(34,211,238,0.10)';
      ctx.fillRect(x(a), 0, x(b) - x(a), H - 18);
      ctx.strokeStyle = 'rgba(34,211,238,0.8)';
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(x(a) + 0.5, 0.5, x(b) - x(a) - 1, H - 19);
      ctx.setLineDash([]);
    }
    // pass lanes
    const laneTop = 6;
    const laneH = Math.max(3, Math.min(8, Math.floor((H - 30) / lanes.length)));
    lanes.forEach((_ty, li) => {
      const y = laneTop + li * laneH;
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      ctx.fillRect(0, y, width, laneH - 1);
    });
    for (const p of shown) {
      const li = lanes.indexOf(p.sensor.type);
      if (li < 0) continue;
      const x0 = x(p.start);
      const x1 = x(p.end);
      if (x1 < 0 || x0 > width) continue;
      const c = TYPE_COLOR[p.sensor.type] ?? [200, 200, 200];
      ctx.fillStyle = p.id === activePass ? '#ffffff' : `rgba(${c[0]},${c[1]},${c[2]},0.85)`;
      ctx.fillRect(x0, laneTop + li * laneH, Math.max(1.5, x1 - x0), laneH - 1);
    }
    // ticks
    const minPx = 90;
    const step = TICK_STEPS.find((s) => (s / span) * width >= minPx) ?? 30 * DAY;
    ctx.font = '11px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const first = Math.ceil(viewStart / step) * step;
    for (let t = first; t <= viewEnd; t += step) {
      const px = Math.round(x(t)) + 0.5;
      const d = new Date(t * 1000);
      const isDay = d.getUTCHours() === 0 && d.getUTCMinutes() === 0;
      ctx.strokeStyle = isDay ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, H - 16);
      ctx.stroke();
      ctx.fillStyle = isDay ? '#e2e8f0' : '#94a3b8';
      const lbl = step >= DAY || isDay
        ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' })
        : `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
      ctx.fillText(lbl, px + 3, H - 8);
    }
    // now
    const now = Date.now() / 1000;
    if (now >= viewStart && now <= viewEnd) {
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x(now)) + 0.5, 0);
      ctx.lineTo(Math.round(x(now)) + 0.5, H - 16);
      ctx.stroke();
    }
    // playhead
    const px = x(playhead);
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, H - 16);
    ctx.stroke();
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath();
    ctx.moveTo(px - 6, 0);
    ctx.lineTo(px + 6, 0);
    ctx.lineTo(px, 8);
    ctx.fill();
    ctx.lineWidth = 1;
    if (hover) {
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.beginPath();
      ctx.moveTo(hover.x + 0.5, 0);
      ctx.lineTo(hover.x + 0.5, H - 16);
      ctx.stroke();
    }
  }, [width, viewStart, viewEnd, playhead, shown, lanes, searchFrom, searchTo, hover, activePass, centroid]);

  // ---------------------------------------------------------- interaction
  const drag = useRef<{ mode: 'pan' | 'playhead'; x0: number; vs: number; ve: number; moved: boolean } | null>(null);
  const pointers = useRef(new Map<number, number>());
  const pinch = useRef<{ d0: number; vs: number; ve: number; mid: number } | null>(null);

  const tAt = (clientX: number) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const st = useStore.getState();
    return st.viewStart + ((clientX - r.left) / r.width) * (st.viewEnd - st.viewStart);
  };

  useEffect(() => {
    const cv = canvasRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const st = useStore.getState();
      const span = st.viewEnd - st.viewStart;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey) {
        const dt = (e.deltaX / cv.clientWidth) * span;
        st.setTimeWindow(st.viewStart + dt, st.viewEnd + dt);
        return;
      }
      if (e.shiftKey) {
        const dt = (e.deltaY / cv.clientWidth) * span;
        st.setTimeWindow(st.viewStart + dt, st.viewEnd + dt);
        return;
      }
      const t = tAt(e.clientX);
      const k = Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      st.setTimeWindow(t - (t - st.viewStart) * k, t + (st.viewEnd - t) * k);
    };
    cv.addEventListener('wheel', onWheel, { passive: false });
    return () => cv.removeEventListener('wheel', onWheel);
  }, []);

  const passAt = (clientX: number, clientY: number): number | undefined => {
    const r = canvasRef.current!.getBoundingClientRect();
    const y = clientY - r.top;
    const laneH = Math.max(3, Math.min(8, Math.floor((H - 30) / lanes.length)));
    const li = Math.floor((y - 6) / laneH);
    if (li < 0 || li >= lanes.length) return undefined;
    const t = tAt(clientX);
    const st = useStore.getState();
    const tol = ((st.viewEnd - st.viewStart) / r.width) * 3;
    let best: number | undefined;
    let bd = Infinity;
    for (const p of shown) {
      if (p.sensor.type !== lanes[li]) continue;
      if (t >= p.start - tol && t <= p.end + tol) {
        const d = Math.abs(p.tca - t);
        if (d < bd) {
          bd = d;
          best = p.id;
        }
      }
    }
    return best;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const cv = canvasRef.current!;
    cv.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, e.clientX);
    const st = useStore.getState();
    if (pointers.current.size === 2) {
      const xs = [...pointers.current.values()];
      pinch.current = { d0: Math.abs(xs[0] - xs[1]) || 1, vs: st.viewStart, ve: st.viewEnd, mid: tAt((xs[0] + xs[1]) / 2) };
      drag.current = null;
      return;
    }
    const r = cv.getBoundingClientRect();
    const phx = ((st.playhead - st.viewStart) / (st.viewEnd - st.viewStart)) * r.width + r.left;
    drag.current = { mode: Math.abs(e.clientX - phx) < 8 ? 'playhead' : 'pan', x0: e.clientX, vs: st.viewStart, ve: st.viewEnd, moved: false };
    if (drag.current.mode === 'playhead') st.set({ playing: false });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, e.clientX);
    if (pinch.current && pointers.current.size === 2) {
      const xs = [...pointers.current.values()];
      const d = Math.abs(xs[0] - xs[1]) || 1;
      const k = pinch.current.d0 / d;
      const { vs, ve, mid } = pinch.current;
      setTimeWindow(mid - (mid - vs) * k, mid + (ve - mid) * k);
      return;
    }
    const dr = drag.current;
    if (dr) {
      if (Math.abs(e.clientX - dr.x0) > 3) dr.moved = true;
      if (dr.mode === 'playhead') {
        set({ playhead: Math.min(Math.max(tAt(e.clientX), useStore.getState().viewStart), useStore.getState().viewEnd) });
      } else if (dr.moved) {
        const dt = ((e.clientX - dr.x0) / r.width) * (dr.ve - dr.vs);
        setTimeWindow(dr.vs - dt, dr.ve - dt);
      }
      return;
    }
    setHover({ x: e.clientX - r.left, t: tAt(e.clientX), pass: passAt(e.clientX, e.clientY) });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const dr = drag.current;
    drag.current = null;
    if (dr && !dr.moved && dr.mode === 'pan') {
      const pid = passAt(e.clientX, e.clientY);
      if (pid != null) {
        const p = useStore.getState().passes.find((q) => q.id === pid);
        set({ activePass: pid, playhead: p ? p.tca : tAt(e.clientX), playing: false });
      } else {
        set({ playhead: tAt(e.clientX) });
      }
    }
  };

  const hoverPass = hover?.pass != null ? passes.find((p) => p.id === hover.pass) : undefined;
  const span = viewEnd - viewStart;

  return (
    <div className="timeline" data-tour="timeline">
      <div className="tl-controls">
        <div className="tl-group" data-tour="from-to">
          <span className="tl-label" title="Search range in UTC. Empty = search the visible timeline window.">Search from</span>
          <input type="datetime-local" value={toInputUtc(searchFrom)} onChange={(e) => set({ searchFrom: fromInputUtc(e.target.value) })} />
          <span className="tl-label">To</span>
          <input type="datetime-local" value={toInputUtc(searchTo)} onChange={(e) => set({ searchTo: fromInputUtc(e.target.value) })} />
          <span className="tl-utc">UTC</span>
          {(searchFrom != null || searchTo != null) ? (
            <>
              <button className="btn ghost" data-tour="fit" title="Fit the timeline to the search range" onClick={() => {
                const [a, b] = searchRange(useStore.getState());
                setTimeWindow(a - (b - a) * 0.05, b + (b - a) * 0.05);
              }}>Fit</button>
              <button className="btn ghost" data-tour="use-timeline" title="Clear From / To: search follows the visible timeline again" onClick={() => set({ searchFrom: null, searchTo: null })}>Use timeline</button>
            </>
          ) : (
            <span className="muted small">empty = the visible window below</span>
          )}
        </div>
        <div className="tl-group">
          <button className="btn icon" title="Move back half a window" onClick={() => setTimeWindow(viewStart - span * 0.5, viewEnd - span * 0.5)}>⏪</button>
          <button data-tour="play" className={`btn icon ${playing ? 'on' : ''}`} title={playing ? 'Pause' : 'Play time forward'} onClick={() => set({ playing: !playing })}>{playing ? '⏸' : '▶'}</button>
          <button className="btn icon" title="Move forward half a window" onClick={() => setTimeWindow(viewStart + span * 0.5, viewEnd + span * 0.5)}>⏩</button>
          <select data-tour="speed" value={speed} onChange={(e) => set({ speed: Number(e.target.value) })} title="Playback speed (simulated time per real second)">
            {SPEEDS.map((s) => <option key={s} value={s}>{s < 60 ? `${s}×` : s < 3600 ? `${s / 60} min/s` : `${s / 3600} h/s`}</option>)}
          </select>
          <button className="btn ghost" data-tour="now" title="Jump to the present" onClick={() => {
            const now = Date.now() / 1000;
            setTimeWindow(now - span / 2, now + span / 2);
            set({ playhead: now });
          }}>Now</button>
          {PRESETS.map(([l, s]) => (
            <button key={l} title={`Show (and search) ${l} around the playhead`} className={`btn ghost small ${Math.abs(span - s) < s * 0.02 ? 'on' : ''}`} onClick={() => {
              const c = useStore.getState().playhead;
              setTimeWindow(c - s / 2, c + s / 2);
            }}>{l}</button>
          ))}
        </div>
        <div className="tl-group right">
          <span className="playhead-label" title="Playhead (UTC)">{fmtUtc(playhead)} UTC</span>
          <span className="muted small">window {fmtDuration(span)}</span>
        </div>
      </div>
      <div className="tl-canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: H, touchAction: 'none', cursor: drag.current?.mode === 'pan' ? 'grabbing' : 'crosshair' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => setHover(null)}
          onDoubleClick={(e) => {
            const t = tAt(e.clientX);
            setTimeWindow(t - span / 4, t + span / 4);
          }}
        />
        {hover && (
          <div className="tl-hover" style={{ left: Math.min(Math.max(hover.x + 10, 0), width - 260) }}>
            <div>{fmtUtc(hover.t)} UTC</div>
            {hoverPass && (
              <div className="muted">
                <b style={{ color: '#e2e8f0' }}>{hoverPass.sat.name}</b> · {hoverPass.sensor.id} · {hoverPass.off_nadir_min.toFixed(1)}° off-nadir · {fmtDuration(hoverPass.duration)}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="tl-hint muted small">Each bar is a pass (colour = sensor type) · click one to inspect it · scroll / pinch to zoom time · drag to move · drag the cyan line to change the moment shown</div>
    </div>
  );
}
