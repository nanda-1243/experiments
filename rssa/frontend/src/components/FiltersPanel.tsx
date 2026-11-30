import { useMemo, useState, type ReactNode } from 'react';
import type { SensorType } from '../api';
import { countryOf, DEFAULT_FILTERS, satPasses, useStore, type Filters } from '../store';
import { CLASSES, rgb, SENSOR_TYPES } from '../util';

function Section({ title, children, defaultOpen = true, badge }: { title: string; children: ReactNode; defaultOpen?: boolean; badge?: string | number }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="fsec">
      <button className="fsec-h" onClick={() => setOpen(!open)}>
        <span>{open ? '▾' : '▸'} {title}</span>
        {badge != null && badge !== '' && <span className="badge">{badge}</span>}
      </button>
      {open && <div className="fsec-b">{children}</div>}
    </section>
  );
}

function Range({ label, min, max, step, value, onChange, fmt, hint }: {
  label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void;
  fmt?: (v: number) => string; hint?: string;
}) {
  return (
    <label className="frow" title={hint}>
      <span className="flabel">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="fval">{fmt ? fmt(value) : value}</span>
    </label>
  );
}

const GSD_STEPS = [null, 0.3, 0.5, 0.75, 1, 2, 3, 5, 10, 30, 100, 500, 1000, 5000] as const;

function MultiSelect({ options, value, onChange, placeholder }: {
  options: { id: string; count: number }[]; value: string[]; onChange: (v: string[]) => void; placeholder: string;
}) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const ql = q.toLowerCase();
    return options.filter((o) => !ql || o.id.toLowerCase().includes(ql)).slice(0, 200);
  }, [options, q]);
  return (
    <div className="ms">
      <div className="ms-top">
        <input placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
        {value.length > 0 && <button className="btn ghost small" onClick={() => onChange([])}>clear {value.length}</button>}
      </div>
      <div className="ms-list">
        {shown.map((o) => (
          <label key={o.id} className={`ms-item ${value.includes(o.id) ? 'on' : ''}`}>
            <input type="checkbox" checked={value.includes(o.id)} onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((v) => v !== o.id))} />
            <span className="ms-name">{o.id}</span>
            <span className="ms-count">{o.count}</span>
          </label>
        ))}
        {!shown.length && <div className="muted small">no matches</div>}
      </div>
    </div>
  );
}

