/**
 * /ads — The staff ads manager.
 *
 * URL: /ads                       → all-clients table, with the columns you pick (remembered in this browser)
 * URL: /ads?client=<slug>         → per-client ad cards / table (loads that client's data via selectAccount)
 *
 * Client selector lives in a left column on desktop, a dropdown on mobile.
 */
import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { HEALTH, countsAsClient, type Account, type AccountHealth, type AccountStats } from '../lib/types';
import { STAGE, readinessFromStats, displayStage, type Stage } from '../lib/readiness';
import { healthFor } from '../lib/health';
import { leadEngineMrr } from '../lib/metrics';
import { fmtDate, gbp, gbp2, num, relTime } from '../lib/format';
import { loadCols, saveCols } from '../lib/ad-columns';
import { Card, Icon } from './ui';
import { Mark } from './ClientsPage';
import ClientAdsView from './ClientAdsView';
import ColumnPicker from './ColumnPicker';

type ClientChip = 'all' | 'live' | 'in-build' | 'paused' | 'attention';
const CLIENT_CHIPS: { key: ClientChip; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'live', label: 'Live' },
  { key: 'in-build', label: 'In build' },
  { key: 'paused', label: 'Paused' },
  { key: 'attention', label: 'Needs attention' },
];

type ClientRow = {
  account: Account;
  stat: AccountStats | undefined;
  stage: Stage;
  liveAds: number;
  spend30: number;
  leads30: number;
  cpl30: number | null;
  clientTarget: number;
  health: AccountHealth | null;
  mrr: number;
  needsAttention: boolean;
};

