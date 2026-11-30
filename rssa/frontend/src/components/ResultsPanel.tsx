import { useMemo } from 'react';
import { createColumnHelper } from '@tanstack/react-table';
import type { Pass, Satellite } from '../api';
import { countryOf, passPasses, sensorPasses, useStore } from '../store';
import { startStory } from '../tour/engine';
import {
  compass, downloadText, fmtDuration, fmtGsd, fmtLst, fmtNum, fmtRelative, fmtUtc, rgb, toCsv, TYPE_COLOR, TYPE_LABEL,
} from '../util';
import DataTable from './DataTable';
import SatDetail from './SatDetail';

export interface SatRow {
  sat: Satellite;
  norad: number;
  name: string;
  family: string;
  country: string;
  operator: string;
  types: string[];
  gsd: number | null;
  swath: number | null;
  forDeg: number | null;
  passes: number;
  next: Pass | null;
  last: Pass | null;
  bestOffNadir: number | null;
  bestGsdEff: number | null;
  maxCoverage: number | null;
  maxEl: number | null;
  regime: string;
  alt: number | null;
  inc: number;
  confidence: string;
  launch: string | null;
}

const TypeBadges = ({ types }: { types: string[] }) => (
  <span className="types">
    {types.map((t) => (
      <span key={t} className="tbadge" style={{ background: rgb(TYPE_COLOR[t] ?? [150, 150, 150], 0.18), color: rgb(TYPE_COLOR[t] ?? [200, 200, 200]) }} title={TYPE_LABEL[t]}>{t === 'multispectral' ? 'MS' : t === 'hyperspectral' ? 'HSI' : t === 'optical' ? 'OPT' : t.toUpperCase().slice(0, 4)}</span>
    ))}
  </span>
);

const sh = createColumnHelper<SatRow>();
const ph = createColumnHelper<Pass>();
const num = (v: number | null | undefined, d = 1) => fmtNum(v ?? null, d);
const nullsLast = (a: number | null | undefined, b: number | null | undefined) => {
  const x = a ?? Infinity;
  const y = b ?? Infinity;
  return x === y ? 0 : x < y ? -1 : 1;
};

