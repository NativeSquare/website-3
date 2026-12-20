import { useMemo } from 'react';
import { useStore } from '../lib/store';
import { tally } from '../lib/metrics';
import { gbp, num } from '../lib/format';
import { Card, Label } from './ui';
import { VOCAB } from '../lib/vocab';

/** Month by month: ad spend against leads and new members, so the owner can see what a member costs each month. */
export default function MonthByMonth({ months = 6 }: { months?: number }) {
  const { leads, bookings, members, insights } = useStore();
  const rows = useMemo(() => {
    const now = new Date();
    const out = [];
    for (let i = months - 1; i >= 0; i--) {
      const from = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const to = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      const t = tally({ from: from.getTime(), to: to.getTime() }, leads, bookings, members, insights);
      out.push({ key: `${from.getFullYear()}-${from.getMonth()}`, label: from.toLocaleDateString('en-GB', { month: 'short' }), year: from.getFullYear(), ...t });
    }
    return out;
  }, [leads, bookings, members, insights, months]);
  const maxSpend = Math.max(1, ...rows.map((r) => r.spend));
  const maxNew = Math.max(1, ...rows.map((r) => r.newMembers));
  const totals = rows.reduce((a, r) => ({ spend: a.spend + r.spend, leads: a.leads + r.leads, members: a.members + r.newMembers, mrr: a.mrr + (VOCAB.recurring ? r.mrrAdded : r.mrrAdded + r.oneOffAdded) }), { spend: 0, leads: 0, members: 0, mrr: 0 });
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center justify-between">
        <Label>Month by month · spend vs {VOCAB.newStat.toLowerCase()}</Label>
        <span className="text-xs text-stone-400">last {months} months</span>
      </div>
      <table className="w-full text-xs">
        <thead className="text-left text-[10px] font-semibold uppercase tracking-wide text-stone-400">
          <tr className="h-7">
            <th className="pr-2">Month</th>
            <th className="pr-2">Spend</th>
            <th className="hidden pr-2 text-right sm:table-cell">Leads</th>
            <th className="hidden pr-2 text-right sm:table-cell">Per lead</th>
            <th className="pr-2">{VOCAB.newStat}</th>
            <th className="pr-2 text-right">Per {VOCAB.one}</th>
            <th className="hidden text-right md:table-cell">{VOCAB.recurring ? 'MRR added' : 'Revenue'}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="h-9 border-t border-stone-100">
              <td className="pr-2 font-semibold text-stone-700">
                {r.label}
                <span className="ml-1 font-normal text-stone-400">{String(r.year).slice(2)}</span>
              </td>
              <td className="pr-2">
                <span className="flex items-center gap-2">
                  <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-stone-100 sm:block">
                    <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.round((r.spend / maxSpend) * 100)}%` }} />
                  </span>
                  <span className="tabular-nums">{gbp(r.spend)}</span>
                </span>
              </td>
              <td className="hidden pr-2 text-right tabular-nums sm:table-cell">{num(r.leads)}</td>
              <td className="hidden pr-2 text-right tabular-nums text-stone-500 sm:table-cell">{r.leads && r.spend ? gbp(r.spend / r.leads) : '—'}</td>
              <td className="pr-2">
                <span className="flex items-center gap-2">
                  <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-stone-100 sm:block">
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.round((r.newMembers / maxNew) * 100)}%` }} />
                  </span>
                  <span className="font-medium tabular-nums text-emerald-700">{num(r.newMembers)}</span>
                </span>
              </td>
              <td className="pr-2 text-right font-semibold tabular-nums">{r.newMembers && r.spend ? gbp(r.spend / r.newMembers) : '—'}</td>
              <td className="hidden text-right tabular-nums md:table-cell">{gbp(VOCAB.recurring ? r.mrrAdded : r.mrrAdded + r.oneOffAdded)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="h-9 border-t border-stone-200 font-semibold">
            <td className="pr-2">Total</td>
            <td className="pr-2 tabular-nums">{gbp(totals.spend)}</td>
            <td className="hidden pr-2 text-right tabular-nums sm:table-cell">{num(totals.leads)}</td>
            <td className="hidden pr-2 text-right tabular-nums text-stone-500 sm:table-cell">{totals.leads && totals.spend ? gbp(totals.spend / totals.leads) : '—'}</td>
            <td className="pr-2 tabular-nums text-emerald-700">{num(totals.members)}</td>
            <td className="pr-2 text-right tabular-nums">{totals.members && totals.spend ? gbp(totals.spend / totals.members) : '—'}</td>
            <td className="hidden text-right tabular-nums md:table-cell">{gbp(totals.mrr)}</td>
          </tr>
        </tfoot>
      </table>
      <p className="mt-2 text-[11px] text-stone-400">Spend is Meta ad spend by day. {VOCAB.recurring ? `New ${VOCAB.many.toLowerCase()} are everyone who started that month, from any source.` : `${VOCAB.newStat} counts every ${VOCAB.one} won that month, from any source.`}</p>
    </Card>
  );
}
