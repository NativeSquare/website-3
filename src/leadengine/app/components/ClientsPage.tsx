import { origine } from '../lib/base';
import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createAccount, deleteAccount, syncPayments, toast, useStore } from '../lib/store';
import { countsAsClient, isClientAccount, liveSince, moneyOf, statusOrder, type Account, type AccountStats, type OnboardingStep, type Payment } from '../lib/types';
import { clientDates, displayStage, nextPayment, readinessFromStats, type Readiness } from '../lib/readiness';
import { type Health, healthFor } from '../lib/health';
import { costPerLead, leadEngineMrr } from '../lib/metrics';
import { HealthPill, StageMenu, WaitingOn } from './ReadinessCard';
import { fmtDate, gbp, gbp2, num } from '../lib/format';
import { CLIENT_PLANS, pickablePlans } from '../lib/client-plans';
import { Icon, btn, input, select } from './ui';
import { Sheet, useIsMobile } from './Sheet';
import { TRIAL } from '../lib/offer';

const CATEGORIES = ['Home services', 'Fitness', 'Medical or dental', 'Other local service'];
type Open = (slug: string, where?: 'manage' | 'portal' | 'onboarding' | 'launch') => void;
const CHIP_KEY = 'leadengine:clients:chip';
const ONBOARD_URL = `${origine()}/onboard`;

type FilterKey = 'all' | 'in-build' | 'live-paid' | 'at-risk' | 'trial-ended' | 'paused' | 'churned';
const CHIPS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'in-build', label: 'In build' },
  { key: 'live-paid', label: 'Live & paid' },
  { key: 'at-risk', label: 'At risk' },
  { key: 'trial-ended', label: `${TRIAL.shortLabel} ended` },
  { key: 'paused', label: 'Paused' },
  { key: 'churned', label: 'Churned & archived' },
];

function passesChip(a: Account, chip: FilterKey, h: Health): boolean {
  switch (chip) {
    case 'all': return true;
    case 'in-build': return a.status === 'onboarding';
    case 'live-paid': return ['trial', 'trial_ended', 'paid'].includes(a.status);
    case 'at-risk': return h.level === 'risk';
    case 'trial-ended': return a.status === 'trial_ended';
    case 'paused': return a.status === 'paused';
    case 'churned': return a.status === 'churned';
  }
}

