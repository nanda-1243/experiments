import { prefs, useStore } from '../store';
import { startStory, useTour } from '../tour/engine';

/** First-run card. Re-open from ? Guide. */
export default function Welcome() {
  const welcome = useStore((s) => s.welcome);
  const set = useStore((s) => s.set);
  const touring = useTour((s) => !!s.story);
  if (!welcome || touring) return null;
  const close = () => {
    prefs.set('rssa:welcome', 'seen');
    set({ welcome: false });
  };
  return (
    <div className="modal-back" onClick={close}>
      <div className="welcome" role="dialog" aria-label="Welcome" onClick={(e) => e.stopPropagation()}>
        <button className="panel-x wl-x" onClick={close} aria-label="Close">✕</button>
        <div className="wl-kicker">RSSA · REVERSE SPACE SITUATIONAL AWARENESS</div>
        <h2>Who can see this place?</h2>
        <p>
          Pick any place on Earth. RSSA checks the whole public satellite catalogue and shows <b>which satellites could photograph or
          scan it, when, and how well</b>, for the next hours or for dates in the past.
        </p>
        <ol className="wl-steps">
          <li><b>Pick a place</b><span>Search it in the pill at the top, or use Drop a pin on the left rail and click the map.</span></li>
          <li><b>See who passes</b><span>The Results panel (right) and the bars on the timeline are the opportunities.</span></li>
          <li><b>Inspect one</b><span>Click a pass: the map shows the satellite, its line of sight and what it can reach.</span></li>
        </ol>
        <div className="wl-actions">
          <button className="btn primary big" onClick={() => { close(); startStory('quick'); }}>▶ Play the 1-minute tour</button>
          <button className="btn big" onClick={() => { close(); set({ help: { open: true, tab: 'stories', anchor: null } }); }}>All guided stories</button>
          <button className="btn ghost big" onClick={close}>Start exploring</button>
        </div>
        <div className="wl-foot muted small">Hover near the glass rails on the left and right: icons grow and show their names. The <b>?</b> at the bottom of the left rail brings this guide back.</div>
      </div>
    </div>
  );
}
