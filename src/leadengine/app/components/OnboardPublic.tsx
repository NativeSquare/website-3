import { BASE, origine } from '../lib/base';
import { useEffect, useRef, useState } from 'react';
import { BRAND } from '../lib/brand';
import { BrandPreview, ChatPreview, Confetti, Igniting, RadiusRadar, SavedPill, Spinner, Stage, VideoSlot, useTypewriter, type IgniteLine } from './OnboardFx';
import { BUDGETS as OFFER_BUDGETS, TRIAL, budgetMonthly } from '../lib/offer';

/** The client's onboarding, no login. /onboard: welcome → the basics → you (creates the client, about a second) → "starting your
 *  engine" while the Drive tree, the share and the portal login happen in a background request → the rest at /onboard/<token>, the
 *  link they come back to. One topic per screen, a live preview wherever an answer can be shown back, saves as you go. */
type Account = {
  name: string; slug: string; status: string; trade?: string | null; area?: string | null; website?: string | null;
  category?: string | null; contact_name?: string | null; contact_email?: string | null; contact_phone?: string | null; whatsapp_number?: string | null;
  brand: Record<string, string>; profile: Record<string, string>;
  meta: { ad_account_id: string; page_url: string; access_granted: boolean };
  hasDrive: boolean; drive: { url?: string | null; shared: boolean; shared_with?: string | null }; portal_url: string; login: boolean; welcome_email?: boolean;
  billing?: { trial_paid: boolean; via: string | null }; payments?: boolean;
};
type Step = { key: string; title: string; status: string; sort: number; data: Record<string, unknown>; hint?: string | null };
type Videos = { start?: string; end?: string };
type State = { account: Account; steps: Step[]; videos?: Videos };
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const orderOf = (steps: Step[]) => steps.slice().sort((a, b) => a.sort - b.sort).map((s) => s.key);
const post = (payload: Record<string, unknown>): Promise<Json> =>
  fetch('/api/onboarding', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
    .then((x) => x.json() as Promise<Json>)
    .catch(() => ({ ok: false, error: 'Could not save. Check your connection and try again.' }));
const getState = (token: string): Promise<Json | null> => fetch(`/api/onboarding?token=${encodeURIComponent(token)}`).then((r) => r.json() as Promise<Json>).catch(() => null);
const top = () => window.scrollTo({ top: 0, behavior: 'smooth' });
const stripePost = (payload: Record<string, unknown>): Promise<Json> =>
  fetch('/api/stripe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
    .then((x) => x.json() as Promise<Json>)
    .catch(() => ({ ok: false, error: 'Could not reach payments. Check your connection and try again.' }));
const ENCOURAGE = ['Nice start.', 'Good, keep going.', 'Halfway there.', 'Nearly done.', 'Last one.'];
/** Copy follows the kind of business. Home services travel to the customer; fitness, clinics and most other local services have
 *  people come to them. Picked from `account.category` (set from "what you do" on the first screen). */
type Kind = 'home' | 'fitness' | 'medical' | 'local';
const kindOf = (a?: { category?: string | null } | null): Kind => {
  const c = (a?.category ?? '').toLowerCase();
  if (c.startsWith('home')) return 'home';
  if (c.startsWith('fitness')) return 'fitness';
  if (c.startsWith('medical')) return 'medical';
  return 'local';
};
type Copy = { assets: string; areaTitle: string; areaSub: string; radiusLabel: string; offerLabel: string; offerPh: string[]; pricePh: string; targetPh: string; whyPh: string; rulesPh: string; taglinePh: string; voicePh: string };
const COME_TO_YOU = { areaTitle: 'Where are you based?', areaSub: 'We build the targeting around your location and how far people will travel to you.', radiusLabel: 'How far will people travel to you?' };
const COPY: Record<Kind, Copy> = {
  home: {
    assets: 'Real jobs, your team, your van, your place. Phone footage is perfect.',
    areaTitle: 'Where do you work?', areaSub: "We build the targeting around your base and how far you'll travel for a job.", radiusLabel: 'How far will you travel for work?',
    offerLabel: 'The job or service you want more of', offerPh: ['Full roof replacements', 'Resin driveways', 'Air source heat pumps', 'Bespoke kitchens'],
    pricePh: 'From £6,500', targetPh: 'Homeowners 35 to 65, usually after a leak or a quote that felt too high…',
    whyPh: 'Guarantees, years trading, awards, the thing customers always mention…', rulesPh: "Claims you can't back up, competitors not to name, work you don't do…",
    taglinePh: 'Roofs done properly since 1998', voicePh: "Friendly and plain. We say 'quote' not 'estimate'.",
  },
  fitness: {
    assets: 'Your space, your coaches, members training, real results. Phone footage is perfect.', ...COME_TO_YOU,
    offerLabel: 'The membership or programme you want more of', offerPh: ['12-week transformations', 'Small group PT', 'Monthly membership', 'Reformer Pilates classes'],
    pricePh: '£89 a month', targetPh: 'Busy professionals 30 to 50 within 15 minutes, want to lose weight and feel strong again…',
    whyPh: 'Results, the coaches, the community, the thing members always mention…', rulesPh: "Claims you can't back up, competitors not to name, services you don't offer…",
    taglinePh: 'Stronger in 12 weeks', voicePh: "Upbeat and direct. We say 'members' not 'clients'.",
  },
  medical: {
    assets: 'Your clinic, your team, treatments in progress, real results. Phone footage is perfect.', ...COME_TO_YOU,
    offerLabel: 'The treatment you want more of', offerPh: ['Dental implants', 'Invisalign', 'Laser hair removal', 'Anti-wrinkle treatments'],
    pricePh: 'From £1,995', targetPh: "Women 30 to 55 who've been thinking about it for a while and want a clinic they trust…",
    whyPh: 'Qualifications, years in practice, results, the thing patients always mention…', rulesPh: "Claims you can't back up, competitors not to name, treatments you don't offer…",
    taglinePh: 'Confident smiles since 2009', voicePh: "Warm and professional. We say 'treatment' not 'procedure'.",
  },
  local: {
    assets: 'Your place, your team, your work, happy customers. Phone footage is perfect.', ...COME_TO_YOU,
    offerLabel: 'The service you want more of', offerPh: ['Dog grooming', 'Wedding photography', 'Driving lessons', 'Accounts for sole traders'],
    pricePh: 'From £120', targetPh: 'Local people 30 to 60 who want it done properly by someone they can trust…',
    whyPh: 'Guarantees, years trading, reviews, the thing customers always mention…', rulesPh: "Claims you can't back up, competitors not to name, services you don't offer…",
    taglinePh: 'Done properly, first time', voicePh: "Friendly and plain. We say 'customers' not 'clients'.",
  },
};


export default function OnboardPublic({ token: initial }: { token: string | null }) {
  const [token, setToken] = useState<string | null>(initial);
  const [st, setSt] = useState<State | null>(null);
  const [videos, setVideos] = useState<Videos>({});
  const [err, setErr] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');
  const [saving, setSaving] = useState(false);
  const [pill, setPill] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pre, setPre] = useState<'welcome' | 'basics' | 'you'>('welcome');
  const [basics, setBasics] = useState({ name: '', trade: '', website: '' });
  const [ignite, setIgnite] = useState<null | { finished: boolean; slow: boolean; flags: { drive: boolean; shared: boolean; login: boolean } }>(null);
  const [reveal, setReveal] = useState(0);
  const shown = useRef(Date.now());
  const provisioned = useRef(false);
  const order = orderOf(st?.steps ?? []);

  useEffect(() => {
    document.title = `${BRAND.name} · Getting started`;
    if (token) return;
    fetch('/api/onboarding?welcome=1').then((r) => r.json()).then((j: Json) => j.ok && setVideos(j.videos ?? {})).catch(() => undefined);
  }, [token]);
  useEffect(() => {
    if (!token) return;
    const q = new URLSearchParams(window.location.search);
    const paid = q.get('paid'), sid = q.get('session_id');
    if (paid !== null) window.history.replaceState(null, '', `${BASE}/onboard/${token}`);
    const confirm = paid === '1' && sid ? stripePost({ action: 'verify', token, session_id: sid }).then((r) => { if (!r.ok) setErr(r.error ?? 'Could not confirm your payment'); return !!r.paid; }) : Promise.resolve(false);
    if (paid === '0') setErr(`No payment was taken. Pay the ${TRIAL.todayLabel} when you're ready to carry on.`);
    void confirm.then((justPaid) => getState(token).then((j) => {
      if (justPaid && j?.ok && !provisioned.current) {
        // Back from Stripe with the £1 paid: start the engine now (the folder, the share, the login), then carry on.
        provisioned.current = true;
        void runIgnition(token);
      }
      return j;
    })).then((j) => {
      if (!j) return setErr('Could not load. Check your connection and try again.');
      if (!j.ok) return setErr(j.error ?? 'This link is not valid');
      setSt(j as State);
      setVideos(j.videos ?? {});
      const ord = orderOf(j.steps as Step[]);
      const firstTodo = ord.findIndex((k) => (j.steps as Step[]).find((s) => s.key === k)?.status !== 'done');
      setI(firstTodo < 0 ? ord.length : firstTodo);
      // A client staff added by hand, or a return visit before the folder was done: finish the set-up quietly in the background.
      const a = j.account as Account;
      if (!provisioned.current && (!a.drive.shared || !a.login)) {
        provisioned.current = true;
        void post({ token, action: 'provision' }).then((p) => p.ok && p.account && setSt((s) => (s ? { ...s, account: p.account as Account } : s)));
      }
    });
  }, [token]);
  // The ignition lines tick one by one once the provision request is back, then the next screen comes on its own.
  useEffect(() => {
    if (!ignite?.finished) return;
    if (reveal >= 3) {
      const t = setTimeout(() => setIgnite(null), 1600);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setReveal((r) => r + 1), 520);
    return () => clearTimeout(t);
  }, [ignite?.finished, reveal]);

  const flash = (text: string) => {
    setPill(text);
    window.setTimeout(() => setPill(null), 1700);
  };

  /** The "you" screen of the default link: creates the client (fast), then shows the engine starting while the slow part runs. */
  const start = async (you: Record<string, unknown>) => {
    setSaving(true);
    setErr(null);
    const r = await post({ action: 'start', ...basics, ...you, elapsed: Date.now() - shown.current });
    setSaving(false);
    if (!r.ok || !r.token) return setErr(r.error ?? 'Could not save');
    const tok = r.token as string;
    window.history.replaceState(null, '', `${BASE}/onboard/${tok}`);
    if (r.checkout_url) {
      // The £1 comes first: Stripe Checkout in this tab, back to this link afterwards.
      window.location.href = r.checkout_url as string;
      return;
    }
    provisioned.current = true;
    setToken(tok);
    top();
    await runIgnition(tok);
  };

  /** "Starting your engine": fires the background set-up and ticks the lines as it lands. */
  const runIgnition = async (tok: string) => {
    setIgnite({ finished: false, slow: false, flags: { drive: false, shared: false, login: false } });
    setReveal(0);
    const slow = window.setTimeout(() => setIgnite((s) => (s && !s.finished ? { ...s, slow: true } : s)), 15000);
    const p = await post({ token: tok, action: 'provision' });
    window.clearTimeout(slow);
    const a = p.ok ? (p.account as Account) : null;
    if (a) setSt((s) => (s ? { ...s, account: a } : s));
    setIgnite({ finished: true, slow: false, flags: { drive: !!a?.hasDrive, shared: !!a?.drive.shared, login: !!a?.login } });
  };

  const save = async (step: string, data: Record<string, unknown>) => {
    if (!token) return;
    setSaving(true);
    setErr(null);
    const r = await post({ token, step, data });
    setSaving(false);
    if (!r.ok) return setErr(r.error ?? 'Could not save');
    setSt((s) => (s ? { ...s, steps: r.steps as Step[], account: (r.account as Account) ?? s.account } : s));
    flash('Saved');
    setDir('fwd');
    if (i + 1 >= order.length) setDone(true);
    else setI(i + 1);
    top();
  };
  const back = () => {
    setDir('back');
    setI(i - 1);
    top();
  };

  if (!token) {
    return (
      <Frame label="Getting started">
        {err && <Err>{err}</Err>}
        {pre === 'welcome' && (
          <Stage key="welcome" dir="fwd"><Welcome video={videos.start} onStart={() => { setPre('basics'); top(); }} /></Stage>
        )}
        {pre === 'basics' && (
          <Stage key="basics" dir="fwd"><ScreenBasics value={basics} onNext={(v) => { setBasics(v); setPre('you'); top(); }} /></Stage>
        )}
        {pre === 'you' && (
          <Stage key="you" dir="fwd"><ScreenYou saving={saving} onBack={() => setPre('basics')} onNext={(v) => void start(v)} /></Stage>
        )}
      </Frame>
    );
  }
  if (ignite) {
    const f = ignite.finished, fl = ignite.flags;
    const lines: IgniteLine[] = [
      { label: 'Account created', state: 'done' },
      { label: 'Building your Drive folder', state: !f ? 'doing' : reveal >= 1 ? (fl.drive ? 'done' : 'soft') : 'doing' },
      { label: 'Sharing it with your email', state: !f ? 'todo' : reveal >= 2 ? (fl.shared ? 'done' : 'soft') : reveal >= 1 ? 'doing' : 'todo' },
      { label: 'Creating your portal login', state: !f ? 'todo' : reveal >= 3 ? (fl.login ? 'done' : 'soft') : reveal >= 2 ? 'doing' : 'todo' },
    ];
    return (
      <Frame label={basics.name || 'Starting up'}>
        <Igniting lines={lines} slow={ignite.slow} finished={f && reveal >= 3} onContinue={() => setIgnite(null)} />
      </Frame>
    );
  }
  if (err && !st) return <Frame label=""><p className="text-center text-sm text-stone-500">{err}</p></Frame>;
  if (!st) return <Frame label=""><p className="flex items-center justify-center gap-2 text-center text-sm text-stone-400"><Spinner /> Loading…</p></Frame>;
  const a = st.account;
  const stepKey = order[Math.min(i, order.length - 1)];
  const current = st.steps.find((s) => s.key === stepKey);
  const finished = done || i >= order.length;
  const doneCount = st.steps.filter((s) => s.status === 'done').length;
  const pct = Math.round((Math.min(doneCount, order.length) / Math.max(order.length, 1)) * 100);
  const cheer = ENCOURAGE[Math.min(ENCOURAGE.length - 1, Math.floor((i / Math.max(order.length - 1, 1)) * (ENCOURAGE.length - 1)))];
  return (
    <Frame label={a.name} pill={pill}>
      {!finished && (
        <div className="mb-5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-stone-400">
            <span>Step {i + 1} of {order.length}</span>
            <span key={cheer} className="ob-up text-accent">{cheer}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-stone-100">
            <div className="ob-bar h-full rounded-full bg-accent" style={{ width: `${Math.max(pct, 6)}%` }} />
          </div>
        </div>
      )}
      {err && <Err>{err}</Err>}
      {finished ? (
        <Stage key="end" dir="fwd"><End a={a} token={token} video={videos.end} /></Stage>
      ) : (
        <Stage key={stepKey} dir={dir}>
          {stepKey === 'business' ? (
            <ScreenBusiness a={a} saving={saving} onSave={(d) => void save('business', d)} />
          ) : stepKey === 'payment' ? (
            <ScreenPay a={a} token={token} />
          ) : stepKey === 'area' ? (
            <ScreenArea a={a} saving={saving} onSave={(d) => void save('area', d)} />
          ) : stepKey === 'offer' ? (
            <ScreenOffer a={a} saving={saving} onSave={(d) => void save('offer', d)} />
          ) : stepKey === 'why' ? (
            <ScreenWhy a={a} saving={saving} onSave={(d) => void save('why', d)} />
          ) : stepKey === 'brand' ? (
            <ScreenBrand a={a} token={token} saving={saving} onSave={(d) => void save('brand', d)} />
          ) : stepKey === 'contact' ? (
            <ScreenContact a={a} saving={saving} onSave={(d) => void save('contact', d)} last={i + 1 >= order.length} />
          ) : stepKey === 'assets' ? (
            <form onSubmit={(e) => { e.preventDefault(); void save('assets', { done: true }); }}>
              <H title="Photos and videos" sub={COPY[kindOf(a)].assets} />
              <Uploader a={a} token={token} />
              <Next saving={saving} />
            </form>
          ) : (
            <StepCustom title={current?.title ?? 'One more thing'} hint={current?.hint ?? null} saving={saving} onSave={() => void save(stepKey, { done: true })} />
          )}
          {i > 0 && <BackBtn onClick={back} />}
        </Stage>
      )}
    </Frame>
  );
}

// ───────────────────────── shell ─────────────────────────
function Frame({ label, pill, children }: { label: string; pill?: string | null; children: React.ReactNode }) {
  return (
    <div className="min-h-full bg-stone-50 px-4 py-6 sm:py-12">
      <div className="relative mx-auto max-w-lg rounded-3xl bg-white p-5 shadow-sm ring-1 ring-stone-200 sm:p-8">
        {pill && <SavedPill text={pill} />}
        <header className="mb-6 flex items-center justify-between">
          <img src={BRAND.logoPrimary.replace('logo-white', 'logo-primary')} alt={BRAND.name} className="h-6 w-auto" onError={(e) => ((e.currentTarget.style.display = 'none'))} />
          <span className="truncate pl-3 font-mono text-[10px] uppercase tracking-widest text-stone-400">{label}</span>
        </header>
        {children}
      </div>
      <p className="mx-auto mt-5 max-w-lg text-center text-[11px] text-stone-400">Your answers save as you go. Come back to this link any time.</p>
    </div>
  );
}
const H = ({ title, sub }: { title: string; sub?: string }) => (
  <div className="mb-5">
    <h1 className="ob-up text-2xl font-bold tracking-tight text-stone-900">{title}</h1>
    {sub && <p className="ob-up ob-d1 mt-1 text-sm text-stone-500">{sub}</p>}
  </div>
);
const Err = ({ children }: { children: React.ReactNode }) => <p className="ob-up mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{children}</p>;
const field = 'ob-field w-full rounded-xl border border-stone-300 bg-white px-3.5 py-3 text-[15px] text-stone-900 placeholder:text-stone-400 focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15';
const area = `${field} min-h-[88px] resize-y`;
const primary = 'ob-btn mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[15px] font-semibold text-white transition active:scale-[.99] disabled:opacity-50';
const secondary = 'ob-btn flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white text-[15px] font-semibold text-stone-900 transition hover:bg-stone-50 active:scale-[.99] disabled:opacity-50';
const Next = ({ saving, label = 'Continue' }: { saving: boolean; label?: string }) => (
  <button type="submit" disabled={saving} className={primary}>
    {saving ? <><Spinner /> Saving…</> : <>{label} <span className="ob-arrow">→</span></>}
  </button>
);
const BackBtn = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} className="mt-4 text-xs text-stone-400 hover:text-stone-700">← Back</button>
);
const L = ({ children }: { children: React.ReactNode }) => <label className="mb-1 block text-xs font-semibold text-stone-500">{children}</label>;
const Field = ({ label, hint, children, d = 0 }: { label: string; hint?: string; children: React.ReactNode; d?: number }) => (
  <div className={`ob-up ${d ? `ob-d${d}` : ''}`}>
    <L>{label}</L>
    {children}
    {hint && <p className="mt-1 text-[11px] text-stone-400">{hint}</p>}
  </div>
);
const Li = ({ n, t, s, d }: { n: number; t: string; s: string; d?: number }) => (
  <li className={`ob-up ${d ? `ob-d${d}` : ''} flex gap-3`}>
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-bold text-white">{n}</span>
    <span className="min-w-0 text-sm text-stone-700"><b className="text-stone-900">{t}.</b> {s}</span>
  </li>
);

