import { useEffect, useRef, useState } from 'react';
import { api, authApi } from '../api';
import InfoTip from '../help/InfoTip';
import { prefs, useStore, type Basemap, type ViewMode } from '../store';
import { fmtDuration } from '../util';
import Omnibox from './Omnibox';

const VIEWS: [ViewMode, string, string][] = [
  ['2d', '2D', 'Flat map'],
  ['3d', '3D', 'Tilted map; satellites drawn at (scaled) altitude'],
  ['globe', 'Globe', 'The whole Earth as a globe'],
];
const BASEMAPS: [Basemap, string][] = [['dark', 'Dark'], ['light', 'Light'], ['streets', 'Streets'], ['satellite', 'Satellite imagery']];

function DisplayMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const view = useStore((s) => s.view);
  const basemap = useStore((s) => s.basemap);
  const showLabels = useStore((s) => s.showLabels);
  const showNight = useStore((s) => s.showNight);
  const altScale = useStore((s) => s.altScale);
  const hints = useStore((s) => s.hints);
  const set = useStore((s) => s.set);
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button className={`btn small ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} title="Map style and display options" data-tour="display">⚙ Display</button>
      {open && (
        <div className="menu-pop" role="menu">
          <label className="mrow">
            <span>Base map</span>
            <select value={basemap} onChange={(e) => set({ basemap: e.target.value as Basemap })}>
              {BASEMAPS.map(([b, l]) => <option key={b} value={b}>{l}</option>)}
            </select>
          </label>
          <label className="mrow check">
            <input type="checkbox" checked={showNight} onChange={(e) => set({ showNight: e.target.checked })} />
            <span>Day / night shading</span>
          </label>
          <label className="mrow check">
            <input type="checkbox" checked={showLabels} onChange={(e) => set({ showLabels: e.target.checked })} />
            <span>Names of selected satellites</span>
          </label>
          <label className="mrow" title={view === '2d' ? 'Only used in 3D and globe views' : ''}>
            <span>Altitude scale <InfoTip id="altscale" /></span>
            <select value={altScale} disabled={view === '2d'} onChange={(e) => set({ altScale: Number(e.target.value) })}>
              {[1, 0.5, 0.25, 0.1, 0.05, 0.02].map((v) => <option key={v} value={v}>{v === 1 ? '1 (true scale)' : `×${v}`}</option>)}
            </select>
          </label>
          <label className="mrow check">
            <input type="checkbox" checked={hints} onChange={(e) => { set({ hints: e.target.checked }); prefs.set('rssa:hints', e.target.checked ? null : 'off'); }} />
            <span>"What to do next" hints</span>
          </label>
        </div>
      )}
    </div>
  );
}

export default function TopBar() {
  const view = useStore((s) => s.view);
  const drawMode = useStore((s) => s.drawMode);
  const aoi = useStore((s) => s.aoi);
  const pinRadiusKm = useStore((s) => s.pinRadiusKm);
  const fresh = useStore((s) => s.fresh);
  const space = useStore((s) => s.space);
  const status = useStore((s) => s.status);
  const loadError = useStore((s) => s.loadError);
  const auth = useStore((s) => s.auth);
  const set = useStore((s) => s.set);
  const setFresh = useStore((s) => s.setFresh);
  const setSpace = useStore((s) => s.setSpace);
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);

  const lastFetch = status?.fetches.find((f) => f.source === 'celestrak_gp' && f.status === 'ok');
  const fetchedAgo = lastFetch?.finished ? Date.now() / 1000 - Date.parse(lastFetch.finished) / 1000 : null;
  const draw = (m: 'pin' | 'rectangle' | 'polygon') => set({ drawMode: drawMode === m ? null : m });
  const showRadius = drawMode === 'pin' || aoi?.type === 'circle';

  return (
    <header className="topbar">
      <div className="brand" title="Reverse Space Situational Awareness: who can see this place?">
        <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden><circle cx="16" cy="16" r="5" fill="#22d3ee" /><ellipse cx="16" cy="16" rx="14" ry="6" fill="none" stroke="#22d3ee" strokeWidth="2" transform="rotate(-25 16 16)" /></svg>
        <span>RSSA</span>
      </div>

      <Omnibox />

      <div className="tb-group" role="group" aria-label="Area of interest">
        <span className="tb-cap hide-md">Area</span>
        <div className="seg">
          <button data-tour="pin" className={`btn ${drawMode === 'pin' ? 'on' : ''}`} title="Drop a pin: click the map where you want the centre" onClick={() => draw('pin')}>📍 Pin</button>
          <button data-tour="box" className={`btn ${drawMode === 'rectangle' ? 'on' : ''}`} title="Draw a box: press and drag on the map" onClick={() => draw('rectangle')}>▭ Box</button>
          <button data-tour="polygon" className={`btn ${drawMode === 'polygon' ? 'on' : ''}`} title="Draw a polygon: click corners, double-click to finish" onClick={() => draw('polygon')}>⬠ Polygon</button>
        </div>
        {showRadius && (
          <label className="radius" title="Pin radius in km (0 = a single point)" data-tour="radius">
            radius
            <input type="number" min={0} max={2000} step={1} value={pinRadiusKm} onChange={(e) => {
              const r = Math.max(0, Number(e.target.value) || 0);
              set({ pinRadiusKm: r });
              if (aoi?.type === 'circle') set({ aoi: { ...aoi, radius_km: r } });
            }} />
            km
          </label>
        )}
        {aoi && <button className="btn ghost" onClick={() => set({ fitAoi: Date.now() })} title="Zoom the map to the area">⌖</button>}
        {aoi && <button className="btn ghost" data-tour="clear-area" onClick={() => set({ aoi: null, activePass: null })} title="Remove the area">✕ Clear</button>}
      </div>

      <div className="spacer" />

      <div className="seg" role="group" aria-label="View" data-tour="views">
        {VIEWS.map(([v, l, t]) => (
          <button key={v} className={`btn ${view === v ? 'on' : ''}`} title={t} onClick={() => set({ view: v })}>{l}</button>
        ))}
      </div>

      <button className={`btn small sats-btn ${space.enabled ? 'on' : ''} ${space.panel ? 'open' : ''}`} data-tour="sats" title="Satellites layer: every satellite at the playhead, by category" onClick={() => setSpace({ panel: !space.panel })}>
        <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden><path fill="currentColor" d="M9.6 3.2 13 6.6l-2 2-3.4-3.4zm7.2 7.2 3.4 3.4-2 2-3.4-3.4zM11.6 8.4l4 4-2.4 2.4-4-4zM5 17a5 5 0 0 0 2 2l-1.4 1.4A7 7 0 0 1 3.6 18.4zm-3.5 1.4.9-.9A9 9 0 0 0 6.5 21.6l-.9.9A10 10 0 0 1 1.5 18.4z" /></svg>
        Satellites
      </button>

      <div className={`fresh-ctl ${fresh.enabled ? 'on' : ''}`} data-tour="freshness">
        <button className={`btn small ${fresh.enabled ? 'on' : ''}`} data-tour="freshness-toggle" title="Freshness map: how long ago (or until when) each area could be imaged" onClick={() => setFresh({ enabled: !fresh.enabled })}>
          ▦ Freshness
        </button>
        {fresh.enabled && (
          <div className="seg small" role="group" aria-label="Freshness mode">
            <button data-tour="fresh-last" className={`btn small ${fresh.mode === 'last' ? 'on' : ''}`} onClick={() => setFresh({ mode: 'last' })} title="Time since the last capture opportunity">Since last</button>
            <button data-tour="fresh-next" className={`btn small ${fresh.mode === 'next' ? 'on' : ''}`} onClick={() => setFresh({ mode: 'next' })} title="Time until the next capture opportunity">Until next</button>
          </div>
        )}
      </div>

      <DisplayMenu />

      <button className="btn small guide-btn" data-tour="guide" title="Guided stories, manual and glossary (?)" onClick={() => set({ help: { open: true, tab: 'stories', anchor: null } })}>
        ? Guide
      </button>

      <div className={`data-status ${loadError ? 'err' : ''}`} title={status ? `Orbit data: ${status.store.gp_rows.toLocaleString()} element sets for ${status.store.gp_satellites.toLocaleString()} satellites\nNewest: ${status.store.newest_epoch}\nRefreshed from CelesTrak every ${status.refresh_hours} h\nPast dates (Space-Track): ${status.spacetrack.enabled ? 'enabled' : 'not configured'}` : ''}>
        {loadError ? `⚠ ${loadError}` : status ? (
          <>
            <span className="dot ok" /> <span className="hide-md">{status.service.satellites.toLocaleString()} sats ·</span>
            <span className="muted"> data {fetchedAgo != null ? `${fmtDuration(fetchedAgo)} old` : 'loaded'}</span>
          </>
        ) : 'connecting…'}
        <button className="btn ghost small" title="Fetch new orbit data from CelesTrak (at most every 2 h)" onClick={async () => {
          try {
            const r = await api.refresh();
            setRefreshMsg(r.message ?? r.status);
          } catch (e) {
            setRefreshMsg(String((e as Error).message));
          }
          setTimeout(() => setRefreshMsg(null), 4000);
        }}>↻</button>
        {refreshMsg && <span className="muted small">{refreshMsg}</span>}
      </div>
      {auth?.enabled && auth.user && (
        <button className="btn ghost small logout" title={`Signed in as ${auth.user}. Sign out`} onClick={async () => {
          await authApi.logout().catch(() => undefined);
          set({ auth: { enabled: true, user: null } });
        }}>⏻ <span className="hide-md">{auth.user}</span></button>
      )}
    </header>
  );
}