/** Columns for the all-clients table. Numbers sort as numbers, words as words. */
type ClientCol = { key: string; label: string; short: string; group: 'ads' | 'leads' | 'cost' | 'business'; hint: string; value: (r: ClientRow) => number | string | null; fmt: (v: number | string | null, r: ClientRow) => string; cls?: (v: number | string | null, r: ClientRow) => string };
const dash = '—';
const n0 = (v: number | string | null) => (v === null || v === '' ? dash : num(Number(v)));
const CLIENT_COLS: ClientCol[] = [
  { key: 'live_ads', label: 'Live ads', short: 'Live ads', group: 'ads', hint: 'Ads running right now', value: (r) => r.liveAds, fmt: (v) => (Number(v) > 0 ? `${num(Number(v))} live` : dash), cls: (v) => (Number(v) > 0 ? 'text-emerald-700 font-semibold' : '') },
  { key: 'spend_30d', label: 'Spend · 30 days', short: 'Spend 30d', group: 'ads', hint: 'Ad spend in the last 30 days', value: (r) => r.spend30, fmt: (v) => (Number(v) > 0 ? gbp(Number(v)) : dash) },
  { key: 'spend_7d', label: 'Spend · 7 days', short: 'Spend 7d', group: 'ads', hint: 'Ad spend in the last 7 days', value: (r) => r.stat?.spend_7d ?? 0, fmt: (v) => (Number(v) > 0 ? gbp(Number(v)) : dash) },
  { key: 'leads_30d', label: 'Ad leads · 30 days', short: 'Leads 30d', group: 'leads', hint: 'Leads from Meta ads in the last 30 days', value: (r) => r.leads30, fmt: n0 },
  { key: 'all_leads_30d', label: 'All leads · 30 days', short: 'All leads', group: 'leads', hint: 'Every lead, any source, last 30 days', value: (r) => r.stat?.leads_30d ?? 0, fmt: n0 },
  { key: 'leads_7d', label: 'Leads · 7 days', short: 'Leads 7d', group: 'leads', hint: 'Leads in the last 7 days', value: (r) => r.stat?.leads_7d ?? 0, fmt: n0 },
  { key: 'booked_30d', label: 'Booked · 30 days', short: 'Booked', group: 'leads', hint: 'Leads with a booking, last 30 days', value: (r) => r.stat?.booked_30d ?? 0, fmt: n0 },
  { key: 'last_lead', label: 'Last lead', short: 'Last lead', group: 'leads', hint: 'When the newest lead came in', value: (r) => r.stat?.last_lead_at ?? null, fmt: (v) => (v ? relTime(String(v)) : dash) },
  { key: 'cpl_30d', label: 'Cost per lead · 30 days', short: 'CPL 30d', group: 'cost', hint: 'Spend ÷ ad leads, last 30 days', value: (r) => r.cpl30, fmt: (v) => (v === null ? dash : gbp2(Number(v))), cls: (v, r) => (v !== null && Number(v) > r.clientTarget ? 'text-red-600 font-semibold' : v !== null ? 'text-stone-800 font-medium' : '') },
  { key: 'target', label: 'Target CPL', short: 'Target', group: 'cost', hint: "This client's target (or the default)", value: (r) => r.clientTarget, fmt: (v) => gbp(Number(v)), cls: () => 'text-stone-400 text-xs' },
  { key: 'mrr', label: 'MRR', short: 'MRR', group: 'business', hint: 'What they pay a month', value: (r) => r.mrr, fmt: (v) => (Number(v) > 0 ? gbp(Number(v)) : dash) },
  { key: 'stage', label: 'Stage', short: 'Stage', group: 'business', hint: 'Onboarding, ready, live, paid, paused, churned', value: (r) => STAGE[r.stage].label, fmt: (v) => String(v ?? dash), cls: () => 'text-xs text-stone-600' },
  { key: 'health', label: 'Health', short: 'Health', group: 'business', hint: 'The health pill', value: (r) => (r.health ? HEALTH[r.health].label : null), fmt: (v, r) => (v ? String(v) : r.liveAds ? dash : 'No live ads'), cls: (_v, r) => (r.health === 'risk' ? 'text-red-600 font-medium' : r.health === 'watch' ? 'text-amber-600 font-medium' : r.health ? 'text-emerald-700' : 'text-stone-300 text-xs') },
  { key: 'go_live', label: 'Live since', short: 'Live since', group: 'business', hint: 'When the ads first went live', value: (r) => r.account.go_live_at ?? r.account.trial_starts_at ?? null, fmt: (v) => (v ? fmtDate(String(v)) : dash) },
];
const CLIENT_GROUPS = [{ key: 'ads', label: 'Ads' }, { key: 'leads', label: 'Leads' }, { key: 'cost', label: 'Costs' }, { key: 'business', label: 'Client' }];
const DEFAULT_CLIENT_COLS = ['live_ads', 'spend_30d', 'leads_30d', 'cpl_30d', 'target', 'health'];
const clientColByKey = (k: string) => CLIENT_COLS.find((c) => c.key === k);