// ───────────────────────── before the client exists ─────────────────────────
function Welcome({ video, onStart }: { video?: string; onStart: () => void }) {
  return (
    <div>
      <p className="ob-up font-mono text-[10px] uppercase tracking-widest text-accent">{TRIAL.eyebrow}</p>
      <h1 className="ob-up ob-d1 mt-2 text-3xl font-bold tracking-tight text-stone-900">Welcome to {BRAND.name}.</h1>
      <p className="ob-up ob-d2 mt-1 text-sm text-stone-500">Five minutes of questions, then we build. Your folder and your login get set up while you type.</p>
      <div className="ob-up ob-d3 mt-5"><VideoSlot url={video} title={`A quick hello from ${BRAND.shortName}`} caption="Welcome video · about a minute" /></div>
      <ol className="space-y-3">
        <Li n={1} t="The business" s="What you do, where, what you sell. Short answers are fine." d={4} />
        <Li n={2} t="Your brand and your proof" s="Logo, colours, reviews, the thing customers always mention." d={5} />
        <Li n={3} t="Your photos" s="At the end you get your own folder. Drop in as much as you can." d={6} />
      </ol>
      <p className="ob-up ob-d7 mt-5 rounded-xl bg-stone-50 px-3.5 py-3 text-xs text-stone-500">Handy to have nearby: your logo, a rough idea of your prices, and the WhatsApp number enquiries should reach.</p>
      <button type="button" onClick={onStart} className={`${primary} ob-pulse ob-up ob-d7`}>Let's go <span className="ob-arrow">→</span></button>
    </div>
  );
}

