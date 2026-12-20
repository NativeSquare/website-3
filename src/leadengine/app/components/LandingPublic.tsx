import { useEffect, useMemo, useState, type CSSProperties } from 'react';

/** A client's public landing page at /go/<slug>: the Bramley quiz funnel, generated for them (Sam, 18 Nov 2026: "this template is a
 *  good starting point, just remove the scheduling part, 3 or 4 quiz questions, contact page, then WhatsApp open"). Config comes
 *  from GET /api/launch?page=<slug>; the lead goes to POST /api/launch {action:'lead'} with the utm_* / ad ids from the ad link. */
type Opt = { label: string; emoji?: string };
type Q = { q: string; hint?: string; options: Opt[] };
type Cfg = {
  ok: boolean; name: string; slug: string; trade?: string | null; category?: string | null; town?: string; website?: string | null;
  brand: { colour: string; colour2: string; font?: string; tagline?: string }; logo: string | null; hero: string | null;
  landing: { eyebrow: string; headline: string; headline_accent: string; sub: string; bullets: string[]; proof: string; reassure: string; reviews_score: string; reviews_count: string; cta: string; questions: Q[]; form_title: string; form_hint: string; thanks_title: string; thanks_body: string; whatsapp_prefill: string; status: 'draft' | 'live' };
  offer: string; price_anchor: string; hours: string; whatsapp: string; phone: string; pixel_id: string | null;
  addons?: string[]; le_campaign_id?: string | null; scheduling_url?: string | null;
};
type Attr = Record<string, string>;
const ATTR_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'campaign_id', 'adset_id', 'ad_id', 'fbclid'];
/* Le pixel du client (le type global `fbq` est deja celui du site). */
type AvecPixel = { fbq?: (...args: unknown[]) => void; _fbq?: unknown };