export default function FiltersPanel() {
  const f = useStore((s) => s.filters);
  const setFilters = useStore((s) => s.setFilters);
  const classes = useStore((s) => s.classes);
  const set = useStore((s) => s.set);
  const satellites = useStore((s) => s.satellites);
  const status = useStore((s) => s.status);

  const pop = useMemo(() => satellites.filter((s) => classes.includes(s.class)), [satellites, classes]);
  const typeCounts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const s of pop) for (const t of new Set(s.sensors.map((x) => x.type))) m[t] = (m[t] ?? 0) + 1;
    return m;
  }, [pop]);
  const facet = (key: (s: (typeof satellites)[number]) => string) => {
    const m = new Map<string, number>();
    for (const s of pop) {
      if (!s.sensors.some((x) => f.types.includes(x.type))) continue;
      const k = key(s);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m.entries()].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  };
  const countries = useMemo(() => facet(countryOf), [pop, f.types]); // eslint-disable-line react-hooks/exhaustive-deps
  const operators = useMemo(() => facet((s) => s.operator ?? '—'), [pop, f.types]); // eslint-disable-line react-hooks/exhaustive-deps
  const constellations = useMemo(() => facet((s) => s.constellation ?? '—'), [pop, f.types]); // eslint-disable-line react-hooks/exhaustive-deps
  const matching = useMemo(() => pop.filter((s) => satPasses(s, f) && s.sensors.some((x) => f.types.includes(x.type))).length, [pop, f]);

  const toggleType = (t: SensorType) => setFilters({ types: f.types.includes(t) ? f.types.filter((x) => x !== t) : [...f.types, t] });
  const toggleList = (k: 'regimes' | 'confidence', v: string) => {
    const cur = f[k];
    setFilters({ [k]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] } as Partial<Filters>);
  };

  return (
    <aside className="panel left">
      <div className="panel-h">
        <b>Filters</b>
        <span className="muted small">{matching.toLocaleString()} of {pop.length.toLocaleString()} satellites</span>
        <button className="btn ghost small" onClick={() => setFilters(DEFAULT_FILTERS)}>Reset</button>
        <button className="panel-x" onClick={() => set({ leftOpen: false })} title="Close filters" aria-label="Close filters">✕</button>
      </div>
      <div className="panel-scroll">
        <div className="frow">
          <input className="search" placeholder="Search name, NORAD, COSPAR, operator…" value={f.search} onChange={(e) => setFilters({ search: e.target.value })} />
        </div>

        <Section title="Population" badge={classes.length}>
          {CLASSES.map((c) => (
            <label key={c.id} className="check" title={c.hint}>
              <input type="checkbox" checked={classes.includes(c.id)} onChange={(e) => {
                const next = e.target.checked ? [...classes, c.id] : classes.filter((x) => x !== c.id);
                set({ classes: next.length ? next : ['imaging'] });
                // Non-catalogued classes only carry an "unknown" estimated sensor.
                if (e.target.checked && c.id !== 'imaging' && !f.types.includes('unknown')) setFilters({ types: [...f.types, 'unknown'] });
              }} />
              <span>{c.label}</span>
              <span className="muted small">{status?.service.classes[c.id]?.toLocaleString() ?? ''}</span>
            </label>
          ))}
          <div className="muted small note">Search runs on the server for the selected population; other filters apply instantly.</div>
        </Section>

        <Section title="Sensor type" badge={f.types.length}>
          <div className="chips">
            {SENSOR_TYPES.map((t) => (
              <button key={t.id} className={`chip ${f.types.includes(t.id) ? 'on' : ''}`} onClick={() => toggleType(t.id)} style={{ borderColor: rgb(t.color, f.types.includes(t.id) ? 0.9 : 0.35) }}>
                <i style={{ background: rgb(t.color) }} />
                {t.label}
                <span className="chip-n">{typeCounts[t.id] ?? 0}</span>
              </button>
            ))}
          </div>
          <div className="chip-actions">
            <button className="btn ghost small" onClick={() => setFilters({ types: SENSOR_TYPES.map((t) => t.id) })}>all</button>
            <button className="btn ghost small" onClick={() => setFilters({ types: ['optical', 'video'] })}>VHR optical</button>
            <button className="btn ghost small" onClick={() => setFilters({ types: ['sar'] })}>SAR</button>
            <button className="btn ghost small" onClick={() => setFilters({ types: DEFAULT_FILTERS.types })}>imaging</button>
          </div>
        </Section>

        <Section title="Sensor capability">
          <label className="frow" title="Best nadir ground sample distance of the sensor">
            <span className="flabel">Best GSD ≤</span>
            <select value={f.gsdMax ?? ''} onChange={(e) => setFilters({ gsdMax: e.target.value ? Number(e.target.value) : null })}>
              {GSD_STEPS.map((g) => <option key={String(g)} value={g ?? ''}>{g == null ? 'any' : g < 1000 ? `${g} m` : `${g / 1000} km`}</option>)}
            </select>
          </label>
          <label className="frow" title="Effective GSD at closest approach (slant range and incidence included)">
            <span className="flabel">Effective GSD ≤</span>
            <select value={f.gsdEffMax ?? ''} onChange={(e) => setFilters({ gsdEffMax: e.target.value ? Number(e.target.value) : null })}>
              {GSD_STEPS.map((g) => <option key={String(g)} value={g ?? ''}>{g == null ? 'any' : g < 1000 ? `${g} m` : `${g / 1000} km`}</option>)}
            </select>
          </label>
          <label className="frow">
            <span className="flabel">Swath ≥</span>
            <select value={f.swathMin ?? ''} onChange={(e) => setFilters({ swathMin: e.target.value ? Number(e.target.value) : null })}>
              {[null, 5, 10, 20, 50, 100, 250, 500, 1000].map((g) => <option key={String(g)} value={g ?? ''}>{g == null ? 'any' : `${g} km`}</option>)}
            </select>
          </label>
          <div className="frow">
            <span className="flabel">Specs</span>
            <div className="seg small">
              {(['any', 'catalog', 'estimated'] as const).map((v) => (
                <button key={v} className={`btn small ${f.specSource === v ? 'on' : ''}`} onClick={() => setFilters({ specSource: v })}>{v}</button>
              ))}
            </div>
          </div>
          <div className="frow">
            <span className="flabel">Confidence</span>
            <div className="seg small">
              {['high', 'medium', 'low', 'estimated'].map((v) => (
                <button key={v} className={`btn small ${f.confidence.includes(v) ? 'on' : ''}`} onClick={() => toggleList('confidence', v)}>{v}</button>
              ))}
            </div>
          </div>
        </Section>

        <Section title="Pass geometry & lighting">
          <Range label="Max off-nadir" min={0} max={90} step={1} value={f.offNadirMax} onChange={(v) => setFilters({ offNadirMax: v })} fmt={(v) => (v >= 90 ? 'sensor max' : `${v}°`)} hint="Best off-nadir angle over the AOI must be within this (passive sensors). Also limits the freshness map." />
          <Range label="Min elevation" min={0} max={85} step={1} value={f.elevationMin} onChange={(v) => setFilters({ elevationMin: v })} fmt={(v) => `${v}°`} hint="Highest satellite elevation seen from the AOI during the pass" />
          <label className="check">
            <input type="checkbox" checked={f.daylightOnly} onChange={(e) => setFilters({ daylightOnly: e.target.checked })} />
            <span>Passive sensors need daylight</span>
          </label>
          {f.daylightOnly && <Range label="Sun elevation ≥" min={-18} max={60} step={1} value={f.sunMin} onChange={(v) => setFilters({ sunMin: v })} fmt={(v) => `${v}°`} />}
          <Range label="SAR incidence ≥" min={0} max={90} step={1} value={f.incMin} onChange={(v) => setFilters({ incMin: Math.min(v, f.incMax) })} fmt={(v) => `${v}°`} />
          <Range label="SAR incidence ≤" min={0} max={90} step={1} value={f.incMax} onChange={(v) => setFilters({ incMax: Math.max(v, f.incMin) })} fmt={(v) => `${v}°`} />
          <div className="frow">
            <span className="flabel">Direction</span>
            <div className="seg small">
              {(['any', 'asc', 'desc'] as const).map((v) => <button key={v} className={`btn small ${f.direction === v ? 'on' : ''}`} onClick={() => setFilters({ direction: v })}>{v === 'asc' ? 'ascending' : v === 'desc' ? 'descending' : 'any'}</button>)}
            </div>
          </div>
          <div className="frow">
            <span className="flabel">Look side</span>
            <div className="seg small">
              {(['any', 'left', 'right'] as const).map((v) => <button key={v} className={`btn small ${f.look === v ? 'on' : ''}`} onClick={() => setFilters({ look: v })}>{v}</button>)}
            </div>
          </div>
          <Range label="AOI coverage ≥" min={0} max={100} step={5} value={f.coverageMin} onChange={(v) => setFilters({ coverageMin: v })} fmt={(v) => `${v}%`} hint="Share of AOI sample points inside the field of regard during the pass" />
          <Range label="Duration ≥" min={0} max={900} step={10} value={f.durationMin} onChange={(v) => setFilters({ durationMin: v })} fmt={(v) => `${v}s`} />
          <Range label="Local time from" min={0} max={24} step={0.5} value={f.lstFrom} onChange={(v) => setFilters({ lstFrom: v })} fmt={(v) => `${String(Math.floor(v)).padStart(2, '0')}:${v % 1 ? '30' : '00'}`} hint="Local solar time at the AOI" />
          <Range label="Local time to" min={0} max={24} step={0.5} value={f.lstTo} onChange={(v) => setFilters({ lstTo: v })} fmt={(v) => `${String(Math.floor(v)).padStart(2, '0')}:${v % 1 ? '30' : '00'}`} />
          <label className="frow" title="Age of the element set used, relative to the pass time">
            <span className="flabel">Element age ≤</span>
            <select value={f.tleAgeMax ?? ''} onChange={(e) => setFilters({ tleAgeMax: e.target.value ? Number(e.target.value) : null })}>
              {[null, 1, 3, 7, 14, 30].map((g) => <option key={String(g)} value={g ?? ''}>{g == null ? 'any' : `${g} d`}</option>)}
            </select>
          </label>
        </Section>

        <Section title="Orbit" defaultOpen={false} badge={f.regimes.length || ''}>
          <div className="seg small wrap">
            {['LEO', 'MEO', 'GEO', 'HEO', 'other'].map((v) => <button key={v} className={`btn small ${f.regimes.includes(v) ? 'on' : ''}`} onClick={() => toggleList('regimes', v)}>{v}</button>)}
          </div>
          <label className="frow">
            <span className="flabel">Altitude ≥</span>
            <input type="number" placeholder="km" value={f.altMin ?? ''} onChange={(e) => setFilters({ altMin: e.target.value ? Number(e.target.value) : null })} />
          </label>
          <label className="frow">
            <span className="flabel">Altitude ≤</span>
            <input type="number" placeholder="km" value={f.altMax ?? ''} onChange={(e) => setFilters({ altMax: e.target.value ? Number(e.target.value) : null })} />
          </label>
        </Section>

        <Section title="Country / owner" defaultOpen={false} badge={f.countries.length || ''}>
          <MultiSelect options={countries} value={f.countries} onChange={(v) => setFilters({ countries: v })} placeholder="filter countries" />
        </Section>
        <Section title="Operator" defaultOpen={false} badge={f.operators.length || ''}>
          <MultiSelect options={operators} value={f.operators} onChange={(v) => setFilters({ operators: v })} placeholder="filter operators" />
        </Section>
        <Section title="Constellation / family" defaultOpen={false} badge={f.constellations.length || ''}>
          <MultiSelect options={constellations} value={f.constellations} onChange={(v) => setFilters({ constellations: v })} placeholder="filter constellations" />
        </Section>
      </div>
    </aside>
  );
}
