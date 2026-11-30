import { useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import { useStore, type HelpTab } from '../store';
import { allStories, startStory } from '../tour/engine';
import { GLOSSARY } from './glossary';

const TABS: [HelpTab, string][] = [['stories', 'Guided stories'], ['manual', 'User manual'], ['glossary', 'Glossary'], ['keys', 'Shortcuts']];

function Stories() {
  const set = useStore((s) => s.set);
  return (
    <div className="hc-stories">
      <p className="muted">Each story plays on the live app: a cursor clicks the real controls while captions explain what happens. Pause, step back or take over at any time.</p>
      {allStories().map((s) => (
        <div key={s.id} className="story-card" data-story={s.id}>
          <div className="sc-ico" aria-hidden>{s.icon}</div>
          <div className="sc-body">
            <div className="sc-t">{s.title} <span className="muted small">· {s.minutes} min · {s.steps.length} steps</span></div>
            <div className="sc-s">{s.summary}</div>
            <ul className="sc-learn">{s.learn.map((l) => <li key={l}>{l}</li>)}</ul>
            <div className="sc-a">
              <button className="btn small primary" onClick={() => { set({ help: { open: false, tab: 'stories', anchor: null } }); startStory(s.id); }}>▶ Play</button>
              <button className="btn small" onClick={() => { set({ help: { open: false, tab: 'stories', anchor: null } }); startStory(s.id, { autoplay: false }); }}>Step by step</button>
              <button className="btn small ghost" onClick={() => set({ help: { open: true, tab: 'manual', anchor: `story-${s.id}` } })}>Read in the manual</button>
            </div>
          </div>
        </div>
      ))}
      <button className="btn ghost small" onClick={() => set({ welcome: true, help: { open: false, tab: 'stories', anchor: null } })}>Show the welcome screen again</button>
    </div>
  );
}

let manualCache: string | null = null;

function Manual({ anchor }: { anchor: string | null }) {
  const [html, setHtml] = useState<string | null>(manualCache);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const set = useStore((s) => s.set);
  useEffect(() => {
    if (manualCache) return;
    fetch('/manual/USER_MANUAL.md')
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((md) => {
        const out = (marked.parse(md, { async: false }) as string)
          .replace(/src="img\//g, 'src="/manual/img/')
          .replace(/<h([23])>(.*?)<\/h\1>/g, (_m, n, t) => {
            const id = String(t).replace(/<[^>]+>/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
            return `<h${n} id="${id}">${t}</h${n}>`;
          });
        manualCache = out;
        setHtml(out);
      })
      .catch((e) => setErr(String(e.message ?? e)));
  }, []);
  // jump to an anchor (e.g. a story chapter)
  useEffect(() => {
    if (!html || !anchor || !ref.current) return;
    const el = ref.current.querySelector(`[id="${anchor}"]`) ?? ref.current.querySelector(`a[name="${anchor}"]`);
    el?.scrollIntoView({ block: 'start' });
  }, [html, anchor]);
  const toc = useMemo(() => {
    if (!html) return [];
    return [...html.matchAll(/<h2 id="([^"]+)">(.*?)<\/h2>/g)].map((m) => ({ id: m[1], t: m[2].replace(/<[^>]+>/g, '') }));
  }, [html]);
  if (err) return <div className="err">Could not load the manual ({err}).</div>;
  if (!html) return <div className="muted"><span className="spinner small" /> loading…</div>;
  return (
    <div className="hc-manual">
      <nav className="man-toc">
        {toc.map((t) => <a key={t.id} href={`#${t.id}`} onClick={(e) => { e.preventDefault(); ref.current?.querySelector(`[id="${t.id}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }}>{t.t}</a>)}
      </nav>
      <div
        ref={ref}
        className="manual"
        onClick={(e) => {
          const a = (e.target as HTMLElement).closest('a');
          if (!a) return;
          const href = a.getAttribute('href') ?? '';
          const tour = href.match(/[?&]tour=([a-z]+)/)?.[1] ?? (href.startsWith('#play-') ? href.slice(6) : null);
          if (tour) {
            e.preventDefault();
            set({ help: { open: false, tab: 'manual', anchor: null } });
            startStory(tour);
          } else if (href.startsWith('#')) {
            e.preventDefault();
            ref.current?.querySelector(`[id="${href.slice(1)}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
          } else {
            a.setAttribute('target', '_blank');
            a.setAttribute('rel', 'noreferrer');
          }
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}

function Glossary() {
  const [q, setQ] = useState('');
  const list = GLOSSARY.filter((t) => !q || `${t.term} ${t.short} ${t.long ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="hc-gloss">
      <input className="search" placeholder="Find a term…" value={q} onChange={(e) => setQ(e.target.value)} />
      <dl>
        {list.map((t) => (
          <div key={t.id} className="gl-item">
            <dt>{t.term}</dt>
            <dd>{t.short}{t.long && <span className="muted"> {t.long}</span>}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Keys() {
  const rows: [string, string][] = [
    ['?', 'Open this guide'],
    ['/', 'Search a place or satellite'],
    ['Esc', 'Cancel drawing, close a popup, stop a story'],
    ['Enter / double-click', 'Finish a polygon'],
    ['Backspace', 'Undo the last polygon corner'],
    ['Shift-click', 'Select several satellites or sort by several columns'],
    ['Scroll / pinch on the timeline', 'Zoom the time window'],
    ['Drag the timeline', 'Move in time'],
    ['Double-click the timeline', 'Zoom in around that moment'],
    ['← / → / Space (in a story)', 'Back / next / pause'],
  ];
  return (
    <table className="hc-keys">
      <tbody>{rows.map(([k, v]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>)}</tbody>
    </table>
  );
}

export default function HelpCenter() {
  const help = useStore((s) => s.help);
  const set = useStore((s) => s.set);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '?') set({ help: { open: true, tab: 'stories', anchor: null } });
      else if (e.key === '/') {
        e.preventDefault();
        set({ omniFocus: Date.now() });
      } else if (e.key === 'Escape' && useStore.getState().help.open) set({ help: { ...useStore.getState().help, open: false } });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [set]);
  if (!help.open) return null;
  return (
    <div className="modal-back" onClick={() => set({ help: { ...help, open: false } })}>
      <aside className="help-center" role="dialog" aria-label="Guide" onClick={(e) => e.stopPropagation()}>
        <div className="hc-h">
          <b>Guide</b>
          <div className="tabs">
            {TABS.map(([id, l]) => <button key={id} className={`tab ${help.tab === id ? 'on' : ''}`} onClick={() => set({ help: { open: true, tab: id, anchor: null } })}>{l}</button>)}
          </div>
          <button className="panel-x" onClick={() => set({ help: { ...help, open: false } })} aria-label="Close the guide">✕</button>
        </div>
        <div className="hc-b">
          {help.tab === 'stories' && <Stories />}
          {help.tab === 'manual' && <Manual anchor={help.anchor} />}
          {help.tab === 'glossary' && <Glossary />}
          {help.tab === 'keys' && <Keys />}
        </div>
      </aside>
    </div>
  );
}
