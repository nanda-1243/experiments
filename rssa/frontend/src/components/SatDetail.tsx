import { useEffect, useMemo, useState } from 'react';
import { api, type Pass, type SatelliteDetail } from '../api';
import { passPasses, useStore } from '../store';
import { compass, fmtDuration, fmtGsd, fmtLst, fmtNum, fmtRelative, fmtUtc, rgb, TYPE_COLOR, TYPE_LABEL } from '../util';

function SkyPlot({ pass }: { pass: Pass }) {
  const passesRes = useStore((s) => s.passesRes);
  const [trk, setTrk] = useState<{ az: number[]; el: number[]; t: number[] } | null>(null);
  useEffect(() => {
    const c = passesRes?.aoi.centroid;
    if (!c) return;
    const ac = new AbortController();
    const a = pass.start - 60;
    const b = pass.end + 60;
    api.skytrack({ norad: pass.norad, start: a, end: b, lon: c[0], lat: c[1], step: Math.max(2, (b - a) / 150) }, ac.signal)
      .then(setTrk).catch(() => setTrk(null));
    return () => ac.abort();
  }, [pass.norad, pass.start, pass.end, passesRes?.aoi.centroid]); // eslint-disable-line react-hooks/exhaustive-deps
  const R = 90;
  const xy = (az: number, el: number): [number, number] => {
    const r = ((90 - Math.max(el, 0)) / 90) * R;
    const a = (az * Math.PI) / 180;
    return [R + 10 + r * Math.sin(a), R + 10 - r * Math.cos(a)];
  };
  const path = trk ? trk.az.map((az, i) => (trk.el[i] >= 0 ? xy(az, trk.el[i]) : null)) : [];
  const segs: string[] = [];
  let cur = '';
  for (const p of path) {
    if (!p) {
      if (cur) segs.push(cur);
      cur = '';
      continue;
    }
    cur += `${cur ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`;
  }
  if (cur) segs.push(cur);
  const tca = xy(pass.azimuth, pass.elevation);
  const sun = xy(pass.sun_az, pass.sun_el);
  const color = rgb(TYPE_COLOR[pass.sensor.type] ?? [255, 255, 255]);
  return (
    <svg className="skyplot" viewBox={`0 0 ${2 * R + 20} ${2 * R + 20}`} role="img" aria-label="Sky plot">
      {[0, 30, 60].map((e) => <circle key={e} cx={R + 10} cy={R + 10} r={((90 - e) / 90) * R} className="sky-ring" />)}
      <line x1={10} y1={R + 10} x2={2 * R + 10} y2={R + 10} className="sky-ring" />
      <line x1={R + 10} y1={10} x2={R + 10} y2={2 * R + 10} className="sky-ring" />
      {['N', 'E', 'S', 'W'].map((d, i) => {
        const [x, y] = xy(i * 90, -4);
        return <text key={d} x={x} y={y} className="sky-lbl" textAnchor="middle" dominantBaseline="middle">{d}</text>;
      })}
      <text x={R + 12} y={R + 10 - (60 / 90) * R + 10} className="sky-lbl small">30°</text>
      <text x={R + 12} y={R + 10 - (30 / 90) * R + 10} className="sky-lbl small">60°</text>
      {segs.map((d, i) => <path key={i} d={d} fill="none" stroke={color} strokeWidth={2} />)}
      <circle cx={tca[0]} cy={tca[1]} r={4} fill="#fff" stroke={color} strokeWidth={2} />
      {pass.sun_el > 0 && <circle cx={sun[0]} cy={sun[1]} r={5} fill="#facc15" opacity={0.9}><title>Sun</title></circle>}
    </svg>
  );
}

