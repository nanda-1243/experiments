import { useMemo, type ReactNode } from 'react';
import { startStory, useTour } from '../tour/engine';
import { DEFAULT_FILTERS, passPasses, prefs, useStore } from '../store';
import { DAY, fmtRelative } from '../util';

/** One line at the top of the map that always says what you can do next. */
export default function GuideHint() {
  const hints = useStore((s) => s.hints);
  const aoi = useStore((s) => s.aoi);
  const drawMode = useStore((s) => s.drawMode);
  const loading = useStore((s) => s.passesLoading);
  const error = useStore((s) => s.passesError);
  const res = useStore((s) => s.passesRes);
  const passes = useStore((s) => s.passes);
  const filters = useStore((s) => s.filters);
  const activePass = useStore((s) => s.activePass);
  const playhead = useStore((s) => s.playhead);
  const freshOn = useStore((s) => s.fresh.enabled);
  const rightOpen = useStore((s) => s.rightOpen);
  const set = useStore((s) => s.set);
  const setTimeWindow = useStore((s) => s.setTimeWindow);
  const touring = useTour((s) => !!s.story);

  const shown = useMemo(() => passes.filter((p) => passPasses(p, filters)), [passes, filters]);
  const sats = useMemo(() => new Set(shown.map((p) => p.norad)).size, [shown]);
  const active = useMemo(() => passes.find((p) => p.id === activePass) ?? null, [passes, activePass]);

  if (!hints || touring || drawMode) return null;

  let step = '';
  let msg: ReactNode;
  let actions: ReactNode = null;
  if (!aoi) {
    if (freshOn) {
      step = 'i';
      msg = <>Freshness map: colours show how long ago each area could last be imaged (legend at the bottom right). <b>Click a hexagon</b> to see which satellites.</>;
    } else {
      step = '1';
      msg = <><b>Pick a place</b>: type it in the search above, or use <b>Drop a pin</b> on the left rail and click the map.</>;
      actions = (
        <>
          <button className="btn small" onClick={() => set({ omniFocus: Date.now() })}>⌕ Search</button>
          <button className="btn small" onClick={() => set({ drawMode: 'pin' })}>Drop a pin</button>
          <button className="btn small primary" onClick={() => startStory('quick')}>▶ 1-min tour</button>
        </>
      );
    }
  } else if (loading) {
    step = '2';
    msg = <>Finding every satellite that could capture this area…</>;
  } else if (error) {
    step = '!';
    msg = <>The search failed: {error}</>;
  } else if (res && shown.length === 0) {
    step = '2';
    msg = <>No pass matches in this time window. Widen the window or relax the filters.</>;
    actions = (
      <>
        <button className="btn small" onClick={() => setTimeWindow(playhead - 1.5 * DAY, playhead + 1.5 * DAY)}>Search 3 days</button>
        <button className="btn small" onClick={() => useStore.getState().setFilters(DEFAULT_FILTERS)}>Reset filters</button>
      </>
    );
  } else if (res && !active) {
    step = '2';
    msg = <><b>{shown.length} passes</b> by <b>{sats} satellites</b>. Click a pass in the list or a bar on the timeline to see it on the map.</>;
    const next = shown.filter((p) => p.tca >= playhead).sort((a, b) => a.tca - b.tca)[0];
    actions = (
      <>
        {next && <button className="btn small primary" onClick={() => set({ activePass: next.id, playhead: next.tca, playing: false })}>Show next pass</button>}
        {!rightOpen && <button className="btn small" onClick={() => set({ rightOpen: true, ...(window.innerWidth < 900 ? { leftOpen: false } : {}) })}>Open results</button>}
      </>
    );
  } else if (active) {
    step = '3';
    msg = <>Showing <b>{active.sat.name}</b> at its closest approach ({fmtRelative(active.tca, Date.now() / 1000)}). Double-click its row for every detail, or press ▶ to watch it pass.</>;
    actions = (
      <>
        <button className="btn small" onClick={() => set({ detailNorad: active.norad })}>Details</button>
        <button className="btn small" onClick={() => set({ playhead: active.start - 60, playing: true, speed: 10 })}>▶ Replay pass</button>
      </>
    );
  } else return null;

  return (
    <div className="guide-hint glass" role="status">
      <span className={`gh-step ${step === '!' ? 'err' : ''}`}>{step}</span>
      <span className="gh-msg">{msg}</span>
      {actions && <span className="gh-act">{actions}</span>}
      <button className="gh-x" title="Hide these hints (turn back on in ⚙ Display)" aria-label="Hide hints" onClick={() => { set({ hints: false }); prefs.set('rssa:hints', 'off'); }}>✕</button>
    </div>
  );
}