export default function ResultsPanel() {
  const passes = useStore((s) => s.passes);
  const passesRes = useStore((s) => s.passesRes);
  const loading = useStore((s) => s.passesLoading);
  const error = useStore((s) => s.passesError);
  const filters = useStore((s) => s.filters);
  const aoi = useStore((s) => s.aoi);
  const tab = useStore((s) => s.tab);
  const selected = useStore((s) => s.selected);
  const playhead = useStore((s) => s.playhead);
  const activePass = useStore((s) => s.activePass);
  const detailNorad = useStore((s) => s.detailNorad);
  const set = useStore((s) => s.set);
  const toggleSelected = useStore((s) => s.toggleSelected);
  // re-evaluate "next/last" only when the playhead moves by a minute
  const phMin = Math.floor(playhead / 60) * 60;

  const shown = useMemo(() => passes.filter((p) => passPasses(p, filters)), [passes, filters]);
  const satRows = useMemo<SatRow[]>(() => {
    const by = new Map<number, Pass[]>();
    for (const p of shown) {
      const a = by.get(p.norad);
      if (a) a.push(p);
      else by.set(p.norad, [p]);
    }
    const rows: SatRow[] = [];
    for (const [norad, ps] of by) {
      const sat = ps[0].sat;
      const sens = sat.sensors.filter((s) => sensorPasses(sat, s, filters));
      let next: Pass | null = null;
      let last: Pass | null = null;
      for (const p of ps) {
        if (p.tca >= phMin && (!next || p.tca < next.tca)) next = p;
        if (p.tca < phMin && (!last || p.tca > last.tca)) last = p;
      }
      const gsds = sens.map((s) => s.gsd).filter((g): g is number => g != null);
      const sw = sens.map((s) => s.swath).filter((g): g is number => g != null);
      const fr = sens.map((s) => s.for).filter((g): g is number => g != null);
      const effs = ps.map((p) => p.gsd_eff).filter((g): g is number => g != null);
      rows.push({
        sat, norad, name: sat.name, family: sat.constellation ?? '—', country: countryOf(sat), operator: sat.operator ?? '—',
        types: [...new Set(sens.map((s) => s.type))],
        gsd: gsds.length ? Math.min(...gsds) : null,
        swath: sw.length ? Math.max(...sw) : null,
        forDeg: fr.length ? Math.max(...fr) : null,
        passes: ps.length, next, last,
        bestOffNadir: Math.min(...ps.map((p) => p.off_nadir_min)),
        bestGsdEff: effs.length ? Math.min(...effs) : null,
        maxCoverage: Math.max(...ps.map((p) => p.coverage)),
        maxEl: Math.max(...ps.map((p) => p.elevation_max)),
        regime: sat.regime,
        alt: sat.perigee_km != null && sat.apogee_km != null ? (sat.perigee_km + sat.apogee_km) / 2 : null,
        inc: sat.inclination,
        confidence: sat.spec_source === 'estimated' ? 'estimated' : sat.confidence,
        launch: sat.launch_date,
      });
    }
    return rows;
  }, [shown, filters, phMin]);

  const satCols = useMemo(() => [
    sh.display({
      id: 'sel', header: '✓', size: 30, enableSorting: false,
      cell: (c) => <input type="checkbox" checked={selected.includes(c.row.original.norad)} onChange={() => toggleSelected(c.row.original.norad)} onClick={(e) => e.stopPropagation()} />,
    }),
    sh.accessor('name', { header: 'Satellite', size: 190, cell: (c) => <span className="strong">{c.getValue()}</span> }),
    sh.accessor('norad', { header: 'NORAD', size: 66 }),
    sh.accessor('family', { header: 'Family', size: 150 }),
    sh.accessor('country', { header: 'Country', size: 110 }),
    sh.accessor('operator', { header: 'Operator', size: 150 }),
    sh.accessor((r) => r.types.join(','), { id: 'types', header: 'Sensors', size: 110, cell: (c) => <TypeBadges types={c.row.original.types} /> }),
    sh.accessor('gsd', { header: 'Best GSD', size: 80, cell: (c) => fmtGsd(c.getValue()), sortingFn: (a, b) => nullsLast(a.original.gsd, b.original.gsd), meta: { title: 'Best nadir GSD of matching sensors' } }),
    sh.accessor('bestGsdEff', { header: 'Eff. GSD', size: 80, cell: (c) => fmtGsd(c.getValue()), sortingFn: (a, b) => nullsLast(a.original.bestGsdEff, b.original.bestGsdEff), meta: { title: 'Best effective GSD over its passes (slant + incidence)' } }),
    sh.accessor('passes', { header: 'Passes', size: 60, sortDescFirst: true }),
    sh.accessor((r) => r.next?.tca ?? null, {
      id: 'next', header: 'Next pass', size: 120, sortingFn: (a, b) => nullsLast(a.original.next?.tca, b.original.next?.tca),
      cell: (c) => (c.row.original.next ? <span title={fmtUtc(c.row.original.next.tca)}>{fmtRelative(c.row.original.next.tca, playhead)}</span> : <span className="muted">—</span>),
    }),
    sh.accessor((r) => r.last?.tca ?? null, {
      id: 'last', header: 'Last pass', size: 120, sortingFn: (a, b) => nullsLast(-(a.original.last?.tca ?? -Infinity), -(b.original.last?.tca ?? -Infinity)),
      cell: (c) => (c.row.original.last ? <span title={fmtUtc(c.row.original.last.tca)}>{fmtRelative(c.row.original.last.tca, playhead)}</span> : <span className="muted">—</span>),
    }),
    sh.accessor('bestOffNadir', { header: 'Min off-nadir', size: 90, cell: (c) => `${num(c.getValue())}°` }),
    sh.accessor('maxEl', { header: 'Max elev.', size: 76, cell: (c) => `${num(c.getValue())}°`, sortDescFirst: true }),
    sh.accessor('maxCoverage', { header: 'Max cover', size: 76, cell: (c) => `${num(c.getValue(), 0)}%`, sortDescFirst: true }),
    sh.accessor('swath', { header: 'Swath', size: 70, cell: (c) => (c.getValue() != null ? `${num(c.getValue(), c.getValue()! < 10 ? 1 : 0)} km` : '—'), sortingFn: (a, b) => nullsLast(a.original.swath, b.original.swath) }),
    sh.accessor('forDeg', { header: 'FoR', size: 56, cell: (c) => (c.getValue() != null ? `±${num(c.getValue(), 0)}°` : '—'), meta: { title: 'Field of regard (max off-nadir)' } }),
    sh.accessor('regime', { header: 'Orbit', size: 56 }),
    sh.accessor('alt', { header: 'Alt km', size: 66, cell: (c) => num(c.getValue(), 0) }),
    sh.accessor('inc', { header: 'Incl.', size: 60, cell: (c) => `${num(c.getValue())}°` }),
    sh.accessor('confidence', { header: 'Specs', size: 80, cell: (c) => <span className={`conf ${c.getValue()}`}>{c.getValue()}</span> }),
    sh.accessor('launch', { header: 'Launched', size: 90, cell: (c) => c.getValue() ?? '—' }),
  ], [selected, playhead, toggleSelected]);

  const passCols = useMemo(() => [
    ph.accessor('tca', {
      header: 'Closest approach (UTC)', size: 156,
      cell: (c) => {
        const cl = c.row.original.clipped;
        return (
          <span title={cl ? 'Pass extends beyond the search window' : undefined}>
            {cl & 1 ? '◂' : ''}{fmtUtc(c.getValue())}{cl & 2 ? '▸' : ''}
          </span>
        );
      },
    }),
    ph.accessor((p) => p.tca - playhead, { id: 'rel', header: 'vs playhead', size: 100, cell: (c) => fmtRelative(c.row.original.tca, playhead) }),
    ph.accessor((p) => p.sat.name, { id: 'sat', header: 'Satellite', size: 170, cell: (c) => <span className="strong">{c.getValue()}</span> }),
    ph.accessor((p) => p.sensor.id, { id: 'sensor', header: 'Sensor', size: 120 }),
    ph.accessor((p) => p.sensor.type, { id: 'type', header: 'Type', size: 70, cell: (c) => <TypeBadges types={[c.getValue()]} /> }),
    ph.accessor('duration', { header: 'Duration', size: 70, cell: (c) => fmtDuration(c.getValue()) }),
    ph.accessor('off_nadir_min', { header: 'Min off-nadir', size: 84, cell: (c) => `${num(c.getValue())}°`, meta: { title: 'Smallest off-nadir angle to any AOI point during the pass' } }),
    ph.accessor('off_nadir', { header: 'Off-nadir @TCA', size: 92, cell: (c) => `${num(c.getValue())}°` }),
    ph.accessor('elevation_max', { header: 'Max elev.', size: 70, cell: (c) => `${num(c.getValue())}°`, sortDescFirst: true }),
    ph.accessor('azimuth', { header: 'Azimuth', size: 76, cell: (c) => `${num(c.getValue(), 0)}° ${compass(c.getValue())}`, meta: { title: 'Azimuth of the satellite from the AOI centroid at closest approach' } }),
    ph.accessor('incidence', { header: 'Incidence', size: 70, cell: (c) => `${num(c.getValue())}°` }),
    ph.accessor('look', { header: 'Look', size: 50 }),
    ph.accessor('direction', { header: 'Dir', size: 46 }),
    ph.accessor('heading', { header: 'Track hdg', size: 70, cell: (c) => `${num(c.getValue(), 0)}°` }),
    ph.accessor('sun_el', { header: 'Sun el.', size: 62, cell: (c) => <span className={c.getValue() < 0 ? 'muted' : ''}>{num(c.getValue())}°</span> }),
    ph.accessor('local_solar_time', { header: 'Local time', size: 70, cell: (c) => fmtLst(c.getValue()) }),
    ph.accessor('gsd_eff', { header: 'Eff. GSD', size: 76, cell: (c) => fmtGsd(c.getValue()), sortingFn: (a, b) => nullsLast(a.original.gsd_eff, b.original.gsd_eff) }),
    ph.accessor('coverage', { header: 'AOI cover', size: 70, cell: (c) => `${num(c.getValue(), 0)}%`, sortDescFirst: true, meta: { title: 'Share of AOI inside the field of regard at some point in the pass' } }),
    ph.accessor('swath_coverage', { header: 'Swath cover', size: 80, cell: (c) => (c.getValue() == null ? '—' : `${num(c.getValue(), 0)}%`), meta: { title: 'Share of AOI inside the fixed nadir swath (no pointing)' } }),
    ph.accessor('range_km', { header: 'Range km', size: 70, cell: (c) => num(c.getValue(), 0) }),
    ph.accessor('ground_dist_km', { header: 'Ground dist', size: 76, cell: (c) => `${num(c.getValue(), 0)} km`, meta: { title: 'Distance from the sub-satellite point to the AOI centroid at TCA' } }),
    ph.accessor('altitude_km', { header: 'Alt km', size: 60, cell: (c) => num(c.getValue(), 0) }),
    ph.accessor('start', { header: 'Start (UTC)', size: 140, cell: (c) => fmtUtc(c.getValue()) }),
    ph.accessor('end', { header: 'End (UTC)', size: 140, cell: (c) => fmtUtc(c.getValue()) }),
    ph.accessor('az_start', { header: 'Az start', size: 64, cell: (c) => `${num(c.getValue(), 0)}°` }),
    ph.accessor('az_end', { header: 'Az end', size: 64, cell: (c) => `${num(c.getValue(), 0)}°` }),
    ph.accessor('el_start', { header: 'El start', size: 62, cell: (c) => `${num(c.getValue())}°` }),
    ph.accessor('el_end', { header: 'El end', size: 62, cell: (c) => `${num(c.getValue())}°` }),
    ph.accessor('sun_az', { header: 'Sun az', size: 62, cell: (c) => `${num(c.getValue(), 0)}°` }),
    ph.accessor('speed_kms', { header: 'Speed', size: 62, cell: (c) => `${num(c.getValue(), 2)} km/s` }),
    ph.accessor('tle_age_days', { header: 'Elem. age', size: 70, cell: (c) => `${num(c.getValue(), 1)} d`, meta: { title: 'Time between the element-set epoch and the pass' } }),
    ph.accessor((p) => countryOf(p.sat), { id: 'country', header: 'Country', size: 100 }),
    ph.accessor((p) => p.sat.operator ?? '—', { id: 'operator', header: 'Operator', size: 140 }),
    ph.accessor('norad', { header: 'NORAD', size: 64 }),
  ], [playhead]);

  const exportRows = (kind: 'csv' | 'json') => {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '');
    if (tab === 'passes') {
      const rows = shown.map((p) => ({
        tca_utc: fmtUtc(p.tca), start_utc: fmtUtc(p.start), end_utc: fmtUtc(p.end), satellite: p.sat.name, norad: p.norad,
        sensor: p.sensor.id, type: p.sensor.type, duration_s: p.duration, off_nadir_min: p.off_nadir_min, off_nadir_tca: p.off_nadir,
        elevation_max: p.elevation_max, azimuth: p.azimuth, incidence: p.incidence, look: p.look, direction: p.direction,
        heading: p.heading, sun_el: p.sun_el, sun_az: p.sun_az, local_solar_time: p.local_solar_time, gsd_eff_m: p.gsd_eff,
        coverage_pct: p.coverage, swath_coverage_pct: p.swath_coverage, range_km: p.range_km, altitude_km: p.altitude_km,
        sub_lat: p.sub_lat, sub_lon: p.sub_lon, element_age_days: p.tle_age_days, country: countryOf(p.sat), operator: p.sat.operator,
        spec_source: p.sat.spec_source,
      }));
      if (kind === 'csv') downloadText(`rssa-passes-${stamp}.csv`, toCsv(rows), 'text/csv');
      else downloadText(`rssa-passes-${stamp}.json`, JSON.stringify({ aoi, range: passesRes?.range, passes: rows }, null, 1), 'application/json');
    } else {
      const rows = satRows.map((r) => ({
        satellite: r.name, norad: r.norad, cospar: r.sat.cospar, family: r.family, country: r.country, operator: r.operator,
        sensors: r.types.join('|'), best_gsd_m: r.gsd, best_eff_gsd_m: r.bestGsdEff, passes: r.passes,
        next_pass_utc: r.next ? fmtUtc(r.next.tca) : '', last_pass_utc: r.last ? fmtUtc(r.last.tca) : '',
        min_off_nadir: r.bestOffNadir, max_elevation: r.maxEl, max_coverage_pct: r.maxCoverage, swath_km: r.swath,
        field_of_regard_deg: r.forDeg, orbit: r.regime, altitude_km: r.alt, inclination: r.inc, specs: r.confidence, launched: r.launch,
      }));
      if (kind === 'csv') downloadText(`rssa-satellites-${stamp}.csv`, toCsv(rows), 'text/csv');
      else downloadText(`rssa-satellites-${stamp}.json`, JSON.stringify({ aoi, range: passesRes?.range, satellites: rows }, null, 1), 'application/json');
    }
  };

  const soonest = useMemo(() => shown.filter((p) => p.tca >= playhead).reduce<Pass | null>((a, p) => (!a || p.tca < a.tca ? p : a), null), [shown, playhead]);
  const latest = useMemo(() => shown.filter((p) => p.tca < playhead).reduce<Pass | null>((a, p) => (!a || p.tca > a.tca ? p : a), null), [shown, playhead]);

  return (
    <aside className="panel right dock-pop side-right glass" aria-label="Results">
      {detailNorad != null && <SatDetail norad={detailNorad} />}
      <div className="panel-h">
        <div className="tabs">
          <button data-tour="tab-sats" title="One row per satellite" className={`tab ${tab === 'sats' ? 'on' : ''}`} onClick={() => set({ tab: 'sats' })}>Satellites <span className="badge">{satRows.length}</span></button>
          <button data-tour="tab-passes" title="One row per opportunity (pass), in time order" className={`tab ${tab === 'passes' ? 'on' : ''}`} onClick={() => set({ tab: 'passes' })}>Passes <span className="badge">{shown.length}</span></button>
        </div>
        <div className="spacer" />
        {selected.length > 0 && <button className="btn ghost small" onClick={() => set({ selected: [] })} title="Clear selection">✕ {selected.length} selected</button>}
        <button className="btn ghost small" disabled={!shown.length} onClick={() => exportRows('csv')} title="Download this table as CSV (spreadsheet)">CSV</button>
        <button className="btn ghost small" disabled={!shown.length} onClick={() => exportRows('json')} title="Download this table as JSON">JSON</button>
        <button className="panel-x" onClick={() => set({ rightOpen: false })} title="Close results" aria-label="Close results">✕</button>
      </div>
      <div className="summary">
        {!aoi && (
          <div className="empty-hint">
            <b>No area yet.</b> Results appear here once you pick a place:
            <ol>
              <li><button className="linkish" onClick={() => set({ omniFocus: Date.now() })}>⌕ Search</button> a place, coordinates or satellite, or</li>
              <li><button className="linkish" onClick={() => set({ drawMode: 'pin' })}>drop a pin</button> and click the map (or draw a box or polygon from the left rail).</li>
            </ol>
            <button className="btn small primary" onClick={() => startStory('quick')}>▶ Show me how (1 min)</button>
          </div>
        )}
        {aoi && loading && <div className="loading"><span className="spinner" /> computing passes…</div>}
        {aoi && error && <div className="err">⚠ {error}</div>}
        {aoi && passesRes && !loading && (
          <div className="sum-grid">
            <div><span className="muted">Area</span> {passesRes.aoi.area_km2 < 1 ? 'point' : `${passesRes.aoi.area_km2.toLocaleString(undefined, { maximumFractionDigits: 1 })} km²`}</div>
            <div><span className="muted">Window</span> {fmtDuration(passesRes.range[1] - passesRes.range[0])}</div>
            <div><span className="muted">Passes</span> {shown.length} / {passesRes.count}</div>
            <div><span className="muted">Checked</span> {passesRes.satellites_considered.toLocaleString()} sats · {passesRes.compute_ms} ms</div>
            {latest && <div className="clickable" data-tour="latest-pass" title="Show the most recent pass before the playhead" onClick={() => set({ activePass: latest.id, playhead: latest.tca })}><span className="muted">Latest</span> {latest.sat.name} {fmtRelative(latest.tca, playhead)}</div>}
            {soonest && <div className="clickable" data-tour="next-pass" title="Show the next pass after the playhead" onClick={() => set({ activePass: soonest.id, playhead: soonest.tca })}><span className="muted">Next</span> {soonest.sat.name} {fmtRelative(soonest.tca, playhead)}</div>}
          </div>
        )}
        {passesRes?.note && <div className="note">{passesRes.note}</div>}
      </div>
      {tab === 'sats' ? (
        <DataTable
          key="sats"
          data={satRows}
          columns={satCols}
          rowKey={(r) => r.norad}
          storageKey="rssa:sats"
          initialSort={[{ id: 'next', desc: false }]}
          defaultHidden={['operator', 'inc', 'launch', 'swath']}
          onRowClick={(r, e) => toggleSelected(r.norad, !(e.shiftKey || e.metaKey || e.ctrlKey))}
          onRowDoubleClick={(r) => set({ detailNorad: r.norad })}
          rowClass={(r) => (selected.includes(r.norad) ? 'selected' : '')}
          empty={aoi ? (loading ? 'Computing…' : 'No satellite matches the filters in this window') : 'No area selected'}
        />
      ) : (
        <DataTable
          key="passes"
          data={shown}
          columns={passCols}
          rowKey={(p) => p.id}
          storageKey="rssa:passes"
          initialSort={[{ id: 'tca', desc: false }]}
          defaultHidden={['start', 'end', 'az_start', 'az_end', 'el_start', 'el_end', 'sun_az', 'speed_kms', 'norad', 'operator', 'heading', 'ground_dist_km']}
          onRowClick={(p) => set({ activePass: p.id === activePass ? null : p.id, playhead: p.tca, playing: false })}
          onRowDoubleClick={(p) => set({ detailNorad: p.norad })}
          onRowHover={(p) => set({ hoverPass: p ? p.id : null })}
          rowClass={(p) => `${p.id === activePass ? 'active' : ''} ${selected.includes(p.norad) ? 'selected' : ''}`}
          empty={aoi ? (loading ? 'Computing…' : 'No pass matches the filters in this window') : 'No area selected'}
        />
      )}
      <div className="panel-foot muted small">{tab === 'passes' ? 'Click a pass to show it on the map · double-click for full details' : 'Click a satellite to highlight its track and passes · double-click for full details · shift-click to pick several'}</div>
    </aside>
  );
}