function ScreenBasics({ value, onNext }: { value: { name: string; trade: string; website: string }; onNext: (v: { name: string; trade: string; website: string }) => void }) {
  const [f, setF] = useState(value);
  const s = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const ph = useTypewriter(['Roofing', 'Personal training', 'Dental implants', 'Resin driveways', 'Dog grooming', 'Kitchen fitting', 'Heat pumps']);
  return (
    <form onSubmit={(e) => { e.preventDefault(); onNext(f); }}>
      <H title="First, the basics." sub="So the ads, the funnel and the follow-up are in your name from day one." />
      <div className="space-y-4">
        <Field label="Business name" d={1}><input className={field} value={f.name} onChange={s('name')} required autoFocus autoComplete="organization" /></Field>
        <Field label="What you do" d={2}><input className={field} placeholder={ph} value={f.trade} onChange={s('trade')} required /></Field>
        <Field label="Website" hint="Optional. Your Facebook or Instagram page is fine too." d={3}><input className={field} placeholder="https://" value={f.website} onChange={s('website')} inputMode="url" /></Field>
      </div>
      <Next saving={false} />
    </form>
  );
}

function ScreenYou({ saving, onBack, onNext }: { saving: boolean; onBack: () => void; onNext: (v: Record<string, unknown>) => void }) {
  const [f, setF] = useState({ contact_name: '', contact_email: '', contact_phone: '' });
  const s = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); onNext(f); }}>
      <H title="And you." sub="This creates your account. Your folder and your login are set up from here." />
      <div className="space-y-4">
        <Field label="Your name" d={1}><input className={field} value={f.contact_name} onChange={s('contact_name')} required autoFocus autoComplete="name" /></Field>
        <Field label="Email" hint="Please use the same email you used for payment, so everything links up." d={2}><input className={field} type="email" value={f.contact_email} onChange={s('contact_email')} required autoComplete="email" /></Field>
        <Field label="Mobile" hint="We'll WhatsApp you on this number." d={3}><input className={field} inputMode="tel" value={f.contact_phone} onChange={s('contact_phone')} required autoComplete="tel" /></Field>
      </div>
      <Next saving={saving} label="Create my account" />
      <BackBtn onClick={onBack} />
    </form>
  );
}

