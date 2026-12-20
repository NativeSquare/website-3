import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { countsAsClient, type Payment } from '../lib/types';
import { clientDates } from '../lib/readiness';
import { gbp, num } from '../lib/format';
import { Card, Empty, Label, Stat } from './ui';
import { newPayingClients, newTrials, newMrr, threeMonthRevenue, growthByMonth, range, type Period } from '../lib/growth';
import { BRAND } from '../lib/brand';
import { TRIAL } from '../lib/offer';

type GrowthPeriod = '7d' | '30d' | '90d' | 'all';
const PERIOD_PILLS: { key: GrowthPeriod; label: string }[] = [
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: '90d', label: '90 days' },
  { key: 'all', label: 'Lifetime' },
];

function toPeriod(p: GrowthPeriod): Period {
  return p === 'all' ? 'all' : p;
}

function openingLine(trials: number, paying: number, mrr: number, label: string): string {
  const when = label === 'Lifetime' ? 'All time' : `In the ${label.toLowerCase()}`;
  if (trials === 0 && paying === 0) return `${when}, no new ${TRIAL.shortLabel}s or clients.`;
  const parts: string[] = [];
  if (trials > 0) parts.push(`started ${num(trials)} ${TRIAL.shortLabel}${trials !== 1 ? 's' : ''}`);
  if (paying > 0) parts.push(`won ${num(paying)} new client${paying !== 1 ? 's' : ''}${mrr > 0 ? ` (${gbp(mrr)} new MRR)` : ''}`);
  return `${when} we ${parts.join(' and ')}.`;
}

const PERIOD_LABEL: Record<GrowthPeriod, string> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  all: 'Lifetime',
};

