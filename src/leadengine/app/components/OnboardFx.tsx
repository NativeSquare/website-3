import { useEffect, useRef, useState } from 'react';
import { BRAND } from '../lib/brand';

/** The visual pieces of the client onboarding: the "starting your engine" sequence, live previews (ad card, WhatsApp reply, travel
 *  radius), the video frames, confetti. CSS + one canvas, no dependencies. (The tachometer and the dark backdrop were cut, Sam 16 Nov.) */

// ───────────────────────── backdrop + slides ─────────────────────────
/** Each screen slides in from the right (forward) or the left (back). Give it a key per screen so it remounts. */
export function Stage({ dir, children }: { dir: 'fwd' | 'back'; children: React.ReactNode }) {
  return <div className={dir === 'back' ? 'ob-left' : 'ob-right'}>{children}</div>;
}

export function SavedPill({ text }: { text: string }) {
  return (
    <div className="ob-pill pointer-events-none absolute left-1/2 top-3 z-10 flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-xs font-semibold text-white shadow-lg">
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
      {text}
    </div>
  );
}

export const Spinner = ({ className = 'h-4 w-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={`ob-spin ${className}`} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M12 3a9 9 0 1 0 9 9" /></svg>
);

// ───────────────────────── starting your engine ─────────────────────────
export type IgniteLine = { label: string; state: 'todo' | 'doing' | 'done' | 'soft' };
/** Shown right after the account is created while the folder, the share and the login happen. Lines tick as they land. */
export function Igniting({ lines, slow, finished, onContinue }: { lines: IgniteLine[]; slow: boolean; finished: boolean; onContinue: () => void }) {
  return (
    <div className="ob-up">
      <p className="font-mono text-[10px] uppercase tracking-widest text-accent">{finished ? 'Ready' : 'One moment'}</p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight text-stone-900">{finished ? 'All set.' : 'Starting your engine.'}</h1>
      <p className="mt-1 text-sm text-stone-500">{finished ? 'Your folder and your login are ready. Four more quick screens.' : 'Setting up your folder and your login while you wait.'}</p>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-stone-100"><div className={`h-full rounded-full bg-accent ${finished ? '' : 'ob-shine relative'}`} style={{ width: finished ? '100%' : '40%', transition: 'width .6s ease' }} /></div>
      <ul className="mt-5 space-y-2.5">
        {lines.map((l, i) => (
          <li key={l.label} className={`ob-up ob-d${i + 1} flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-colors ${l.state === 'done' ? 'bg-emerald-50 text-stone-900' : l.state === 'soft' ? 'bg-amber-50 text-stone-700' : 'bg-stone-50 text-stone-500'}`}>
            <span className="flex h-6 w-6 shrink-0 items-center justify-center">
              {l.state === 'done' ? (
                <span className="ob-tick flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white"><svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg></span>
              ) : l.state === 'soft' ? (
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-xs font-bold text-white">…</span>
              ) : l.state === 'doing' ? (
                <Spinner className="h-5 w-5 text-accent" />
              ) : (
                <span className="h-2 w-2 rounded-full bg-stone-300" />
              )}
            </span>
            <span className={l.state === 'done' ? 'font-medium' : ''}>{l.label}</span>
          </li>
        ))}
      </ul>
      {slow && !finished && <p className="mt-4 text-center text-xs text-stone-500">Google is taking its time. Carry on, we'll finish this in the background.</p>}
      {(finished || slow) && (
        <button type="button" onClick={onContinue} className="ob-btn ob-up mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[15px] font-semibold text-white transition active:scale-[.99]">
          {finished ? 'Keep going' : 'Carry on'} <span className="ob-arrow">→</span>
        </button>
      )}
    </div>
  );
}

// ───────────────────────── video ─────────────────────────
/** The welcome / end video. A real embed when a URL is set; until then a visible frame so everyone can see where it goes. */
export function VideoSlot({ url, title, caption }: { url?: string; title: string; caption: string }) {
  const embed = url ? embedUrl(url) : null;
  if (url) {
    return (
      <div className="ob-up mb-5 aspect-video overflow-hidden rounded-2xl bg-stone-900 shadow-lg">
        {embed ? <iframe src={embed} className="h-full w-full" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen title={title} /> : <video src={url} controls playsInline className="h-full w-full" />}
      </div>
    );
  }
  return (
    <div className="ob-up relative mb-5 aspect-video overflow-hidden rounded-2xl bg-ink shadow-lg ring-1 ring-white/10" style={{ background: 'radial-gradient(120% 90% at 20% 0%, rgb(var(--le-accent) / .55), #201E1F 60%)' }}>
      <div className="absolute inset-0 opacity-[.08]" style={{ backgroundImage: 'repeating-linear-gradient(135deg, #fff 0 1px, transparent 1px 18px)' }} />
      <img src={BRAND.logoMark} alt="" className="absolute left-3 top-3 h-7 w-7 rounded-md" />
      <span className="absolute right-3 top-3 rounded-full bg-white/15 px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest text-white/80">Coming soon</span>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="ob-pulse ob-float flex h-16 w-16 items-center justify-center rounded-full bg-white shadow-xl">
          <svg viewBox="0 0 24 24" className="ml-1 h-7 w-7" fill="#FF3102"><path d="M7 4v16l14-8z" /></svg>
        </span>
      </div>
      <div className="absolute bottom-3 left-3 right-3">
        <p className="text-sm font-bold text-white">{title}</p>
        <p className="text-[11px] text-white/60">{caption}</p>
      </div>
    </div>
  );
}
function embedUrl(u: string): string | null {
  let m = u.match(/loom\.com\/(?:share|embed)\/([a-f0-9]+)/i);
  if (m) return `https://www.loom.com/embed/${m[1]}`;
  m = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{6,})/i);
  if (m) return `https://www.youtube-nocookie.com/embed/${m[1]}?rel=0`;
  m = u.match(/vimeo\.com\/(?:video\/)?(\d+)/i);
  if (m) return `https://player.vimeo.com/video/${m[1]}`;
  return null;
}

