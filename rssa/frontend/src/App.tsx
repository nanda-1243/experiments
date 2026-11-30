import { useEffect, useState } from 'react';
import { authApi, setUnauthorizedHandler } from './api';
import LoginPage from './components/LoginPage';
import { useBootstrap, useFreshnessLod, usePassesQuery, usePlayback, useTracks } from './hooks';
import { useStore } from './store';
import FiltersPanel from './components/FiltersPanel';
import { CellPopup, FreshLegend } from './components/FreshLegend';
import MapView from './components/MapView';
import ResultsPanel from './components/ResultsPanel';
import Timeline from './components/Timeline';
import SpacePanel from './components/SpacePanel';
import Rails, { openPanel } from './components/Rails';
import Omnibox from './components/Omnibox';
import { AreaChip, DisplayPanel } from './components/Floating';
import GuideHint from './help/GuideHint';
import HelpCenter from './help/HelpCenter';
import Welcome from './help/Welcome';
import { startStory } from './tour/engine';
import TourPlayer from './tour/TourPlayer';
import './tour/stories';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';

/** Auth gate: the console only mounts (and starts fetching) once signed in. */
export default function App() {
  const auth = useStore((s) => s.auth);
  const set = useStore((s) => s.set);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setUnauthorizedHandler(() => {
      const a = useStore.getState().auth;
      if (a?.enabled && a.user) useStore.getState().set({ auth: { enabled: true, user: null } });
    });
    let alive = true;
    const check = () =>
      authApi.me()
        .then((r) => alive && set({ auth: { enabled: r.auth_enabled, user: r.user } }))
        .catch((e) => {
          if (!alive) return;
          setError(String(e.message ?? e));
          setTimeout(check, 3000);
        });
    check();
    return () => {
      alive = false;
    };
  }, [set]);
  if (!auth) return <div className="splash">{error ? `LINK ERROR: ${error} — retrying` : 'ESTABLISHING UPLINK…'}</div>;
  if (auth.enabled && !auth.user) return <LoginPage />;
  return <Console />;
}

function Console() {
  useBootstrap();
  usePassesQuery();
  useFreshnessLod();
  useTracks();
  usePlayback();
  const leftOpen = useStore((s) => s.leftOpen);
  const rightOpen = useStore((s) => s.rightOpen);
  const set = useStore((s) => s.set);
  const ready = useStore((s) => s.satellites.length > 0);
  useEffect(() => {
    if (!ready) return;
    const q = new URLSearchParams(window.location.search);
    const tour = q.get('tour');
    const help = q.get('help');
    if (!tour && !help) return;
    q.delete('tour');
    q.delete('help');
    window.history.replaceState(null, '', `${window.location.pathname}${q.toString() ? `?${q}` : ''}${window.location.hash}`);
    if (tour) {
      set({ welcome: false });
      window.setTimeout(() => startStory(tour), 800);
    } else if (help) set({ welcome: false, help: { open: true, tab: help === 'manual' ? 'manual' : help === 'glossary' ? 'glossary' : 'stories', anchor: null } });
  }, [ready, set]);
  // Expose the timeline height: rails, popovers and corner widgets sit above it.
  useEffect(() => {
    const bottom = document.querySelector('.timeline') as HTMLElement | null;
    if (!bottom) return;
    const ro = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--bottom-h', `${bottom.offsetHeight}px`);
    });
    ro.observe(bottom);
    return () => ro.disconnect();
  }, []);
  // The area chip and hint sit centred in the space the open popovers leave free.
  const spacePanel = useStore((s) => s.space.panel);
  const [vw, setVw] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setVw(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  let topStackStyle: React.CSSProperties | undefined;
  if (vw >= 900) {
    const POP_X = 128;
    const freeL = leftOpen ? POP_X + 340 + 14 : POP_X;
    const resultsW = Math.max(420, Math.min(600, vw - 2 * POP_X - 360));
    const freeR = rightOpen ? vw - POP_X - resultsW - 14 : spacePanel ? vw - POP_X - 270 - 14 : vw - POP_X;
    topStackStyle = { left: (freeL + freeR) / 2, maxWidth: Math.max(220, freeR - freeL - 16) };
  }
  // Results open by themselves when an area is set (desktop); details need the results panel.
  const aoiSet = useStore((s) => !!s.aoi);
  const detailNorad = useStore((s) => s.detailNorad);
  useEffect(() => {
    if (aoiSet && window.innerWidth >= 900 && !useStore.getState().rightOpen) openPanel('results');
  }, [aoiSet]);
  useEffect(() => {
    if (detailNorad != null && !useStore.getState().rightOpen) openPanel('results');
  }, [detailNorad]);
  return (
    <div className="stage">
      <MapView />
      <Rails />
      <Omnibox />
      <div className="top-stack" style={topStackStyle}>
        <AreaChip />
        <GuideHint />
      </div>
      {leftOpen && <FiltersPanel />}
      <DisplayPanel />
      {rightOpen && <ResultsPanel />}
      <SpacePanel />
      <FreshLegend />
      <CellPopup />
      <div className="coords glass" id="coords" aria-label="Cursor position" />
      <Timeline />
      <Welcome />
      <HelpCenter />
      <TourPlayer />
    </div>
  );
}
