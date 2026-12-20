import { useLayoutEffect, useState } from 'react';
import { Confetti } from './OnboardFx';
import { useStore } from '../lib/store';
import { vocabFor } from '../lib/vocab';
import { BRAND } from '../lib/brand';

/** First time a client opens their portal: a spotlight walk through the four things that matter. Remembered per account in
 *  localStorage (`leadengine:tour:<accountId>`); `?tour=1` on the URL plays it again. Targets are `data-tour` attributes. */
type TourStep = { target?: string; title: string; body: string };

export default function PortalTour({ accountId, first }: { accountId: string; first: string }) {
  const KEY = `leadengine:tour:${accountId}`;
  const v = vocabFor(useStore().account); // member / patient / customer, so the words match the business
  const force = new URLSearchParams(window.location.search).get('tour') === '1';
  const [open, setOpen] = useState<boolean>(() => {
    try {
      return force || !localStorage.getItem(KEY);
    } catch {
      return force;
    }
  });
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const steps: TourStep[] = [
    { title: `Welcome in, ${first}.`, body: `Your ${BRAND.name} portal: every enquiry lands here and every ${v.one} you win shows up here. Thirty seconds, four stops.` },
    { target: 'numbers', title: 'Your numbers, live', body: `Enquiries, booked in, won, and what each ${v.one} cost. Updated as it happens, no monthly report needed.` },
    { target: 'tab-leads', title: 'Every enquiry, every stage', body: 'Tap a lead to see who they are, message them on WhatsApp, book them in or mark them as won.' },
    { target: 'tab-ads', title: "What's running", body: `Which ads are live, what they cost, and which ones bring the ${v.many.toLowerCase()}. We tune this every week.` },
    { target: 'avatar', title: 'Put it on your phone', body: `Install ${BRAND.name} from here and turn on notifications, so a new enquiry buzzes your pocket within seconds.` },
    { title: "That's the tour.", body: "We'll be on WhatsApp as things go live. Your diary, sorted." },
  ];
  const step = steps[i];
  const last = i === steps.length - 1;

  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const el = step.target ? document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`) : null;
      if (!el) return setRect(null);
      setRect(el.getBoundingClientRect());
    };
    const el = step.target ? document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`) : null;
    el?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    measure();
    const t = setTimeout(measure, 420);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, i, step.target]);

  const close = () => {
    try {
      localStorage.setItem(KEY, new Date().toISOString());
    } catch {
      /* ignore */
    }
    setOpen(false);
  };
  if (!open) return null;

  const pad = 8;
  const vw = window.innerWidth, vh = window.innerHeight;
  const cardW = Math.min(vw * 0.92, 340);
  // The card never carries a transform of its own (the entrance animation owns `transform`), so centring uses left/top maths.
  let pos: React.CSSProperties;
  if (rect) {
    const below = rect.bottom + 12 + 240 < vh;
    pos = { left: Math.max(12, Math.min(rect.left, vw - cardW - 12)), ...(below ? { top: rect.bottom + 14 } : { bottom: Math.max(12, vh - rect.top + 14) }), width: cardW };
  } else {
    pos = { left: Math.max(12, (vw - cardW) / 2), top: Math.max(16, vh * 0.5 - 190), width: cardW };
  }
  return (
    <div className="fixed inset-0 z-[80]" role="dialog" aria-label="Tour">
      {rect ? (
        <div className="absolute rounded-xl ring-2 ring-accent transition-all duration-300" style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: '0 0 0 9999px rgba(32,30,31,.74)' }} />
      ) : (
        <div className="absolute inset-0 bg-ink/85" onClick={close} />
      )}
      <div key={i} className="ob-up absolute overflow-hidden rounded-2xl bg-white p-4 shadow-2xl" style={pos}>
        {last && <Confetti />}
        <p className="mt-1 font-mono text-[10px] uppercase tracking-widest text-accent">{i + 1} / {steps.length}</p>
        <h3 className="mt-1 text-lg font-bold leading-tight text-stone-900">{step.title}</h3>
        <p className="mt-1 text-sm text-stone-600">{step.body}</p>
        <div className="mt-4 flex items-center justify-between">
          <button type="button" onClick={close} className="text-xs text-stone-400 hover:text-stone-700">Skip</button>
          <div className="flex gap-2">
            {i > 0 && (
              <button type="button" onClick={() => setI(i - 1)} className="h-9 rounded-lg border border-stone-300 px-3 text-sm font-semibold text-stone-700 hover:bg-stone-50">Back</button>
            )}
            <button type="button" onClick={() => (last ? close() : setI(i + 1))} className="ob-btn h-9 rounded-lg bg-ink px-4 text-sm font-semibold text-white">
              {last ? 'Open my Garage' : <>Next <span className="ob-arrow inline-block">→</span></>}
            </button>
          </div>
        </div>
        <div className="mt-3 flex justify-center gap-1.5">
          {steps.map((_, k) => <span key={k} className={`h-1.5 rounded-full transition-all ${k === i ? 'w-5 bg-accent' : 'w-1.5 bg-stone-200'}`} />)}
        </div>
      </div>
    </div>
  );
}