export default function GrowthPage({ onNav }: { onNav: (to: string) => void }) {
  const { accounts, payments, isStaff, me } = useStore();
  const [period, setPeriod] = useState<GrowthPeriod>('30d');
  const now = useMemo(() => new Date(), []);

  const realAccounts = useMemo(() => accounts.filter(countsAsClient), [accounts]);
  const realIds = useMemo(() => new Set(realAccounts.map((a) => a.id)), [realAccounts]);
  const realPayments = useMemo(() => payments.filter((p) => realIds.has(p.account_id)), [payments, realIds]);

  const r = useMemo(() => range(toPeriod(period), now), [period, now]);
  const label = PERIOD_LABEL[period];

  const trials = useMemo(() => newTrials(realAccounts, r), [realAccounts, r]);
  const paying = useMemo(() => newPayingClients(realAccounts, r), [realAccounts, r]);
  const mrrAdded = useMemo(() => newMrr(realAccounts, r), [realAccounts, r]);
  const { total: rev3mo, partial: rev3moPartial } = useMemo(
    () => threeMonthRevenue(paying, realPayments, now),
    [paying, realPayments, now],
  );

  // Average months active across all paying clients
  const avgMonthsActive = useMemo(() => {
    const payers = realAccounts.filter((a) => a.status === 'paid' || a.status === 'trial' || a.status === 'trial_ended');
    if (payers.length === 0) return null;
    const payOf = new Map<string, Payment[]>();
    for (const p of realPayments) {
      const list = payOf.get(p.account_id) ?? [];
      list.push(p);
      payOf.set(p.account_id, list);
    }
    const total = payers.reduce((s, a) => {
      const { monthsActive } = clientDates(a, payOf.get(a.id) ?? [], now);
      return s + monthsActive;
    }, 0);
    return total / payers.length;
  }, [realAccounts, realPayments, now]);

  const monthRows = useMemo(() => growthByMonth(realAccounts, realPayments, r, now), [realAccounts, realPayments, r, now]);

  const line = openingLine(trials.length, paying.length, mrrAdded, label);

  // Staff-only guard (after all hooks)
  const canView = isStaff && (me?.platform_role === 'owner' || me?.platform_role === 'ops');
  if (!canView) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-sm text-stone-500">
        <p>{`Growth data is for ${BRAND.name} staff only.`}</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="display text-xl font-bold">Growth</h1>
          <p className="text-xs text-stone-500">{`${BRAND.name}'s own B2B metrics. Demo and test clients excluded.`}</p>
        </div>
        <div className="flex gap-1.5">
          {PERIOD_PILLS.map((p) => (
            <button
              key={p.key}
              onClick={() => setPeriod(p.key)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                period === p.key ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Opening sentence */}
      <p className="text-sm text-stone-700">{line}</p>

      {/* Big numbers */}
      <Card>
        <div className="grid grid-cols-2 gap-px bg-stone-200 sm:grid-cols-3 lg:grid-cols-6">
          <Stat
            label={`${TRIAL.shortLabel}s · ${label}`}
            value={num(trials.length)}
            sub="started in period"
          />
          <Stat
            label={`New clients · ${label}`}
            value={num(paying.length)}
            sub="paid_from in period"
            accent={paying.length > 0}
          />
          <Stat
            label={`New MRR · ${label}`}
            value={mrrAdded > 0 ? gbp(mrrAdded) : '—'}
            sub="from new paying clients"
            accent={mrrAdded > 0}
          />
          <Stat
            label="Avg months active"
            value={avgMonthsActive !== null ? `${avgMonthsActive.toFixed(1)} mo` : '—'}
            sub="all current clients"
          />
          <Stat
            label="First 3 months' revenue"
            value={rev3mo > 0 ? gbp(rev3mo) : '—'}
            sub={rev3moPartial ? 'includes partial months' : paying.length === 0 ? 'no new clients' : 'completed 3 months'}
          />
          <Stat
            label="ROAS"
            value="—"
            sub="no ad account connected"
          />
        </div>
      </Card>

      {/* Ad account placeholder */}
      <Card className="p-4">
        <p className="text-sm font-medium text-stone-700">Ad spend and cost per new client</p>
        <p className="mt-1 text-xs text-stone-500">
          {`Connect ${BRAND.name}'s own ad account in`}{' '}
          <button onClick={() => onNav('/settings')} className="font-medium text-stone-700 underline underline-offset-2 hover:text-stone-900">
            Settings
          </button>{' '}
          to see ad spend and cost per new client.
        </p>
      </Card>

      {/* Funnel */}
      <div className="space-y-2">
        <Label>Acquisition funnel</Label>
        <Card className="p-4">
          <div className="space-y-3">
            {[
              {
                label: 'Leads / enquiries',
                value: null,
                placeholder: `Not tracked yet. Needs: a ${BRAND.name} CRM account to receive our own leads.`,
              },
              {
                label: 'Calls booked',
                value: null,
                placeholder: `Not tracked yet. Needs: booking tracking for ${BRAND.name}'s own calls.`,
              },
              {
                label: `${TRIAL.shortLabel}s · ${label}`,
                value: trials.length,
                placeholder: null,
              },
              {
                label: `New paying clients · ${label}`,
                value: paying.length,
                placeholder: null,
              },
            ].map((step) => (
              <div key={step.label} className="flex items-baseline justify-between gap-4 text-sm">
                <span className="shrink-0 text-xs font-medium text-stone-600">{step.label}</span>
                {step.value !== null ? (
                  <span className="tabular-nums font-semibold text-stone-900">{num(step.value)}</span>
                ) : (
                  <span className="text-right text-xs text-stone-400">{step.placeholder}</span>
                )}
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-stone-400">
            Sales CRM activity is tracked externally. See CRM ↗ in the sidebar.
          </p>
        </Card>
      </div>

      {/* Month-by-month table */}
      <div className="space-y-2">
        <Label>Month by month</Label>
        {monthRows.length === 0 ? (
          <Card>
            <Empty>Not enough data yet.</Empty>
          </Card>
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50">
                    <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-400">Month</th>
                    <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-stone-400">{TRIAL.shortLabel}s</th>
                    <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-stone-400">New clients</th>
                    <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-stone-400">New MRR</th>
                    <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-stone-400">Collected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {monthRows.map((row) => (
                    <tr key={row.month} className="hover:bg-stone-50">
                      <td className="px-4 py-3 font-medium text-stone-900">{row.label}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-stone-700">
                        {row.newTrials > 0 ? num(row.newTrials) : <span className="text-stone-300">—</span>}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-stone-700">
                        {row.newPaying > 0 ? num(row.newPaying) : <span className="text-stone-300">—</span>}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-stone-700">
                        {row.newMrr > 0 ? gbp(row.newMrr) : <span className="text-stone-300">—</span>}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-stone-700">
                        {row.paymentsCollected > 0 ? gbp(row.paymentsCollected) : <span className="text-stone-300">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
