import { useEffect, useState } from 'react';
import { api, type CellDetail } from '../api';
import { getFreshAges } from '../freshness';
import { effectiveThresholds, filteredAssetKeys, useStore } from '../store';
import { DEFAULT_THRESHOLDS, FRESH_COLORS, FRESH_HORIZON_H, fmtGsd, fmtHours, fmtNum, fmtRelative, fmtUtc, rgb, STALE_COLOR, TYPE_COLOR } from '../util';

export function FreshLegend() {
  const fresh = useStore((s) => s.fresh);
  const setFresh = useStore((s) => s.setFresh);
  const playhead = useStore((s) => s.playhead);
  const selected = useStore((s) => s.selected);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(() => window.innerWidth >= 900);
  const thr = effectiveThresholds(fresh, playhead);
  const [draft, setDraft] = useState(thr.map(fmtHours).join(', '));
  if (!fresh.enabled) return null;
  const ages = fresh.data ? getFreshAges(fresh.data, playhead, fresh.mode, thr) : null;
  const total = ages ? ages.counts.reduce((a, b) => a + b, 0) : 0;
  const labels = thr.map((h, i) => (i === 0 ? `< ${fmtHours(h)}` : `${fmtHours(thr[i - 1])}–${fmtHours(h)}`));
  const parse = (v: string) => {
    const m = v.trim().match(/^(\d+(?:\.\d+)?)\s*([mhd]?)$/i);
    if (!m) return NaN;
    const x = Number(m[1]);
    const u = m[2].toLowerCase();
    return u === 'm' ? x / 60 : u === 'd' ? x * 24 : x;
  };
  return (
    <div className={`legend glass ${open ? '' : 'closed'}`}>
      <div className="legend-h" onClick={() => setOpen(!open)} role="button" title={open ? 'Collapse' : 'Expand'}>
        <b>{fresh.mode === 'last' ? 'Time since last capture' : 'Time until next capture'}</b>
        <span className="legend-tools">
          {fresh.loading ? <span className="spinner small" title="computing" /> : <span className="muted">{open ? '▾' : '▸'}</span>}
          <button className="panel-x" onClick={(e) => { e.stopPropagation(); setFresh({ enabled: false }); }} title="Turn the freshness layer off" aria-label="Close freshness">✕</button>
        </span>
      </div>
      <div className="seg small fresh-mode" role="group" aria-label="Freshness mode" data-tour="freshness">
        <button data-tour="fresh-last" className={`btn small ${fresh.mode === 'last' ? 'on' : ''}`} onClick={() => setFresh({ mode: 'last' })} title="Time since the last capture opportunity">Since last</button>
        <button data-tour="fresh-next" className={`btn small ${fresh.mode === 'next' ? 'on' : ''}`} onClick={() => setFresh({ mode: 'next' })} title="Time until the next capture opportunity">Until next</button>
      </div>
      {!open && (
        <div className="legend-strip">
          {thr.map((_, i) => <i key={i} style={{ background: rgb(FRESH_COLORS[i] ?? FRESH_COLORS[FRESH_COLORS.length - 1]) }} />)}
        </div>
      )}
      {open && (
        <>
          <div className="muted small">
            {selected.length ? `selected satellites (${selected.length})` : 'satellites matching filters'}
            {fresh.data ? ` · ${fresh.data.satellites} sats` : ''}
          </div>
          {fresh.data?.lod && (
            <div className="muted small" title="Level of detail: hexagon resolution adapts to how large each area appears on screen">
              LOD H3 r{fresh.data.lod.minRes}{fresh.data.lod.maxRes !== fresh.data.lod.minRes ? `–r${fresh.data.lod.maxRes}` : ''}
              {' · '}{fresh.data.lod.loaded}/{fresh.data.lod.tiles} tiles · {fresh.data.ncells.toLocaleString()} cells
              {fresh.data.lod.fallback > 0 && <span title="Tiles shown from coarser / finer cached data while loading"> · {fresh.data.lod.fallback} interim</span>}
            </div>
          )}
          <div className="frow legend-detail">
            <span className="muted small">Detail</span>
            <div className="seg small">
              {(['coarse', 'normal', 'fine'] as const).map((dl) => (
                <button key={dl} className={`btn small ${fresh.detail === dl ? 'on' : ''}`} onClick={() => setFresh({ detail: dl })}>{dl}</button>
              ))}
            </div>
          </div>
          {fresh.error && <div className="err small">⚠ {fresh.error}</div>}
          <div className="seg small legend-scale">
            {(['auto', 'minutes', 'hours', 'custom'] as const).map((sc) => (
              <button key={sc} className={`btn small ${fresh.scale === sc ? 'on' : ''}`} onClick={() => (sc === 'custom' ? (setDraft(thr.map(fmtHours).join(', ')), setEditing(true)) : setFresh({ scale: sc }))}>{sc}</button>
            ))}
          </div>
          <div className="legend-rows">
            {labels.map((l, i) => (
              <div key={i} className="lrow">
                <i style={{ background: rgb(FRESH_COLORS[i] ?? FRESH_COLORS[FRESH_COLORS.length - 1]) }} />
                <span>{l}</span>
                <span className="muted">{ages ? `${((ages.counts[i] / Math.max(1, total)) * 100).toFixed(0)}%` : ''}</span>
              </div>
            ))}
            <div className="lrow">
              <i style={{ background: rgb(STALE_COLOR, 0.5) }} />
              <span>&gt; {fmtHours(thr[thr.length - 1])}{thr[thr.length - 1] >= FRESH_HORIZON_H ? ' / none' : ''}</span>
              <span className="muted">{ages ? `${((ages.counts[thr.length] / Math.max(1, total)) * 100).toFixed(0)}%` : ''}</span>
            </div>
          </div>
          {editing ? (
            <div className="legend-edit">
              <input value={draft} onChange={(e) => setDraft(e.target.value)} title="Bucket upper bounds, ascending, e.g. 30m, 2h, 6h, 1d (max 6, last ≤ 7d)" />
              <button className="btn small" onClick={() => {
                const v = draft.split(/[,;]+/).map(parse).filter((x) => x > 0).sort((a, b) => a - b).slice(0, 6);
                if (v.length >= 2 && v[v.length - 1] <= 168) setFresh({ thresholds: v, scale: 'custom' });
                setEditing(false);
              }}>OK</button>
              <button className="btn ghost small" onClick={() => { setFresh({ thresholds: DEFAULT_THRESHOLDS, scale: 'auto' }); setEditing(false); }}>reset</button>
            </div>
          ) : (
            <div className="legend-foot">
              <span className="muted small">opacity</span>
              <input type="range" min={0.15} max={0.9} step={0.05} value={fresh.opacity} onChange={(e) => setFresh({ opacity: Number(e.target.value) })} title="Opacity" />
            </div>
          )}
          <div className="muted small">Hover a hexagon for its age · click for the satellites</div>
        </>
      )}
    </div>
  );
}

