import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  IconAdjustmentsHorizontal, IconEraser, IconFilter, IconFocusCentered, IconHelpCircle, IconHexagons, IconListDetails,
  IconLogout, IconMap2, IconMapPin, IconMinus, IconPerspective, IconPlus, IconPolygon, IconSatellite, IconSearch,
  IconSquare, IconSunMoon, IconWorld, type Icon,
} from '@tabler/icons-react';
import { authApi } from '../api';
import { dock } from '../dock/dock';
import { mapBridge } from '../mapBridge';
import { DEFAULT_FILTERS, passPasses, useStore } from '../store';

type Kind = 'left' | 'right';

/** Open one popover on a side and close the others there (and both on a phone). */
export function openPanel(which: 'filters' | 'display' | 'results' | 'space' | null) {
  const st = useStore.getState();
  const phone = window.innerWidth < 900;
  const leftOne = which === 'filters' || which === 'display';
  const rightOne = which === 'results' || which === 'space';
  st.set({
    leftOpen: which === 'filters' ? true : leftOne || phone ? false : st.leftOpen,
    displayOpen: which === 'display',
    rightOpen: which === 'results' ? true : rightOne || phone ? false : st.rightOpen,
    space: { ...st.space, panel: which === 'space' },
  });
}

function Btn({ label, icon: I, onClick, active, open, disabled, tour, children, stat }: {
  label: string; icon: Icon; onClick: () => void; active?: boolean; open?: boolean; disabled?: boolean; tour?: string; children?: ReactNode; stat?: string;
}) {
  return (
    <button
      className={`btn ${active ? 'active' : ''} ${open ? 'open' : ''} ${disabled ? 'off' : ''} ${stat != null ? 'stat' : ''}`}
      data-label={label}
      data-tour={tour}
      aria-label={label}
      aria-pressed={active || open ? true : undefined}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) onClick();
      }}
    >
      <I aria-hidden />
      {stat != null && <span>{stat}</span>}
      {children}
    </button>
  );
}

function Logo() {
  return (
    <button className="logo" data-tour="logo" aria-pressed="false" aria-label="Show all labels" onClick={() => dock.toggleLabels()}>
      <svg viewBox="0 0 32 32" aria-hidden><circle cx="16" cy="16" r="5" fill="currentColor" /><ellipse cx="16" cy="16" rx="13" ry="5.5" fill="none" stroke="currentColor" strokeWidth="2.2" transform="rotate(-25 16 16)" /></svg>
    </button>
  );
}

const fmtCount = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

