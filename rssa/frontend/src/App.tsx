import { useEffect } from 'react';
import { useBootstrap, useFreshnessQuery, usePassesQuery, usePlayback, useTracks } from './hooks';
import { useStore } from './store';
import FiltersPanel from './components/FiltersPanel';
import { CellPopup, FreshLegend } from './components/FreshLegend';
import MapView from './components/MapView';
import ResultsPanel from './components/ResultsPanel';
import Timeline from './components/Timeline';
import TopBar from './components/TopBar';

export default function App() {
  useBootstrap();
  usePassesQuery();
  useFreshnessQuery();
  useTracks();
  usePlayback();
  const leftOpen = useStore((s) => s.leftOpen);
  const rightOpen = useStore((s) => s.rightOpen);
  const set = useStore((s) => s.set);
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
        <FreshLegend />
        <CellPopup />
        <button className="edge-toggle left" onClick={() => set({ leftOpen: !leftOpen })} title={leftOpen ? 'Hide filters' : 'Show filters'}>{leftOpen ? '‹' : '›'}</button>
        <button className="edge-toggle right" onClick={() => set({ rightOpen: !rightOpen })} title={rightOpen ? 'Hide results' : 'Show results'}>{rightOpen ? '›' : '‹'}</button>
      </main>
      {rightOpen && <ResultsPanel />}
      <Timeline />
    </div>
  );
}
