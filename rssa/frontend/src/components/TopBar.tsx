import { useState } from 'react';
import { api, authApi } from '../api';
import { useStore, type Basemap, type ViewMode } from '../store';
import { fmtDuration } from '../util';

const VIEWS: [ViewMode, string, string][] = [
  ['2d', '2D', 'Flat map'],
  ['3d', '3D', 'Tilted map with satellites at altitude'],
  ['globe', 'Globe', '3D globe'],
];
const BASEMAPS: [Basemap, string][] = [['dark', 'Dark'], ['light', 'Light'], ['streets', 'Streets'], ['satellite', 'Imagery']];

export default function TopBar() {
  const view = useStore((s) => s.view);
  const basemap = useStore((s) => s.basemap);
  const drawMode = useStore((s) => s.drawMode);
  const aoi = useStore((s) => s.aoi);
  const pinRadiusKm = useStore((s) => s.pinRadiusKm);
  const fresh = useStore((s) => s.fresh);
  const space = useStore((s) => s.space);
  const setSpace = useStore((s) => s.setSpace);
  const showLabels = useStore((s) => s.showLabels);
  const altScale = useStore((s) => s.altScale);
  const status = useStore((s) => s.status);
  const loadError = useStore((s) => s.loadError);
  const auth = useStore((s) => s.auth);
  const set = useStore((s) => s.set);
  const setFresh = useStore((s) => s.setFresh);
  const [coord, setCoord] = useState('');
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);

  const newest = status?.store.newest_epoch ? Date.parse(status.store.newest_epoch) / 1000 : null;
  const lastFetch = status?.fetches.find((f) => f.source === 'celestrak_gp' && f.status === 'ok');
  const fetchedAgo = lastFetch?.finished ? Date.now() / 1000 - Date.parse(lastFetch.finished) / 1000 : null;

  const goCoord = () => {
    const m = coord.trim().match(/^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (!m) return;
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
    set({ flyTo: { lon, lat, zoom: 8, key: Date.now() }, aoi: { type: 'circle', center: [lon, lat], radius_km: pinRadiusKm } });
  };

  return (
    <header className="topbar">
      <div className="brand" title="Reverse Space Situational Awareness">
        <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden><circle cx="16" cy="16" r="5" fill="#22d3ee" /><ellipse cx="16" cy="16" rx="14" ry="6" fill="none" stroke="#22d3ee" strokeWidth="2" transform="rotate(-25 16 16)" /></svg>
        <span>RSSA</span>
        <span className="muted small hide-md">who can see this place?</span>
      </div>

      <div className="seg" role="group" aria-label="View">
        {VIEWS.map(([v, l, t]) => (
          <button key={v} className={`btn ${view === v ? 'on' : ''}`} title={t} onClick={() => set({ view: v })}>{l}</button>
        ))}
      </div>
      <select className="hide-sm" value={basemap} onChange={(e) => set({ basemap: e.target.value as Basemap })} title="Basemap">
        {BASEMAPS.map(([b, l]) => <option key={b} value={b}>{l}</option>)}
      </select>

      <div className="seg" role="group" aria-label="Area of interest">
        <button className={`btn ${drawMode === 'polygon' ? 'on' : ''}`} title="Draw a polygon" onClick={() => set({ drawMode: drawMode === 'polygon' ? null : 'polygon' })}>⬠ Polygon</button>
        <button className={`btn ${drawMode === 'rectangle' ? 'on' : ''}`} title="Draw a rectangle" onClick={() => set({ drawMode: drawMode === 'rectangle' ? null : 'rectangle' })}>▭ Box</button>
        <button className={`btn ${drawMode === 'pin' ? 'on' : ''}`} title="Drop a pin with a radius" onClick={() => set({ drawMode: drawMode === 'pin' ? null : 'pin' })}>📍 Pin</button>
      </div>
      <label className="radius" title="Pin radius (km). 0 = a single point.">
        r
        <input type="number" min={0} max={2000} step={1} value={pinRadiusKm} onChange={(e) => {
          const r = Math.max(0, Number(e.target.value) || 0);
          set({ pinRadiusKm: r });
          if (aoi?.type === 'circle') set({ aoi: { ...aoi, radius_km: r } });
        }} />
        km
      </label>
      {aoi && <button className="btn ghost" onClick={() => set({ fitAoi: Date.now() })} title="Zoom to the area of interest">⌖</button>}
      {aoi && <button className="btn ghost" onClick={() => set({ aoi: null, activePass: null })} title="Clear the area of interest">✕ Clear</button>}
      <input className="coord hide-sm" placeholder="lat, lon ↵" value={coord} onChange={(e) => setCoord(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && goCoord()} title="Jump to coordinates and drop a pin" />

      <div className="spacer" />

      <label className="toggle" title="Area freshness layer">
        <input type="checkbox" checked={fresh.enabled} onChange={(e) => setFresh({ enabled: e.target.checked })} /> Freshness
      </label>
      <div className="seg small" role="group">
        <button className={`btn small ${fresh.mode === 'last' ? 'on' : ''}`} onClick={() => setFresh({ mode: 'last' })} title="Time since the last capture opportunity">Last</button>
        <button className={`btn small ${fresh.mode === 'next' ? 'on' : ''}`} onClick={() => setFresh({ mode: 'next' })} title="Time until the next capture opportunity">Next</button>
      </div>
      <button className={`btn small sats-btn ${space.enabled ? 'on' : ''} ${space.panel ? 'open' : ''}`} title="Space tracking: every catalogued satellite at the playhead, by category" onClick={() => setSpace({ panel: !space.panel })}>
        <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden><path fill="currentColor" d="M9.6 3.2 13 6.6l-2 2-3.4-3.4zm7.2 7.2 3.4 3.4-2 2-3.4-3.4zM11.6 8.4l4 4-2.4 2.4-4-4zM5 17a5 5 0 0 0 2 2l-1.4 1.4A7 7 0 0 1 3.6 18.4zm-3.5 1.4.9-.9A9 9 0 0 0 6.5 21.6l-.9.9A10 10 0 0 1 1.5 18.4z" /></svg>
        Sats
      </button>
      <label className="toggle hide-md" title="Labels for selected satellites">
        <input type="checkbox" checked={showLabels} onChange={(e) => set({ showLabels: e.target.checked })} /> Labels
      </label>
      {view !== '2d' && (
        <label className="toggle hide-sm" title="Altitude exaggeration in 3D views (1 = true scale)">
          Alt×
          <select value={altScale} onChange={(e) => set({ altScale: Number(e.target.value) })}>
            {[1, 0.5, 0.25, 0.1, 0.05, 0.02].map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>
      )}

      <div className={`data-status ${loadError ? 'err' : ''}`} title={status ? `Element sets: ${status.store.gp_rows.toLocaleString()} (${status.store.gp_satellites.toLocaleString()} satellites)\nOldest epoch: ${status.store.oldest_epoch}\nNewest epoch: ${status.store.newest_epoch}\nAuto refresh every ${status.refresh_hours} h\nSpace-Track backfill: ${status.spacetrack.enabled ? 'enabled' : 'not configured'}` : ''}>
        {loadError ? `⚠ ${loadError}` : status ? (
          <>
            <span className="dot ok" /> {status.service.satellites.toLocaleString()} sats
            <span className="muted"> · data {fetchedAgo != null ? `${fmtDuration(fetchedAgo)} old` : newest ? 'loaded' : '—'}</span>
          </>
        ) : 'connecting…'}
        <button className="btn ghost small" title="Fetch new CelesTrak data (at most every 2 h)" onClick={async () => {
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
        }}>⏻ {auth.user}</button>
      )}
    </header>
  );
}