export default function Rails() {
  const drawMode = useStore((s) => s.drawMode);
  const aoi = useStore((s) => s.aoi);
  const leftOpen = useStore((s) => s.leftOpen);
  const rightOpen = useStore((s) => s.rightOpen);
  const displayOpen = useStore((s) => s.displayOpen);
  const space = useStore((s) => s.space);
  const fresh = useStore((s) => s.fresh.enabled);
  const showNight = useStore((s) => s.showNight);
  const view = useStore((s) => s.view);
  const filters = useStore((s) => s.filters);
  const passes = useStore((s) => s.passes);
  const mapZoom = useStore((s) => s.mapZoom);
  const auth = useStore((s) => s.auth);
  const set = useStore((s) => s.set);
  const setFresh = useStore((s) => s.setFresh);
  const labelsRef = useRef<HTMLDivElement>(null);
  const toastRef = useRef<HTMLDivElement>(null);

  const nPasses = useMemo(() => passes.filter((p) => passPasses(p, filters)).length, [passes, filters]);
  const filtersChanged = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);
  const draw = (m: 'pin' | 'rectangle' | 'polygon') => set({ drawMode: drawMode === m ? null : m });

  // start the dock once the font is ready (label widths are measured once)
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.stage');
    if (!root || !labelsRef.current) return;
    let alive = true;
    (document.fonts?.ready ?? Promise.resolve()).then(() => {
      if (alive) dock.attach(root, labelsRef.current!, toastRef.current);
    });
    return () => {
      alive = false;
      dock.detach();
    };
  }, []);
  // rest positions change when a stat number appears or the rails resize
  const statKey = `${aoi ? 1 : 0}`;
  useLayoutEffect(() => {
    dock.rebuild();
  }, [statKey, auth?.user]);
  useEffect(() => {
    const ro = new ResizeObserver(() => dock.measure());
    document.querySelectorAll('.rail').forEach((r) => ro.observe(r));
    return () => ro.disconnect();
  }, []);

  const rail = (side: Kind, children: ReactNode, aria: string) => (
    <div className={`rail ${side}`} data-side={side} aria-label={aria} role="toolbar">{children}</div>
  );

  return (
    <>
      {rail('left', (
        <>
          <Logo />
          <div className="group"><i className="gpanel glass" />
            <Btn label="Search a place or satellite  ( / )" icon={IconSearch} tour="search-btn" onClick={() => set({ omniFocus: Date.now() })} />
            <Btn label="Drop a pin" icon={IconMapPin} tour="pin" active={drawMode === 'pin'} onClick={() => draw('pin')} />
            <Btn label="Draw a box" icon={IconSquare} tour="box" active={drawMode === 'rectangle'} onClick={() => draw('rectangle')} />
            <Btn label="Draw a polygon" icon={IconPolygon} tour="polygon" active={drawMode === 'polygon'} onClick={() => draw('polygon')} />
          </div>
          <div className="group"><i className="gpanel glass" />
            <Btn label="Filters" icon={IconFilter} tour="filters" open={leftOpen} onClick={() => openPanel(leftOpen ? null : 'filters')}>
              {filtersChanged && <i className="rdot" />}
            </Btn>
            <Btn label="Zoom to the area" icon={IconFocusCentered} disabled={!aoi} onClick={() => set({ fitAoi: Date.now() })} />
            <Btn label="Clear the area" icon={IconEraser} tour="clear-area" disabled={!aoi} onClick={() => set({ aoi: null, activePass: null })} />
          </div>
          <div className="spacer" />
          <div className="group"><i className="gpanel glass" />
            <Btn label="Guide: stories, manual, glossary" icon={IconHelpCircle} tour="guide" onClick={() => set({ help: { open: true, tab: 'stories', anchor: null } })} />
            <Btn label="Display settings" icon={IconAdjustmentsHorizontal} tour="display" open={displayOpen} onClick={() => openPanel(displayOpen ? null : 'display')} />
            {auth?.enabled && auth.user && (
              <Btn label={`Sign out (${auth.user})`} icon={IconLogout} onClick={async () => {
                await authApi.logout().catch(() => undefined);
                set({ auth: { enabled: true, user: null } });
              }} />
            )}
          </div>
        </>
      ), 'Find and refine')}

      {rail('right', (
        <>
          <div className="group"><i className="gpanel glass" />
            <Btn label="Results" icon={IconListDetails} tour="results" open={rightOpen} stat={aoi ? fmtCount(nPasses) : undefined} onClick={() => openPanel(rightOpen ? null : 'results')} />
            <Btn label="Satellites layer" icon={IconSatellite} tour="sats" active={space.enabled} open={space.panel} onClick={() => openPanel(space.panel ? null : 'space')} />
            <Btn label="Freshness map" icon={IconHexagons} tour="freshness-toggle" active={fresh} onClick={() => setFresh({ enabled: !fresh })} />
            <Btn label="Day / night shading" icon={IconSunMoon} active={showNight} onClick={() => set({ showNight: !showNight })} />
          </div>
          <div className="group" data-tour="views"><i className="gpanel glass" />
            <Btn label="2D map" icon={IconMap2} tour="view-2d" active={view === '2d'} onClick={() => set({ view: '2d' })} />
            <Btn label="3D tilted map" icon={IconPerspective} tour="view-3d" active={view === '3d'} onClick={() => set({ view: '3d' })} />
            <Btn label="Globe" icon={IconWorld} tour="view-globe" active={view === 'globe'} onClick={() => set({ view: 'globe' })} />
          </div>
          <div className="spacer" />
          <div className="dock-corner">
            <div className="group zoom"><i className="gpanel glass" />
              <button className="btn" aria-label="Zoom in" title="Zoom in" onClick={() => mapBridge.map?.zoomIn()}><IconPlus aria-hidden /></button>
              <div className="zl" title="Zoom level">{mapZoom.toFixed(1)}</div>
              <button className="btn" aria-label="Zoom out" title="Zoom out" onClick={() => mapBridge.map?.zoomOut()}><IconMinus aria-hidden /></button>
            </div>
          </div>
        </>
      ), 'Results and map')}

      <div id="dock-labels" ref={labelsRef} aria-hidden />
      <div className="dock-toast glass" ref={toastRef} role="status" />
    </>
  );
}
