import { useCallback, useEffect, useMemo, useState } from 'react';
import { dismissPayment, loadPaymentLog, matchPayment, useStore, type PaymentLog, type WaitingPayment } from '../lib/store';
import { isClientAccount, moneyOf, paymentKind, PAYMENT_METHODS, type Payment } from '../lib/types';
import { fmtDate, gbp, gbp2, num, relTime } from '../lib/format';
import { btn, Card, Empty, Icon, input, Label, Pill, select, Stat } from './ui';

type Range = 'month' | '90d' | 'year' | 'all';
const RANGES: { key: Range; label: string }[] = [
  { key: 'month', label: 'This month' },
  { key: '90d', label: '90 days' },
  { key: 'year', label: 'This year' },
  { key: 'all', label: 'All time' },
];
const inRange = (iso: string, r: Range, now: Date) => {
  if (r === 'all') return true;
  const d = new Date(iso);
  if (r === 'month') return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  if (r === 'year') return d.getFullYear() === now.getFullYear();
  return d.getTime() >= now.getTime() - 90 * 86400000;
};
const methodLabel = (k: string) => PAYMENT_METHODS.find((x) => x.key === k)?.label ?? k;

/** Every payment in one list. Stripe payments arrive by themselves and land on the client whose email or Stripe customer they match;
 *  one that matches nobody waits at the top until you pick the client (the payer is then remembered). */