function readAttr(slug: string): Attr {
  const key = `le:attr:${slug}`;
  const u = new URL(window.location.href);
  const fresh: Attr = {};
  for (const k of ATTR_KEYS) { const v = u.searchParams.get(k); if (v) fresh[k] = v; }
  try { const saved = JSON.parse(sessionStorage.getItem(key) ?? '{}') as Attr; const merged = { ...saved, ...fresh }; sessionStorage.setItem(key, JSON.stringify(merged)); return merged; } catch { return fresh; }
}
function pixel(id: string) {
  if ((window as unknown as AvecPixel).fbq) return;
  const f = function (...args: unknown[]) { (f as unknown as { queue: unknown[] }).queue.push(args); } as unknown as ((...args: unknown[]) => void) & { queue: unknown[]; loaded: boolean; version: string; push?: unknown };
  f.queue = []; f.loaded = true; f.version = '2.0'; f.push = f;
  const w = window as unknown as AvecPixel;
  w.fbq = f; w._fbq = f;
  const s = document.createElement('script'); s.async = true; s.src = 'https://connect.facebook.net/en_US/fbevents.js'; document.head.appendChild(s);
  f('init', id); f('track', 'PageView');
}
const hex = (c: string, d: string) => (/^#([0-9a-f]{3}){1,2}$/i.test(c ?? '') ? c : d);
const shade = (c: string, k = 0.82) => { const h = c.replace('#', ''); const v = h.length === 3 ? h.split('').map((x) => x + x).join('') : h; const n = [0, 2, 4].map((i) => Math.round(parseInt(v.slice(i, i + 2), 16) * k)); return `#${n.map((x) => x.toString(16).padStart(2, '0')).join('')}`; };
const lum = (c: string) => { const h = c.replace('#', ''); const v = h.length === 3 ? h.split('').map((x) => x + x).join('') : h; const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const withAccent = (h: string, accent: string) => {
  if (!accent) return <>{h}</>;
  const i = h.toLowerCase().indexOf(accent.toLowerCase());
  if (i < 0) return <>{h}</>;
  return <>{h.slice(0, i)}<em>{h.slice(i, i + accent.length)}</em>{h.slice(i + accent.length)}</>;
};
const waNumber = (n: string) => { const d = n.replace(/\D/g, ''); return d.startsWith('0') ? `44${d.slice(1)}` : d; };

const CSS = `
.lp{--primary:#1b1b1b;--primary-dark:#111;--accent:#ff3100;--accent-dark:#c92600;--ink:#171a1f;--muted:#6b6660;--line:#e4e1dc;--page:#f4f2ee;--card:#fff;--tint:#f1efe9;--star:#f5a623;font-family:var(--font),Figtree,Inter,system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--page);color:var(--le-ink);min-height:100vh;font-weight:500;line-height:1.5;-webkit-font-smoothing:antialiased}
.lp *{box-sizing:border-box}
.lp .shell{max-width:720px;margin:0 auto;padding:32px 16px 48px}
.lp .card{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:36px 40px}
@media(max-width:640px){.lp .shell{padding:12px 12px 32px}.lp .card{padding:26px 20px 28px;border-radius:0;border-left:0;border-right:0;margin:0 -12px}}
.lp .progress{height:4px;background:var(--line);border-radius:99px;overflow:hidden;margin:-4px 0 26px}
.lp .progress i{display:block;height:100%;background:var(--le-accent);transition:width .35s ease}
.lp .brand{display:flex;align-items:center;gap:10px;margin-bottom:24px}
.lp .brand img{height:38px;width:auto;max-width:220px;object-fit:contain}
.lp .brand .name{font-size:1.4rem;font-weight:800;letter-spacing:-.02em;color:var(--primary)}
.lp .eyebrow{font-size:.78rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--primary);margin-bottom:12px}
.lp h1{font-size:clamp(1.8rem,5vw,2.8rem);font-weight:800;letter-spacing:-.035em;line-height:1.08;margin:0;text-wrap:balance;color:var(--le-ink)}
.lp h1 em{font-style:italic;color:var(--primary);padding-right:.06em}
.lp .sub{margin-top:14px;font-size:1.05rem;color:var(--muted)}
.lp .hero{position:relative;margin-top:20px;border-radius:14px;overflow:hidden;background:var(--tint);aspect-ratio:16/10}
.lp .hero img{width:100%;height:100%;object-fit:cover;display:block}
.lp .badge{position:absolute;left:12px;bottom:12px;display:flex;align-items:center;gap:8px;background:rgba(255,255,255,.95);border-radius:999px;padding:7px 14px 7px 8px;font-weight:700;font-size:.85rem;box-shadow:0 4px 14px -6px rgba(0,0,0,.3)}
.lp .badge b{width:24px;height:24px;border-radius:50%;background:var(--le-accent);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:.8rem}
.lp .bullets{list-style:none;margin:16px 0 0;padding:0;display:grid;gap:10px}
.lp .bullets li{display:flex;gap:10px;align-items:flex-start;font-weight:700}
.lp .bullets i{flex:none;width:22px;height:22px;border-radius:50%;background:var(--tint);color:var(--primary);display:inline-flex;align-items:center;justify-content:center;font-style:normal;font-size:.8rem;margin-top:2px}
.lp .stepno{font-size:.78rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--primary);margin-bottom:6px}
.lp .step{margin-top:30px}
.lp .step h2{font-size:clamp(1.35rem,3.4vw,1.9rem);font-weight:800;letter-spacing:-.025em;line-height:1.2;margin:0}
.lp .hint{margin-top:8px;color:var(--muted)}
.lp .options{display:grid;gap:12px;margin-top:20px;grid-template-columns:repeat(2,1fr)}
.lp .options.three{grid-template-columns:repeat(3,1fr)}
@media(max-width:560px){.lp .options.three{grid-template-columns:repeat(2,1fr)}}
.lp .opt{background:var(--le-accent);color:#fff;border:0;border-radius:14px;padding:20px 10px 18px;display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;box-shadow:0 4px 0 var(--accent-dark);cursor:pointer;font:inherit;transition:transform .12s,box-shadow .12s}
.lp .opt:active{transform:translateY(3px);box-shadow:0 1px 0 var(--accent-dark)}
.lp .opt .e{width:48px;height:48px;border-radius:50%;background:rgba(255,255,255,.2);display:inline-flex;align-items:center;justify-content:center;font-size:1.4rem}
.lp .opt span{font-weight:800;font-size:1rem;line-height:1.3}
.lp .reassure{margin-top:16px;display:flex;align-items:center;justify-content:center;gap:8px;color:var(--muted);font-size:.9rem;font-weight:600;text-align:center}
.lp .back{margin-top:20px;background:none;border:0;color:var(--muted);font-weight:600;font-size:.9rem;cursor:pointer;font-family:inherit;padding:0}
.lp .form{margin-top:20px;display:grid;gap:14px}
.lp .field label{display:block;font-weight:700;margin-bottom:6px}
.lp .field input{width:100%;height:56px;border:1px solid var(--line);border-radius:10px;padding:0 16px;background:#fff;outline:none;font:inherit;font-size:1rem}
.lp .field input:focus{border-color:var(--primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--primary) 18%,transparent)}
.lp .brief{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.lp .brief span{background:var(--tint);border-radius:999px;padding:6px 12px;font-size:.85rem;font-weight:700;color:var(--primary)}
.lp .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:60px;padding:0 28px;border-radius:14px;background:var(--le-accent);color:#fff;font-weight:800;font-size:1.05rem;border:0;cursor:pointer;font-family:inherit;width:100%;box-shadow:0 8px 20px -8px color-mix(in srgb,var(--le-accent) 70%,transparent)}
.lp .btn[disabled]{opacity:.6;cursor:wait}
.lp .btn.wa{background:#25d366;box-shadow:0 8px 20px -8px rgba(37,211,102,.7)}
.lp .fine{color:var(--muted);font-size:.85rem;margin-top:10px}
.lp .err{color:#b22020;font-weight:700;font-size:.9rem}
.lp .trust{display:flex;align-items:center;justify-content:center;gap:14px;margin-top:34px;padding-top:24px;border-top:1px solid var(--line)}
.lp .trust .score{font-size:1.9rem;font-weight:800;letter-spacing:-.03em}
.lp .trust .stars{color:var(--star);font-size:1.1rem;letter-spacing:1px}
.lp .trust .lab{font-size:.78rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--primary)}
.lp .proofline{text-align:center;margin-top:26px;color:var(--muted);font-weight:600}
.lp footer{text-align:center;color:var(--muted);font-size:.85rem;margin-top:28px}
.lp .done{text-align:center}
.lp .tick{width:72px;height:72px;border-radius:50%;background:var(--le-accent);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:2rem;margin-bottom:14px}
.lp .next{margin-top:26px;text-align:left;display:grid;gap:12px}
.lp .next div{display:flex;gap:12px}
.lp .next b{flex:none;width:28px;height:28px;border-radius:50%;background:var(--tint);color:var(--primary);display:inline-flex;align-items:center;justify-content:center;font-size:.9rem}
.lp .fade{animation:lpfade .25s ease both}
@keyframes lpfade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.lp .preview{background:#fde68a;color:#78350f;text-align:center;font-size:.75rem;font-weight:700;padding:4px 10px}
`;

export default function LandingPublic({ slug, campaignSlug }: { slug: string; campaignSlug?: string | null }) {
  const [cfg, setCfg] = useState<Cfg | null | undefined>(undefined);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<{ q: string; a: string }[]>([]);
  const [f, setF] = useState({ name: '', phone: '', postcode: '', website: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const attr = useMemo(() => readAttr(slug), [slug]);
  useEffect(() => { const url = `/api/launch?page=${encodeURIComponent(slug)}${campaignSlug ? `&campaign=${encodeURIComponent(campaignSlug)}` : ''}`; fetch(url).then((r) => r.json()).then((j: Cfg) => setCfg(j.ok ? j : null)).catch(() => setCfg(null)); }, [slug, campaignSlug]);
  // external_url redirect removed — the add-ons model has no redirect type.
  useEffect(() => {
    if (!cfg) return;
    // A bespoke page saved on the campaign (landing.url) is the real page: send the visitor there with their UTMs.
    const ext = (cfg.landing as { url?: string }).url;
    if (ext && /^https?:\/\//.test(ext) && !ext.startsWith(window.location.origin)) {
      const q = window.location.search.slice(1);
      window.location.replace(q ? `${ext}${ext.includes('?') ? '&' : '?'}${q}` : ext);
      return;
    }
    document.title = `${cfg.landing.headline} · ${cfg.name}`;
    if (cfg.landing.status !== 'live') { const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex'; document.head.appendChild(m); }
    if (!document.getElementById('lp-font')) { const l = document.createElement('link'); l.id = 'lp-font'; l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Figtree:ital,wght@0,500;0,700;0,800;1,800&display=swap'; document.head.appendChild(l); }
    if (cfg.pixel_id) pixel(cfg.pixel_id);
  }, [cfg]);
  if (cfg === undefined) return <div className="lp"><style>{CSS}</style><div className="shell"><p style={{ textAlign: 'center', color: '#999' }}>Loading…</p></div></div>;
  if (!cfg) return <div className="lp"><style>{CSS}</style><div className="shell"><p style={{ textAlign: 'center' }}>This page is not available.</p></div></div>;
  const L = cfg.landing;
  const qs = L.questions.filter((q) => q.q && q.options.length >= 2);
  // Screens: 0 = landing with question 1, 1..n-1 = the other questions, formStep = contact form, then thanks.
  const formStep = Math.max(1, qs.length), thanksStep = formStep + 1;
  const total = formStep + 1;
  const primary = hex(cfg.brand.colour, '#1b1b1b'), accent = hex(cfg.brand.colour2, '#ff3100');
  const vars = { '--primary': primary, '--primary-dark': shade(primary), '--accent': accent, '--accent-dark': shade(accent), '--font': cfg.brand.font ? `"${cfg.brand.font}"` : 'Figtree' } as CSSProperties;
  const headingColour = lum(primary) > 0.85 ? '#171a1f' : primary;
  const first = f.name.trim().split(' ')[0] || '';
  const go = (n: number) => {
    setStep(n); window.scrollTo({ top: 0, behavior: 'smooth' });
    // On the shared page domain the thank-you screen gets its own address (/confirmed) so it can be tracked as a conversion.
    if (n === thanksStep && /\/start\/?$/.test(window.location.pathname)) window.history.replaceState(null, '', window.location.pathname.replace(/\/start\/?$/, '/confirmed') + window.location.search);
  };
  const pick = (q: Q, o: Opt) => { setAnswers((x) => [...x.filter((y) => y.q !== q.q), { q: q.q, a: o.label }]); try { navigator.vibrate?.(10); } catch { /* ignore */ } setTimeout(() => go(step + 1), 140); };
  const submit = async () => {
    setErr(null);
    if (f.name.trim().length < 2) return setErr('Your name, please');
    if (f.phone.replace(/\D/g, '').length < 10) return setErr('A mobile number we can message on WhatsApp');
    setBusy(true);
    const r = await fetch('/api/launch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'lead', slug: cfg.slug || slug, name: f.name, phone: f.phone, website: f.website, answers: [...answers, ...(f.postcode ? [{ q: 'Postcode', a: f.postcode.toUpperCase() }] : [])], utm: attr, ad_id: attr.ad_id, adset_id: attr.adset_id, campaign_id: attr.campaign_id, fbclid: attr.fbclid, ...(cfg.le_campaign_id ? { le_campaign_id: cfg.le_campaign_id } : {}), page: window.location.origin + window.location.pathname }) }).then((x) => x.json()).catch(() => ({ ok: false }));
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? 'Could not send. Try WhatsApp below.');
    (window as unknown as AvecPixel).fbq?.('track', 'Lead');
    go(thanksStep);
    const cfgAddons = cfg.addons ?? [];
    if (cfgAddons.includes('whatsapp') && cfg.whatsapp) {
      const firstName = f.name.trim().split(' ')[0] || 'there';
      const ans = [...answers, ...(f.postcode ? [{ q: 'Postcode', a: f.postcode.toUpperCase() }] : [])].map((a) => a.a).join(', ');
      const pf = (L.whatsapp_prefill || `Hi, I'm {first}. I've just sent my details on your page ({answers}).`).replace('{first}', firstName).replace('{answers}', ans || cfg.offer || cfg.trade || '');
      window.open(`https://wa.me/${waNumber(cfg.whatsapp)}?text=${encodeURIComponent(pf)}`, '_blank');
    }
  };
  const brief = answers.map((a) => a.a).join(', ');
  const prefill = (L.whatsapp_prefill || `Hi, I'm {first}. I've just sent my details on your page ({answers}).`).replace('{first}', first || 'there').replace('{answers}', brief || cfg.offer || cfg.trade || '');
  const wa = cfg.whatsapp ? `https://wa.me/${waNumber(cfg.whatsapp)}?text=${encodeURIComponent(prefill)}` : null;
  const Question = ({ q, n }: { q: Q; n: number }) => (
    <div className={`step fade ${n === 1 ? 'first' : ''}`} key={q.q}>
      <p className="stepno">Question {n} of {qs.length}{n === 1 ? ' · takes 30 seconds' : ''}</p>
      <h2>{q.q}</h2>
      {q.hint && <p className="hint">{q.hint}</p>}
      <div className={`options ${q.options.length >= 5 ? 'three' : ''}`}>
        {q.options.map((o) => (
          <button key={o.label} className="opt" onClick={() => pick(q, o)}>
            <span className="e" aria-hidden>{o.emoji || '✓'}</span>
            <span>{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
  const Trust = () => (
    <>
      {L.reviews_score ? (
        <div className="trust">
          <svg width="44" height="44" viewBox="0 0 48 48" aria-hidden><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.6 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.8 6C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.4-4.6 7l7.4 5.7c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.5 28.6A14.5 14.5 0 0 1 9.7 24c0-1.6.3-3.1.8-4.6l-7.8-6A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.9 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.7l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><span className="score">{L.reviews_score}</span><span className="stars">★★★★★</span></div>
            <div className="lab">Google reviews{L.reviews_count ? ` · ${L.reviews_count}` : ''}</div>
          </div>
        </div>
      ) : L.proof ? <p className="proofline">{L.proof}</p> : null}
    </>
  );
  return (
    <div className="lp" style={vars}>
      <style>{CSS}</style>
      {L.status !== 'live' && new URLSearchParams(window.location.search).get('preview') && <div className="preview">Preview · still a draft</div>}
      <div className="shell">
        <div className="card">
          <div className="progress"><i style={{ width: `${Math.round((100 * Math.min(step + 1, total)) / total)}%` }} /></div>
          <div className="brand">{cfg.logo ? <img src={cfg.logo} alt={cfg.name} /> : <span className="name" style={{ color: headingColour }}>{cfg.name}</span>}</div>
          {step === 0 && (
            <div className="fade">
              {L.eyebrow && <p className="eyebrow" style={{ color: headingColour }}>{L.eyebrow}</p>}
              <h1>{withAccent(L.headline, L.headline_accent)}</h1>
              {L.sub && <p className="sub">{L.sub}</p>}
              {cfg.hero && (
                <div className="hero">
                  <img src={cfg.hero} alt="" />
                  {(cfg.offer || cfg.trade) && <div className="badge"><b>✓</b>{cfg.offer || cfg.trade}</div>}
                </div>
              )}
              {L.bullets.length > 0 && <ul className="bullets">{L.bullets.map((b) => <li key={b}><i>✓</i>{b}</li>)}</ul>}
              {qs.length ? <Question q={qs[0]} n={1} /> : (
                <div className="step"><button className="btn" onClick={() => go(formStep)}>{L.cta || 'Check availability'} →</button></div>
              )}
              {L.reassure && <p className="reassure"><span aria-hidden>🔒</span>{L.reassure}</p>}
              <Trust />
            </div>
          )}
          {step >= 1 && step < formStep && (
            <div>
              <Question q={qs[step]} n={step + 1} />
              <button className="back" onClick={() => go(step - 1)}>← Back</button>
              <Trust />
            </div>
          )}
          {step === formStep && (
            <div className="fade">
              <p className="stepno">Last step</p>
              <h2 style={{ fontSize: 'clamp(1.35rem,3.4vw,1.9rem)', fontWeight: 800, letterSpacing: '-.025em', lineHeight: 1.2, margin: 0 }}>{L.form_title || 'Where should we send the details?'}</h2>
              {L.form_hint && <p className="hint">{L.form_hint}</p>}
              {brief && <div className="brief">{answers.map((a) => <span key={a.q}>{a.a}</span>)}</div>}
              <div className="form">
                <div className="field"><label>Your name</label><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" placeholder="First name is fine" /></div>
                <div className="field"><label>Mobile number</label><input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" autoComplete="tel" placeholder="07…" /></div>
                {cfg.category?.toLowerCase().startsWith('home') && <div className="field"><label>Postcode</label><input value={f.postcode} onChange={(e) => setF({ ...f, postcode: e.target.value })} autoComplete="postal-code" placeholder="So we know we cover you" /></div>}
                <input style={{ position: 'absolute', left: -9999, opacity: 0, height: 0 }} tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} aria-hidden />
                {err && <p className="err">{err}</p>}
                <button className="btn" onClick={() => void submit()} disabled={busy}>{busy ? 'Sending…' : `${L.cta || 'Check availability'} →`}</button>
                <p className="fine">We'll never share your details. {cfg.name} will message you on WhatsApp{cfg.hours ? ` (${cfg.hours})` : ''}.</p>
              </div>
              {qs.length > 0 && <button className="back" onClick={() => go(step - 1)}>← Back</button>}
            </div>
          )}
          {step === thanksStep && (() => {
            const cfgAddons = cfg.addons ?? [];
            const showWa = cfgAddons.includes('whatsapp') && wa;
            const showSched = cfgAddons.includes('scheduling') && cfg.scheduling_url;
            return (
            <div className="done fade">
              <div className="tick">✓</div>
              <h2 style={{ fontSize: 'clamp(1.5rem,4vw,2.1rem)', fontWeight: 800, letterSpacing: '-.03em', margin: 0 }}>{(L.thanks_title || 'Thanks {first}, one last step').replace('{first}', first || 'there')}</h2>
              <p className="sub" style={{ marginTop: 10 }}>{L.thanks_body || `${cfg.name} will be in touch shortly${cfg.hours ? ` (${cfg.hours})` : ''}.`}</p>
              {showSched && (
                <a className="btn" style={{ marginTop: 18, textDecoration: 'none', background: 'var(--primary)', boxShadow: '0 8px 20px -8px color-mix(in srgb,var(--primary) 60%,transparent)' }} href={cfg.scheduling_url!} target="_blank" rel="noreferrer">Book your slot →</a>
              )}
              {showWa && <a className="btn wa" style={{ marginTop: showSched ? 10 : 18, textDecoration: 'none' }} href={wa}>Open WhatsApp and say hi</a>}
              {!showWa && !showSched && wa && <a className="btn wa" style={{ marginTop: 18, textDecoration: 'none' }} href={wa}>Open WhatsApp and say hi</a>}
              {cfg.phone && <p className="fine">Prefer to call? <a href={`tel:${cfg.phone.replace(/\s/g, '')}`} style={{ color: headingColour, fontWeight: 700 }}>{cfg.phone}</a></p>}
              {showWa && (
                <div className="next">
                  <div><b>1</b><div><strong>Say hi on WhatsApp</strong><br /><span style={{ color: 'var(--muted)' }}>A quick photo of the job helps, if you have one.</span></div></div>
                  <div><b>2</b><div><strong>{cfg.name} replies with your price</strong><br /><span style={{ color: 'var(--muted)' }}>Straightforward, no pushy visit.</span></div></div>
                  <div><b>3</b><div><strong>Pick a day that suits you</strong><br /><span style={{ color: 'var(--muted)' }}>Sorted in a couple of messages.</span></div></div>
                </div>
              )}
            </div>
            );
          })()}
          <footer>© {cfg.name}{cfg.town ? ` · ${cfg.town}` : ''}<br /><span style={{ fontSize: '.75rem' }}>This site is not part of Facebook or Meta Platforms, Inc.</span></footer>
        </div>
      </div>
    </div>
  );
}
