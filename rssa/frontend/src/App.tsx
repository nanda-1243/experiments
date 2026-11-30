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
import TopBar from './components/TopBar';
import GuideHint from './help/GuideHint';
import HelpCenter from './help/HelpCenter';
import Welcome from './help/Welcome';
import { startStory } from './tour/engine';
import TourPlayer from './tour/TourPlayer';
import './tour/stories';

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
  // Expose the toolbar / timeline heights so small-screen panels can sit between them.
  useEffect(() => {
    const top = document.querySelector('.topbar') as HTMLElement | null;
    const bottom = document.querySelector('.timeline') as HTMLElement | null;
    if (!top || !bottom) return;
    const ro = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--top-h', `${top.offsetHeight}px`);
      document.documentElement.style.setProperty('--bottom-h', `${bottom.offsetHeight}px`);
    });
    ro.observe(top);
    ro.observe(bottom);
    return () => ro.disconnect();
  }, []);
  return (
    <div className={`app ${leftOpen ? '' : 'no-left'} ${rightOpen ? '' : 'no-right'}`}>
      <TopBar />
      {leftOpen && <FiltersPanel />}
      <main className="center">
        <MapView />
        <GuideHint />
        <FreshLegend />
        <SpacePanel />
        <CellPopup />
        <button className="edge-toggle left" onClick={() => set({ leftOpen: !leftOpen })} title={leftOpen ? 'Hide filters' : 'Show filters'}>{leftOpen ? '‹' : '›'}</button>
        <button className="edge-toggle right" onClick={() => set({ rightOpen: !rightOpen })} title={rightOpen ? 'Hide results' : 'Show results'}>{rightOpen ? '›' : '‹'}</button>
      </main>
      {rightOpen && <ResultsPanel />}
      <Timeline />
      <Welcome />
      <HelpCenter />
      <TourPlayer />
    </div>
  );
}