// ───────────────────────── the client's steps ─────────────────────────
type StepProps = { a: Account; saving: boolean; onSave: (d: Record<string, unknown>) => void };

/** Only shown when a client staff created by hand still has this step open: the same fields as the two screens above. */
function ScreenBusiness({ a, saving, onSave }: StepProps) {
  const [f, setF] = useState({ name: a.name ?? '', trade: a.trade ?? '', website: a.website ?? '', contact_name: a.contact_name ?? '', contact_email: a.contact_email ?? '', contact_phone: a.contact_phone ?? '' });
  const s = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <H title="First, the basics." sub="So the ads, the funnel and the follow-up are in your name from day one." />
      <div className="space-y-4">
        <Field label="Business name" d={1}><input className={field} value={f.name} onChange={s('name')} required /></Field>
        <Field label="What you do" hint="Roofing, personal training, dental implants, dog grooming…" d={2}><input className={field} value={f.trade} onChange={s('trade')} required /></Field>
        <Field label="Website" hint="Optional. Your Facebook or Instagram page is fine too." d={3}><input className={field} placeholder="https://" value={f.website} onChange={s('website')} /></Field>
        <Field label="Your name" d={4}><input className={field} value={f.contact_name} onChange={s('contact_name')} required /></Field>
        <Field label="Email" hint="Please use the same email you used for payment, so everything links up." d={5}><input className={field} type="email" value={f.contact_email} onChange={s('contact_email')} required /></Field>
        <Field label="Mobile" d={6}><input className={field} inputMode="tel" value={f.contact_phone} onChange={s('contact_phone')} required /></Field>
      </div>
      <Next saving={saving} />
    </form>
  );
}

