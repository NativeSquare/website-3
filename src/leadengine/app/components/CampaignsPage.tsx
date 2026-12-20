import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { isClientAccount, type Account, type AccountStats } from '../lib/types';
import { readinessFromStats, displayStage, STAGE, type Stage } from '../lib/readiness';
import { gbp, num } from '../lib/format';
import { Card, Empty } from './ui';

type CampaignChip = 'all' | 'in_build' | 'ready' | 'live' | 'paused' | 'attention';
const CHIPS: { key: CampaignChip; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'in_build', label: 'In build' },
  { key: 'ready', label: 'Ready to launch' },
  { key: 'live', label: 'Live' },
  { key: 'paused', label: 'Paused' },
  { key: 'attention', label: 'Needs attention' },
];

type RowData = {
  account: Account;
  stage: Stage;
  stat: AccountStats | undefined;
  spend30: number;
  leads30: number;
  cpl30: number | null;
  targetCpl: number;
  attentionFlag: string | null;
};

function stageToChip(stage: Stage, stat: AccountStats | undefined): CampaignChip {
  if (stage === 'paused' || stage === 'churned') return 'paused';
  if (stage === 'paid' || stage === 'live') {
    // Paused campaign
    const liveAds = stat?.live_ads ?? 0;
    if (liveAds === 0 && (stage === 'live' || stage === 'paid')) return 'paused';
    return 'live';
  }
  if (stage === 'ready') return 'ready';
  return 'in_build';
}

function attentionFor(stage: Stage, account: Account, stat: AccountStats | undefined): string | null {
  if (account.health === 'risk') return 'At risk — check results';
  if (account.health === 'watch') return 'Worth watching';
  if (stage === 'ready') return 'Ready to launch — waiting for go-ahead';
  if (stage === 'live' || stage === 'paid') {
    const last = stat?.last_lead_at ? Date.now() - new Date(stat.last_lead_at).getTime() : null;
    if (last !== null && last > 3 * 86400000) return `No lead for ${Math.floor(last / 86400000)} days`;
    if (!stat?.last_lead_at && stat?.live_ads && stat.live_ads > 0) return 'Live ads, no lead yet';
  }
  return null;
}

export default function CampaignsPage({ onNav }: { onNav: (to: string) => void }) {
  const { accounts, stats, allSteps, payments, targetCpl } = useStore();
  const [chip, setChip] = useState<CampaignChip>('all');
  const [showTest, setShowTest] = useState(false);

  const statOf = useMemo(() => new Map(stats.map((s) => [s.account_id, s])), [stats]);
  const stepsOf = useMemo(() => {
    const m = new Map<string, typeof allSteps>();
    for (const s of allSteps) {
      const list = m.get(s.account_id) ?? [];
      list.push(s);
      m.set(s.account_id, list);
    }
    return m;
  }, [allSteps]);
  const payOf = useMemo(() => {
    const m = new Map<string, typeof payments>();
    for (const p of payments) {
      const list = m.get(p.account_id) ?? [];
      list.push(p);
      m.set(p.account_id, list);
    }
    return m;
  }, [payments]);

  const rows = useMemo<RowData[]>(() => {
    return accounts
      .filter((a) => isClientAccount(a) && (showTest ? true : !a.is_test))
      .map((a) => {
        const stat = statOf.get(a.id);
        const steps = stepsOf.get(a.id) ?? [];
        const pay = payOf.get(a.id) ?? [];
        const r = readinessFromStats(a, steps, stat, pay);
        const stage = displayStage(a, r);
        const spend30 = stat?.spend_30d ?? 0;
        const leads30 = stat?.leads_30d ?? 0;
        const adLeads30 = stat?.ad_leads_30d ?? 0;
        const cpl30: number | null = spend30 > 0 && adLeads30 > 0 ? spend30 / adLeads30 : null;
        const clientTarget = a.target_cpl_gbp != null && Number(a.target_cpl_gbp) > 0 ? Number(a.target_cpl_gbp) : targetCpl;
        const attentionFlag = attentionFor(stage, a, stat);
        return { account: a, stage, stat, spend30, leads30, cpl30, targetCpl: clientTarget, attentionFlag };
      });
  }, [accounts, statOf, stepsOf, payOf, showTest, targetCpl]);

  const filtered = useMemo(() => {
    if (chip === 'all') return rows;
    if (chip === 'attention') return rows.filter((r) => r.attentionFlag !== null);
    return rows.filter((r) => stageToChip(r.stage, r.stat) === chip);
  }, [rows, chip]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="display text-xl font-bold">Campaigns</h1>
          <p className="text-xs text-stone-500">{num(filtered.length)} client{filtered.length !== 1 ? 's' : ''} in view</p>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-stone-500">
          <input
            type="checkbox"
            className="rounded border-stone-300"
            checked={showTest}
            onChange={(e) => setShowTest(e.target.checked)}
          />
          Show test clients
        </label>
      </div>

      {/* Chips */}
      <div className="flex flex-wrap gap-1.5">
        {CHIPS.map((c) => {
          const count = c.key === 'all'
            ? rows.length
            : c.key === 'attention'
            ? rows.filter((r) => r.attentionFlag !== null).length
            : rows.filter((r) => stageToChip(r.stage, r.stat) === c.key).length;
          return (
            <button
              key={c.key}
              onClick={() => setChip(c.key)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                chip === c.key
                  ? 'bg-stone-900 text-white'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
            >
              {c.label}
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${chip === c.key ? 'bg-white/20' : 'bg-stone-200 text-stone-500'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Table */}
      <Card>
        {filtered.length === 0 ? (
          <Empty>No clients match this filter.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50">
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-400">Client</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-400">Stage</th>
                  <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-stone-400">Spend · 30d</th>
                  <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-stone-400">Leads · 30d</th>
                  <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-stone-400">CPL · 30d</th>
                  <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-stone-400">Target CPL</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-400">Attention</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filtered.map(({ account: a, stage, spend30, leads30, cpl30, targetCpl: tCpl, attentionFlag }) => {
                  const stageMeta = STAGE[stage];
                  const cplOver = cpl30 !== null && cpl30 > tCpl;
                  return (
                    <tr
                      key={a.id}
                      className="cursor-pointer hover:bg-stone-50"
                      onClick={() => onNav('/clients/' + a.slug + '/campaign')}
                    >
                      <td className="px-4 py-3">
                        <span className="font-medium text-stone-900">{a.name}</span>
                        {a.area ? <span className="ml-1.5 text-xs text-stone-400">{a.area}</span> : null}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${stageMeta.pill}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${stageMeta.dot}`} />
                          {stageMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-stone-700">
                        {spend30 > 0 ? gbp(spend30) : <span className="text-stone-300">—</span>}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-stone-700">
                        {leads30 > 0 ? num(leads30) : <span className="text-stone-300">—</span>}
                      </td>
                      <td className={`px-4 py-3 text-right tabular-nums font-medium ${cplOver ? 'text-red-600' : cpl30 !== null ? 'text-stone-800' : ''}`}>
                        {cpl30 !== null ? gbp(cpl30) : <span className="text-stone-300">—</span>}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-stone-500">
                        {gbp(tCpl)}
                      </td>
                      <td className="px-4 py-3">
                        {attentionFlag ? (
                          <span className="text-xs text-amber-700">{attentionFlag}</span>
                        ) : (
                          <span className="text-xs text-stone-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <p className="text-xs text-stone-400">
        Change log — available after migration 0011.
      </p>
    </div>
  );
}