export default function PaymentsPage({ onNav }: { onNav: (to: string) => void }) {
  const { accounts, payments } = useStore();
  const [log, setLog] = useState<PaymentLog | null>(null);
  const [busy, setBusy] = useState<string | null>('load');
  const [range, setRange] = useState<Range>('month');
  const [client, setClient] = useState('');
  const [q, setQ] = useState('');
  const [showIgnored, setShowIgnored] = useState(false);
  const [shown, setShown] = useState(100);
  const now = useMemo(() => new Date(), []);

  const load = useCallback(async (refresh = false) => {
    setBusy(refresh ? 'sync' : 'load');
    const r = await loadPaymentLog(refresh);
    if (r) setLog(r);
    setBusy(null);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const clients = useMemo(() => accounts.filter(isClientAccount).sort((a, b) => a.name.localeCompare(b.name)), [accounts]);
  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const realIds = useMemo(() => new Set(accounts.filter((a) => isClientAccount(a) && !a.is_demo && !a.is_test).map((a) => a.id)), [accounts]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return payments
      .filter((p) => inRange(p.paid_at, range, now))
      .filter((p) => !client || p.account_id === client)
      .filter((p) => !needle || `${byId.get(p.account_id)?.name ?? ''} ${p.description ?? ''} ${p.stripe_ref ?? ''}`.toLowerCase().includes(needle));
  }, [payments, range, client, q, byId, now]);
  // Headline money leaves demo and test clients out, the same as Reports.
  const all = useMemo(() => moneyOf(payments.filter((p) => realIds.has(p.account_id)), now), [payments, realIds, now]);
  const view = useMemo(() => moneyOf(rows.filter((p) => realIds.has(p.account_id)), now), [rows, realIds, now]);
  const waiting = log?.waiting ?? [];
  const waitingPence = waiting.reduce((s, w) => s + w.amount_pence, 0);

  const match = async (w: WaitingPayment, accountId: string) => {
    if (!accountId) return;
    setBusy(w.stripe_ref);
    if (await matchPayment(w.stripe_ref, accountId)) await load();
    setBusy(null);
  };
  const dismiss = async (w: WaitingPayment, restore = false) => {
    setBusy(w.stripe_ref);
    if (await dismissPayment(w.stripe_ref, restore)) await load();
    setBusy(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-stone-900">Payments</h1>
          <p className="text-xs text-stone-500">
            {log?.stripe
              ? `Stripe${log.mode === 'test' ? ' (test mode)' : ''} · read ${log.synced_at ? relTime(log.synced_at) : 'never'}${log.partial ? ' · more to read, sync again' : ''}`
              : 'Every payment from every client, in one list.'}
          </p>
        </div>
        {log?.stripe && (
          <button onClick={() => void load(true)} disabled={!!busy} className={btn.secondary} title="Read every payment from Stripe again">
            <Icon name="refresh" className={`h-4 w-4 ${busy === 'sync' ? 'animate-spin' : ''}`} /> Sync from Stripe
          </button>
        )}
      </div>

      {log && !log.stripe && (
        <Card className="p-4">
          <p className="text-sm font-semibold text-stone-900">Connect Stripe to fill this in by itself</p>
          <p className="mt-1 text-sm text-stone-600">
            With Stripe connected, every payment shows up here and lands on the right client. Until then, payments you type into a client's Money tab appear below.
          </p>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-stone-600">
            <li>In Stripe: Developers → API keys → copy the Secret key.</li>
            <li>Save it as <code className="rounded bg-stone-100 px-1">STRIPE_SECRET_KEY</code> in the app's settings on Vercel, then redeploy.</li>
            <li>Come back here and press Sync from Stripe.</li>
          </ol>
          <p className="mt-3 text-xs text-stone-500">Using Claude? Say "connect Stripe" in your project folder and it walks you through it.</p>
          <button onClick={() => onNav('/settings')} className={`${btn.secondary} mt-3`}>Open Settings</button>
        </Card>
      )}
      {log?.setup && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{log.setup}</p>}
      {log?.syncError && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">Could not read Stripe just now: {log.syncError}. Showing the last copy.</p>}

      <Card>
        <div className="grid grid-cols-2 gap-px bg-stone-200 sm:grid-cols-4">
          <Stat label="Collected · this month" value={gbp(all.month)} accent={all.month > 0} />
          <Stat label="Collected · all time" value={gbp(all.total)} sub={`${num(all.count)} payments`} />
          <Stat label="Needs a client" value={num(waiting.length)} sub={waiting.length ? `${gbp(waitingPence / 100)} not on a client yet` : 'Everything is matched'} />
          <Stat label="Failed" value={num(all.failed)} sub={all.failed ? 'Chase these' : 'None'} />
        </div>
      </Card>

      {waiting.length > 0 && (
        <div className="space-y-2">
          <Label>Needs a client · {num(waiting.length)}</Label>
          <p className="text-xs text-stone-500">Stripe took these but the payer's email matches no client. Pick the client once and that payer is remembered.</p>
          <Card>
            <ul className="divide-y divide-stone-100">
              {waiting.map((w) => (
                <WaitingRow key={w.stripe_ref} w={w} clients={clients} busy={busy === w.stripe_ref} onMatch={(id) => void match(w, id)} onDismiss={() => void dismiss(w)} />
              ))}
            </ul>
          </Card>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label>Payment log · {num(rows.length)}{rows.length ? ` · ${gbp(view.total)}` : ''}</Label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1.5">
              {RANGES.map((r) => (
                <button key={r.key} onClick={() => { setRange(r.key); setShown(100); }} className={`rounded-full px-3 py-1 text-xs font-medium transition ${range === r.key ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'}`}>
                  {r.label}
                </button>
              ))}
            </div>
            <select value={client} onChange={(e) => setClient(e.target.value)} className={select} aria-label="Client">
              <option value="">All clients</option>
              {clients.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className={`${input} h-9 w-40`} />
          </div>
        </div>
        {rows.length === 0 ? (
          <Empty>{busy === 'load' ? 'Loading payments…' : 'No payments in this view yet.'}</Empty>
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-stone-100 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Client</th>
                  <th className="px-4 py-2.5">For</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-50">
                {rows.slice(0, shown).map((p) => <LogRow key={p.id} p={p} name={byId.get(p.account_id)?.name ?? 'Unknown client'} onOpen={() => { const a = byId.get(p.account_id); if (a) onNav(`/clients/${a.slug}`); }} />)}
              </tbody>
            </table>
            {rows.length > shown && (
              <button onClick={() => setShown((n) => n + 200)} className="w-full border-t border-stone-100 px-4 py-2.5 text-xs font-medium text-stone-500 hover:bg-stone-50">
                Show more · {num(rows.length - shown)} left
              </button>
            )}
          </Card>
        )}
      </div>

      {(log?.ignored.length ?? 0) > 0 && (
        <div className="space-y-2">
          <button onClick={() => setShowIgnored((v) => !v)} className={btn.ghost}>
            <Icon name="chevron" className={`h-3.5 w-3.5 transition ${showIgnored ? 'rotate-90' : ''}`} /> Not client payments · {num(log!.ignored.length)}
          </button>
          {showIgnored && (
            <Card>
              <ul className="divide-y divide-stone-100">
                {log!.ignored.map((w) => (
                  <li key={w.stripe_ref} className="flex items-center gap-3 px-4 py-2 text-sm text-stone-500">
                    <span className="w-24 shrink-0 text-xs">{fmtDate(w.paid_at)}</span>
                    <span className="min-w-0 flex-1 truncate">{w.payer_name ?? w.payer_email ?? 'Unknown payer'}{w.description ? ` · ${w.description}` : ''}</span>
                    <span className="tabular-nums">{gbp2(w.amount_pence / 100)}</span>
                    <button onClick={() => void dismiss(w, true)} disabled={busy === w.stripe_ref} className={btn.ghost}>Put back</button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

function WaitingRow({ w, clients, busy, onMatch, onDismiss }: { w: WaitingPayment; clients: { id: string; name: string }[]; busy: boolean; onMatch: (accountId: string) => void; onDismiss: () => void }) {
  const [pick, setPick] = useState('');
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sm">
      <span className="w-24 shrink-0 text-xs text-stone-500">{fmtDate(w.paid_at)}</span>
      <span className="min-w-0 flex-1 basis-48">
        <span className="block truncate font-medium text-stone-900">{w.payer_name ?? w.payer_email ?? 'Unknown payer'}</span>
        <span className="block truncate text-xs text-stone-500">
          {[w.payer_name ? w.payer_email : null, w.description].filter(Boolean).join(' · ') || 'No details from Stripe'}
          {w.receipt && <> · <a href={w.receipt} target="_blank" rel="noreferrer" className="underline hover:text-stone-900">receipt</a></>}
        </span>
      </span>
      {w.refunded && <Pill cls="bg-red-50 text-red-800 ring-red-200">Refunded</Pill>}
      <span className="w-20 shrink-0 text-right font-semibold tabular-nums text-stone-900">{gbp2(w.amount_pence / 100)}</span>
      <span className="flex items-center gap-1.5">
        <select value={pick} onChange={(e) => setPick(e.target.value)} className={`${select} max-w-[11rem]`} aria-label="Client for this payment">
          <option value="">Pick the client…</option>
          {clients.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <button onClick={() => onMatch(pick)} disabled={!pick || busy} className={btn.dark}>{busy ? 'Saving…' : 'Match'}</button>
        <button onClick={onDismiss} disabled={busy} className={btn.ghost} title="Hide it: this money is not from a client">Not a client</button>
      </span>
    </li>
  );
}

function LogRow({ p, name, onOpen }: { p: Payment; name: string; onOpen: () => void }) {
  const k = paymentKind(p.kind);
  return (
    <tr className="hover:bg-stone-50">
      <td className="whitespace-nowrap px-4 py-2.5 text-xs text-stone-500">{fmtDate(p.paid_at)}</td>
      <td className="px-4 py-2.5">
        <button onClick={onOpen} className="max-w-[14rem] truncate text-left font-medium text-stone-900 hover:underline">{name}</button>
      </td>
      <td className="max-w-[18rem] truncate px-4 py-2.5 text-stone-600">
        {p.description ?? k.label}
        <span className="text-stone-400"> · {methodLabel(p.method)}</span>
      </td>
      <td className="whitespace-nowrap px-4 py-2.5">
        <Pill cls={k.pill}>{k.label}</Pill>
        {p.status === 'failed' && <span className="ml-1"><Pill cls="bg-red-50 text-red-800 ring-red-200">Failed</Pill></span>}
      </td>
      <td className={`whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums ${p.kind === 'refund' ? 'text-red-600' : p.status === 'failed' ? 'text-stone-400 line-through' : 'text-stone-900'}`}>
        {p.kind === 'refund' ? '−' : ''}{gbp2(p.amount_pence / 100)}
      </td>
    </tr>
  );
}
