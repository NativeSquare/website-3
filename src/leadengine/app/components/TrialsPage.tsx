import { useMemo, useState } from 'react';
import { extendTrial, setAccountStatus, useStore } from '../lib/store';
import { ACCOUNT_STATUS, trialInfo, type Account } from '../lib/types';
import { fmtDay, gbp, gbp2, num } from '../lib/format';
import { Icon, btn } from './ui';
import { Mark } from './ClientsPage';

/** Test Drive rows for Home: where each £1 week is, what it has produced, and (full mode) the decision buttons.
 *  The separate Test Drives page went on 18 Nov 2026 (Sam: every client starts with a Test Drive, so it is a pill on Clients, not a board). */
export function TrialRows({ accounts, onNav, compact }: { accounts: Account[]; onNav: (to: string) => void; compact?: boolean }) {
  const { stats } = useStore();
  const statOf = useMemo(() => new Map(stats.map((s) => [s.account_id, s])), [stats]);
  const [busy, setBusy] = useState<string | null>(null);
  const rows = accounts.map((a) => ({ a, s: statOf.get(a.id), t: trialInfo(a) })).sort((x, y) => (x.t?.ends ?? '').localeCompare(y.t?.ends ?? ''));
  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };
  const churn = async (a: Account) => {
    const reason = window.prompt(`Why is ${a.name} not continuing?`);
    if (reason === null) return;
    await setAccountStatus(a.id, 'churned', reason || undefined);
  };
  return (
    <ul className="divide-y divide-stone-100">
      {rows.map(({ a, s, t }) => {
        const st = ACCOUNT_STATUS[a.status];
        const cpl = s && s.leads_7d ? s.spend_7d / s.leads_7d : null;
        return (
          <li key={a.id} className="grid gap-3 px-4 py-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_repeat(4,76px)_auto] lg:items-center">
            <button onClick={() => onNav(`/clients/${a.slug}`)} className="flex min-w-0 items-center gap-3 text-left">
              <Mark account={a} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-stone-900">{a.name}</span>
                <span className="block truncate text-xs text-stone-500">{[a.trade, a.area].filter(Boolean).join(' · ') || a.category || ''}</span>
              </span>
            </button>
            <div>
              {t ? (
                <>
                  <div className="flex items-center justify-between text-[11px] text-stone-500">
                    <span className="font-semibold text-stone-700">{t.over ? 'Finished' : `Day ${t.day} of ${t.total}`}</span>
                    <span>{t.over ? `ended ${fmtDay(t.ends)}` : `ends ${fmtDay(t.ends)}`}</span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
                    <div className={`h-full rounded-full ${st.bar}`} style={{ width: `${t.pct}%` }} />
                  </div>
                </>
              ) : (
                <span className="text-xs text-stone-400">No start date</span>
              )}
            </div>
            <Num label="Leads" v={num(s?.leads_7d ?? 0)} />
            <Num label="Booked" v={num(s?.booked_7d ?? 0)} />
            <Num label="Spend" v={gbp(s?.spend_7d ?? 0)} />
            <Num label="CPL" v={cpl === null ? '—' : gbp2(cpl)} />
            {compact ? (
              <button onClick={() => onNav(`/clients/${a.slug}`)} className={`${btn.ghost} lg:justify-self-end`}>
                Open <Icon name="right" className="h-3 w-3" />
              </button>
            ) : (
              <div className="flex flex-wrap gap-1.5 lg:justify-end">
                <button disabled={busy === a.id} onClick={() => void act(a.id, () => setAccountStatus(a.id, 'paid'))} className={`${btn.primary} h-8 px-2.5 text-xs`}>
                  Convert to paid
                </button>
                <button disabled={busy === a.id} onClick={() => void act(a.id, () => extendTrial(a.id, 7))} className={`${btn.secondary} h-8 px-2.5 text-xs`}>
                  +7 days
                </button>
                <button disabled={busy === a.id} onClick={() => void act(a.id, () => churn(a))} className={`${btn.secondary} h-8 px-2.5 text-xs text-red-600`}>
                  Not continuing
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
function Num({ label, v }: { label: string; v: string }) {
  return (
    <div className="lg:text-right">
      <p className="text-sm font-semibold tabular-nums text-stone-900">{v}</p>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-400">{label} · 7d</p>
    </div>
  );
}