// ───────────────────────── live previews ─────────────────────────
/** Travel radius: a pin with radar rings that grow with the miles. */
export function RadiusRadar({ miles, place }: { miles: number; place: string }) {
  const size = Math.min(100, 38 + miles * 1.3); // % of the box
  return (
    <div className="relative mt-3 h-44 overflow-hidden rounded-2xl bg-ink">
      <div className="absolute inset-0 opacity-[.12]" style={{ backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ width: `${size}%`, aspectRatio: '1 / 1' }}>
        {[0, 0.85, 1.7].map((d) => (
          <span key={d} className="ob-ring absolute inset-0 rounded-full border-2 border-accent" style={{ animationDelay: `${d}s` }} />
        ))}
        <span className="absolute inset-0 rounded-full bg-accent/10 transition-all duration-500" />
      </div>
      <span className="ping-soft absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-4 ring-ink" />
      <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between">
        <div>
          <p className="display text-2xl text-white">{miles || '–'} <span className="text-sm">miles</span></p>
          <p className="font-mono text-[10px] uppercase tracking-widest text-white/60">around {place || 'your postcode'}</p>
        </div>
        <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest text-white/80">your patch</span>
      </div>
    </div>
  );
}

/** A mini ad card in the client's colours, live as they pick them. */
export function BrandPreview({ name, trade, colour, colour2, tagline, logoUrl }: { name: string; trade?: string | null; colour: string; colour2: string; tagline: string; logoUrl?: string | null }) {
  const dark = luminance(colour) < 0.5;
  const txt = dark ? '#fff' : '#201E1F';
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || 'A';
  return (
    <div className="ob-up mt-3 overflow-hidden rounded-2xl ring-1 ring-stone-200">
      <div className="flex items-center gap-2 bg-white px-3 py-2">
        <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full text-[11px] font-bold" style={{ background: colour, color: txt }}>{logoUrl ? <img src={logoUrl} alt="" className="h-full w-full object-cover" /> : initials}</span>
        <div className="min-w-0 leading-tight">
          <p className="truncate text-xs font-semibold text-stone-900">{name || 'Your business'}</p>
          <p className="text-[10px] text-stone-400">Sponsored</p>
        </div>
      </div>
      <div className="relative aspect-[4/3] p-5 transition-colors duration-500" style={{ background: colour, color: txt }}>
        <p className="font-mono text-[10px] uppercase tracking-widest opacity-70">{trade || 'Local service'}</p>
        <p className="display mt-2 text-3xl leading-[.95]">{tagline || `${name || 'Your business'}, done properly.`}</p>
        <span className="absolute bottom-5 left-5 rounded-full px-3.5 py-1.5 text-xs font-bold shadow transition-colors duration-500" style={{ background: colour2, color: luminance(colour2) < 0.5 ? '#fff' : '#201E1F' }}>Get a free quote</span>
      </div>
    </div>
  );
}
function luminance(hex: string): number {
  const m = hex.replace('#', '');
  if (m.length < 6) return 0;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The 60-second reply, as the customer sees it on WhatsApp. Plays once on mount. */
export function ChatPreview({ business, offer }: { business: string; offer?: string }) {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const t1 = setTimeout(() => setStage(1), 300), t2 = setTimeout(() => setStage(2), 1200), t3 = setTimeout(() => setStage(3), 2300);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, []);
  const b = business || 'your business';
  return (
    <div className="mt-3 rounded-2xl bg-[#efe7dd] p-3" style={{ backgroundImage: 'radial-gradient(circle at 20% 20%, rgb(255 255 255/.5) 0 1px, transparent 1.5px)', backgroundSize: '18px 18px' }}>
      <div className="flex min-h-[132px] flex-col gap-2 text-[13px]">
        {stage >= 1 && (
          <div className="ob-bubble max-w-[82%] self-start rounded-2xl rounded-tl-sm bg-white px-3 py-2 shadow-sm">
            <p>Hi, I'd like a quote for {offer ? offer.toLowerCase() : 'some work'}. Are you taking on jobs?</p>
            <p className="mt-0.5 text-right text-[10px] text-stone-400">14:02</p>
          </div>
        )}
        {stage === 2 && (
          <div className="ob-bubble flex items-center gap-1 self-end rounded-2xl rounded-tr-sm bg-[#dcf8c6] px-3 py-2.5 shadow-sm">
            <span className="ob-dot h-1.5 w-1.5 rounded-full bg-stone-500" /><span className="ob-dot h-1.5 w-1.5 rounded-full bg-stone-500" /><span className="ob-dot h-1.5 w-1.5 rounded-full bg-stone-500" />
          </div>
        )}
        {stage >= 3 && (
          <div className="ob-bubble max-w-[86%] self-end rounded-2xl rounded-tr-sm bg-[#dcf8c6] px-3 py-2 shadow-sm">
            <p>Hi Dan, it's {b}. Thanks for getting in touch, yes we are. When's a good time for a quick call today?</p>
            <p className="mt-0.5 text-right text-[10px] text-stone-500">14:02 ✓✓</p>
          </div>
        )}
      </div>
      <p className={`mt-2 text-center font-mono text-[10px] uppercase tracking-widest text-stone-500 transition-opacity duration-500 ${stage >= 3 ? 'opacity-100' : 'opacity-0'}`}>replied in 60 seconds · every time</p>
    </div>
  );
}

