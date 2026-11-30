import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { flyTo } from '../mapBridge';
import { IconSearch } from '@tabler/icons-react';
import { useStore } from '../store';

interface Place {
  kind: 'place';
  label: string;
  sub: string;
  lon: number;
  lat: number;
  extent?: [number, number, number, number];
}
interface SatHit {
  kind: 'sat';
  label: string;
  sub: string;
  norad: number;
}
interface Coord {
  kind: 'coord';
  label: string;
  sub: string;
  lon: number;
  lat: number;
}
type Hit = Place | SatHit | Coord;

const COORD = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/;

/** Where a satellite is now (server ephemeris), for flying the camera to it. */
export async function satPosition(norad: number, t: number): Promise<[number, number] | null> {
  try {
    const r = await api.tracks([norad], t - 30, t + 30, 30);
    const tr = r.tracks[0];
    if (!tr || !tr.lon.length) return null;
    const k = Math.floor(tr.lon.length / 2);
    return [tr.lon[k], tr.lat[k]];
  } catch {
    return null;
  }
}

/** Set a pin area at a place and frame it. */
export function useAreaAt() {
  return async (lon: number, lat: number, label?: string) => {
    const st = useStore.getState();
    const r = st.pinRadiusKm || 25;
    st.set({ aoi: { type: 'circle', center: [lon, lat], radius_km: r, label }, drawMode: null, activePass: null });
    const zoom = r > 300 ? 4 : r > 80 ? 6 : r > 20 ? 7.5 : r > 5 ? 9 : 11;
    await flyTo(lon, lat, zoom, 1500);
  };
}

/**
 * One search box for places (OpenStreetMap via the Photon geocoder),
 * "lat, lon" coordinates and satellites (name or NORAD number).
 */
export default function Omnibox() {
  const satellites = useStore((s) => s.satellites);
  const omniFocus = useStore((s) => s.omniFocus);
  const set = useStore((s) => s.set);
  const areaAt = useAreaAt();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [places, setPlaces] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (omniFocus) {
      inputRef.current?.focus();
      setOpen(true);
    }
  }, [omniFocus]);

  // places, debounced
  useEffect(() => {
    const text = q.trim();
    if (text.length < 3 || COORD.test(text) || /^\d+$/.test(text)) {
      setPlaces([]);
      return;
    }
    const ac = new AbortController();
    const id = window.setTimeout(() => {
      setBusy(true);
      fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(text)}&limit=5&lang=en`, { signal: ac.signal })
        .then((r) => r.json())
        .then((d: { features: { geometry: { coordinates: [number, number] }; properties: Record<string, unknown> }[] }) => {
          setPlaces(d.features.map((f) => {
            const p = f.properties;
            const sub = [p.city, p.state, p.country].filter((x) => x && x !== p.name).join(', ');
            return {
              kind: 'place' as const,
              label: String(p.name ?? text),
              sub: `${sub || 'place'}${p.osm_value ? ` · ${String(p.osm_value).replace(/_/g, ' ')}` : ''}`,
              lon: f.geometry.coordinates[0],
              lat: f.geometry.coordinates[1],
              extent: p.extent as Place['extent'],
            };
          }));
        })
        .catch(() => setPlaces([]))
        .finally(() => setBusy(false));
    }, 350);
    return () => {
      window.clearTimeout(id);
      ac.abort();
    };
  }, [q]);

  const hits = useMemo<Hit[]>(() => {
    const text = q.trim();
    if (!text) return [];
    const out: Hit[] = [];
    const m = text.match(COORD);
    if (m) {
      const lat = Number(m[1]);
      const lon = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) out.push({ kind: 'coord', label: `${lat.toFixed(4)}, ${lon.toFixed(4)}`, sub: 'coordinates (lat, lon)', lat, lon });
    }
    const up = text.toUpperCase();
    const sats: SatHit[] = [];
    for (const s of satellites) {
      if (String(s.norad) === text || s.name.toUpperCase().includes(up)) {
        sats.push({ kind: 'sat', label: s.name, sub: `satellite · NORAD ${s.norad}${s.operator ? ` · ${s.operator}` : ''}`, norad: s.norad });
        if (sats.length >= 5) break;
      }
    }
    // a name that is obviously a satellite first, places first otherwise
    const satFirst = sats.length > 0 && (sats[0].label.toUpperCase().startsWith(up) || /^\d+$/.test(text));
    return satFirst ? [...out, ...sats, ...places] : [...out, ...places, ...sats];
  }, [q, satellites, places]);

  useEffect(() => setActive(0), [hits.length]);

  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);

  const choose = async (h: Hit) => {
    setOpen(false);
    inputRef.current?.blur();
    if (h.kind === 'sat') {
      const st = useStore.getState();
      set({ selected: [h.norad], space: { ...st.space, enabled: true } });
      const p = await satPosition(h.norad, st.playhead);
      if (p) await flyTo(p[0], p[1], Math.max(2.2, Math.min(4, st.mapZoom)), 1500);
      return;
    }
    await areaAt(h.lon, h.lat, h.label);
  };

  return (
    <div className="search-wrap omnibox" ref={boxRef} data-tour="search">
      <div className="search glass" onClick={() => inputRef.current?.focus()}>
        <IconSearch aria-hidden />
        <input
          ref={inputRef}
          value={q}
          placeholder="Search a place, lat, lon or satellite"
          aria-label="Search a place, coordinates or a satellite"
          autoComplete="off"
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(hits.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === 'Enter' && hits[active]) {
              void choose(hits[active]);
            } else if (e.key === 'Escape') {
              setOpen(false);
              inputRef.current?.blur();
            }
          }}
        />
        {q ? <button className="omni-clear" onClick={(e) => { e.stopPropagation(); setQ(''); inputRef.current?.focus(); }} aria-label="Clear search">✕</button> : <kbd>/</kbd>}
      </div>
      {open && q.trim() && (
        <div className="omni-list glass" role="listbox">
          {hits.map((h, i) => (
            <button
              key={`${h.kind}-${h.label}-${i}`}
              className={`omni-item ${i === active ? 'on' : ''}`}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => void choose(h)}
            >
              <span className="oi-ico">{h.kind === 'sat' ? '🛰' : h.kind === 'coord' ? '⌖' : '📍'}</span>
              <span className="oi-t">
                <b>{h.label}</b>
                <small>{h.sub}</small>
              </span>
              <span className="oi-act">{h.kind === 'sat' ? 'select' : 'set area'}</span>
            </button>
          ))}
          {!hits.length && <div className="omni-empty">{busy ? 'Searching…' : q.trim().length < 3 ? 'Keep typing…' : 'Nothing found. Try a city, a landmark, "lat, lon" or a satellite name.'}</div>}
          <div className="omni-foot">Places: © OpenStreetMap contributors, via Photon (komoot)</div>
        </div>
      )}
    </div>
  );
}
