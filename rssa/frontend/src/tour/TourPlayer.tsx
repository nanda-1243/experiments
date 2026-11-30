import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../store';
import { dwellOf, goStep, isPhone, rectOf, setAutoplay, stopStory, useTour, type Rect } from './engine';

/** Minimal formatting for captions: blank line = paragraph, **bold**. */
function rich(text: string): ReactNode {
  return text.split(/\n\s*\n/).map((para, i) => (
    <p key={i}>
      {para.split(/(\*\*[^*]+\*\*)/).map((part, j) => (part.startsWith('**') ? <b key={j}>{part.slice(2, -2)}</b> : <span key={j}>{part}</span>))}
    </p>
  ));
}

const CARD_W = 360;

function placeCard(rect: Rect | null, cardH: number): { left: number; top: number; mode: 'float' | 'sheet-top' | 'sheet-bottom' } {
  const W = window.innerWidth;
  const H = window.innerHeight;
  if (isPhone()) {
    const cy = rect ? rect.top + rect.height / 2 : H;
    return { left: 0, top: 0, mode: cy > H * 0.55 ? 'sheet-top' : 'sheet-bottom' };
  }
  if (!rect) return { left: (W - CARD_W) / 2, top: Math.max(70, (H - cardH) / 2 - 60), mode: 'float' };
  // a large target (the map): keep its middle free, put the card in its top-left corner
  if (rect.width * rect.height > W * H * 0.3) return { left: Math.max(12, rect.left + 18), top: Math.max(56, rect.top + 18), mode: 'float' };
  const gap = 16;
  const clampX = (x: number) => Math.max(12, Math.min(W - CARD_W - 12, x));
  const clampY = (y: number) => Math.max(56, Math.min(H - cardH - 12, y));
  const cx = rect.left + rect.width / 2;
  // below, above, right, left of the target; else centred over it
  if (rect.top + rect.height + gap + cardH < H - 8) return { left: clampX(cx - CARD_W / 2), top: rect.top + rect.height + gap, mode: 'float' };
  if (rect.top - gap - cardH > 56) return { left: clampX(cx - CARD_W / 2), top: rect.top - gap - cardH, mode: 'float' };
  if (rect.left + rect.width + gap + CARD_W < W - 8) return { left: rect.left + rect.width + gap, top: clampY(rect.top), mode: 'float' };
  if (rect.left - gap - CARD_W > 8) return { left: rect.left - gap - CARD_W, top: clampY(rect.top), mode: 'float' };
  return { left: clampX(cx - CARD_W / 2), top: clampY(rect.top + rect.height / 2 - cardH / 2), mode: 'float' };
}

export default function TourPlayer() {
  const story = useTour((s) => s.story);
  const index = useTour((s) => s.index);
  const autoplay = useTour((s) => s.autoplay);
  const busy = useTour((s) => s.busy);
  const shown = useTour((s) => s.shown);
  const cursor = useTour((s) => s.cursor);
  const error = useTour((s) => s.error);
  const app = useStore();
  const [rect, setRect] = useState<Rect | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(220);

  const step = story?.steps[index];
  const text = step ? (typeof step.text === 'function' ? step.text(app) : step.text) : '';
  const last = story ? index === story.steps.length - 1 : false;
  const dwell = step ? dwellOf(step, text) : 0;

  // follow the target while it moves (panels sliding, map animating)
  useEffect(() => {
    if (!step) return;
    let raf = 0;
    const tick = () => {
      const r = busy ? null : rectOf(step.target);
      setRect((old) => {
        if (!r && !old) return old;
        if (r && old && Math.abs(r.left - old.left) < 0.5 && Math.abs(r.top - old.top) < 0.5 && Math.abs(r.width - old.width) < 0.5 && Math.abs(r.height - old.height) < 0.5) return old;
        return r;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [step, busy]);

  useLayoutEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight);
  }, [text, index, busy, story]);

  // autoplay
  useEffect(() => {
    if (!story || busy || !autoplay) return;
    const id = window.setTimeout(() => {
      if (!last) goStep(index + 1);
    }, dwell);
    return () => window.clearTimeout(id);
  }, [story, busy, autoplay, shown, index, dwell, last]);

  // keyboard
  useEffect(() => {
    if (!story) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'Escape') stopStory();
      else if (e.key === 'ArrowRight') goStep(index + 1);
      else if (e.key === 'ArrowLeft') goStep(index - 1);
      else if (e.key === ' ') {
        e.preventDefault();
        setAutoplay(!useTour.getState().autoplay);
      } else return;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [story, index]);

  if (!story || !step) return null;
  const dim = step.dim ?? !!step.target;
  const pos = placeCard(rect, cardH);
  const pad = 6;

  return (
    <div className="tour" aria-live="polite">
      {rect && !busy ? (
        <div
          className={`tour-spot ${dim ? 'dim' : ''}`}
          style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
        />
      ) : (
        dim && !busy && <div className="tour-dim" />
      )}
      {cursor.show && (
        <div className="tour-cursor" style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }}>
          <span key={cursor.click} className={cursor.click ? 'tour-ripple' : ''} />
          <svg width="26" height="30" viewBox="0 0 26 30" aria-hidden>
            <path d="M3 2 L3 24 L9 18.5 L13 27 L17 25.2 L13 17 L21 17 Z" fill="#f8fafc" stroke="#0b1220" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        </div>
      )}
      <div
        ref={cardRef}
        className={`tour-card ${pos.mode}`}
        style={pos.mode === 'float' ? { left: pos.left, top: pos.top, width: CARD_W } : undefined}
        role="dialog"
        aria-label={`${story.title}: step ${index + 1} of ${story.steps.length}`}
      >
        <div className="tc-h">
          <span className="tc-story">{story.icon} {story.title}</span>
          <span className="tc-n">{index + 1} / {story.steps.length}</span>
          <button className="tc-x" onClick={stopStory} title="Stop the story (Esc)" aria-label="Stop the story">✕</button>
        </div>
        <div className="tc-title">{step.title}</div>
        <div className="tc-text">{rich(text)}</div>
        {error && <div className="tc-err">{error}</div>}
        <div className="tc-progress">
          {busy ? (
            <span className="tc-busy"><span className="spinner small" /> showing you…</span>
          ) : autoplay && !last ? (
            <i key={`${shown}-${index}`} style={{ animationDuration: `${dwell}ms` }} />
          ) : null}
        </div>
        <div className="tc-f">
          <button className="btn small" onClick={() => goStep(index - 1)} disabled={index === 0}>‹ Back</button>
          <button className="btn small" onClick={() => setAutoplay(!autoplay)} title="Pause / play (space)">{autoplay ? '⏸ Pause' : '▶ Play'}</button>
          <div className="spacer" />
          {last ? (
            <>
              <button className="btn small" onClick={() => { stopStory(); useStore.getState().set({ help: { open: true, tab: 'stories', anchor: null } }); }}>More stories</button>
              <button className="btn small primary" onClick={stopStory}>Finish ✓</button>
            </>
          ) : (
            <button className="btn small primary" onClick={() => goStep(index + 1)}>Next ›</button>
          )}
        </div>
        <div className="tc-dots" aria-hidden>
          {story.steps.map((_, i) => <i key={i} className={i === index ? 'on' : i < index ? 'done' : ''} onClick={() => goStep(i)} />)}
        </div>
      </div>
    </div>
  );
}