/** The paid trial, through Stripe Checkout. The step is ticked by Stripe (verify on return, or the webhook), never by hand.
 *  Budgets, plans and every word on this screen come from api/_offer.ts. */
const BUDGETS = OFFER_BUDGETS.filter((b) => !b.legacy).map((b) => ({ id: b.id, label: b.short, monthly: budgetMonthly(b) }));
function ScreenPay({ a, token }: { a: Account; token: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [budget, setBudget] = useState<string>(BUDGETS[0]?.id ?? '');
  const chosen = BUDGETS.find((b) => b.id === budget) ?? BUDGETS[0];
  const chip = (on: boolean) => `rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset transition ${on ? 'bg-ink text-white ring-ink' : 'bg-white text-stone-700 ring-stone-300 hover:ring-stone-500'}`;
  const go = async () => {
    setBusy(true);
    setErr(null);
    const r = await stripePost({ action: 'checkout', token, budget });
    if (r.ok && r.url) { window.location.href = r.url as string; return; }
    setBusy(false);
    if (r.ok && r.paid) return window.location.reload();
    setErr(r.error ?? 'Could not start the payment');
  };
  return (
    <div>
      <H title={TRIAL.title} sub={TRIAL.sub} />
      <ul className="space-y-3">
        {TRIAL.parts.map((p, i) => <Li key={p.t} n={i + 1} t={p.t} s={p.s} d={i + 1} />)}
      </ul>
      <div className="ob-up ob-d5 mt-5">
        <L>Your monthly ad budget</L>
        <p className="mb-2 text-[11px] text-stone-400">Paid straight to Meta, never marked up. It sets which plan you're on.</p>
        <div className="flex flex-wrap gap-1.5">
          {BUDGETS.map((b) => (
            <button key={b.id} type="button" onClick={() => setBudget(b.id)} className={chip(budget === b.id)}>{b.label}</button>
          ))}
        </div>
      </div>
      <div className="ob-up ob-d6 mt-4 rounded-2xl bg-stone-50 px-4 py-3">
        <div className="flex items-end justify-between">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-widest text-stone-400">Today</p>
            <p className="display text-3xl text-stone-900">{TRIAL.todayLabel}</p>
          </div>
          <div className="text-right">
            <p className="font-mono text-[10px] uppercase tracking-widest text-stone-400">From day {TRIAL.days + 1}</p>
            <p className="display text-xl text-stone-900">{chosen.monthly ? `£${chosen.monthly}/month` : 'Agreed on a call'}</p>
          </div>
        </div>
        <p className="mt-2 text-xs text-stone-500">{chosen.monthly ? `Your plan starts itself on day ${TRIAL.days + 1} and bills monthly. Cancel any time before then and you pay nothing more.` : `${chosen.label} a month, or more than one location, is priced for you. Pay the ${TRIAL.todayLabel} now; we agree the fee with you this week.`}</p>
      </div>
      {err && <Err>{err}</Err>}
      {a.payments === false ? (
        <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{`Payments aren't switched on yet. We'll take the ${TRIAL.todayLabel} with you on WhatsApp.`}</p>
      ) : (
        <button type="button" onClick={() => void go()} disabled={busy} className={primary}>
          {busy ? <><Spinner /> Opening Stripe…</> : <>{TRIAL.payButton} <span className="ob-arrow">→</span></>}
        </button>
      )}
      <p className="mt-2 text-center text-[11px] text-stone-400">Secure checkout by Stripe. Apple Pay and Google Pay where available.</p>
    </div>
  );
}

function ScreenArea({ a, saving, onSave }: StepProps) {
  const c = COPY[kindOf(a)];
  const p = a.profile;
  const [f, setF] = useState({ address: p.address ?? '', postcode: p.postcode ?? '', radius_miles: p.radius_miles ?? '' });
  const chip = (on: boolean) => `rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset transition ${on ? 'bg-ink text-white ring-ink' : 'bg-white text-stone-700 ring-stone-300 hover:ring-stone-500'}`;
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <H title={c.areaTitle} sub={c.areaSub} />
      <div className="space-y-4">
        <Field label="Business address" hint="Where you're based. Home address is fine if you work from home." d={1}><textarea className={`${field} min-h-[64px] resize-y`} placeholder="12 High Street, Guildford" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} required autoComplete="street-address" /></Field>
        <Field label="Postcode" d={2}><input className={`${field} max-w-[180px] uppercase`} placeholder="GU1 3AA" value={f.postcode} onChange={(e) => setF({ ...f, postcode: e.target.value })} required autoCapitalize="characters" autoComplete="postal-code" /></Field>
        <Field label={c.radiusLabel} hint="In miles from your postcode. That becomes your radius." d={3}>
          <div className="flex items-center gap-2">
            <input className={`${field} max-w-[120px]`} type="number" inputMode="numeric" min={1} max={200} value={f.radius_miles} onChange={(e) => setF({ ...f, radius_miles: e.target.value })} required />
            <span className="text-sm text-stone-500">miles</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[10, 15, 20, 30, 50].map((n) => (
              <button key={n} type="button" onClick={() => setF({ ...f, radius_miles: String(n) })} className={chip(f.radius_miles === String(n))}>{n} miles</button>
            ))}
          </div>
          <RadiusRadar miles={Number(f.radius_miles) || 0} place={f.postcode.toUpperCase()} />
        </Field>
      </div>
      <Next saving={saving} />
    </form>
  );
}

