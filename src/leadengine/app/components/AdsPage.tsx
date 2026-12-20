import { origine } from '../lib/base';
import { useMemo, useState } from 'react';
import { syncAds, useStore } from '../lib/store';
import { BRAND, MODE } from '../lib/brand';
import { VOCAB } from '../lib/vocab';
import { PERIODS, range, inRange, dayInRange, tally, safeDiv, adStatus, type Period } from '../lib/metrics';
import type { Ad } from '../lib/types';
import { fmtDate, gbp, gbp2, num, pct, relTime } from '../lib/format';
import { Card, Icon, Pill, Sparkline, Stat, StatusPill, btn } from './ui';

export default function AdsPage({ onOpen }: { onOpen: (id: string) => void }) {
  const { ads, insights, leads, bookings, members, syncing, lastAdSync } = useStore();
  const [period, setPeriod] = useState<Period>('30d');
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const data = useMemo(() => {
    const r = range(period);
    const all = tally(r, leads, bookings, members, insights);
    const rows = ads
      .map((ad) => ({ ad, ...tally(r, leads, bookings, members, insights, { adId: ad.id }) }))
      .filter((x) => showAll || x.ad.status === 'active' || x.spend > 0)
      .sort((a, b) => b.spend - a.spend);
    const campaigns = Array.from(new Set(rows.map((x) => x.ad.campaign))).map((name) => {
      const items = rows.filter((x) => x.ad.campaign === name);
      const sum = (k: 'spend' | 'leads' | 'booked' | 'attended' | 'newMembers' | 'mrrAdded' | 'oneOffAdded' | 'metaLeads') => items.reduce((a, x) => a + x[k], 0);
      return { name, items, spend: sum('spend'), leads: sum('leads'), booked: sum('booked'), attended: sum('attended'), newMembers: sum('newMembers'), mrrAdded: sum('mrrAdded'), oneOffAdded: sum('oneOffAdded'), metaLeads: sum('metaLeads') };
    });
    const adMembers = members.filter((m) => m.ad_id && inRange(r)(m.started_at)).length;
    return { all, rows, campaigns, adMembers, r };
  }, [ads, insights, leads, bookings, members, period, showAll]);

  const { all } = data;
  const cpl = safeDiv(all.spend, all.adLeads);
  const costPerBooking = safeDiv(all.spend, data.rows.reduce((a, x) => a + x.booked, 0));
  const costPerMember = safeDiv(all.spend, data.adMembers);
  const revenue = data.rows.reduce((a, x) => a + x.mrrAdded + x.oneOffAdded, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="display text-2xl">Ads</h1>
        <div className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <div className="flex shrink-0 gap-1 rounded-lg bg-stone-100 p-1">
            {PERIODS.filter((p) => ['7d', 'month', 'last_month', '30d', '90d', 'all'].includes(p.key)).map((p) => (
              <button key={p.key} onClick={() => setPeriod(p.key)} className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold ${period === p.key ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-900'}`}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <label className="ml-auto flex items-center gap-1.5 text-xs text-stone-600">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="accent-brand" /> Show paused + ended
        </label>
        {MODE === 'live' && (
          <button onClick={() => void syncAds()} disabled={syncing} className={btn.secondary}>
            <Icon name="refresh" className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} /> {syncing ? 'Syncing…' : 'Sync Meta'}
            {lastAdSync && <span className="text-stone-400">· {relTime(lastAdSync)}</span>}
          </button>
        )}
      </div>

      <Card>
        <div className="grid grid-cols-2 gap-px bg-stone-200 sm:grid-cols-4 lg:grid-cols-8">
          <Stat label="Spend" value={gbp(all.spend)} sub={`${num(all.impressions)} impressions`} />
          <Stat label="Leads" value={num(all.adLeads)} sub={`Meta says ${num(all.metaLeads)}`} />
          <Stat label="Cost / lead" value={cpl === null ? '—' : gbp2(cpl)} sub="spend ÷ leads" />
          <Stat label="Booked in" value={num(data.rows.reduce((a, x) => a + x.booked, 0))} sub={costPerBooking === null ? '' : `${gbp2(costPerBooking)} each`} />
          <Stat label="Showed up" value={num(data.rows.reduce((a, x) => a + x.attended, 0))} sub={pct(safeDiv(data.rows.reduce((a, x) => a + x.attended, 0), data.rows.reduce((a, x) => a + x.booked, 0)))} />
          <Stat label={VOCAB.many} value={num(data.adMembers)} sub={costPerMember === null ? '' : `${gbp(costPerMember)} each`} accent />
          <Stat label={VOCAB.recurring ? 'Revenue added' : 'Revenue'} value={gbp(revenue)} sub={VOCAB.recurring ? 'first-month value' : `from ${VOCAB.many.toLowerCase()} won`} accent />
          <Stat label="Return" value={all.spend > 0 && revenue > 0 ? `${(revenue / all.spend).toFixed(1)}×` : '—'} sub={VOCAB.recurring ? 'first-month revenue ÷ spend' : 'revenue ÷ spend'} accent />
        </div>
      </Card>

      {data.campaigns.map((c) => (
        <section key={c.name}>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-bold tracking-tight">{c.name}</h2>
            <p className="text-xs text-stone-500">
              {gbp(c.spend)} · {num(c.leads)} leads · {num(c.newMembers)} {VOCAB.many.toLowerCase()} · {gbp(c.mrrAdded + c.oneOffAdded)}{VOCAB.recurring ? ' added' : ' won'}
            </p>
          </div>
          <Card>
            {/* desktop header */}
            <div className="hidden grid-cols-[1fr_90px_80px_80px_70px_70px_80px_90px_90px] gap-2 border-b border-stone-200 bg-stone-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-stone-400 lg:grid">
              <span>Ad</span>
              <span className="text-right">Spend</span>
              <span className="text-right">Leads</span>
              <span className="text-right">CPL</span>
              <span className="text-right">Booked</span>
              <span className="text-right">Showed</span>
              <span className="text-right">{VOCAB.many}</span>
              <span className="text-right">$ / {VOCAB.one}</span>
              <span className="text-right">Revenue</span>
            </div>
            <ul className="divide-y divide-stone-100">
              {c.items.map((x) => (
                <AdRow key={x.ad.id} row={x} open={open === x.ad.id} onToggle={() => setOpen(open === x.ad.id ? null : x.ad.id)} onOpen={onOpen} period={period} />
              ))}
            </ul>
          </Card>
        </section>
      ))}
      {data.campaigns.length === 0 && (
        <Card>
          <p className="px-4 py-12 text-center text-sm text-stone-400">{MODE === 'live' ? 'No ads yet. Press “Sync Meta” to pull them from your ad account.' : 'No ads in this period.'}</p>
        </Card>
      )}
    </div>
  );
}

type Row = { ad: Ad; spend: number; leads: number; booked: number; attended: number; newMembers: number; mrrAdded: number; oneOffAdded: number; metaLeads: number; impressions: number; clicks: number };

function AdRow({ row, open, onToggle, onOpen, period }: { row: Row; open: boolean; onToggle: () => void; onOpen: (id: string) => void; period: Period }) {
  const { leads, insights, members } = useStore();
  const { ad } = row;
  const st = adStatus(ad);
  const cpl = safeDiv(row.spend, row.leads);
  const cpm = safeDiv(row.spend, row.newMembers);
  const revenue = row.mrrAdded + row.oneOffAdded;
  const detail = useMemo(() => {
    if (!open) return null;
    const r = range(period);
    const days = insights
      .filter((i) => i.ad_id === ad.id && dayInRange(r)(i.date))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((i) => ({ label: new Date(i.date).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }), value: i.spend, sub: `${i.leads} leads` }));
    const adLeads = leads.filter((l) => l.ad_id === ad.id && inRange(r)(l.created_at)).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const adMembers = members.filter((m) => m.ad_id === ad.id && inRange(r)(m.started_at));
    return { days, adLeads, adMembers };
  }, [open, insights, leads, members, ad.id, period]);

  return (
    <li>
      <button onClick={onToggle} className="grid w-full grid-cols-[1fr_auto] items-center gap-2 px-3 py-3 text-left hover:bg-stone-50 lg:grid-cols-[1fr_90px_80px_80px_70px_70px_80px_90px_90px]">
        <span className="flex min-w-0 items-center gap-3">
          {ad.thumbnail_url ? <img src={ad.thumbnail_url} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" /> : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white" style={{ background: ad.swatch }}><Icon name="megaphone" className="h-5 w-5" /></span>}
          <span className="min-w-0">
            <span className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold">{ad.name}</span>
              <Pill cls={st.cls}>{st.label}</Pill>
            </span>
            <span className="block truncate text-xs text-stone-500">{ad.adset}</span>
            <span className="mt-0.5 block text-xs text-stone-600 lg:hidden">
              {gbp(row.spend)} · {num(row.leads)} leads{cpl !== null ? ` @ ${gbp2(cpl)}` : ''} · {num(row.newMembers)} members{cpm !== null ? ` @ ${gbp(cpm)}` : ''}
            </span>
          </span>
        </span>
        <span className="text-right text-sm font-semibold tabular-nums text-emerald-700 lg:hidden">{gbp(revenue)}</span>
        <span className="hidden text-right text-sm tabular-nums lg:block">{gbp(row.spend)}</span>
        <span className="hidden text-right text-sm tabular-nums lg:block">
          {num(row.leads)} <span className="text-xs text-stone-400">/{num(row.metaLeads)}</span>
        </span>
        <span className="hidden text-right text-sm tabular-nums lg:block">{cpl === null ? '—' : gbp2(cpl)}</span>
        <span className="hidden text-right text-sm tabular-nums lg:block">{num(row.booked)}</span>
        <span className="hidden text-right text-sm tabular-nums lg:block">{num(row.attended)}</span>
        <span className="hidden text-right text-sm font-semibold tabular-nums text-emerald-700 lg:block">{num(row.newMembers)}</span>
        <span className="hidden text-right text-sm tabular-nums lg:block">{cpm === null ? '—' : gbp(cpm)}</span>
        <span className="hidden text-right text-sm font-semibold tabular-nums lg:block">{gbp(revenue)}</span>
      </button>
      {open && detail && (
        <div className="grid gap-4 border-t border-stone-100 bg-stone-50/60 px-3 py-3 lg:grid-cols-2">
          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-stone-400">Daily spend</p>
            <Sparkline points={detail.days} colour={ad.swatch} format={gbp2} />
            <p className="mt-2 text-xs text-stone-600">“{ad.hook}”</p>
            <p className="mt-1 text-[11px] text-stone-400">
              Running since {fmtDate(ad.started_at)} · {num(row.impressions)} impressions · {num(row.clicks)} clicks · CTR {pct(safeDiv(row.clicks, row.impressions))}
            </p>
            <p className="mt-2 text-[11px] text-stone-500">
              Funnel link for this ad:{' '}
              <button
                type="button"
                className="font-medium text-brand underline"
                onClick={(e) => {
                  e.stopPropagation();
                  const url = BRAND.funnelLink ? BRAND.funnelLink(ad) : `${origine()}/book?ad_id=${ad.id}`;
                  void navigator.clipboard?.writeText(url);
                  window.open(url, '_blank');
                }}
              >
                {BRAND.funnelLink ? BRAND.funnelLink(ad).replace(/\?.*$/, '') : `/book?ad_id=${ad.id}`}
              </button>{' '}
              <span className="text-stone-400">(opens + copies · leads from it land under this ad)</span>
            </p>
            {row.metaLeads !== row.leads && (
              <p className="mt-1 text-[11px] text-amber-700">
                Meta reports {num(row.metaLeads)} leads, the CRM has {num(row.leads)} from this ad. A gap usually means a lead form that is not posting into the CRM.
              </p>
            )}
          </div>
          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-stone-400">
              Leads from this ad · {num(detail.adLeads.length)} · {num(detail.adMembers.length)} became members
            </p>
            <ul className="max-h-64 divide-y divide-stone-100 overflow-y-auto rounded-lg border border-stone-200 bg-white">
              {detail.adLeads.slice(0, 60).map((l) => (
                <li key={l.id} onClick={() => onOpen(l.id)} className="flex cursor-pointer items-center gap-2 px-3 py-2 hover:bg-stone-50">
                  <span className="min-w-0 flex-1 truncate text-sm">{l.name}</span>
                  <span className="text-[11px] text-stone-400">{relTime(l.created_at)}</span>
                  <StatusPill status={l.status} short />
                </li>
              ))}
              {detail.adLeads.length === 0 && <li className="px-3 py-4 text-xs text-stone-400">No leads in this period.</li>}
            </ul>
          </div>
        </div>
      )}
    </li>
  );
}
