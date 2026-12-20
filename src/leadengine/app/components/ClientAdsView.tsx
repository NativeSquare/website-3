/**
 * The per-client Ads view: campaigns → ad sets → ads in ONE table (Sam, 10 Dec 2026: "like the ads manager, so campaigns, ad sets, and
 * ads, but easier to navigate and use"). No tabs to flip between: open a campaign to see its ad sets, open an ad set to see its ads.
 * The columns you pick apply at every level, the numbers roll up (a campaign's CPL is weighted, not averaged), the CRM columns are tinted
 * (what the leads did after the click), and the switch on every row is the real on/off in Meta. "Ads only" is the flat list.
 *
 * Used by /ads?client=<slug> (AdsManagerPage) and /clients/<slug>/campaign?view=ads (ClientPage). Data: meta_campaigns, meta_adsets,
 * ads, ad_insights_daily (api/meta.ts, every 3 h). Tree maths: lib/ad-tree.ts. Columns: lib/ad-columns.ts.
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import { setMetaStatus, syncAds, useStore } from '../lib/store';
import { dayInRange, range, type Period } from '../lib/metrics';
import { AD_COLUMNS, COLUMN_GROUPS, colByKey, fmtCol, isPipelineCol, loadCols, saveCols, type AdTotals, type ColDef } from '../lib/ad-columns';
import { buildTree, budgetLine, counts as chipCounts, delivery, filterTree, flatAds, isOn, managerLink, sortTree, sumTotals, targetingLine, type Node, type Show, type Sort } from '../lib/ad-tree';
import ColumnPicker from './ColumnPicker';
import { fmtDate, gbp, gbp2, num, relTime } from '../lib/format';
import { Card, Funnel, Icon, Sparkline, Switch, btn } from './ui';
import type { AdInsightDay, Campaign } from '../lib/types';

const DEFAULT_AD_COLS = ['spend', 'impressions', 'cpm', 'ctr', 'leads', 'cpl', 'leads_crm', 'booked', 'attended', 'members', 'cost_member'];
/** A cost per lead is only called good or bad once a row has this many leads. */
const MIN_LEADS_FOR_VERDICT = 5;

type AdRange = '7d' | '30d' | 'all';
const RANGES: { key: AdRange; label: string }[] = [{ key: '7d', label: '7 days' }, { key: '30d', label: '30 days' }, { key: 'all', label: 'Lifetime' }];
type View = 'tree' | 'ads';
type Item = { node: Node; depth: number };