function ScreenOffer({ a, saving, onSave }: StepProps) {
  const c = COPY[kindOf(a)];
  const p = a.profile;
  const [f, setF] = useState({ offer: p.offer ?? '', price_anchor: p.price_anchor ?? '', target: p.target ?? '' });
  const t = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const ph = useTypewriter(c.offerPh);
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <H title="What are we selling?" sub="Short answers are fine. The ads and the funnel are built from this." />
      <div className="space-y-4">
        <Field label={c.offerLabel} d={1}><input className={field} placeholder={ph} value={f.offer} onChange={t('offer')} required autoFocus /></Field>
        <Field label="Typical price, or a starting price" hint="Rough is fine. It shapes who we aim the ads at." d={2}><input className={field} placeholder={c.pricePh} value={f.price_anchor} onChange={t('price_anchor')} /></Field>
        <Field label="Who the ideal customer is" d={3}><textarea className={area} placeholder={c.targetPh} value={f.target} onChange={t('target')} /></Field>
      </div>
      <Next saving={saving} />
    </form>
  );
}

function ScreenWhy({ a, saving, onSave }: StepProps) {
  const c = COPY[kindOf(a)];
  const p = a.profile;
  const [f, setF] = useState({ why: p.why ?? '', proof: p.proof ?? '', rules: p.rules ?? '', who: p.who ?? '' });
  const t = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <H title="Why do people pick you?" sub="This is what makes the ads yours and not a template." />
      <div className="space-y-4">
        <Field label="Why people pick you" d={1}><textarea className={area} placeholder={c.whyPh} value={f.why} onChange={t('why')} required autoFocus /></Field>
        <Field label="Proof" d={2}><textarea className={area} placeholder="Review counts and ratings, before and afters, numbers…" value={f.proof} onChange={t('proof')} /></Field>
        <Field label="Anything we must not say" d={3}><textarea className={area} placeholder={c.rulesPh} value={f.rules} onChange={t('rules')} /></Field>
        <Field label="Anything else about you" d={4}><textarea className={area} placeholder="Team size, years trading, who answers the phone…" value={f.who} onChange={t('who')} /></Field>
      </div>
      <Next saving={saving} />
    </form>
  );
}

