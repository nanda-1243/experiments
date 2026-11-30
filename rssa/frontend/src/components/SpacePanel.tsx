import { useMemo } from 'react';
import { categorize, SPACE_CATS, type SpaceCat } from '../space';
import { satPasses, sensorPasses, useStore } from '../store';
import { rgb } from '../util';

/** OSIRIS-style "space tracking" panel: catalogue categories with counts and switches. */
export default function SpacePanel() {
  const space = useStore((s) => s.space);
  const satellites = useStore((s) => s.satellites);
  const classes = useStore((s) => s.classes);
  const filters = useStore((s) => s.filters);
  const setSpace = useStore((s) => s.setSpace);

  const counts = useMemo(() => {
    const cats = categorize(satellites);
    const total: Record<SpaceCat, number> = { eo: 0, military: 0, comms: 0, nav: 0, station: 0, other: 0 };
    let eoMatch = 0;
    satellites.forEach((s, i) => {
      total[cats[i]]++;
      if (cats[i] === 'eo' && classes.includes(s.class) && satPasses(s, filters) && s.sensors.some((sn) => sensorPasses(s, sn, filters))) eoMatch++;
    });
    return { total, eoMatch };
  }, [satellites, classes, filters]);

  if (!space.panel) return null;
  const all = SPACE_CATS.every((c) => space.cats[c.id]);
  const setAll = (on: boolean) => setSpace({ enabled: on || space.enabled, cats: Object.fromEntries(SPACE_CATS.map((c) => [c.id, on])) as Record<SpaceCat, boolean> });
  const toggle = (id: SpaceCat) => {
    const cats = { ...space.cats, [id]: !space.cats[id] };
    setSpace({ cats, enabled: space.enabled || cats[id] });
  };

  return (
    <div className="space-panel dock-pop side-right glass" role="dialog" aria-label="Satellites layer">
      <div className="sp-h">
        <span>SPACE TRACKING</span>
        <button className="sp-link" onClick={() => setAll(!all)}>{all ? 'NONE' : 'ALL'}</button>
        <button className="x" onClick={() => setSpace({ panel: false })} title="Close" aria-label="Close">✕</button>
      </div>
      <button className={`sp-row master ${space.enabled ? 'on' : ''}`} onClick={() => setSpace({ enabled: !space.enabled })}>
        <i className="sw" />
        <span className="sp-l">ALL SATELLITES</span>
        <span className="sp-n">{satellites.length.toLocaleString()}</span>
      </button>
      <div className={space.enabled ? '' : 'sp-dim'}>
        {SPACE_CATS.map((c) => (
          <button key={c.id} data-cat={c.id} className={`sp-row ${space.cats[c.id] ? 'on' : ''}`} onClick={() => toggle(c.id)} title={c.hint} style={{ ['--c' as string]: rgb(c.color) }}>
            <i className="sw" />
            <span className="sp-l"><i className="sp-dot" />{c.label.toUpperCase()}</span>
            <span className="sp-n">
              {c.id === 'eo' ? <>{counts.eoMatch.toLocaleString()}<small>/{counts.total.eo.toLocaleString()}</small></> : counts.total[c.id].toLocaleString()}
            </span>
          </button>
        ))}
      </div>
      <div className="sp-foot">
        SGP4 (latest elements) at the playhead · selected satellites use the archive ephemeris · earth-observation dots follow the search filters
      </div>
    </div>
  );
}
