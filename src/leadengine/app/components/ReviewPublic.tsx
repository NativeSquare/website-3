import { useEffect, useState } from 'react';
import { BRAND } from '../lib/brand';
import { relTime } from '../lib/format';
import { Icon } from './ui';

// The client's ad approval page: /review/<token>. No login. Shows every creative we approved internally; the client taps
// Approve or Request changes (with a note). Answers save straight away and show in the app's Creatives tab.

type Row = {
  id: string; kind: 'static' | 'video'; name: string; headline: string | null; format: string | null; width: number | null; height: number | null; duration_s: number | null;
  has_file: boolean; has_thumb: boolean; locked: boolean; cards?: number;
  sent_to_client_at: string | null; client_status: 'approved' | 'changes' | null; client_feedback: string | null; client_reviewed_at: string | null; client_reviewed_by: string | null;
};
type State = { account: { name: string; contact_name: string | null; colour: string | null; logo: string | null }; creatives: Row[] };
type Json = Record<string, unknown>;

const get = (token: string) => fetch(`/api/review?token=${encodeURIComponent(token)}`).then((r) => r.json() as Promise<Json>).catch(() => null);
const post = (payload: Json) => fetch('/api/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }).then((r) => r.json() as Promise<Json>).catch(() => ({ ok: false, error: 'No connection. Try again.' }));

export default function ReviewPublic({ token }: { token: string }) {
  const [st, setSt] = useState<State | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const load = () => get(token).then((j) => {
    if (!j) return setErr('Could not load. Check your connection and try again.');
    if (!j.ok) return setErr(String(j.error ?? 'This link is not valid'));
    setErr(null);
    setSt(j as unknown as State);
  });
  useEffect(() => { document.title = 'Approve your ads'; void load(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  const answer = async (id: string, decision: 'approved' | 'changes', feedback?: string) => {
    setBusy(id);
    const r = await post({ token, id, decision, feedback: feedback ?? '' });
    if (!r.ok) setErr(String(r.error ?? 'Could not save'));
    else await load();
    setBusy(null);
  };
  const list = st?.creatives ?? [];
  const done = list.filter((c) => c.locked || c.client_status === 'approved');
  const todo = list.filter((c) => !c.locked && c.client_status !== 'approved');
  const open = list.filter((c) => !c.locked);
  const answered = open.filter((c) => c.client_status).length;
  const allDone = open.length > 0 && answered === open.length;
  const first = (st?.account.contact_name ?? '').split(' ')[0];
  return (
    <div className="min-h-full bg-stone-50 px-4 py-6 sm:py-10">
      <div className="mx-auto max-w-6xl">
        <header className="mb-5 flex items-center justify-between">
          <img src={BRAND.logoPrimary.replace('logo-white', 'logo-primary')} alt={BRAND.name} className="h-6 w-auto" onError={(e) => ((e.currentTarget.style.display = 'none'))} />
          <span className="truncate pl-3 font-mono text-[10px] uppercase tracking-widest text-stone-400">Ad approval</span>
        </header>
        {err && <p className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        {!st && !err && <p className="py-20 text-center text-sm text-stone-400">Loading your ads…</p>}
        {st && (
          <>
            <h1 className="display text-2xl text-stone-900">{first ? `${first}, your ads are ready` : `${st.account.name}: your ads are ready`}</h1>
            <p className="mt-2 text-sm text-stone-600">Say yes to the ones you're happy with, or tell us what to change. Nothing runs until you've approved it.</p>
            {open.length > 0 && (
              <div className="mt-4 flex items-center gap-3">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-200"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.round((answered / open.length) * 100)}%` }} /></div>
                <span className="shrink-0 text-xs font-semibold text-stone-500">{answered} of {open.length} answered</span>
              </div>
            )}
            {allDone && (
              <div className="mt-4 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
                <p className="font-semibold">All done, thank you.</p>
                <p className="mt-0.5 text-emerald-800">We'll build the approved ones into Ads Manager and let you know when they're live. You can change an answer any time before then.</p>
              </div>
            )}
            {!list.length && <p className="mt-8 rounded-2xl bg-white px-4 py-10 text-center text-sm text-stone-400 ring-1 ring-stone-200">Nothing to look at yet. We'll send you a message when the first ads are ready.</p>}
            <div className="mt-5 grid grid-cols-2 items-start gap-3 md:grid-cols-3 lg:grid-cols-4">
              {todo.map((c) => <Tile key={c.id} c={c} token={token} busy={busy === c.id} onAnswer={answer} />)}
            </div>
            {list.length > 0 && !todo.length && !allDone && <p className="mt-5 rounded-2xl bg-white px-4 py-8 text-center text-sm text-stone-500 ring-1 ring-stone-200">Nothing waiting on you right now.</p>}
            {/* Sam, 3 Dec 2026: anything the client has approved leaves the list, so they only see what still needs an answer */}
            {done.length > 0 && (
              <div className="mt-8">
                <button onClick={() => setShowDone((v) => !v)} className="flex w-full items-center justify-between rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-stone-700 ring-1 ring-stone-200">
                  <span className="inline-flex items-center gap-2"><Icon name="check" className="h-4 w-4 text-emerald-600" /> Approved · {done.length}</span>
                  <span className="text-xs font-medium text-stone-400">{showDone ? 'Hide' : 'Show'}</span>
                </button>
                {showDone && (
                  <div className="mt-3 grid grid-cols-2 items-start gap-3 md:grid-cols-3 lg:grid-cols-4">
                    {done.map((c) => <Tile key={c.id} c={c} token={token} busy={busy === c.id} onAnswer={answer} />)}
                  </div>
                )}
              </div>
            )}
            <p className="mt-8 text-center text-[11px] text-stone-400">Come back to this link any time to change an answer.</p>
          </>
        )}
      </div>
    </div>
  );
}

function Tile({ c, token, busy, onAnswer }: { c: Row; token: string; busy: boolean; onAnswer: (id: string, d: 'approved' | 'changes', feedback?: string) => Promise<void> }) {
  const [mode, setMode] = useState<'view' | 'changes'>('view');
  const [text, setText] = useState(c.client_feedback ?? '');
  const q = `token=${encodeURIComponent(token)}`;
  const src = c.has_file ? `/api/review?${q}&file=${c.id}` : undefined;
  const poster = c.has_thumb ? `/api/review?${q}&thumb=${c.id}` : undefined;
  const nCards = c.cards ?? 0;
  const what = [nCards > 1 ? `Carousel · ${nCards} cards, swipe to see them all` : c.kind === 'video' ? 'Video' : 'Image', nCards > 1 ? null : c.format, c.duration_s ? `${Math.round(c.duration_s)} seconds` : null].filter(Boolean).join(' · ');
  const when = c.client_reviewed_at ? ` · ${relTime(c.client_reviewed_at)}` : '';
  return (
    <section className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-stone-200">
      <div className="flex aspect-[4/5] items-center justify-center bg-stone-900">
        {nCards > 1 ? (
          <div className="flex h-full w-full snap-x snap-mandatory items-center gap-2 overflow-x-auto p-2">
            {Array.from({ length: nCards }, (_, i) => (
              <img key={i} src={`/api/review?${q}&file=${c.id}&card=${i}`} alt={`${c.headline ?? c.name} card ${i + 1}`} loading="lazy" className="w-[82%] shrink-0 snap-center rounded-xl object-contain" style={{ aspectRatio: '1 / 1' }} />
            ))}
          </div>
        ) : c.kind === 'video' ? (
          <video src={src} poster={poster} controls playsInline preload="metadata" className="h-full w-full object-contain" />
        ) : (
          <img src={src ?? poster} alt={c.headline ?? c.name} loading="lazy" className="h-full w-full object-contain" />
        )}
      </div>
      <div className="p-3">
        <p className="text-sm font-semibold leading-snug text-stone-900">{c.headline || c.name}</p>
        <p className="text-xs text-stone-400">{what}</p>
        {c.locked ? (
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 ring-1 ring-inset ring-sky-200"><Icon name="check" className="h-3.5 w-3.5" /> Already running</p>
        ) : mode === 'changes' ? (
          <div className="mt-3 space-y-2">
            <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="What should we change? e.g. different photo, drop the price, shorter headline" className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-stone-500 focus:outline-none" />
            <div className="flex gap-2">
              <button disabled={busy || !text.trim()} onClick={() => void onAnswer(c.id, 'changes', text.trim()).then(() => setMode('view'))} className="flex-1 rounded-xl bg-stone-900 px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-40">{busy ? 'Sending…' : 'Send feedback'}</button>
              <button disabled={busy} onClick={() => setMode('view')} className="rounded-xl border border-stone-300 px-3 py-2.5 text-sm font-medium text-stone-700">Cancel</button>
            </div>
          </div>
        ) : c.client_status === 'approved' ? (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-inset ring-emerald-200">
            <span className="inline-flex items-center gap-1.5 font-semibold"><Icon name="check" className="h-4 w-4" /> Approved{c.client_reviewed_by ? ` by ${c.client_reviewed_by}` : ''}{when}</span>
            <button disabled={busy} onClick={() => setMode('changes')} className="shrink-0 text-xs font-semibold text-emerald-800 underline">Change answer</button>
          </div>
        ) : c.client_status === 'changes' ? (
          <div className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
            <p className="font-semibold">Changes requested{when}</p>
            <p className="mt-0.5 whitespace-pre-wrap text-amber-800">{c.client_feedback}</p>
            <div className="mt-2 flex gap-3 text-xs font-semibold">
              <button disabled={busy} onClick={() => setMode('changes')} className="underline">Edit feedback</button>
              <button disabled={busy} onClick={() => void onAnswer(c.id, 'approved')} className="underline">Approve as it is</button>
            </div>
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-2 xl:grid-cols-2">
            <button disabled={busy} onClick={() => void onAnswer(c.id, 'approved')} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"><Icon name="check" className="h-4 w-4" /> {busy ? 'Saving…' : 'Approve'}</button>
            <button disabled={busy} onClick={() => setMode('changes')} className="rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40">Request changes</button>
          </div>
        )}
      </div>
    </section>
  );
}