function ScreenBrand({ a, token, saving, onSave }: StepProps & { token: string }) {
  const c = COPY[kindOf(a)];
  const [f, setF] = useState({ colour: a.brand.colour ?? '#1B1B1B', colour2: a.brand.colour2 ?? '#FF3100', font: a.brand.font ?? '', voice: a.brand.voice ?? '', tagline: a.brand.tagline ?? '', logo_file_id: a.brand.logo_file_id ?? '' });
  const [up, setUp] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    setUp('Uploading…');
    const r = await post({ token, action: 'upload', key: 'brand', name: file.name, type: file.type, size: file.size });
    if (!r.ok) return setUp(r.error ?? 'Upload failed');
    const put = await fetch(r.url, { method: 'PUT', body: file });
    const j = await put.json().catch(() => ({}));
    setUp(put.ok ? `Uploaded ${file.name}` : 'Upload failed');
    if (put.ok && j.id) setF((x) => ({ ...x, logo_file_id: String(j.id) })); // Drive file in 01 Brand
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <H title="Your brand" sub="Logo, colours and how you sound. We match it, we don't reinvent it. Watch the ad change as you pick." />
      <BrandPreview name={a.name} trade={a.trade} colour={f.colour} colour2={f.colour2} tagline={f.tagline} />
      <div className="mt-5 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Main colour" d={1}><div className="flex items-center gap-2"><input type="color" value={f.colour} onChange={(e) => setF({ ...f, colour: e.target.value })} className="h-11 w-14 cursor-pointer rounded-lg border border-stone-300 bg-white p-1" /><input className={field} value={f.colour} onChange={(e) => setF({ ...f, colour: e.target.value })} /></div></Field>
          <Field label="Second colour" d={2}><div className="flex items-center gap-2"><input type="color" value={f.colour2} onChange={(e) => setF({ ...f, colour2: e.target.value })} className="h-11 w-14 cursor-pointer rounded-lg border border-stone-300 bg-white p-1" /><input className={field} value={f.colour2} onChange={(e) => setF({ ...f, colour2: e.target.value })} /></div></Field>
        </div>
        <Field label="Tagline, if you have one" d={3}><input className={field} placeholder={c.taglinePh} value={f.tagline} onChange={(e) => setF({ ...f, tagline: e.target.value })} /></Field>
        <div className="ob-up ob-d4">
          <L>Logo</L>
          <input ref={ref} type="file" accept="image/*,.pdf,.svg,.ai,.eps" className="hidden" onChange={(e) => void uploadLogo(e.target.files?.[0])} />
          <button type="button" onClick={() => ref.current?.click()} className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-stone-300 px-4 py-5 text-sm font-medium text-stone-600 transition hover:border-accent hover:text-stone-900">
            {up ?? 'Tap to upload your logo (any format)'}
          </button>
          <p className="mt-1 text-[11px] text-stone-400">No logo file to hand? Skip it, you can drop one in your folder later.</p>
        </div>
        <Field label="How you talk to customers" d={5}><textarea className={area} placeholder={c.voicePh} value={f.voice} onChange={(e) => setF({ ...f, voice: e.target.value })} /></Field>
      </div>
      <Next saving={saving} />
    </form>
  );
}

function ScreenContact({ a, saving, onSave, last }: StepProps & { last: boolean }) {
  const [f, setF] = useState({ whatsapp_number: a.whatsapp_number ?? a.contact_phone ?? '', hours: a.profile.hours ?? '', answers_phone: a.profile.answers_phone ?? '' });
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <H title="Where should enquiries go?" sub="Every enquiry gets a reply within 60 seconds and lands in your portal. This is who they reach." />
      <ChatPreview business={a.name} offer={a.profile.offer} />
      <div className="mt-5 space-y-4">
        <Field label="WhatsApp number" hint="The number customers and our follow-up messages will reach." d={1}><input className={field} inputMode="tel" value={f.whatsapp_number} onChange={(e) => setF({ ...f, whatsapp_number: e.target.value })} required /></Field>
        <Field label="Who answers, and when" d={2}><input className={field} placeholder="Me, Mon to Sat 8 to 6" value={f.answers_phone} onChange={(e) => setF({ ...f, answers_phone: e.target.value })} /></Field>
        <Field label="Opening hours" d={3}><input className={field} placeholder="Mon to Fri 8 to 6, Sat 9 to 1" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></Field>
      </div>
      <Next saving={saving} label={last ? 'Finish' : 'Continue'} />
    </form>
  );
}

function StepCustom({ title, hint, saving, onSave }: { title: string; hint: string | null; saving: boolean; onSave: () => void }) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(); }}>
      <H title={title} sub={hint ?? undefined} />
      <Next saving={saving} label="Done, continue" />
    </form>
  );
}

