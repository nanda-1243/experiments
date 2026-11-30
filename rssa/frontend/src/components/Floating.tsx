import { useState } from 'react';
import { IconFocusCentered, IconMapPin, IconPolygon, IconRefresh, IconSquare, IconX } from '@tabler/icons-react';
import { api } from '../api';
import InfoTip from '../help/InfoTip';
import { prefs, useStore, type Basemap } from '../store';
import { fmtDuration } from '../util';

const BASEMAPS: [Basemap, string][] = [['dark', 'Dark'], ['light', 'Light'], ['streets', 'Streets'], ['satellite', 'Satellite imagery']];

/** Under the search pill: what the area is (with its radius) or how to draw it. */
export function AreaChip() {
  const aoi = useStore((s) => s.aoi);
  const drawMode = useStore((s) => s.drawMode);
  const r = useStore((s) => s.pinRadiusKm);
  const res = useStore((s) => s.passesRes);
  const set = useStore((s) => s.set);
  if (!aoi && !drawMode) return null;
  const radius = (
    <label className="ac-radius" data-tour="radius" title="Pin radius in km (0 = a single point)">
      radius
      <input type="number" min={0} max={2000} step={1} value={r} onChange={(e) => {
        const v = Math.max(0, Number(e.target.value) || 0);
        set({ pinRadiusKm: v });
        const a = useStore.getState().aoi;
        if (a?.type === 'circle') set({ aoi: { ...a, radius_km: v } });
      }} />
      km
    </label>
  );
  if (drawMode) {
    return (
      <div className="area-chip glass draw" role="status">
        {drawMode === 'pin' && <><IconMapPin aria-hidden /><span><b>Pin:</b> click (tap) the centre of your area</span>{radius}</>}
        {drawMode === 'rectangle' && <><IconSquare aria-hidden /><span><b>Box:</b> press and drag across the area</span></>}
        {drawMode === 'polygon' && <><IconPolygon aria-hidden /><span><b>Polygon:</b> click each corner · double-click, Enter or the first corner to finish · Backspace undoes</span></>}
        <button className="chip-btn" onClick={() => set({ drawMode: null })}>Cancel</button>
      </div>
    );
  }
  const area = res?.aoi.area_km2;
  return (
    <div className="area-chip glass" role="status">
      {aoi!.type === 'circle' ? <IconMapPin aria-hidden /> : <IconPolygon aria-hidden />}
      <span className="ac-t">
        <b>{aoi!.label ?? (aoi!.type === 'circle' ? 'Pin' : 'Area')}</b>
        {aoi!.type !== 'circle' && area != null && <small>{area < 1 ? 'point' : `${Math.round(area).toLocaleString()} km²`}</small>}
      </span>
      {aoi!.type === 'circle' && radius}
      <button className="chip-icon" title="Zoom to the area" aria-label="Zoom to the area" onClick={() => set({ fitAoi: Date.now() })}><IconFocusCentered aria-hidden /></button>
      <button className="chip-icon" title="Clear the area" aria-label="Clear the area" onClick={() => set({ aoi: null, activePass: null })}><IconX aria-hidden /></button>
    </div>
  );
}

/** Display settings and data status (left rail, bottom). */
export function DisplayPanel() {
  const open = useStore((s) => s.displayOpen);
  const view = useStore((s) => s.view);
  const basemap = useStore((s) => s.basemap);
  const showLabels = useStore((s) => s.showLabels);
  const showNight = useStore((s) => s.showNight);
  const altScale = useStore((s) => s.altScale);
  const hints = useStore((s) => s.hints);
  const status = useStore((s) => s.status);
  const loadError = useStore((s) => s.loadError);
  const set = useStore((s) => s.set);
  const [msg, setMsg] = useState<string | null>(null);
  if (!open) return null;
  const lastFetch = status?.fetches.find((f) => f.source === 'celestrak_gp' && f.status === 'ok');
  const ago = lastFetch?.finished ? Date.now() / 1000 - Date.parse(lastFetch.finished) / 1000 : null;
  return (
    <div className="dock-pop side-left display-pop glass" role="dialog" aria-label="Display settings">
      <div className="pop-h"><b>Display</b><button className="panel-x" onClick={() => set({ displayOpen: false })} aria-label="Close">✕</button></div>
      <label className="mrow">
        <span>Base map</span>
        <select value={basemap} onChange={(e) => set({ basemap: e.target.value as Basemap })}>
          {BASEMAPS.map(([b, l]) => <option key={b} value={b}>{l}</option>)}
        </select>
      </label>
      <button className={`row ${showNight ? 'on' : ''}`} onClick={() => set({ showNight: !showNight })}><span>Day / night shading</span><i className="sw" /></button>
      <button className={`row ${showLabels ? 'on' : ''}`} onClick={() => set({ showLabels: !showLabels })}><span>Names of selected satellites</span><i className="sw" /></button>
      <button className={`row ${hints ? 'on' : ''}`} onClick={() => { set({ hints: !hints }); prefs.set('rssa:hints', hints ? 'off' : null); }}><span>"What to do next" hints</span><i className="sw" /></button>
      <label className="mrow" title={view === '2d' ? 'Only used in 3D and globe views' : ''}>
        <span>Altitude scale <InfoTip id="altscale" /></span>
        <select value={altScale} disabled={view === '2d'} onChange={(e) => set({ altScale: Number(e.target.value) })}>
          {[1, 0.5, 0.25, 0.1, 0.05, 0.02].map((v) => <option key={v} value={v}>{v === 1 ? '1 (true scale)' : `×${v}`}</option>)}
        </select>
      </label>
      <div className="pop-sep" />
      <div className="data-line">
        {loadError ? <span className="err">⚠ {loadError}</span> : status ? (
          <span><i className="ok-dot" /> {status.service.satellites.toLocaleString()} satellites · orbit data {ago != null ? `${fmtDuration(ago)} old` : 'loaded'}</span>
        ) : 'connecting…'}
        <button className="chip-icon" title="Fetch new orbit data from CelesTrak (at most every 2 h)" aria-label="Refresh orbit data" onClick={async () => {
          try {
            const r = await api.refresh();
            setMsg(r.message ?? r.status);
          } catch (e) {
            setMsg(String((e as Error).message));
          }
          window.setTimeout(() => setMsg(null), 4000);
        }}><IconRefresh aria-hidden /></button>
      </div>
      {msg && <div className="muted small">{msg}</div>}
    </div>
  );
}