function initialChip(status: string): FilterKey {
  if (status === 'onboarding') return 'in-build';
  if (status === 'trial_ended') return 'trial-ended';
  if (status === 'paused') return 'paused';
  if (status === 'churned') return 'churned';
  if (['trial', 'paid'].includes(status)) return 'live-paid';
  return 'all';
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════════
// Clients: one table, seven chips (redesign, 26 Nov 2026). No snapshot — clicking a row opens the
// client page. No buttons in rows. Demo and test accounts are excluded from totals; test accounts
// are hidden unless shown.
// ═══════════════════════════════════════════════════════════════════════════════════════════════════
export default function ClientsPage({ onOpen, initialStatus }: { onOpen: Open; initialStatus?: string | null }) {
  const { accounts, stats, payments, allSteps, targetCpl } = useStore();
  const [showTest, setShowTest] = useState(false);
  const all = useMemo(() => accounts.filter((a) => isClientAccount(a) && (showTest || !a.is_test)), [accounts, showTest]);
  const hiddenTests = useMemo(() => accounts.filter((a) => isClientAccount(a) && a.is_test).length, [accounts]);

  const [chip, setChipState] = useState<FilterKey>(() => {
    if (initialStatus) return initialChip(initialStatus);
    try {
      const saved = localStorage.getItem(CHIP_KEY) as FilterKey | null;
      if (saved && CHIPS.some((c) => c.key === saved)) return saved;
    } catch { /* ignore */ }
    return 'all';
  });
  const setChip = (c: FilterKey) => {
    setChipState(c);
    try { localStorage.setItem(CHIP_KEY, c); } catch { /* ignore */ }
  };

  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const statOf = useMemo(() => new Map(stats.map((s) => [s.account_id, s])), [stats]);
  const payOf = useMemo(() => {
    const m = new Map<string, Payment[]>();
    for (const p of payments) m.set(p.account_id, [...(m.get(p.account_id) ?? []), p]);
    return m;
  }, [payments]);
  const stepsOf = useMemo(() => {
    const m = new Map<string, OnboardingStep[]>();
    for (const s of allSteps) m.set(s.account_id, [...(m.get(s.account_id) ?? []), s]);
    return m;
  }, [allSteps]);

  const readyOf = useMemo(
    () => new Map(all.map((a) => [a.id, readinessFromStats(a, stepsOf.get(a.id) ?? [], statOf.get(a.id), payOf.get(a.id) ?? [])] as const)),
    [all, stepsOf, statOf, payOf],
  );

  const healthMap = useMemo(() => {
    const m = new Map<string, Health>();
    for (const a of all) {
      const r = readyOf.get(a.id) ?? { ready: false };
      m.set(a.id, healthFor(a, displayStage(a, r), statOf.get(a.id), targetCpl));
    }
    return m;
  }, [all, readyOf, statOf, targetCpl]);

  const needle = q.trim().toLowerCase();
  const matches = (a: Account) => !needle || [a.name, a.trade, a.area, a.contact_name].filter(Boolean).join(' ').toLowerCase().includes(needle);

  const chipCounts = useMemo(() => {
    const counts = Object.fromEntries(CHIPS.map((c) => [c.key, 0])) as Record<FilterKey, number>;
    for (const a of all) {
      const h = healthMap.get(a.id);
      if (!h) continue;
      for (const c of CHIPS) if (passesChip(a, c.key, h)) counts[c.key]++;
    }
    return counts;
  }, [all, healthMap]);

  const rows = useMemo(
    () =>
      all
        .filter((a) => {
          const h = healthMap.get(a.id);
          return !!h && passesChip(a, chip, h) && matches(a);
        })
        .sort((a, b) => statusOrder(a.status) - statusOrder(b.status) || (liveSince(b) ?? '').localeCompare(liveSince(a) ?? '') || a.name.localeCompare(b.name)),
    [all, chip, needle, healthMap], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const totals = useMemo(() => {
    const real = all.filter(countsAsClient);
    const m = moneyOf(payments.filter((p) => real.some((a) => a.id === p.account_id)));
    return { mrr: real.reduce((acc, a) => acc + leadEngineMrr(a).mrr, 0), month: m.month };
  }, [all, payments]);

  const sync = async () => { setSyncing(true); await syncPayments(); setSyncing(false); };
  const copyLink = async () => { await navigator.clipboard?.writeText(ONBOARD_URL); toast('Onboarding link copied'); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="display mr-2 text-2xl">Clients</h1>
        <div className="relative w-full sm:w-56">
          <Icon name="search" className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-stone-400" />
          <input className={`${input} h-9 pl-8`} placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <button onClick={() => void copyLink()} className={`${btn.secondary} h-9`} title={ONBOARD_URL}>
            <Icon name="share" className="h-4 w-4" /> <span className="hidden sm:inline">Onboarding link</span>
          </button>
          <button onClick={() => void sync()} disabled={syncing} className={`${btn.secondary} h-9`} title="Pull every client's invoices, charges and refunds from Stripe into the ledger">
            <Icon name="refresh" className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} /> <span className="hidden sm:inline">{syncing ? 'Syncing…' : 'Sync Stripe'}</span>
          </button>
          <button onClick={() => setAdding(true)} className={`${btn.primary} h-9`}>
            <Icon name="plus" className="h-4 w-4" /> New client
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {CHIPS.map((c) => (
          <button
            key={c.key}
            onClick={() => setChip(c.key)}
            className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset transition ${chip === c.key ? 'bg-ink text-white ring-ink' : 'bg-white text-stone-600 ring-stone-200 hover:bg-stone-50'}`}
          >
            {c.label} <span className={chip === c.key ? 'text-stone-300' : 'text-stone-400'}>{chipCounts[c.key]}</span>
          </button>
        ))}
        <div className="ml-auto flex items-center gap-3 text-xs text-stone-500">
          {(hiddenTests > 0 || showTest) && (
            <button onClick={() => setShowTest((v) => !v)} className="font-semibold text-stone-600 underline decoration-stone-300 hover:text-stone-900">
              {showTest ? 'Hide test accounts' : `Show test (${hiddenTests})`}
            </button>
          )}
          <span>MRR <span className="font-semibold text-stone-700">{gbp(totals.mrr)}</span> · this month <span className="font-semibold text-stone-700">{gbp(totals.month)}</span></span>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-200 bg-white px-6 py-8 text-center text-sm text-stone-500">
          {q ? 'No clients match.' : chip === 'in-build' ? 'Nobody is onboarding right now.' : 'No clients in this group.'}
        </div>
      ) : (
        <ClientsTable rows={rows} statOf={statOf} payOf={payOf} readyOf={readyOf} healthMap={healthMap} onOpen={onOpen} />
      )}

      {adding && (
        <NewClient
          onClose={() => setAdding(false)}
          onCreated={(a) => {
            setAdding(false);
            onOpen(a.slug, 'manage');
          }}
        />
      )}
    </div>
  );
}

function ClientsTable({
  rows, statOf, payOf, readyOf, healthMap, onOpen,
}: {
  rows: Account[];
  statOf: Map<string, AccountStats>;
  payOf: Map<string, Payment[]>;
  readyOf: Map<string, Readiness>;
  healthMap: Map<string, Health>;
  onOpen: Open;
}) {
  return (
    <Table
      id="clients-v4"
      head={['Client', 'Stage', 'Health', 'Started', 'Months', 'Leads 30d', 'CPL 30d', 'MRR', 'Next payment', 'Waiting on']}
      widths={[null, 200, 130, 100, 80, 90, 100, 90, 120, 110]}
    >
      {rows.map((a) => {
        const s = statOf.get(a.id);
        const pays = payOf.get(a.id) ?? [];
        const r = readyOf.get(a.id);
        const h = healthMap.get(a.id)!;
        const cpl = costPerLead(s?.spend_30d ?? 0, s?.ad_leads_30d ?? 0);
        const mrr = leadEngineMrr(a);
        const dates = clientDates(a, pays);
        const next = nextPayment(a, pays);
        const firstMissing = r?.missing?.[0];
        return (
          <tr key={a.id} className="cursor-pointer hover:bg-stone-50" onClick={() => onOpen(a.slug, 'manage')}>
            <Td>
              <div className="flex min-w-0 items-center gap-2.5">
                <Mark account={a} size="sm" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold text-stone-900">
                    {a.name}
                    {a.is_demo && <span className="ml-1.5 rounded-full bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-500 ring-1 ring-inset ring-stone-200">Demo</span>}
                    {a.is_test && <span className="ml-1.5 rounded-full bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-400 ring-1 ring-inset ring-stone-200">Test</span>}
                  </span>
                  <span className="block truncate text-[11px] text-stone-500">{[a.trade, a.area].filter(Boolean).join(' · ') || a.category || ''}</span>
                </span>
              </div>
            </Td>
            <Td><span onClick={(e) => e.stopPropagation()}><StageMenu a={a} r={r ?? { ready: false }} asPill /></span></Td>
            <Td><HealthPill a={a} h={h} editable /></Td>
            <Td className="tabular-nums text-stone-700" title={`Client since ${dates.clientSinceFrom}${dates.conflict ? ` · ${dates.conflict}` : ''}`}>{fmtDate(dates.clientSince)}</Td>
            <Td className="tabular-nums">{dates.monthsActive > 0 ? `${dates.monthsActive}mo` : <span className="text-stone-300">—</span>}</Td>
            <Td className="tabular-nums">{s?.leads_30d ? num(s.leads_30d) : <span className="text-stone-300">—</span>}</Td>
            <Td className="tabular-nums text-stone-600">{cpl === null ? <span className="text-stone-300">—</span> : gbp2(cpl)}</Td>
            <Td className="tabular-nums">{mrr.mrr > 0 ? gbp(mrr.mrr) : <span className="text-stone-300">—</span>}</Td>
            <Td className={`tabular-nums ${next?.overdue ? 'font-semibold text-red-600' : ''}`} title={next?.overdue ? 'A month on from their last payment has passed with nothing new in the ledger' : next?.estimated ? 'Estimated: a month on from their last payment (no Stripe subscription on file)' : undefined}>
              {next ? `${next.estimated ? '~' : ''}${fmtDate(next.date)}` : <span className="text-stone-300">—</span>}
            </Td>
            <Td>
              {a.status === 'onboarding' && firstMissing ? (
                <WaitingOn who={firstMissing.waitingOn} />
              ) : (
                <span className="text-stone-300">—</span>
              )}
            </Td>
          </tr>
        );
      })}
    </Table>
  );
}

// ── Shared bits ─────────────────────────────────────────────────────────────────────────────────
/** Owner only. Asks for the client's name typed back, then removes the client, bins their Drive folder and drops their portal login. */
export function DeleteClientButton({ a, onDone, className = '' }: { a: Account; onDone?: () => void; className?: string }) {
  const { me } = useStore();
  const [busy, setBusy] = useState(false);
  if (me?.platform_role !== 'owner' || a.category === 'Agency') return null;
  const go = async (e: MouseEvent) => {
    e.stopPropagation();
    const typed = window.prompt(`Delete ${a.name}?\n\nThis removes the client with their leads, payments, notes and steps, bins their Drive folder and removes their portal login. It cannot be undone from here.\n\nType the client name to confirm:`);
    if (typed === null) return;
    setBusy(true);
    const ok = await deleteAccount(a.id, typed);
    setBusy(false);
    if (ok) onDone?.();
  };
  return (
    <button disabled={busy} onClick={(e) => void go(e)} className={`${btn.danger} ${className}`} title="Delete this client">
      <Icon name="trash" className="h-3.5 w-3.5" /> {busy ? 'Deleting…' : 'Delete'}
    </button>
  );
}

/** Columns you can drag: grab the right edge of a heading. Widths are remembered per table in this browser; double-click an edge to
 *  put that column back. `widths` = starting px per column, `null` = takes whatever is left (the Client column). */
function Table({ id, head, widths, children }: { id: string; head: string[]; widths: (number | null)[]; children: ReactNode }) {
  const KEY = `leadengine:cols:${id}`;
  const [w, setW] = useState<(number | null)[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (Array.isArray(saved) && saved.length === head.length) return saved;
    } catch {
      /* private mode, blocked storage: fall through to the defaults */
    }
    return widths;
  });
  const wRef = useRef(w);
  wRef.current = w;
  const drag = useRef<{ i: number; x0: number; w0: number } | null>(null);
  const persist = (next: (number | null)[]) => {
    setW(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  return (
    <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
      <table className="w-full min-w-[700px] table-fixed text-left">
        <colgroup>
          {w.map((px, i) => (
            <col key={i} style={px ? { width: px } : undefined} />
          ))}
        </colgroup>
        <thead>
          <tr className="border-b border-stone-100">
            {head.map((h, i) => (
              <th key={i} className="group relative whitespace-nowrap px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                <span className="block truncate">{h}</span>
                <span
                  role="separator"
                  aria-orientation="vertical"
                  title="Drag to resize. Double-click to reset."
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    drag.current = { i, x0: e.clientX, w0: (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect().width };
                  }}
                  onPointerMove={(e) => {
                    const d = drag.current;
                    if (!d || d.i !== i) return;
                    setW((cur) => cur.map((v, j) => (j === d.i ? Math.max(56, Math.round(d.w0 + e.clientX - d.x0)) : v)));
                  }}
                  onPointerUp={(e) => {
                    if (!drag.current) return;
                    drag.current = null;
                    e.currentTarget.releasePointerCapture(e.pointerId);
                    persist(wRef.current);
                  }}
                  onDoubleClick={() => persist(w.map((v, j) => (j === i ? widths[i] : v)))}
                  className="absolute -right-1 top-0 z-10 h-full w-2 cursor-col-resize touch-none select-none after:absolute after:bottom-2 after:left-[3px] after:top-2 after:w-px after:bg-stone-200 after:opacity-0 after:transition group-hover:after:opacity-100 hover:after:bg-accent hover:after:opacity-100"
                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">{children}</tbody>
      </table>
    </div>
  );
}
function Td({ children, className = '', title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <td title={title} className={`px-4 py-3 align-middle text-sm text-stone-800 ${className}`}>
      {children}
    </td>
  );
}

/** The client's mark: their logo if they gave one, otherwise initials on their colour. */
export function Mark({ account, size = 'md' }: { account: Account; size?: 'sm' | 'md' | 'lg' }) {
  const cls = size === 'lg' ? 'h-14 w-14 text-lg rounded-2xl' : size === 'md' ? 'h-10 w-10 text-sm rounded-xl' : 'h-8 w-8 text-[11px] rounded-lg';
  const initials = account.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  if (account.brand?.logo_url) return <img src={account.brand.logo_url} alt="" className={`${cls} shrink-0 object-contain ring-1 ring-stone-200`} />;
  return (
    <span className={`${cls} flex shrink-0 items-center justify-center font-bold text-white`} style={{ background: account.brand?.colour || '#1B1B1B' }}>
      {initials}
    </span>
  );
}

export function NewClient({ onClose, onCreated }: { onClose: () => void; onCreated: (a: Account) => void }) {
  const mobile = useIsMobile();
  const [f, setF] = useState({ name: '', trade: '', category: CATEGORIES[0], area: '', contact_name: '', contact_email: '', contact_phone: '', website: '', plan: CLIENT_PLANS[0].id, colour: '#1B1B1B' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    if (f.name.trim().length < 2) return setErr('Give the client a name');
    setBusy(true);
    setErr(null);
    try {
      onCreated(await createAccount(f));
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  const form = (
    <div className="space-y-3">
      <div>
        <p className="text-lg font-bold tracking-tight">New client</p>
        <p className="text-xs text-stone-500">Creates their area, checklist (from the template) and Drive folders. Most clients come in through the link instead.</p>
      </div>
      <input className={input} placeholder="Business name" value={f.name} onChange={set('name')} autoFocus />
      <div className="grid grid-cols-2 gap-2">
        <input className={input} placeholder="What they do (e.g. Roofing)" value={f.trade} onChange={set('trade')} />
        <input className={input} placeholder="Area (e.g. Leeds)" value={f.area} onChange={set('area')} />
      </div>
      <select className={`${select} w-full`} value={f.category} onChange={set('category')}>
        {CATEGORIES.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
      <div className="grid grid-cols-2 gap-2">
        <input className={input} placeholder="Contact name" value={f.contact_name} onChange={set('contact_name')} />
        <input className={input} placeholder="Mobile" inputMode="tel" value={f.contact_phone} onChange={set('contact_phone')} />
      </div>
      <input className={input} placeholder="Email" type="email" value={f.contact_email} onChange={set('contact_email')} />
      <input className={input} placeholder="Website (optional)" value={f.website} onChange={set('website')} />
      <div className="flex gap-2">
        <select className={`${select} min-w-0 flex-1`} value={f.plan} onChange={set('plan')}>
          {pickablePlans().map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <label className="flex h-9 w-12 cursor-pointer items-center justify-center rounded-lg border border-stone-300" title="Brand colour">
          <input type="color" value={f.colour} onChange={set('colour')} className="h-6 w-6 cursor-pointer border-0 bg-transparent p-0" />
        </label>
      </div>
      {err && <p className="text-xs text-red-600">{err}</p>}
      <div className="flex gap-2 pt-1">
        <button onClick={onClose} className={`${btn.secondary} flex-1`}>
          Cancel
        </button>
        <button onClick={() => void submit()} disabled={busy} className={`${btn.primary} flex-1`}>
          {busy ? 'Creating…' : 'Create client'}
        </button>
      </div>
    </div>
  );
  if (mobile)
    return (
      <Sheet onClose={onClose} label="New client">
        <div className="rounded-2xl bg-white p-4">{form}</div>
      </Sheet>
    );
  return (
    <>
      <div className="fixed inset-0 z-30 bg-black/30" onClick={onClose} />
      <div className="pop-in fixed left-1/2 top-1/2 z-40 w-[min(92vw,440px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-5 shadow-2xl">{form}</div>
    </>
  );
}