/** Cycles example answers through a placeholder, typed out letter by letter. */
export function useTypewriter(examples: string[], typing = 45, hold = 1500): string {
  const [text, setText] = useState('');
  const idx = useRef(0);
  useEffect(() => {
    let i = 0, del = false, timer = 0;
    const tick = () => {
      const full = examples[idx.current % examples.length];
      if (!del) {
        i++;
        setText(full.slice(0, i));
        if (i >= full.length) { del = true; timer = window.setTimeout(tick, hold); return; }
        timer = window.setTimeout(tick, typing);
      } else {
        i--;
        setText(full.slice(0, i));
        if (i <= 0) { del = false; idx.current++; timer = window.setTimeout(tick, 350); return; }
        timer = window.setTimeout(tick, 22);
      }
    };
    timer = window.setTimeout(tick, 500);
    return () => clearTimeout(timer);
  }, [examples, typing, hold]);
  return text;
}

// ───────────────────────── confetti ─────────────────────────
/** One burst in brand colours, drawn on a canvas over the card. */
export function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    c.width = w * dpr; c.height = h * dpr; ctx.scale(dpr, dpr);
    const colours = ['#FF3102', '#FFB199', '#201E1F', '#ffffff', '#FAF7F1', '#FF6A3D'];
    const ps = Array.from({ length: 140 }, () => {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.6, v = 7 + Math.random() * 9;
      return { x: w / 2, y: h * 0.28, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: 5 + Math.random() * 6, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3, c: colours[Math.floor(Math.random() * colours.length)], life: 1 };
    });
    let t0 = performance.now(), raf = 0;
    const draw = (now: number) => {
      const dt = Math.min(32, now - t0) / 16; t0 = now;
      ctx.clearRect(0, 0, w, h);
      let alive = 0;
      for (const p of ps) {
        p.vy += 0.28 * dt; p.vx *= 0.985; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt; p.life -= 0.006 * dt;
        if (p.life <= 0 || p.y > h + 20) continue;
        alive++;
        ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.4)); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
      }
      if (alive) raf = requestAnimationFrame(draw);
      else ctx.clearRect(0, 0, w, h);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />;
}
