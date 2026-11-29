import { useEffect, useRef, useState } from 'react';
import { authApi } from '../api';
import { useStore } from '../store';

const BOOT = [
  'RSSA TERMINAL v0.4 // REVERSE SSA',
  '> uplink ......................... OK',
  '> orbital catalogue (CelesTrak) .. ONLINE',
  '> history archive (Space-Track) .. STANDBY',
  '> session: TLS / HMAC-SHA256 ..... READY',
  '> awaiting operator credentials',
];

const pad = (n: number) => String(n).padStart(2, '0');
function utcNow() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}Z`;
}

/** Falling hex "data rain" on a canvas (static when the user prefers reduced motion). */
function DataRain() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext('2d')!;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const glyphs = '0123456789ABCDEF<>/\\=+*#:';
    let cols: number[] = [];
    let raf = 0;
    let last = 0;
    const size = 15;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.floor(cv.clientWidth * dpr);
      cv.height = Math.floor(cv.clientHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Array.from({ length: Math.ceil(cv.clientWidth / size) }, () => Math.random() * -60);
    };
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (t - last < 55) return;
      last = t;
      ctx.fillStyle = 'rgba(2, 8, 14, 0.18)';
      ctx.fillRect(0, 0, cv.clientWidth, cv.clientHeight);
      ctx.font = `${size - 2}px "JetBrains Mono", ui-monospace, monospace`;
      for (let i = 0; i < cols.length; i++) {
        if (Math.random() < 0.55) continue; // sparse
        const y = cols[i] * size;
        const ch = glyphs[(Math.random() * glyphs.length) | 0];
        ctx.fillStyle = Math.random() < 0.06 ? 'rgba(190, 250, 255, 0.9)' : 'rgba(34, 211, 238, 0.45)';
        ctx.fillText(ch, i * size, y);
        cols[i] = y > cv.clientHeight && Math.random() > 0.975 ? 0 : cols[i] + 1;
      }
    };
    resize();
    window.addEventListener('resize', resize);
    if (!reduce) raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);
  return <canvas ref={ref} className="login-rain" aria-hidden />;
}

export default function LoginPage() {
  const set = useStore((s) => s.set);
  const [lines, setLines] = useState(0);
  const [clock, setClock] = useState(utcNow());
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [show, setShow] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'denied' | 'locked' | 'granted' | 'error'>('idle');
  const [msg, setMsg] = useState('');
  const userRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = setInterval(() => setClock(utcNow()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (lines >= BOOT.length) {
      userRef.current?.focus();
      return;
    }
    const id = setTimeout(() => setLines((n) => n + 1), lines === 0 ? 150 : 220);
    return () => clearTimeout(id);
  }, [lines]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state === 'busy' || !user || !pass) return;
    setState('busy');
    setMsg('');
    try {
      const r = await authApi.login(user, pass);
      if (r.ok) {
        setState('granted');
        setTimeout(() => set({ auth: { enabled: true, user: r.state.user } }), 650);
        return;
      }
      setPass('');
      if (r.status === 429) {
        setState('locked');
        setMsg('Too many attempts. Channel locked; try again in a few minutes.');
      } else {
        setState('denied');
        setMsg('Credentials rejected.');
      }
    } catch (err) {
      setState('error');
      setMsg(String((err as Error).message ?? err));
    }
  };

  const status = {
    idle: '> ready',
    busy: '> verifying operator ... ',
    denied: '> ACCESS DENIED',
    locked: '> LOCKOUT',
    granted: '> ACCESS GRANTED // opening console',
    error: '> link error',
  }[state];

  return (
    <div className="login">
      <div className="login-bg" aria-hidden />
      <DataRain />
      <div className="login-shade" aria-hidden />
      <div className="login-sweep" aria-hidden />

      <div className="hud hud-tl">
        <b>RSSA</b> // REVERSE SSA<br />
        <span>who can see this place?</span>
      </div>
      <div className="hud hud-tr">
        <span className="blink-dot" /> {clock}
        <br />
        <span>NODE: VERCEL // CONTAINER</span>
      </div>
      <div className="hud hud-bl">
        CATALOGUE: CELESTRAK GP · HISTORY: SPACE-TRACK
        <br />
        <span>RESTRICTED // AUTHORISED OPERATORS ONLY</span>
      </div>
      <a className="hud hud-br" href="/login/CREDITS.txt" target="_blank" rel="noreferrer">
        imagery: NASA · CORONA KH-4 (public domain)
      </a>

      <form className={`login-card ${state === 'denied' || state === 'locked' ? 'shake' : ''} ${state === 'granted' ? 'granted' : ''}`} onSubmit={submit}>
        <i className="lc tl" /><i className="lc tr" /><i className="lc bl" /><i className="lc br" />
        <div className="login-title">
          <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden><circle cx="16" cy="16" r="5" fill="#22d3ee" /><ellipse cx="16" cy="16" rx="14" ry="6" fill="none" stroke="#22d3ee" strokeWidth="2" transform="rotate(-25 16 16)" /></svg>
          <div>
            <div className="lt-1">SECURE ACCESS</div>
            <div className="lt-2">ANALYST CONSOLE // RSSA</div>
          </div>
        </div>
        <pre className="boot" aria-live="polite">
          {BOOT.slice(0, lines).join('\n')}
          {lines >= BOOT.length && <span className="cursor">_</span>}
        </pre>
        <label className="lf">
          <span>OPERATOR ID</span>
          <input ref={userRef} value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" spellCheck={false} autoCapitalize="none" disabled={state === 'busy' || state === 'granted'} />
        </label>
        <label className="lf">
          <span>PASSPHRASE</span>
          <div className="pw">
            <input type={show ? 'text' : 'password'} value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="current-password" disabled={state === 'busy' || state === 'granted'} />
            <button type="button" className="pw-eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide passphrase' : 'Show passphrase'}>{show ? 'HIDE' : 'SHOW'}</button>
          </div>
        </label>
        <button className="login-btn" type="submit" disabled={!user || !pass || state === 'busy' || state === 'granted'}>
          {state === 'busy' ? 'AUTHENTICATING…' : state === 'granted' ? 'GRANTED' : 'AUTHENTICATE'}
        </button>
        <div className={`login-status s-${state}`} role="status">
          {status}
          {state === 'busy' && <span className="cursor">_</span>}
          {msg && <div className="login-msg">{msg}</div>}
        </div>
      </form>
    </div>
  );
}