const store = {
  get<T>(k: string, fallback: T): T { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

/** Cost-per-lead cells go green or red against the client's target once there is enough data. */
function tone(c: ColDef, v: number, t: AdTotals, target: number): string {
  if ((c.key === 'cpl' && t.leadsMeta >= MIN_LEADS_FOR_VERDICT) || (c.key === 'cpl_crm' && t.leadsCrm >= MIN_LEADS_FOR_VERDICT)) return v <= target ? 'font-semibold text-emerald-700' : 'font-semibold text-red-600';
  return 'text-stone-800';
}
const pretty = (s?: string | null) => (s ? s.replace(/^OUTCOME_/, '').toLowerCase().replace(/_/g, ' ').replace(/^\w/, (m) => m.toUpperCase()) : null);
const LEVEL_WORD = { campaign: 'Campaign', adset: 'Ad set', ad: 'Ad' } as const;

export default function ClientAdsView({ onNav, campaignFilter }: { onNav: (to: string) => void; campaignFilter?: Campaign | null }) {
  void onNav;
  const { account, ads, insights, metaCampaigns, metaAdsets, targetCpl, creatives, leads, bookings, members, isStaff, asClient, lastAdSync, syncing } = useStore();
  const [cols, setCols] = useState<string[]>(() => loadCols('client-ads', DEFAULT_AD_COLS));
  const [period, setPeriod] = useState<AdRange>('30d');
  const [view, setView] = useState<View>(() => store.get<View>('leadengine:ads-view', 'tree'));
  const [show, setShow] = useState<Show | null>(null); // null = not chosen yet: Active while anything runs, else All
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>({ key: 'spend', dir: 'desc' });
  const [open, setOpen] = useState<Set<string> | null>(null); // null = not loaded for this client yet
  const [detail, setDetail] = useState<string | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<{ node: Node; on: boolean } | null>(null);

  const aid = account?.id ?? null;
  const canSwitch = isStaff && !asClient;
  const clientTarget = account?.target_cpl_gbp && Number(account.target_cpl_gbp) > 0 ? Number(account.target_cpl_gbp) : targetCpl;
  useEffect(() => { setOpen(aid ? (() => { const v = store.get<string[] | null>(`leadengine:ads-open:${aid}`, null); return v ? new Set(v) : null; })() : null); setDetail(null); setConfirm(null); }, [aid]);

  // A campaign filter (ClientPage) narrows the ads to that campaign through the creatives bridge.
  const scope = useMemo<Set<string> | null>(() => {
    if (!campaignFilter) return null;
    const ids = new Set(creatives.filter((c) => (campaignFilter.is_primary ? !c.campaign_id || c.campaign_id === campaignFilter.id : c.campaign_id === campaignFilter.id)).map((c) => c.meta?.ad_id).filter(Boolean) as string[]);
    return ids.size ? ids : null;
  }, [creatives, campaignFilter]);

  const tree = useMemo(() => buildTree({ ads, insights, campaigns: metaCampaigns, adsets: metaAdsets, period: period as Period, crm: { leads, bookings, members }, scope }), [ads, insights, metaCampaigns, metaAdsets, period, leads, bookings, members, scope]);
  const chips = useMemo(() => chipCounts(tree), [tree]);
  const showing: Show = show ?? (chips.active > 0 ? 'active' : 'all');
  const defs = useMemo(() => cols.map(colByKey).filter((c): c is ColDef => !!c), [cols]);
  const valueOf = useMemo(() => colByKey(sort.key)?.value ?? (() => null), [sort.key]);
  const shown = useMemo(() => sortTree(filterTree(tree, showing, q), sort, valueOf), [tree, showing, q, sort, valueOf]);
  const flat = useMemo(() => {
    const list = flatAds(shown);
    if (sort.key === 'name') return list.sort((a, b) => (sort.dir === 'asc' ? 1 : -1) * a.name.localeCompare(b.name));
    return list.sort((a, b) => { const va = valueOf(a.totals), vb = valueOf(b.totals); if (va === null && vb === null) return 0; if (va === null) return 1; if (vb === null) return -1; return sort.dir === 'asc' ? va - vb : vb - va; });
  }, [shown, sort, valueOf]);

  // Which campaigns and ad sets are open: remembered per client; first visit opens the running campaigns. A search opens everything.
  const openSet = useMemo(() => open ?? new Set(tree.filter((c) => c.status === 'active').map((c) => c.id)), [open, tree]);
  const expanded = (id: string) => !!q.trim() || openSet.has(id);
  const toggleOpen = (id: string) => {
    const next = new Set(openSet);
    if (next.has(id)) next.delete(id); else next.add(id);
    setOpen(next);
    if (aid) store.set(`leadengine:ads-open:${aid}`, [...next]);
  };
  const setAll = (on: boolean) => { const next = on ? new Set([...shown.map((c) => c.id), ...shown.flatMap((c) => c.children.map((s) => s.id))]) : new Set<string>(); setOpen(next); if (aid) store.set(`leadengine:ads-open:${aid}`, [...next]); };

  const items = useMemo<Item[]>(() => {
    if (view === 'ads') return flat.map((node) => ({ node, depth: 0 }));
    const out: Item[] = [];
    for (const c of shown) {
      out.push({ node: c, depth: 0 });
      if (!expanded(c.id)) continue;
      for (const s of c.children) {
        out.push({ node: s, depth: 1 });
        if (!expanded(s.id)) continue;
        for (const a of s.children) out.push({ node: a, depth: 2 });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, shown, flat, openSet, q]);

  // Totals row: top level only, so nothing is counted twice; ratios from the summed raw numbers (weighted, not averaged).
  const sum = useMemo(() => sumTotals((view === 'ads' ? flat : shown).map((n) => n.totals)), [view, flat, shown]);
  const totalAds = useMemo(() => (view === 'ads' ? flat.length : flatAds(shown).length), [view, flat, shown]);

  const toggleSort = (key: string) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'name' ? 'asc' : 'desc' }));
  const flip = async (node: Node, on: boolean, confirmed = false) => {
    if (node.level !== 'ad' && !confirmed) { setConfirm({ node, on }); return; }
    setConfirm(null);
    setBusy((b) => new Set(b).add(node.id));
    await setMetaStatus(node.level, node.id, on);
    setBusy((b) => { const n = new Set(b); n.delete(node.id); return n; });
  };

  if (!account) return <Card className="p-6 text-center text-sm text-stone-400">Select a client to see their ads.</Card>;
  const adAccountId = account.meta?.ad_account_id ? String(account.meta.ad_account_id).replace('act_', '') : null;

  if (ads.length === 0 && metaCampaigns.length === 0) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-stone-500">No ads synced for {account.name} yet.</p>
        {adAccountId ? (
          <button onClick={() => void syncAds()} disabled={syncing} className={`${btn.dark} mt-3 text-xs`}><Icon name="refresh" className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} /> Sync from Meta</button>
        ) : (
          <p className="mt-1 text-xs text-stone-400">Connect their ad account first (Campaign → Launch → Meta).</p>
        )}
      </Card>
    );
  }

  const pipeCls = (key: string) => (isPipelineCol(key) ? 'bg-brand/5' : '');
  const unsynced = tree.some((c) => c.synthetic);

  return (
    <div className="space-y-3">
      {/* Toolbar: tree or flat, which rows, which period, find, then sync + columns */}
      <div className="flex flex-wrap items-center gap-2">
        <Seg value={view} onChange={(v) => { setView(v); store.set('leadengine:ads-view', v); }} options={[{ key: 'tree', label: 'Campaigns' }, { key: 'ads', label: 'Ads only' }]} />
        <Seg value={showing} onChange={setShow} options={[{ key: 'active', label: 'Active', n: chips.active }, { key: 'inactive', label: 'Inactive', n: chips.inactive }, { key: 'all', label: 'All', n: chips.all }]} />
        <Seg value={period} onChange={setPeriod} options={RANGES} />
        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={view === 'tree' ? 'Find a campaign, ad set or ad' : 'Find an ad'} className="h-8 w-52 rounded-lg border border-stone-200 bg-white pl-8 pr-2 text-xs text-stone-800 placeholder:text-stone-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20" />
        </div>
        {view === 'tree' && shown.length > 0 && (
          <span className="flex items-center gap-1 text-[11px] text-stone-400">
            <button onClick={() => setAll(true)} className="hover:text-stone-700">Open all</button>·<button onClick={() => setAll(false)} className="hover:text-stone-700">Close all</button>
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-stone-400" title="Cost-per-lead cells go green under this, red over it, once a row has 5 leads">Target CPL {gbp2(clientTarget)}</span>
          <button onClick={() => void syncAds()} disabled={syncing} className={`${btn.secondary} h-8 px-2.5 text-xs`} title="Pull the latest from Meta (also runs every 3 hours)">
            <Icon name="refresh" className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} /> {syncing ? 'Syncing' : lastAdSync ? `Synced ${relTime(lastAdSync)}` : 'Sync'}
          </button>
          <ColumnPicker value={cols} onChange={(c) => { setCols(c); saveCols('client-ads', c); }} defaults={DEFAULT_AD_COLS} columns={AD_COLUMNS} groups={COLUMN_GROUPS} />
        </div>
      </div>

      {unsynced && <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800">Some rows are grouped by name because the campaign and ad set ids have not been synced yet. Press Sync once and they get their own rows and switches.</p>}

      {/* The table: campaigns, their ad sets, their ads; the columns you picked; CRM columns tinted; totals at the bottom */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50">
                <th className="sticky left-0 z-10 min-w-[320px] bg-stone-50 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                  <Head label={view === 'tree' ? 'Campaign · Ad set · Ad' : 'Ad'} k="name" sort={sort} onSort={toggleSort} />
                </th>
                {defs.map((c) => (
                  <th key={c.key} title={c.hint} className={`whitespace-nowrap px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-stone-400 ${pipeCls(c.key)}`}>
                    <Head label={c.short} k={c.key} sort={sort} onSort={toggleSort} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {items.map(({ node, depth }) => {
                const isGroup = node.level !== 'ad';
                const isOpen = detail === node.id;
                const d = delivery(node);
                const on = isOn(node);
                const asking = confirm?.node.id === node.id ? confirm : null;
                const rowBg = isOpen ? 'bg-stone-50' : node.level === 'campaign' && view === 'tree' ? 'bg-white' : 'bg-white';
                const sub = view === 'tree'
                  ? node.level === 'campaign' ? [budgetLine(node), `${num(node.counts.adsets)} ad set${node.counts.adsets === 1 ? '' : 's'} · ${num(node.counts.ads)} ad${node.counts.ads === 1 ? '' : 's'}`].filter(Boolean).join(' · ')
                  : node.level === 'adset' ? [budgetLine(node), targetingLine(node.adset), `${num(node.counts.ads)} ad${node.counts.ads === 1 ? '' : 's'}`].filter(Boolean).join(' · ')
                  : ''
                  : [node.ad?.campaign, node.ad?.adset].filter(Boolean).join(' › ');
                return (
                  <Fragment key={node.id}>
                    <tr onClick={() => (isGroup && view === 'tree' ? toggleOpen(node.id) : setDetail(isOpen ? null : node.id))} className={`group cursor-pointer ${isOpen ? 'bg-stone-50' : 'hover:bg-stone-50'}`}>
                      <td className={`sticky left-0 z-10 max-w-[460px] px-3 py-2 ${isOpen ? 'bg-stone-50' : `${rowBg} group-hover:bg-stone-50`}`}>
                        <div className="flex items-center gap-2" style={{ paddingLeft: depth * 22 }}>
                          {view === 'tree' ? (
                            isGroup ? (
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-stone-400 group-hover:bg-stone-200 group-hover:text-stone-700" aria-label={expanded(node.id) ? 'Close' : 'Open'}>
                                <Icon name="chevron" className={`h-4 w-4 transition-transform ${expanded(node.id) ? '' : '-rotate-90'}`} />
                              </span>
                            ) : <span className="w-6 shrink-0" />
                          ) : null}
                          {canSwitch && (
                            node.synthetic ? <span className="w-9 shrink-0" /> : (
                              <span onClick={(e) => e.stopPropagation()} className="shrink-0">
                                <Switch on={on} disabled={node.status === 'ended' || busy.has(node.id)} onChange={(v) => void flip(node, v)} label={node.status === 'ended' ? 'Ended in Meta, cannot be switched on here' : `${on ? 'Turn off' : 'Turn on'} ${node.name}`} />
                              </span>
                            )
                          )}
                          {node.level === 'ad' ? (
                            node.ad?.thumbnail_url ? <img src={node.ad.thumbnail_url} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" /> : <span className="h-9 w-9 shrink-0 rounded-md" style={{ background: node.ad?.swatch }} />
                          ) : (
                            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${node.level === 'campaign' ? 'bg-ink text-white' : 'bg-stone-100 text-stone-500'}`} title={LEVEL_WORD[node.level]}>
                              <Icon name={node.level === 'campaign' ? 'megaphone' : 'layers'} className="h-4 w-4" />
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className={`block truncate ${node.level === 'campaign' && view === 'tree' ? 'text-sm font-bold text-stone-900' : 'text-sm font-semibold text-stone-900'}`}>{node.name}</span>
                            {asking ? (
                              <span onClick={(e) => e.stopPropagation()} className="flex flex-wrap items-center gap-2 text-[11px] text-stone-700">
                                <span>{asking.on ? `Turn on ${LEVEL_WORD[node.level].toLowerCase()}? Its switched-on ${node.level === 'campaign' ? 'ad sets and ads' : 'ads'} start spending.` : `Turn off ${LEVEL_WORD[node.level].toLowerCase()}? Its ${num(node.counts.ads)} ad${node.counts.ads === 1 ? '' : 's'} stop.`}</span>
                                <button onClick={() => void flip(node, asking.on, true)} className={`${btn.dark} h-6 px-2 text-[11px]`}>{asking.on ? 'Turn on' : 'Turn off'}</button>
                                <button onClick={() => setConfirm(null)} className="text-stone-500 hover:text-stone-800">Cancel</button>
                              </span>
                            ) : (
                              <span className="flex items-center gap-1.5 text-[11px]">
                                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${d.dot}`} />
                                <span className={`shrink-0 ${d.cls}`}>{d.label}</span>
                                {sub && <span className="truncate text-stone-400">· {sub}</span>}
                              </span>
                            )}
                          </span>
                          {isGroup && view === 'tree' && (
                            <button onClick={(e) => { e.stopPropagation(); setDetail(isOpen ? null : node.id); }} className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-stone-300 hover:bg-stone-200 hover:text-stone-700" title={`${LEVEL_WORD[node.level]} details`}>Details</button>
                          )}
                        </div>
                      </td>
                      {defs.map((c) => {
                        const v = c.value(node.totals);
                        return <td key={c.key} className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${pipeCls(c.key)} ${v === null ? 'text-stone-300' : tone(c, v, node.totals, clientTarget)} ${node.level === 'campaign' && view === 'tree' ? 'font-semibold' : ''}`}>{fmtCol(c, v)}</td>;
                      })}
                    </tr>
                    {isOpen && (
                      <tr className="bg-stone-50/70">
                        <td colSpan={defs.length + 1} className="px-4 py-4">
                          <Detail node={node} insights={insights} period={period} link={managerLink(adAccountId, node)} canSwitch={canSwitch && !node.synthetic} busy={busy.has(node.id)} onFlip={(v) => void flip(node, v, node.level === 'ad')} onClose={() => setDetail(null)} />
                        </td>
                      </tr>
                    )}
                    {view === 'tree' && isGroup && expanded(node.id) && node.children.length === 0 && (
                      <tr><td colSpan={defs.length + 1} className="px-3 py-2 text-[11px] text-stone-400" style={{ paddingLeft: 12 + (depth + 1) * 22 + 36 }}>{showing === 'active' ? `Nothing running in this ${LEVEL_WORD[node.level].toLowerCase()}.` : `Nothing in this ${LEVEL_WORD[node.level].toLowerCase()}.`}</td></tr>
                    )}
                  </Fragment>
                );
              })}
              {items.length === 0 && (
                <tr><td colSpan={defs.length + 1} className="px-3 py-8 text-center text-sm text-stone-400">{q ? 'Nothing matches that.' : showing === 'active' ? 'Nothing running right now.' : 'No ads here.'}</td></tr>
              )}
            </tbody>
            {items.length > 1 && (
              <tfoot>
                <tr className="border-t border-stone-200 bg-stone-50">
                  <td className="sticky left-0 z-10 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-500">{view === 'tree' ? `${num(shown.length)} campaign${shown.length === 1 ? '' : 's'} · ${num(totalAds)} ad${totalAds === 1 ? '' : 's'}` : `${num(totalAds)} ads`}</td>
                  {defs.map((c) => <td key={c.key} className={`whitespace-nowrap px-3 py-2 text-right text-xs font-semibold tabular-nums text-stone-800 ${pipeCls(c.key)}`}>{c.key === 'days' ? '' : fmtCol(c, c.value(sum))}</td>)}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Card>
      <p className="text-[11px] text-stone-400">
        {view === 'tree' ? 'Click a campaign or ad set to open it, an ad for its day by day. Numbers roll up: a campaign row is the sum of its ads over the period. ' : 'Click an ad for its day by day. '}
        Tinted columns come from the CRM: what the leads did after they clicked.
        {canSwitch ? ' Every switch is the real on/off in Meta; a campaign or ad set asks first.' : ''}
      </p>
    </div>
  );
}

// ---------- pieces ----------

function Seg<K extends string>({ value, onChange, options }: { value: K; onChange: (k: K) => void; options: Array<{ key: K; label: string; n?: number }> }) {
  return (
    <div className="flex gap-1 rounded-lg bg-stone-100 p-1">
      {options.map((o) => (
        <button key={o.key} onClick={() => onChange(o.key)} className={`rounded-md px-2.5 py-1 text-xs font-semibold ${value === o.key ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'}`}>
          {o.label}{o.n !== undefined && <span className="ml-1 tabular-nums text-stone-400">{o.n}</span>}
        </button>
      ))}
    </div>
  );
}

function Head({ label, k, sort, onSort }: { label: string; k: string; sort: Sort; onSort: (k: string) => void }) {
  const active = sort.key === k;
  return (
    <button onClick={() => onSort(k)} className={`inline-flex items-center gap-0.5 hover:text-stone-700 ${active ? 'text-stone-700' : ''}`}>
      {label}{active && <span className="text-stone-500">{sort.dir === 'desc' ? '↓' : '↑'}</span>}
    </button>
  );
}

const leafIds = (n: Node): string[] => (n.level === 'ad' ? [n.id] : n.children.flatMap(leafIds));

/** The row opened: the same shape at every level. Day by day (summed for a campaign or ad set), what its leads did, and the facts. */
function Detail({ node, insights, period, link, canSwitch, busy, onFlip, onClose }: { node: Node; insights: AdInsightDay[]; period: AdRange; link: string | null; canSwitch: boolean; busy: boolean; onFlip: (on: boolean) => void; onClose: () => void }) {
  const t = node.totals;
  const inD = dayInRange(range(period as Period));
  const days = useMemo(() => {
    const ids = new Set(leafIds(node));
    const byDay = new Map<string, { spend: number; leads: number }>();
    for (const i of insights) {
      if (!ids.has(i.ad_id) || !inD(i.date)) continue;
      const d = byDay.get(i.date) ?? { spend: 0, leads: 0 };
      d.spend += Number(i.spend) || 0; d.leads += Number(i.leads) || 0; byDay.set(i.date, d);
    }
    return [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, d]) => ({ label: new Date(date).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }), value: d.spend, sub: `${d.leads} lead${d.leads === 1 ? '' : 's'}` }));
  }, [insights, node, inD]);
  const cpl = t.leadsMeta > 0 ? t.spend / t.leadsMeta : null;
  const costWon = t.members > 0 ? t.spend / t.members : null;
  const on = isOn(node);
  const d = delivery(node);
  const ad = node.ad, c = node.campaign, s = node.adset;
  const facts: Array<[string, string | null | undefined]> = node.level === 'ad'
    ? [['Objective', ad?.objective], ['Meta status', ad?.effective_status?.toLowerCase().replace(/_/g, ' ')], ['Running since', ad ? fmtDate(ad.started_at) : null]]
    : node.level === 'campaign'
      ? [['Objective', pretty(c?.objective)], ['Budget', budgetLine(node)], ['Bid strategy', pretty(c?.bid_strategy)], ['Schedule', c?.start_time ? `${fmtDate(c.start_time)} → ${c.stop_time ? fmtDate(c.stop_time) : 'ongoing'}` : null], ['Meta status', c?.effective_status?.toLowerCase().replace(/_/g, ' ')], ['Created', c?.created_time ? fmtDate(c.created_time) : null]]
      : [['Optimising for', pretty(s?.optimization_goal)], ['Audience', targetingLine(s)], ['Budget', budgetLine(node)], ['Bid strategy', pretty(s?.bid_strategy)], ['Schedule', s?.start_time ? `${fmtDate(s.start_time)} → ${s.end_time ? fmtDate(s.end_time) : 'ongoing'}` : null], ['Meta status', s?.effective_status?.toLowerCase().replace(/_/g, ' ')]];
  const swatch = ad?.swatch;
  return (
    <div className="sticky left-0 max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {node.level === 'ad' ? (
          ad?.thumbnail_url ? <img src={ad.thumbnail_url} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" /> : <span className="h-12 w-12 shrink-0 rounded-lg" style={{ background: swatch }} />
        ) : (
          <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-lg ${node.level === 'campaign' ? 'bg-ink text-white' : 'bg-stone-200 text-stone-600'}`}><Icon name={node.level === 'campaign' ? 'megaphone' : 'layers'} className="h-5 w-5" /></span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-stone-900">{node.name}</p>
          <p className="flex items-center gap-1.5 truncate text-xs text-stone-500">
            <span className="rounded bg-stone-200 px-1 text-[10px] font-semibold uppercase tracking-wide text-stone-600">{LEVEL_WORD[node.level]}</span>
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${d.dot}`} /><span className={d.cls}>{d.label}</span>
            {node.level === 'ad' && ad ? <span className="truncate">· {ad.campaign}{ad.adset ? ` › ${ad.adset}` : ''}</span> : <span>· {num(node.counts.ads)} ad{node.counts.ads === 1 ? '' : 's'}{node.level === 'campaign' ? ` in ${num(node.counts.adsets)} ad set${node.counts.adsets === 1 ? '' : 's'}` : ''}, {num(node.counts.activeAds)} running</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canSwitch && node.status !== 'ended' && (
            <button onClick={() => onFlip(!on)} disabled={busy} className={`${on ? btn.secondary : btn.dark} h-8 text-xs`}>{busy ? 'Asking Meta…' : on ? 'Turn off' : 'Turn on'}</button>
          )}
          {link && <a href={link} target="_blank" rel="noreferrer" className={`${btn.secondary} h-8 text-xs`}><Icon name="external" className="h-3.5 w-3.5" /> Ads Manager</a>}
          <button onClick={onClose} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-200 hover:text-stone-800" aria-label="Close"><Icon name="x" className="h-4 w-4" /></button>
        </div>
      </div>
      <div className="grid gap-5 md:grid-cols-3">
        <div className="md:col-span-1">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">Daily spend · {gbp(t.spend)} · {num(t.leadsMeta)} leads{cpl !== null ? ` · ${gbp2(cpl)} CPL` : ''}</p>
          {days.length ? <Sparkline points={days} colour={swatch} format={gbp2} /> : <p className="text-xs text-stone-400">Nothing spent in this period.</p>}
        </div>
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">What its leads did</p>
          {t.leadsCrm > 0 ? (
            <>
              <Funnel steps={[{ label: 'Leads', value: t.leadsCrm }, { label: 'Booked', value: t.booked }, { label: 'Showed up', value: t.attended }, { label: 'Won', value: t.members }]} />
              <p className="mt-2 text-[11px] text-stone-500">{t.members > 0 ? `${gbp(t.revenue)} first-month value · ${costWon !== null ? gbp(costWon) : '—'} per customer won` : `No customers won from this ${LEVEL_WORD[node.level].toLowerCase()} yet`}</p>
            </>
          ) : (
            <p className="text-xs text-stone-400">No leads in the CRM from this {LEVEL_WORD[node.level].toLowerCase()} in this period.</p>
          )}
        </div>
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">{node.level === 'ad' ? 'The ad' : `The ${LEVEL_WORD[node.level].toLowerCase()}`}</p>
          {node.level === 'ad' && (ad?.hook ? <p className="text-sm text-stone-700">“{ad.hook}”</p> : <p className="text-xs text-stone-400">No copy synced.</p>)}
          <dl className="space-y-0.5 text-[11px]">
            {facts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="flex gap-2"><dt className="w-24 shrink-0 text-stone-400">{k}</dt><dd className="text-stone-700">{v}</dd></div>)}
          </dl>
        </div>
      </div>
    </div>
  );
}