export function CellPopup() {
  const q = useStore((s) => s.cellQuery);
  const set = useStore((s) => s.set);
  const [data, setData] = useState<CellDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const playhead = useStore((s) => s.playhead);
  useEffect(() => {
    if (!q) return;
    const s = useStore.getState();
    const horizon = FRESH_HORIZON_H;
    const assetKeys = s.selected.length
      ? s.selected.flatMap((n) => s.satMap.get(n)?.sensors.map((x) => x.asset) ?? [])
      : filteredAssetKeys(s.satellites, s.classes, s.filters);
    const body = {
      h3: q.h3, t: s.playhead, view_start: s.viewStart, view_end: s.viewEnd, lookback_h: horizon, lookahead_h: horizon,
      classes: s.selected.length ? ['imaging', 'unknown', 'communications', 'navigation', 'station', 'science'] : s.classes,
      asset_keys: assetKeys, types: s.filters.types,
      cap_off_nadir: s.filters.offNadirMax < 90 ? s.filters.offNadirMax : null,
      sun_min: s.filters.sunMin, require_daylight: s.filters.daylightOnly, limit: 8,
    };
    const ac = new AbortController();
    setData(null);
    setErr(null);
    api.cell(body, ac.signal).then(setData).catch((e) => e.name !== 'AbortError' && setErr(String(e.message)));
    return () => ac.abort();
  }, [q]);
  if (!q) return null;
  const left = Math.min(q.x + 12, window.innerWidth - 700);
  return (
    <div className="cell-pop glass" style={{ left: Math.max(8, left), top: Math.max(8, q.y - 20) }}>
      <div className="cell-pop-h">
        <b>Cell {q.h3}</b>
        {data && <span className="muted small"> · {fmtNum(data.area_km2, 0)} km² · {data.total_in_window} opportunities</span>}
        <div className="spacer" />
        {data && <button className="btn ghost small" title="Use this cell as the search area" onClick={() => set({ aoi: { type: 'polygon', coordinates: data.boundary }, cellQuery: null })}>Search here</button>}
        <button className="btn ghost small" onClick={() => set({ cellQuery: null })}>✕</button>
      </div>
      {!data && !err && <div className="loading"><span className="spinner" /> computing…</div>}
      {err && <div className="err">⚠ {err}</div>}
      {data && (
        <div className="cell-cols">
          {(['last', 'next'] as const).map((k) => (
            <div key={k}>
              <div className="muted small">{k === 'last' ? 'Most recent' : 'Upcoming'}</div>
              {data[k].length === 0 && <div className="muted small">none in window</div>}
              {data[k].map((o) => (
                <div key={`${o.asset}-${o.tca}`} className="cell-item" onClick={() => set({ playhead: o.tca, playing: false })} title={`${fmtUtc(o.tca)} UTC`}>
                  <i style={{ background: rgb(TYPE_COLOR[o.type] ?? [200, 200, 200]) }} />
                  <span className="strong">{o.name}</span>
                  <span className="muted">{fmtRelative(o.tca, playhead)}</span>
                  <span className="muted">{fmtNum(o.off_nadir, 0)}° · {fmtGsd(o.gsd_eff)}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