export default function SatDetail({ norad }: { norad: number }) {
  const sat = useStore((s) => s.satMap.get(norad));
  const passes = useStore((s) => s.passes);
  const filters = useStore((s) => s.filters);
  const activePass = useStore((s) => s.activePass);
  const playhead = useStore((s) => s.playhead);
  const selected = useStore((s) => s.selected);
  const set = useStore((s) => s.set);
  const toggleSelected = useStore((s) => s.toggleSelected);
  const [detail, setDetail] = useState<SatelliteDetail | null>(null);
  useEffect(() => {
    const ac = new AbortController();
    setDetail(null);
    api.satellite(norad, ac.signal).then(setDetail).catch(() => { /* ignore */ });
    return () => ac.abort();
  }, [norad]);
  const mine = useMemo(() => passes.filter((p) => p.norad === norad && passPasses(p, filters)).sort((a, b) => a.tca - b.tca), [passes, norad, filters]);
  const ap = mine.find((p) => p.id === activePass) ?? mine.find((p) => p.tca >= playhead) ?? mine[0];
  if (!sat) return null;
  const kv = (k: string, v: React.ReactNode, title?: string) => (
    <div className="kv" title={title}><span>{k}</span><b>{v ?? '—'}</b></div>
  );
  return (
    <div className="drawer">
      <div className="drawer-h">
        <div>
          <div className="drawer-title">{sat.name}</div>
          <div className="muted small">NORAD {sat.norad} · {sat.cospar ?? '—'} · {sat.class}{sat.constellation ? ` · ${sat.constellation}` : ''}</div>
        </div>
        <div className="spacer" />
        <button className={`btn small ${selected.includes(norad) ? 'on' : ''}`} onClick={() => toggleSelected(norad)}>{selected.includes(norad) ? 'Hide coverage' : 'Show coverage'}</button>
        <button className="btn ghost small" onClick={() => set({ detailNorad: null })}>✕</button>
      </div>
      <div className="drawer-b">
        {sat.spec_source === 'estimated' && <div className="note">No catalogue entry: sensor geometry is an estimate for its orbit class (default field of regard). Treat results as indicative.</div>}
        {sat.notes && <div className="note">{sat.notes}</div>}
        <h4>Sensors</h4>
        <table className="mini">
          <thead><tr><th>Instrument</th><th>Type</th><th>GSD</th><th>Swath</th><th>FoR / incidence</th><th>Light</th></tr></thead>
          <tbody>
            {sat.sensors.map((s) => (
              <tr key={s.asset}>
                <td>{s.id}{s.estimated && <span className="conf estimated">est.</span>}{s.bands && <div className="muted small">{s.bands}</div>}</td>
                <td><span style={{ color: rgb(TYPE_COLOR[s.type] ?? [200, 200, 200]) }}>{TYPE_LABEL[s.type] ?? s.type}</span>{s.band && <div className="muted small">{s.band}-band</div>}</td>
                <td>{fmtGsd(s.gsd)}{s.gsd_ms ? <div className="muted small">MS {fmtGsd(s.gsd_ms)}</div> : null}</td>
                <td>{s.swath != null ? `${s.swath} km` : '—'}</td>
                <td>{s.inc ? `${s.inc[0]}–${s.inc[1]}° ${s.look ?? ''}` : s.for != null ? `±${s.for}°` : 'nadir'}{s.min_el ? <div className="muted small">el ≥ {s.min_el}°</div> : null}</td>
                <td>{s.daylight ? 'day' : 'day & night'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="kv-grid">
          {kv('Operator', sat.operator)}
          {kv('Country', sat.country ?? sat.owner_name)}
          {kv('SATCAT owner', sat.owner_name ? `${sat.owner_name} (${sat.owner})` : sat.owner)}
          {kv('Spec confidence', sat.confidence)}
          {kv('Launched', sat.launch_date)}
          {kv('Launch site', sat.launch_site)}
          {kv('Object type', sat.object_type)}
          {kv('Status', sat.ops_status === '+' ? 'operational' : sat.ops_status === 'P' ? 'partially operational' : sat.ops_status === 'B' ? 'backup' : sat.ops_status === 'S' ? 'spare' : sat.ops_status === 'X' ? 'extended mission' : sat.ops_status)}
          {kv('RCS', sat.rcs != null ? `${sat.rcs} m²` : null, 'Radar cross-section (SATCAT)')}
        </div>
        <h4>Orbit</h4>
        <div className="kv-grid">
          {kv('Regime', sat.regime)}
          {kv('Element epoch', fmtUtc(Date.parse(sat.epoch) / 1000), 'Epoch of the latest element set')}
          {kv('Perigee / apogee', `${fmtNum(sat.perigee_km, 0)} / ${fmtNum(sat.apogee_km, 0)} km`)}
          {kv('Period', `${fmtNum(sat.period_min, 2)} min`)}
          {kv('Inclination', `${fmtNum(sat.inclination, 4)}°`)}
          {kv('Eccentricity', fmtNum(sat.eccentricity, 7))}
          {kv('RAAN', `${fmtNum(sat.raan, 4)}°`)}
          {kv('Arg. perigee', `${fmtNum(sat.arg_perigee, 4)}°`)}
          {kv('Mean anomaly', `${fmtNum(sat.mean_anomaly, 4)}°`)}
          {kv('Mean motion', `${fmtNum(sat.mean_motion, 8)} rev/d`)}
          {kv('B*', sat.bstar?.toExponential(4))}
          {kv('Semi-major axis', `${fmtNum(sat.semi_major_km, 1)} km`)}
          {kv('Rev. at epoch', sat.rev_at_epoch)}
          {kv('Stored element sets', detail ? detail.element_history.length : '…', 'Element sets kept in the local history (latest 30 shown)')}
        </div>
        {detail?.tle && (
          <>
            <h4>TLE <button className="btn ghost small" onClick={() => navigator.clipboard?.writeText(`${sat.name}\n${detail.tle![0]}\n${detail.tle![1]}`)}>copy</button></h4>
            <pre className="tle">{`${sat.name}\n${detail.tle[0]}\n${detail.tle[1]}`}</pre>
          </>
        )}
        <h4>Opportunities over the area ({mine.length})</h4>
        {ap && (
          <div className="pass-card">
            <SkyPlot pass={ap} />
            <div className="kv-grid tight">
              {kv('Closest approach', `${fmtUtc(ap.tca)} UTC`)}
              {kv('Relative', fmtRelative(ap.tca, playhead))}
              {kv('Window', `${fmtUtc(ap.start).slice(11)} → ${fmtUtc(ap.end).slice(11)} (${fmtDuration(ap.duration)})`)}
              {kv('Sensor', `${ap.sensor.id} (${TYPE_LABEL[ap.sensor.type] ?? ap.sensor.type})`)}
              {kv('Off-nadir', `${fmtNum(ap.off_nadir_min)}° min · ${fmtNum(ap.off_nadir)}° @TCA`)}
              {kv('Elevation', `${fmtNum(ap.elevation_max)}° max`)}
              {kv('Azimuth', `${fmtNum(ap.azimuth, 0)}° ${compass(ap.azimuth)} (rise ${fmtNum(ap.az_start, 0)}° → set ${fmtNum(ap.az_end, 0)}°)`)}
              {kv('Incidence', `${fmtNum(ap.incidence)}°${ap.incidence_min != null ? ` (${fmtNum(ap.incidence_min)}–${fmtNum(ap.incidence_max)}° over AOI)` : ''}`)}
              {kv('Look / direction', `${ap.look} · ${ap.direction === 'asc' ? 'ascending' : 'descending'} · track ${fmtNum(ap.heading, 0)}°`)}
              {kv('Slant range', `${fmtNum(ap.range_km, 0)} km (min ${fmtNum(ap.range_min_km, 0)})`)}
              {kv('Altitude', `${fmtNum(ap.altitude_km, 0)} km at ${fmtNum(ap.speed_kms, 2)} km/s`)}
              {kv('Effective GSD', fmtGsd(ap.gsd_eff))}
              {kv('Sun', `el ${fmtNum(ap.sun_el)}° · az ${fmtNum(ap.sun_az, 0)}° · local ${fmtLst(ap.local_solar_time)}`)}
              {kv('AOI coverage', `${fmtNum(ap.coverage, 0)}% reachable · ${ap.swath_coverage == null ? '—' : `${fmtNum(ap.swath_coverage, 0)}%`} in nadir swath`)}
              {kv('Sub-satellite point', `${fmtNum(ap.sub_lat, 3)}, ${fmtNum(ap.sub_lon, 3)}`)}
              {kv('Element age', `${fmtNum(ap.tle_age_days, 2)} d`)}
            </div>
          </div>
        )}
        <div className="pass-list">
          {mine.map((p) => (
            <div key={p.id} className={`pass-li ${p.id === ap?.id ? 'on' : ''}`} onClick={() => set({ activePass: p.id, playhead: p.tca, playing: false })}>
              <span>{fmtUtc(p.tca, false)}</span>
              <span className="muted">{fmtRelative(p.tca, playhead)}</span>
              <span>{fmtNum(p.off_nadir_min)}°</span>
              <span>{fmtGsd(p.gsd_eff)}</span>
              <span className={p.sun_el < 0 ? 'muted' : ''}>☀ {fmtNum(p.sun_el, 0)}°</span>
            </div>
          ))}
          {!mine.length && <div className="muted small">No opportunity in the current window with the current filters.</div>}
        </div>
      </div>
    </div>
  );
}
