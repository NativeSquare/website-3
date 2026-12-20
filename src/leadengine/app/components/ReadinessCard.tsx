import { useState, type ReactNode } from 'react';
import { launchNow, overrideHealth, setAccountStatus, useStore } from '../lib/store';
import { HEALTH, type Account, type AccountHealth, type Payment } from '../lib/types';
import { STAGE, displayStage, stageBadge, type Readiness, type ReadinessItem, type Stage } from '../lib/readiness';
import type { Health } from '../lib/health';
import { fmtDate, fmtDay, gbp } from '../lib/format';
import { Card, Icon, Label, Pill, Sheet, btn, input } from './ui';
import { TRIAL } from '../lib/offer';

/** ONE checklist per client (Sam's brief, 26 Nov 2026): eight items worked out from data, each saying who it is waiting on and where to fix it.
 *  Replaces the "Next · N to do" list, the Setup card rows and the hand-ticked "LeadEngine does" steps. */
export function ReadinessCard({ a, r, onNav, compact }: { a: Account; r: Readiness; onNav: (to: string) => void; compact?: boolean }) {
  const base = `/clients/${a.slug}`;
  const waitingUs = r.missing.filter((i) => i.waitingOn === 'us').length;
  const waitingClient = r.missing.filter((i) => i.waitingOn === 'client').length;
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Label>Launch readiness</Label>
          <span className={`text-xs font-semibold tabular-nums ${r.ready ? 'text-emerald-700' : 'text-stone-500'}`}>{r.done}/{r.total}</span>
        </div>
        <span className="text-xs text-stone-500">{r.ready ? 'Everything in place. Press Launch.' : [waitingUs ? `${waitingUs} on us` : '', waitingClient ? `${waitingClient} on the client` : ''].filter(Boolean).join(' · ')}</span>
      </div>
      <ul className="divide-y divide-stone-50">
        {r.items.map((it) => (
          <li key={it.key} className="flex items-center gap-3 px-4 py-2.5">
            <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-1 ring-inset ${it.done ? 'bg-emerald-500 text-white ring-emerald-500' : 'bg-white text-transparent ring-stone-300'}`}>
              <Icon name="check" className="h-3 w-3" />
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-medium ${it.done ? 'text-stone-900' : 'text-stone-700'}`}>{it.label}</p>
              {!compact && (
                <p className="truncate text-xs text-stone-500">
                  {it.detail}
                  {it.source === 'manual' && it.done ? <span className="text-stone-400"> · recorded by {it.by ?? 'staff'}{it.at ? ` ${fmtDay(it.at)}` : ''}</span> : null}
                </p>
              )}
            </div>
            {!it.done && <WaitingOn who={it.waitingOn} />}
            {!it.done && <button onClick={() => onNav(`${base}/${it.fix}`)} className={btn.ghost}>Fix <Icon name="right" className="h-3 w-3" /></button>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
export function WaitingOn({ who }: { who: ReadinessItem['waitingOn'] }) {
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${who === 'client' ? 'bg-sky-50 text-sky-800 ring-sky-200' : 'bg-stone-100 text-stone-700 ring-stone-200'}`}>{who === 'client' ? 'Client' : 'Us'}</span>;
}

/** The stage pill: one per client, read-only everywhere. Changes happen through StageMenu on the client record. */
export function StagePill({ a, r, size = 'sm' }: { a: Account; r: Pick<Readiness, 'ready'>; size?: 'sm' | 'md' }) {
  const stage = displayStage(a, r);
  const s = STAGE[stage];
  const badge = stageBadge(a);
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className={`inline-flex items-center gap-1.5 rounded-full font-semibold ring-1 ring-inset ${s.pill} ${size === 'md' ? 'px-2.5 py-0.5 text-xs' : 'px-2 py-0.5 text-[11px]'}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
        {s.label}
      </span>
      {badge && <Pill cls="bg-violet-50 text-violet-800 ring-violet-200">{badge}</Pill>}
      {a.is_demo && <Pill cls="bg-stone-100 text-stone-600 ring-stone-200">Demo</Pill>}
      {a.is_test && <Pill cls="bg-stone-100 text-stone-500 ring-stone-200">Test</Pill>}
    </span>
  );
}

/** Launch: disabled until the checklist is green; hovering lists what is missing. Builds the campaign if needed, sets it live, starts the Test Drive. */
export function LaunchButton({ a, r, approved }: { a: Account; r: Readiness; approved: number }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const camp = a.launch?.campaign;
  const [budget, setBudget] = useState(String(((camp?.daily_budget_pence ?? 2000) / 100).toFixed(0)));
  const [radius, setRadius] = useState(String(camp?.targeting?.radius ?? a.profile?.radius_miles ?? 15));
  const live = camp?.status === 'ACTIVE';
  if (live || a.status === 'paid' || a.status === 'churned') return null;
  const title = r.ready ? 'Build the campaign in Ads Manager and set it live' : `Not ready yet. Missing: ${r.missing.map((i) => i.label.toLowerCase()).join(', ')}`;
  const go = async () => {
    setBusy(true);
    setLog([]);
    const ok = await launchNow(a.id, { daily_budget_pence: Math.round(Number(budget) * 100), radius_miles: Number(radius) }, (line) => setLog((x) => [...x, line]));
    setBusy(false);
    if (ok) setOpen(false);
  };
  return (
    <>
      <span title={title} className="inline-flex">
        <button onClick={() => setOpen(true)} disabled={!r.ready} className={`${btn.primary} h-9`} aria-describedby="launch-why">
          <Icon name="spark" className="h-4 w-4" /> Launch
        </button>
      </span>
      {open && (
        <Sheet title={`Launch ${a.name}`} onClose={() => !busy && setOpen(false)} footer={
          <div className="flex gap-2">
            <button onClick={() => void go()} disabled={busy} className={`${btn.primary} flex-1`}>{busy ? 'Launching…' : camp?.campaign_id ? 'Set live' : 'Build and set live'}</button>
            <button onClick={() => setOpen(false)} disabled={busy} className={btn.secondary}>Cancel</button>
          </div>
        }>
          <div className="space-y-3 text-sm text-stone-700">
            <p>{camp?.campaign_id ? `The campaign is built in Ads Manager with ${Object.keys(camp.ads ?? {}).length} ads. Setting it live sends the ads into Meta review now.` : `Builds one campaign in Ads Manager with ${approved} approved creative${approved === 1 ? '' : 's'}, then sets it live. Ads go into Meta review now.`}</p>
            <p className="text-xs text-stone-500">The 7-day {TRIAL.shortLabel} starts today and {a.name} moves to Live.</p>
            {!camp?.campaign_id && (
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-stone-500">Budget £/day<input className={`${input} mt-1`} value={budget} onChange={(e) => setBudget(e.target.value)} inputMode="numeric" /></label>
                <label className="text-xs text-stone-500">Radius (miles)<input className={`${input} mt-1`} value={radius} onChange={(e) => setRadius(e.target.value)} inputMode="numeric" /></label>
              </div>
            )}
            {camp?.campaign_id && <p className="text-xs text-stone-500">Budget {gbp((camp.daily_budget_pence ?? 0) / 100)}/day, CBO. Change it on the Creatives tab before launching if you need to.</p>}
            {log.length > 0 && <ul className="space-y-0.5 rounded-lg bg-stone-50 p-2 text-xs text-stone-600">{log.map((l, i) => <li key={i}>· {l}</li>)}</ul>}
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Manual stage moves, each behind a confirm with an optional reason that lands in Updates. Pause / Resume / Churn, plus
 *  "Mark as paid" for a client paying outside Stripe (Stripe sets Paid on its own when it bills). */
export function StageMenu({ a, r, asPill }: { a: Account; r: Pick<Readiness, 'ready'>; asPill?: boolean }) {
  const [menu, setMenu] = useState(false);
  const [ask, setAsk] = useState<null | { label: string; to: Account['status']; title: string; body: string; danger?: boolean }>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const stage: Stage = displayStage(a, r);
  const options: { label: string; to: Account['status']; title: string; body: string; danger?: boolean }[] = [];
  if (stage === 'live') options.push({ label: 'Mark as paid', to: 'paid', title: `Mark ${a.name} as paid`, body: 'Use this only for a client paying outside Stripe. A Stripe subscription moves them to Paid on its own.' });
  if (stage === 'live' || stage === 'paid') options.push({ label: 'Pause', to: 'paused', title: `Pause ${a.name}`, body: 'The client stays on the books; nothing is launched or billed by this. Pause the campaign on the Creatives tab if it is running.' });
  if (stage === 'paused') options.push({ label: 'Resume', to: a.paid_from ? 'paid' : 'trial', title: `Resume ${a.name}`, body: `Back to ${a.paid_from ? 'Paid' : 'Live (${TRIAL.shortLabel})'}.` });
  if (stage !== 'churned') options.push({ label: 'Mark as churned', to: 'churned', title: `${a.name} is leaving`, body: 'Logged with your reason in Updates. Cancel any Stripe subscription from the Money tab first.', danger: true });
  if (stage === 'churned') options.push({ label: 'Reopen as paused', to: 'paused', title: `Reopen ${a.name}`, body: 'Back to Paused so you can resume them.' });
  const confirm = async () => {
    if (!ask) return;
    setBusy(true);
    await setAccountStatus(a.id, ask.to, reason.trim() || undefined);
    setBusy(false);
    setAsk(null);
    setReason('');
  };
  const confirmSheet = ask && (
        <Sheet title={ask.title} onClose={() => !busy && setAsk(null)} footer={
          <div className="flex gap-2">
            <button onClick={() => void confirm()} disabled={busy} className={`${ask.danger ? 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40' : btn.primary} flex-1`}>{busy ? 'Saving…' : ask.label}</button>
            <button onClick={() => setAsk(null)} disabled={busy} className={btn.secondary}>Cancel</button>
          </div>
        }>
          <div className="space-y-3 text-sm text-stone-700">
            <p>{ask.body}</p>
            <label className="block text-xs text-stone-500">Reason (optional, goes into Updates)<input className={`${input} mt-1`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={ask.to === 'churned' ? 'Why are they leaving?' : 'Why?'} autoFocus /></label>
          </div>
        </Sheet>
  );
  if (asPill) return (
    <>
      <button onClick={(e) => { e.stopPropagation(); setMenu(true); }} className="inline-flex items-center gap-1 text-left" title="Change stage">
        <StagePill a={a} r={r} />
        <Icon name="chevron" className="h-3 w-3 shrink-0 text-stone-400" />
      </button>
      {menu && !ask && (
        <Sheet title={`${a.name} · stage`} onClose={() => setMenu(false)}>
          <div className="space-y-1.5">
            <p className="mb-2 text-xs text-stone-500">Now <span className="font-semibold text-stone-800">{STAGE[stage].label}</span>. Ready, Live and Paid are set by the system (the checklist, Launch, Stripe); these are the moves you make by hand.</p>
            {options.map((o) => (
              <button key={o.label} onClick={() => { setMenu(false); setAsk(o); }} className={`block w-full rounded-lg px-3 py-2 text-left text-sm ring-1 ring-inset ring-stone-200 hover:bg-stone-50 ${o.danger ? 'text-red-600' : 'text-stone-800'}`}>{o.label}</button>
            ))}
            {options.length === 0 && <p className="text-sm text-stone-500">Nothing to move by hand from here.</p>}
          </div>
        </Sheet>
      )}
      {confirmSheet}
    </>
  );
  return (
    <>
      <details className="relative">
        <summary className={`${btn.ghost} cursor-pointer list-none`}>Change stage <Icon name="chevron" className="h-3 w-3" /></summary>
        <div className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-xl border border-stone-200 bg-white py-1 shadow-lg">
          {options.map((o) => (
            <button key={o.label} onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open'); setAsk(o); }} className={`block w-full px-3 py-2 text-left text-sm hover:bg-stone-50 ${o.danger ? 'text-red-600' : 'text-stone-800'}`}>{o.label}</button>
          ))}
          <p className="border-t border-stone-100 px-3 py-2 text-[11px] text-stone-400">Ready, Live and Paid are set by the system: the checklist, Launch and Stripe.</p>
        </div>
      </details>
      {confirmSheet}
    </>
  );
}

/** Health: the computed suggestion (Good / Watch / At risk) with a person's override shown as such. Click to override or clear. */
export function HealthPill({ a, h, editable }: { a: Account; h: Health; editable?: boolean }) {
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<AccountHealth>(h.level ?? 'good');
  const [reason, setReason] = useState(h.overridden ? h.reason : '');
  const [busy, setBusy] = useState(false);
  const { me } = useStore();
  const pill = h.level ? HEALTH[h.level].pill : 'bg-white text-stone-400 ring-stone-200';
  const text = h.level ? HEALTH[h.level].label : 'Not live';
  const tip = h.overridden ? `Overridden by ${h.by ?? 'staff'}${h.at ? ` ${fmtDate(h.at)}` : ''}: ${h.reason}${h.suggested ? ` (rules say ${HEALTH[h.suggested].label})` : ''}` : h.reason;
  const save = async (clear = false) => {
    setBusy(true);
    await overrideHealth(a.id, clear ? null : { level, reason: reason.trim() || null, by: me?.id ?? null, by_name: me?.name ?? null, at: new Date().toISOString() });
    setBusy(false);
    setOpen(false);
  };
  const Inner = (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${pill}`} title={tip}>
      {text}
      {h.overridden && <Icon name="edit" className="h-3 w-3 opacity-70" />}
    </span>
  );
  if (!editable) return Inner;
  return (
    <>
      <button onClick={(e) => { e.stopPropagation(); setOpen(true); }} className="inline-flex">{Inner}</button>
      {open && (
        <Sheet title="Health" onClose={() => !busy && setOpen(false)} footer={
          <div className="flex gap-2">
            <button onClick={() => void save()} disabled={busy} className={`${btn.primary} flex-1`}>{busy ? 'Saving…' : 'Override'}</button>
            {h.overridden && <button onClick={() => void save(true)} disabled={busy} className={btn.secondary}>Back to computed</button>}
            <button onClick={() => setOpen(false)} disabled={busy} className={btn.secondary}>Cancel</button>
          </div>
        }>
          <div className="space-y-3 text-sm text-stone-700">
            <p className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-600">Rules say <span className="font-semibold">{h.suggested ? HEALTH[h.suggested].label : 'nothing yet'}</span>{h.overridden ? '' : `: ${h.reason}`}. No lead for 7 days = Watch. Cost per lead above target, or no lead for 14 days = At risk.</p>
            <div className="flex gap-1.5">
              {(Object.keys(HEALTH) as AccountHealth[]).map((k) => <button key={k} onClick={() => setLevel(k)} className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${level === k ? HEALTH[k].pill : 'bg-white text-stone-500 ring-stone-200'}`}>{HEALTH[k].label}</button>)}
            </div>
            <label className="block text-xs text-stone-500">Why (shown next to the pill)<input className={`${input} mt-1`} value={reason ?? ''} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Client on holiday until the 3rd" autoFocus /></label>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Settings → Delete: owners only, the client's name typed back. Lives on the client's Settings tab and nowhere else. */
export function DangerZone({ children }: { children: ReactNode }) {
  return (
    <Card className="border-red-100 p-4">
      <Label>Delete this client</Label>
      <p className="mt-1 text-xs text-stone-500">Removes the client with their leads, payments, notes and steps, bins their Drive folder and removes their portal login. Type the client's name to confirm.</p>
      <div className="mt-3">{children}</div>
    </Card>
  );
}
export type { Payment };