/** Straight-from-the-phone uploads into the client's _Inbox (resumable session from our API, the browser PUTs the bytes). */
function Uploader({ a, token }: { a: Account; token: string }) {
  const [items, setItems] = useState<{ name: string; pct: number; done?: boolean; error?: string }[]>([]);
  const ref = useRef<HTMLInputElement>(null);
  const upload = async (list: FileList | null) => {
    if (!list) return;
    for (const file of Array.from(list)) {
      setItems((x) => [...x, { name: file.name, pct: 0 }]);
      const r = await post({ token, action: 'upload', key: 'inbox', name: file.name, type: file.type || 'application/octet-stream', size: file.size });
      if (!r.ok) { setItems((x) => x.map((y) => (y.name === file.name ? { ...y, error: r.error ?? 'failed' } : y))); continue; }
      await new Promise<void>((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', r.url);
        xhr.upload.onprogress = (e) => setItems((x) => x.map((y) => (y.name === file.name ? { ...y, pct: e.lengthComputable ? Math.round((100 * e.loaded) / e.total) : 50 } : y)));
        xhr.onload = () => { setItems((x) => x.map((y) => (y.name === file.name ? { ...y, pct: 100, done: xhr.status < 300, error: xhr.status < 300 ? undefined : 'failed' } : y))); resolve(); };
        xhr.onerror = () => { setItems((x) => x.map((y) => (y.name === file.name ? { ...y, error: 'failed' } : y))); resolve(); };
        xhr.send(file);
      });
    }
  };
  if (!a.hasDrive) return <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">Your folder is still being set up. Give it a minute.</p>;
  return (
    <div>
      <input ref={ref} type="file" multiple accept="image/*,video/*" className="hidden" onChange={(e) => void upload(e.target.files)} />
      <button type="button" onClick={() => ref.current?.click()} className="flex w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-stone-300 px-4 py-8 text-stone-600 transition hover:border-accent">
        <span className="text-sm font-semibold">Tap to choose photos and videos</span>
        <span className="text-xs text-stone-400">Straight from your camera roll</span>
      </button>
      {items.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {items.map((it) => (
            <li key={it.name} className="rounded-xl bg-stone-50 px-3 py-2 text-xs">
              <div className="flex justify-between"><span className="truncate">{it.name}</span><span className={it.error ? 'text-red-600' : 'tabular-nums text-stone-500'}>{it.error ?? (it.done ? 'Done' : `${it.pct}%`)}</span></div>
              {!it.done && !it.error && <div className="mt-1 h-1 overflow-hidden rounded-full bg-stone-200"><div className="ob-bar h-full bg-accent" style={{ width: `${it.pct}%` }} /></div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ───────────────────────── the end ─────────────────────────
function End({ a, token, video }: { a: Account; token: string; video?: string }) {
  const [acc, setAcc] = useState(a);
  const [link, setLink] = useState<string | null>(null);
  const [linkErr, setLinkErr] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [settled, setSettled] = useState(false); // polling finished: show what we have rather than a spinner forever
  const first = (acc.contact_name || acc.name).split(' ')[0];
  // Finish anything still pending (folder, share, login) and keep checking until both buttons can go live.
  useEffect(() => {
    let stop = false;
    const run = async () => {
      if (!(acc.drive.shared && acc.login)) {
        const p = await post({ token, action: 'provision' });
        if (!stop && p.ok && p.account) setAcc(p.account as Account);
      }
      for (let n = 0; n < 10 && !stop; n++) {
        const j = await getState(token);
        if (stop) return;
        if (j?.ok) {
          const x = j.account as Account;
          setAcc(x);
          if (x.drive.url && x.login) break;
        }
        await new Promise((r) => setTimeout(r, 2500));
      }
      if (!stop) setSettled(true);
    };
    void run();
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The portal link is one-time, so it is prepared ahead and replaced after each click.
  const fetchLink = async () => {
    const r = await post({ token, action: 'login_link' });
    if (r.ok && r.url) { setLink(r.url as string); setLinkErr(null); } else setLinkErr(r.error ?? 'Could not prepare your sign-in link');
  };
  useEffect(() => {
    if (acc.login && !link) void fetchLink();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acc.login]);
  const wa = BRAND.whatsapp ? `https://wa.me/${waDigits(BRAND.whatsapp)}?text=${encodeURIComponent(`Hi, it's ${acc.contact_name || acc.name} from ${acc.name}. Just finished onboarding.`)}` : null;
  return (
    <div className="relative">
      <Confetti />
      <div className="pop-in mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg">
        <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
      </div>
      <h1 className="ob-up ob-d1 mt-5 text-center text-2xl font-bold tracking-tight text-stone-900">That's everything, {first}.</h1>
      <p className="ob-up ob-d2 mt-2 text-center text-sm text-stone-500">We're on it. Here's what happens now.</p>
      <div className="ob-up ob-d3 mt-5"><VideoSlot url={video} title="What happens next, from Sam" caption="End video · 5 minutes" /></div>
      <ol className="space-y-3">
        <Li n={1} t="Your folder is ready" s={`Add your photos and videos. ${COPY[kindOf(acc)].assets} As many as you can.${acc.drive.shared && acc.drive.shared_with ? ` It's shared with ${acc.drive.shared_with}, so Google has emailed you the link too.` : ''}`} d={4} />
        <Li n={2} t="Your portal is ready" s={`Every enquiry, every stage, one screen. Open it below, or sign in any time with your email.${acc.welcome_email ? ' We have emailed you the links too.' : ''}`} d={5} />
        <Li n={3} t="We build" s="Your ads and your funnel come from what you've just told us. You'll hear from us on WhatsApp." d={6} />
      </ol>
      <div className="ob-up ob-d7 mt-6 space-y-2">
        {acc.drive.url ? (
          <a href={acc.drive.url} target="_blank" rel="noreferrer" className={`${primary} ob-shine relative mt-0 overflow-hidden`}>Open your Drive folder <span className="ob-arrow">↗</span></a>
        ) : (
          <span className={`${primary} mt-0 opacity-60`}><Spinner /> Building your folder…</span>
        )}
        {link ? (
          <a href={link} target="_blank" rel="noreferrer" onClick={() => { setLink(null); window.setTimeout(() => void fetchLink(), 1200); }} className={secondary}>
            Open your portal <span className="ob-arrow">↗</span>
          </a>
        ) : settled || linkErr ? (
          <a href={`${origine()}${acc.portal_url}`} target="_blank" rel="noreferrer" className={secondary}>
            Sign in to your portal <span className="ob-arrow">↗</span>
          </a>
        ) : (
          <span className={`${secondary} opacity-60`}><Spinner /> {acc.login ? 'Preparing your portal…' : 'Setting up your portal…'}</span>
        )}
        {wa && <a href={wa} target="_blank" rel="noreferrer" className={`${secondary} border-transparent text-stone-500`}>Message us on WhatsApp</a>}
      </div>
      {(linkErr || (settled && !acc.login)) && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{linkErr ?? 'Your login is still being set up.'} Sign in with your email at {window.location.host} and the link will be in your inbox.</p>}
      <div className="ob-up ob-d7 mt-6 border-t border-stone-100 pt-4">
        <button type="button" onClick={() => setMore((v) => !v)} className="text-xs font-semibold text-stone-500 hover:text-stone-900">{more ? 'Hide' : 'On your phone? Upload straight from your camera roll'}</button>
        {more && <div className="mt-3"><Uploader a={acc} token={token} /></div>}
      </div>
    </div>
  );
}
const waDigits = (s: string) => { const d = s.replace(/\D/g, ''); return d.startsWith('0') ? `44${d.slice(1)}` : d; };