export default function AdsManagerPage({ onNav }: { onNav: (to: string) => void }) {
  const { accounts, stats, allSteps, payments, account, targetCpl } = useStore();
  const [clientChip, setClientChip] = useState<ClientChip>('all');
  const [clientSearch, setClientSearch] = useState('');
  const [sortCol, setSortCol] = useState<string>('spend_30d');
  const [sortAsc, setSortAsc] = useState(false);
  const [cols, setCols] = useState<string[]>(() => loadCols('all-clients', DEFAULT_CLIENT_COLS).filter(clientColByKey));

  const statOf = useMemo(() => new Map(stats.map((s) => [s.account_id, s])), [stats]);
  const stepsOf = useMemo(() => {
    const m = new Map<string, typeof allSteps>();
    for (const s of allSteps) m.set(s.account_id, [...(m.get(s.account_id) ?? []), s]);
    return m;
  }, [allSteps]);
  const payOf = useMemo(() => {
    const m = new Map<string, typeof payments>();
    for (const p of payments) m.set(p.account_id, [...(m.get(p.account_id) ?? []), p]);
    return m;
  }, [payments]);

  const clientRows = useMemo<ClientRow[]>(() => {
    return accounts
      .filter((a) => countsAsClient(a) && !a.is_test)
      .map((a) => {
        const stat = statOf.get(a.id);
        const r = readinessFromStats(a, stepsOf.get(a.id) ?? [], stat, payOf.get(a.id) ?? []);
        const stage = displayStage(a, r);
        const h = healthFor(a, stage, stat, targetCpl);
        const spend30 = stat?.spend_30d ?? 0;
        const leads30 = stat?.ad_leads_30d ?? 0;
        const cpl30 = spend30 > 0 && leads30 > 0 ? spend30 / leads30 : null;
        const clientTarget = a.target_cpl_gbp && Number(a.target_cpl_gbp) > 0 ? Number(a.target_cpl_gbp) : targetCpl;
        return { account: a, stat, stage, liveAds: stat?.live_ads ?? 0, spend30, leads30, cpl30, clientTarget, health: h.level, mrr: leadEngineMrr(a).mrr, needsAttention: h.level === 'risk' || h.level === 'watch' };
      });
  }, [accounts, statOf, stepsOf, payOf, targetCpl]);

  const sidebarClients = useMemo(() => clientRows.filter((r) => {
    const q = clientSearch.toLowerCase();
    if (q && !r.account.name.toLowerCase().includes(q)) return false;
    if (clientChip === 'live') return ['trial', 'trial_ended', 'paid'].includes(r.account.status);
    if (clientChip === 'in-build') return r.account.status === 'onboarding';
    if (clientChip === 'paused') return r.account.status === 'paused';
    if (clientChip === 'attention') return r.needsAttention;
    return true;
  }), [clientRows, clientSearch, clientChip]);

  const defs = useMemo(() => cols.map(clientColByKey).filter((c): c is ClientCol => !!c), [cols]);
  const tableRows = useMemo(() => {
    const col = clientColByKey(sortCol);
    if (!col) return clientRows;
    return [...clientRows].sort((a, b) => {
      const x = col.value(a), y = col.value(b);
      let diff = 0;
      if (x === null && y === null) diff = 0;
      else if (x === null) diff = 1;
      else if (y === null) diff = -1;
      else if (typeof x === 'number' && typeof y === 'number') diff = x - y;
      else diff = String(x).localeCompare(String(y));
      return sortAsc ? diff : -diff;
    });
  }, [clientRows, sortCol, sortAsc]);
  const toggleSort = (key: string) => {
    if (sortCol === key) setSortAsc(!sortAsc);
    else { setSortCol(key); setSortAsc(false); }
  };

  const selectedSlug = account?.slug ?? null;
  const isClientView = selectedSlug !== null;

  return (
    <div className="flex gap-4">
      {/* Left: client selector */}
      <aside className="hidden w-52 shrink-0 md:block">
        <div className="sticky top-20 space-y-2">
          <div className="relative">
            <Icon name="search" className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
            <input type="search" value={clientSearch} onChange={(e) => setClientSearch(e.target.value)} placeholder="Search clients…" className="w-full rounded-lg border border-stone-200 bg-white py-2 pl-8 pr-3 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-brand/30" />
          </div>
          <div className="flex flex-wrap gap-1">
            {CLIENT_CHIPS.map((c) => (
              <button key={c.key} onClick={() => setClientChip(c.key)} className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${clientChip === c.key ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-500 hover:bg-stone-200'}`}>{c.label}</button>
            ))}
          </div>
          <nav className="max-h-[calc(100dvh-14rem)] space-y-0.5 overflow-y-auto">
            <button onClick={() => onNav('/ads')} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${!selectedSlug ? 'bg-ink text-white' : 'text-stone-600 hover:bg-stone-100'}`}>
              <Icon name="layers" className="h-3.5 w-3.5" /> All clients
            </button>
            {sidebarClients.map((r) => (
              <button key={r.account.id} onClick={() => onNav(`/ads?client=${r.account.slug}`)} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${selectedSlug === r.account.slug ? 'bg-ink text-white' : 'text-stone-700 hover:bg-stone-100'}`}>
                <Mark account={r.account} size="sm" />
                <span className="min-w-0 flex-1 truncate font-medium">{r.account.name}</span>
                {r.liveAds > 0 && <span className={`shrink-0 rounded-full px-1.5 text-[10px] font-semibold tabular-nums ${selectedSlug === r.account.slug ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-700'}`}>{r.liveAds}</span>}
              </button>
            ))}
            {sidebarClients.length === 0 && <p className="px-3 py-4 text-[11px] text-stone-400">No clients match.</p>}
          </nav>
        </div>
      </aside>

      {/* Main content */}
      <div className="min-w-0 flex-1 space-y-4">
        <div className="md:hidden">
          <select value={selectedSlug ?? ''} onChange={(e) => { const v = e.target.value; onNav(v ? `/ads?client=${v}` : '/ads'); }} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-brand/30">
            <option value="">All clients</option>
            {clientRows.map((r) => <option key={r.account.id} value={r.account.slug}>{r.account.name}{r.liveAds > 0 ? ` (${r.liveAds} live)` : ''}</option>)}
          </select>
        </div>

        {isClientView ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <button onClick={() => onNav('/ads')} className="text-xs text-stone-400 hover:text-stone-700">← All clients</button>
              <span className="text-stone-200">/</span>
              <div className="flex items-center gap-2">
                <Mark account={account!} size="sm" />
                <span className="text-sm font-semibold text-stone-900">{account!.name}</span>
              </div>
              <button onClick={() => onNav(`/clients/${account!.slug}/campaign?view=ads`)} className="ml-auto text-xs text-stone-400 hover:text-stone-700">Open campaign tab ↗</button>
            </div>
            <ClientAdsView onNav={onNav} />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h1 className="display text-xl font-bold">Ads</h1>
                <p className="text-xs text-stone-500">{num(tableRows.length)} client{tableRows.length !== 1 ? 's' : ''} · click a client for their ads · click a heading to sort</p>
              </div>
              <ColumnPicker value={cols} onChange={(c) => { setCols(c); saveCols('all-clients', c); }} defaults={DEFAULT_CLIENT_COLS} columns={CLIENT_COLS} groups={CLIENT_GROUPS} />
            </div>
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50">
                      <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-400">Client</th>
                      {defs.map((c) => (
                        <th key={c.key} title={c.hint} className="whitespace-nowrap px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                          <button onClick={() => toggleSort(c.key)} className="inline-flex items-center gap-0.5 hover:text-stone-700">
                            {c.short}
                            {sortCol === c.key && <span className="text-stone-500">{sortAsc ? '↑' : '↓'}</span>}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {tableRows.map((r) => (
                      <tr key={r.account.id} className="cursor-pointer hover:bg-stone-50" onClick={() => onNav(`/ads?client=${r.account.slug}`)}>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <Mark account={r.account} size="sm" />
                            <div className="min-w-0">
                              <p className="truncate font-medium text-stone-900">{r.account.name}</p>
                              {r.account.area && <p className="text-[11px] text-stone-400">{r.account.area}</p>}
                            </div>
                          </div>
                        </td>
                        {defs.map((c) => {
                          const v = c.value(r);
                          return <td key={c.key} className={`whitespace-nowrap px-4 py-3 text-right tabular-nums ${c.cls?.(v, r) ?? 'text-stone-700'}`}>{c.fmt(v, r)}</td>;
                        })}
                      </tr>
                    ))}
                    {tableRows.length === 0 && (
                      <tr><td colSpan={defs.length + 1} className="px-4 py-8 text-center text-sm text-stone-400">No clients to show.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
            <p className="text-[11px] text-stone-400">Per-ad numbers (CPM, CTR, frequency, every column) are inside each client. Columns here are remembered in this browser.</p>
          </div>
        )}
      </div>
    </div>
  );
}
