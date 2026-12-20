import { BASE, ici, origine } from '../lib/base';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createCampaign, extendTrial, templateApi, toast, useStore } from '../lib/store';
import { addonLabel, trialInfo, isWon, type Account, type Campaign, type CampaignAddon, type Creative } from '../lib/types';
import { readiness, displayStage, type Readiness } from '../lib/readiness';
import { healthFor, type Health } from '../lib/health';
import { clientNumbers, range, inRange, bookedLike, attendedLike, safeDiv, summarySentence, syncedAgo, type Period } from '../lib/metrics';
import { VOCAB } from '../lib/vocab';
import { fmtDay, fmtTime, firstName, gbp, gbp2, num, pct, relTime } from '../lib/format';
import { Card, Funnel, Icon, Label, Pill, Stat, btn, input } from './ui';
import { DeleteClientButton, Mark } from './ClientsPage';
import { ContactCard, GhlForm, MoneyCard, UpdatesCard } from './ClientManagePage';
import { CreativesTab } from './LaunchPage';
import ClientAdsView from './ClientAdsView';
import StatusTab from './StatusTab';
import { goLiveChecks, goLiveSummary } from '../lib/checks';
import { DangerZone, HealthPill, StageMenu, StagePill, WaitingOn } from './ReadinessCard';
import MonthByMonth from './MonthByMonth';
import LeadsPage from './LeadsPage';
import FilesPage from './FilesPage';
import PeoplePage from './PeoplePage';
import { TRIAL } from '../lib/offer';

export type StaffTab = 'overview' | 'status' | 'campaign' | 'leads' | 'money' | 'settings';
export const STAFF_TABS: { key: StaffTab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'status', label: 'Status' },
  { key: 'campaign', label: 'Campaign' },
  { key: 'leads', label: 'Leads' },
  { key: 'money', label: 'Money' },
  { key: 'settings', label: 'Settings' },
];
export const STAFF_TAB_KEYS = STAFF_TABS.map((t) => t.key);
export default function ClientPage({ tab, onNav, onOpenLead, onAddLead, params }: { tab: StaffTab; onNav: (to: string) => void; onOpenLead: (id: string) => void; onAddLead: () => void; params: URLSearchParams }) {
  const { account, steps, creatives, payments, ads, stats, targetCpl, campaigns, leads } = useStore();
  if (!account) return null;
  const a = account;
  const mine = payments.filter((p) => p.account_id === a.id);
  const approved = creatives.filter((c) => c.status === 'approved' || c.status === 'published').length;
  const r = readiness({ account: a, steps, creatives: { approved, made: creatives.length }, payments: mine });
  const stage = displayStage(a, r);
  const health = healthFor(a, stage, stats.find((x) => x.account_id === a.id), targetCpl);
  const trial = trialInfo(a);
  const inTrial = a.status === 'trial' || a.status === 'trial_ended';
  const base = `/clients/${a.slug}`;
  const liveAds = ads.filter((x) => x.status === 'active').length;
  const onboardingLink = `${origine()}/onboard/${a.onboarding_token}`;
  const copy = async (text: string, msg: string) => { await navigator.clipboard?.writeText(text); toast(msg); };
  const docUrl = (a.drive as { profile_doc_url?: string; profile_doc?: string })?.profile_doc_url ?? ((a.drive as { profile_doc?: string })?.profile_doc ? `https://docs.google.com/document/d/${(a.drive as { profile_doc?: string }).profile_doc}/edit` : null);

  // Status badge = the go-live checklist for the campaign in view (or the primary one).
  const statusCampaign = (() => { const sl = params.get('campaign'); const p = campaigns.find((c) => c.is_primary); return sl ? (campaigns.find((c) => c.slug === sl) ?? p) : p; })();
  const goLive = goLiveSummary(goLiveChecks({ account: a, campaign: statusCampaign, creatives, ads, origin: origine() }));
  const badge: Partial<Record<StaffTab, { text: string; ok: boolean }>> = {
    status: { text: `${goLive.done}/${goLive.total}`, ok: goLive.done === goLive.total },
    campaign: { text: liveAds ? `${liveAds} live` : '', ok: liveAds > 0 },
    leads: { text: leads.length ? String(leads.length) : '', ok: leads.length > 0 },
  };

  // Every tab is always visible: a page you can land on from a link must have a tab (Sam, 2 Dec 2026: "it feels like a hidden page").
  const visibleTabs = STAFF_TABS;

  return (
    <div className="space-y-4">
      {/* Header card */}
      <div className="-mx-4 border-b border-stone-200 bg-white px-4 pt-4 md:mx-0 md:rounded-2xl md:border md:shadow-sm">
        <div className="flex flex-wrap items-start gap-3">
          <Mark account={a} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-bold tracking-tight text-stone-900">{a.name}</h1>
              <StagePill a={a} r={r} size="md" />
              {inTrial && trial && !trial.over && (
                <Pill cls="bg-orange-50 text-orange-800 ring-orange-200">Day {trial.day} of {trial.total} · ends {fmtDay(trial.ends)}</Pill>
              )}
              <HealthPill a={a} h={health} editable />
            </div>
            <p className="truncate text-sm text-stone-500">
              {[a.trade, a.profile?.town ?? a.area].filter(Boolean).join(' · ') || a.category || ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StageMenu a={a} r={r} />
            <a href={`${BASE}/c/${a.slug}?as=client`} target="_blank" rel="noreferrer" className={`${btn.secondary} h-9`} title="See exactly what the client sees">
              <Icon name="external" className="h-4 w-4" /> View as client
            </a>
            {a.drive?.url && (
              <a href={a.drive.url} target="_blank" rel="noreferrer" className={`${btn.secondary} h-9`}>
                <Icon name="folder" className="h-4 w-4" /> Drive
              </a>
            )}
          </div>
        </div>

        {inTrial && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-orange-50 px-3 py-2">
            <div className="h-1.5 min-w-[120px] flex-1 overflow-hidden rounded-full bg-white">
              <div className="h-full rounded-full bg-orange-500 transition-all" style={{ width: `${trial?.pct ?? 0}%` }} />
            </div>
            <span className="text-xs text-orange-900">
              {trial?.over
                ? `${TRIAL.shortLabel} ended ${fmtDay(trial.ends)}. Paid happens on its own when Stripe bills; otherwise use Change stage.`
                : `${TRIAL.shortLabel} ends ${fmtDay(trial?.ends ?? null)}.`}
            </span>
            <button onClick={() => void extendTrial(a.id, 7)} className={`${btn.secondary} h-8 px-2.5 text-xs`}>+7 days</button>
          </div>
        )}

        <nav className="no-scrollbar -mx-4 mt-3 flex gap-1 overflow-x-auto px-4 md:mx-0 md:px-0">
          {visibleTabs.map((t) => {
            const b = badge[t.key];
            return (
              <button
                key={t.key}
                onClick={() => onNav(t.key === 'overview' ? base : `${base}/${t.key}`)}
                className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1 text-sm font-semibold transition ${tab === t.key ? 'border-accent text-stone-900' : 'border-transparent text-stone-500 hover:text-stone-800'}`}
              >
                {t.label}
                {b?.text ? (
                  <span className={`rounded-full px-1.5 text-[10px] font-bold ${b.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-500'}`}>
                    {b.text}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>

      {tab === 'overview' && <Overview a={a} r={r} health={health} onNav={onNav} onOpenLead={onOpenLead} params={params} />}
      {tab === 'status' && <StatusTab a={a} params={params} onNav={onNav} />}
      {tab === 'campaign' && <CampaignTab a={a} onNav={onNav} params={params} />}
      {tab === 'leads' && (
        <div className="space-y-3">
          <CampaignFilter params={params} onNav={onNav} base={base} />
          <LeadsPage
            onOpen={onOpenLead}
            onAdd={onAddLead}
            params={params}
            onNav={(to) => onNav(to.startsWith('/') && !to.startsWith('/clients') ? `/c/${a.slug}${to}` : to)}
          />
        </div>
      )}
      {tab === 'money' && <MoneyCard a={a} />}
      {tab === 'settings' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <ContactCard a={a} onboardingLink={onboardingLink} onCopy={copy} />
            <GhlForm a={a} onClose={() => undefined} />
            <Card className="p-4">
              <Label>Links</Label>
              <dl className="mt-2 grid grid-cols-1 gap-y-1.5 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-stone-400">Onboarding link</dt>
                  <dd>
                    <button onClick={() => void copy(onboardingLink, 'Onboarding link copied')} className="underline decoration-stone-300 hover:decoration-brand">
                      Copy
                    </button>
                  </dd>
                </div>
                <div>
                  <dt className="text-stone-400">Portal</dt>
                  <dd className="truncate">{window.location.host}{BASE}/c/{a.slug}</dd>
                </div>
                {docUrl && (
                  <div>
                    <dt className="text-stone-400">Onboarding doc</dt>
                    <dd>
                      <a className="underline" href={docUrl} target="_blank" rel="noreferrer">Open in Drive ↗</a>
                    </dd>
                  </div>
                )}
              </dl>
            </Card>
            <FilesPage />
            <DangerZone>
              <DeleteClientButton a={a} onDone={() => onNav('/clients')} />
            </DangerZone>
          </div>
          <PeoplePage scope="client" />
        </div>
      )}
    </div>
  );
}

/** Campaign filter pill row. Only renders when the client has 2+ campaigns.
 *  Uses `filterCampaign=<slug>` in the URL — separate from `campaign=<slug>` which selects the build tab. */
function CampaignFilter({ params, onNav, base }: { params: URLSearchParams; onNav: (to: string) => void; base: string }) {
  const { campaigns, campaignsSupported } = useStore();
  if (!campaignsSupported || campaigns.length < 2) return null;
  const selected = params.get('filterCampaign') ?? null;
  const setFilter = (slug: string | null) => {
    const next = new URLSearchParams(params);
    if (slug) next.set('filterCampaign', slug);
    else next.delete('filterCampaign');
    // Preserve the current path (strip base, keep the rest)
    const path = ici().replace(base, '') || '';
    onNav(`${base}${path}?${next.toString()}`);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button onClick={() => setFilter(null)}
        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${!selected ? 'bg-stone-900 text-white ring-stone-900' : 'ring-stone-200 text-stone-500 hover:ring-stone-400'}`}>
        All campaigns
      </button>
      {campaigns.map((c) => (
        <button key={c.id} onClick={() => setFilter(c.slug)}
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${selected === c.slug ? 'bg-stone-900 text-white ring-stone-900' : 'ring-stone-200 text-stone-500 hover:ring-stone-400'}`}>
          {c.name}
        </button>
      ))}
    </div>
  );
}

function Overview({ a, r, health, onNav, onOpenLead, params }: { a: Account; r: Readiness; health: Health; onNav: (to: string) => void; onOpenLead: (id: string) => void; params: URLSearchParams }) {
  const { leads: allLeads, bookings, members, insights: allInsights, ads: allAds, lastAdSync, me, pageStats, campaigns, campaignsSupported, creatives } = useStore();
  const [period, setPeriod] = useState<Period>('30d');

  // Campaign filter: when ?filterCampaign= is set, scope leads/ads/insights to that campaign.
  const filterSlug = params.get('filterCampaign');
  const selectedCampaign = useMemo(
    () => (filterSlug && campaignsSupported && campaigns.length >= 2 ? (campaigns.find((c) => c.slug === filterSlug) ?? null) : null),
    [filterSlug, campaigns, campaignsSupported],
  );
  // Leads filtered by campaign_id. null campaign_id counts as primary.
  const leads = useMemo(() => {
    if (!selectedCampaign) return allLeads;
    return allLeads.filter((l) =>
      selectedCampaign.is_primary
        ? l.campaign_id === null || l.campaign_id === selectedCampaign.id
        : l.campaign_id === selectedCampaign.id
    );
  }, [allLeads, selectedCampaign]);
  // Bridge: Meta ad IDs for the selected campaign (creatives.meta.ad_id). Used to filter both insights and liveAds.
  const campaignAdIds = useMemo<Set<string> | null>(() => {
    if (!selectedCampaign) return null;
    const ids = new Set(
      creatives
        .filter((c) => selectedCampaign.is_primary ? (!c.campaign_id || c.campaign_id === selectedCampaign.id) : c.campaign_id === selectedCampaign.id)
        .map((c) => c.meta?.ad_id).filter(Boolean) as string[],
    );
    return ids;
  }, [creatives, selectedCampaign]);
  // Ad insight rows filtered to the selected campaign's ads.
  const insights = useMemo(() => {
    if (!campaignAdIds || !campaignAdIds.size) return allInsights;
    return allInsights.filter((i) => campaignAdIds.has(i.ad_id));
  }, [allInsights, campaignAdIds]);

  const n = useMemo(() => clientNumbers(period, { leads, bookings, members, insights, lastAdSync }), [period, leads, bookings, members, insights, lastAdSync]);
  const liveAds = useMemo(() => {
    const all = allAds.filter((x) => x.status === 'active');
    if (!campaignAdIds || !campaignAdIds.size) return all;
    return all.filter((ad) => campaignAdIds.has(ad.id));
  }, [allAds, campaignAdIds]);
  const base = `/clients/${a.slug}`;
  const isInBuild = a.status === 'onboarding';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Morning' : hour < 18 ? 'Afternoon' : 'Evening';

  // Cohort funnel for the period
  const funnelData = useMemo(() => {
    const r2 = range(period);
    const inP = inRange(r2);
    const cohort = leads.filter((l) => inP(l.created_at));
    const cIds = new Set(cohort.map((l) => l.id));
    const booked = new Set([
      ...bookings.filter((b) => cIds.has(b.lead_id) && b.status !== 'cancelled').map((b) => b.lead_id),
      ...cohort.filter((l) => bookedLike(l.status)).map((l) => l.id),
    ]);
    const attended = new Set([
      ...bookings.filter((b) => cIds.has(b.lead_id) && b.status === 'attended').map((b) => b.lead_id),
      ...cohort.filter((l) => attendedLike(l.status)).map((l) => l.id),
    ]);
    return { leads: cohort.length, booked: booked.size, attended: attended.size, won: cohort.filter((l) => isWon(l.status)).length };
  }, [leads, bookings, period]);

  // Today / upcoming bookings
  const todayBookings = useMemo(() => {
    const s = new Date(); s.setHours(0, 0, 0, 0);
    const e = s.getTime() + 86400000;
    return bookings.filter((b) => b.status !== 'cancelled' && new Date(b.at).getTime() >= s.getTime() && new Date(b.at).getTime() < e).sort((a, b) => a.at.localeCompare(b.at));
  }, [bookings]);
  const upcomingBookings = useMemo(() => {
    const s = new Date(); s.setHours(0, 0, 0, 0); const e = s.getTime() + 86400000;
    return bookings.filter((b) => b.status === 'scheduled' && new Date(b.at).getTime() >= e).sort((a, b) => a.at.localeCompare(b.at)).slice(0, 5);
  }, [bookings]);

  // Landing page
  const landingLive = a.launch?.landing?.status === 'live';
  const landingLeads = useMemo(() => {
    const ps = pageStats.find((p) => (p as { page_url?: string }).page_url?.includes(`/go/${a.slug}`));
    return (ps as { leads_total?: number } | undefined)?.leads_total ?? null;
  }, [pageStats, a.slug]);

  // Action strip items (live clients)
  const actionItems = useMemo(() => {
    const items: { key: string; text: string; why: string; tone: 'red' | 'amber' | 'blue' | 'orange'; button: { label: string; to: string } }[] = [];
    if (health.level === 'risk') items.push({ key: 'h-risk', text: 'At risk', why: health.reason, tone: 'red', button: { label: 'Open campaign', to: `${base}/campaign` } });
    else if (health.level === 'watch') items.push({ key: 'h-watch', text: 'Watch', why: health.reason, tone: 'amber', button: { label: 'Open campaign', to: `${base}/campaign` } });
    const newL = leads.filter((l) => l.status === 'new').length;
    if (newL) items.push({ key: 'new-leads', text: `${num(newL)} new lead${newL > 1 ? 's' : ''} to contact`, why: "Haven't been reached yet", tone: 'blue', button: { label: 'Open leads', to: `${base}/leads` } });
    const noS = leads.filter((l) => l.status === 'no_show').length;
    if (noS) items.push({ key: 'no-shows', text: `${num(noS)} no-show${noS > 1 ? 's' : ''} to rebook`, why: 'Did not attend', tone: 'orange', button: { label: 'Open leads', to: `${base}/leads` } });
    const offers = leads.filter((l) => l.status === 'follow_up' || (l.status === 'offer_made' && Date.now() - new Date(l.updated_at).getTime() > 2 * 86400000)).length;
    if (offers) items.push({ key: 'offers', text: `${num(offers)} offer${offers > 1 ? 's' : ''} to chase`, why: 'Follow-up needed', tone: 'amber', button: { label: 'Open leads', to: `${base}/leads` } });
    return items.slice(0, 4);
  }, [leads, health, base]);

  if (isInBuild) {
    const waitingUs = r.missing.filter((i) => i.waitingOn === 'us');
    const waitingClient = r.missing.filter((i) => i.waitingOn === 'client');
    return (
      <div className="space-y-4">
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-2.5">
            <div>
              <span className="text-sm font-semibold text-stone-900">In build</span>
              <span className="ml-2 text-xs text-stone-500">{r.done} of {r.total} items ready</span>
            </div>
            <button onClick={() => onNav(`${base}/campaign`)} className={btn.ghost}>Open campaign <Icon name="right" className="h-3 w-3" /></button>
          </div>
          <div className="px-4 py-3">
            <div className="flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-100">
                <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.round((r.done / r.total) * 100)}%` }} />
              </div>
              <span className="shrink-0 text-xs font-semibold tabular-nums text-stone-500">{r.done}/{r.total}</span>
            </div>
            {r.missing[0] && (
              <p className="mt-2 text-xs text-stone-600">
                Next: <span className="font-medium">{r.missing[0].label}</span>
                {' '}<WaitingOn who={r.missing[0].waitingOn} />
              </p>
            )}
            {waitingClient.length > 0 && (
              <p className="mt-1 text-xs text-stone-500">Client still owes: {waitingClient.map((i) => i.label).join(', ')}</p>
            )}
          </div>
        </Card>
        {waitingUs.length > 0 ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {waitingUs.slice(0, 4).map((item) => (
              <div key={item.key} className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-stone-900">{item.label}</p>
                  <p className="truncate text-xs text-stone-500">{item.detail}</p>
                </div>
                <button onClick={() => onNav(`${base}/${item.fix}`)} className={`${btn.secondary} shrink-0 text-xs`}>Fix</button>
              </div>
            ))}
          </div>
        ) : (
          <Card className="p-4 text-center text-sm text-stone-400">
            {r.ready ? 'Everything in place — ready to launch.' : `${r.missing.length} item${r.missing.length > 1 ? 's' : ''} waiting on the client.`}
          </Card>
        )}
        <UpdatesCard />
      </div>
    );
  }

  // ── Live / paid / paused ──
  const OVERVIEW_PERIODS: { key: Period; label: string }[] = [
    { key: '7d', label: '7 days' },
    { key: '30d', label: '30 days' },
    { key: 'all', label: 'Lifetime' },
  ];
  return (
    <div className="space-y-4">
      {/* 1. Greeting + range pills */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="display text-xl">{greeting}, {me ? firstName(me.name) : 'team'}</h2>
          <p className="text-xs text-stone-500">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <div className="flex gap-1 rounded-lg bg-stone-100 p-1">
          {OVERVIEW_PERIODS.map((p) => (
            <button key={p.key} onClick={() => setPeriod(p.key)} className={`rounded-md px-2.5 py-1 text-xs font-semibold ${period === p.key ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-900'}`}>{p.label}</button>
          ))}
        </div>
      </div>

      {/* 2. Action strip */}
      {actionItems.length > 0 ? (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {actionItems.map((item) => (
            <OverviewActionCard key={item.key} text={item.text} why={item.why} tone={item.tone} buttonLabel={item.button.label} onButton={() => onNav(item.button.to)} />
          ))}
        </div>
      ) : (
        <Card className="px-4 py-3 text-sm text-stone-400">Nothing needs doing for {a.name} today.</Card>
      )}

      {/* 2b. Campaign filter — only when 2+ campaigns */}
      <CampaignFilter params={params} onNav={onNav} base={base} />

      {/* 3+4. Summary sentence + Results card + KPI grid */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-2">
          <Label>Results</Label>
          <span className="text-xs text-stone-400">{n.label} · {syncedAgo(n.syncedAt)}</span>
        </div>
        <p className="px-4 pt-3 text-sm text-stone-800">{summarySentence(a.name, n)}</p>
        <div className="mt-3 grid grid-cols-2 gap-px bg-stone-200 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Ad spend" value={gbp(n.spend)} sub={`${n.label} · ${num(liveAds.length)} live`} onClick={() => onNav(`${base}/campaign`)} />
          <Stat label="Leads" value={num(n.leads)} sub={`${num(n.adLeads)} from ads · ${n.label}`} onClick={() => onNav(`${base}/leads`)} />
          <Stat label="Booked" value={num(n.booked)} sub={`${pct(safeDiv(n.booked, n.leads))} of leads`} />
          <Stat label="Won" value={num(n.joined)} sub={`${num(n.adWins)} from ads`} accent />
          <Stat label="Cost per lead" value={n.cpl === null ? '—' : gbp2(n.cpl)} sub="spend ÷ ad leads" />
          <Stat label={VOCAB.newStat} value={gbp(n.clientRevenue)} sub={`${VOCAB.many.toLowerCase()} won value`} />
        </div>
      </Card>

      {/* 5. Funnel */}
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <Label>Funnel · {n.label}</Label>
          <span className="text-xs text-stone-400">leads that came in this period · % of previous step</span>
        </div>
        <Funnel steps={[
          { label: 'Leads', value: funnelData.leads, onClick: () => onNav(`${base}/leads`) },
          { label: 'Booked in', value: funnelData.booked },
          { label: 'Showed up', value: funnelData.attended },
          { label: VOCAB.recurring ? 'Signed up' : 'Won', value: funnelData.won, onClick: () => onNav(`${base}/leads`) },
        ]} />
      </Card>

      {/* 6. Active ads */}
      <Card>
        <div className="flex items-center justify-between border-b border-stone-100 px-4 py-2.5">
          <Label>Active ads · {liveAds.length}</Label>
          <button onClick={() => onNav(`${base}/campaign?view=ads`)} className={btn.ghost}>Open in campaign <Icon name="right" className="h-3 w-3" /></button>
        </div>
        {liveAds.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-stone-400">No ads live. Open the campaign tab to launch.</p>
        ) : (
          <ul className="divide-y divide-stone-50">
            {liveAds.slice(0, 6).map((ad) => {
              const insP = insights.filter((i) => i.ad_id === ad.id);
              const spend7 = insP.filter((i) => { const [y,m,d] = i.date.split('-').map(Number); return new Date(y,m-1,d).getTime() >= range('7d').from; }).reduce((a, i) => a + i.spend, 0);
              const leads7 = insP.filter((i) => { const [y,m,d] = i.date.split('-').map(Number); return new Date(y,m-1,d).getTime() >= range('7d').from; }).reduce((a, i) => a + i.leads, 0);
              const c = safeDiv(spend7, leads7);
              return (
                <li key={ad.id} className="flex items-center gap-3 px-4 py-2.5">
                  {ad.thumbnail_url ? <img src={ad.thumbnail_url} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" /> : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white" style={{ background: ad.swatch ?? '#a8a29e' }}><Icon name="megaphone" className="h-4 w-4" /></span>}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-stone-900">{ad.name}</p>
                    <p className="truncate text-xs text-stone-500">{ad.adset || ad.campaign}</p>
                  </div>
                  <div className="text-right text-xs tabular-nums text-stone-600">
                    <p className="text-sm font-semibold text-stone-900">{gbp(spend7)}</p>
                    <p>{num(leads7)} leads{c !== null ? ` @ ${gbp2(c)}` : ''}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {/* 7. Landing page */}
      <Card className="p-4">
        <div className="flex items-center justify-between">
          <Label>Landing page</Label>
          {landingLive && (
            <a href={`${BASE}/go/${a.slug}`} target="_blank" rel="noreferrer" className={btn.ghost}>Open ↗</a>
          )}
        </div>
        {landingLive ? (
          <div className="mt-2 flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live
            </span>
            {landingLeads !== null && <span className="text-xs text-stone-500">{num(landingLeads)} leads all time</span>}
            <span className="text-xs text-stone-400">/go/{a.slug}</span>
          </div>
        ) : (
          <p className="mt-2 text-xs text-stone-400">No live landing page. Build one in the campaign tab.</p>
        )}
      </Card>

      {/* 8. Bookings today + coming up */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="flex items-center justify-between border-b border-stone-100 px-4 py-2.5">
            <Label>Today</Label>
          </div>
          {todayBookings.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-stone-400">Nothing booked today.</p>
          ) : (
            <ul className="divide-y divide-stone-100">
              {todayBookings.map((b) => {
                const lead = leads.find((l) => l.id === b.lead_id);
                if (!lead) return null;
                return (
                  <li key={b.id} onClick={() => onOpenLead(lead.id)} className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-stone-50">
                    <span className="w-12 shrink-0 text-center text-sm font-bold tabular-nums">{fmtTime(b.at)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{lead.name}</p>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${b.status === 'attended' ? 'bg-emerald-50 text-emerald-700' : b.status === 'no_show' ? 'bg-orange-50 text-orange-700' : 'bg-stone-100 text-stone-500'}`}>
                      {b.status === 'attended' ? 'Came' : b.status === 'no_show' ? 'No show' : 'Booked'}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card>
          <div className="border-b border-stone-100 px-4 py-2.5">
            <Label>Coming up</Label>
          </div>
          {upcomingBookings.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-stone-400">No bookings ahead.</p>
          ) : (
            <ul className="divide-y divide-stone-100">
              {upcomingBookings.map((b) => {
                const lead = leads.find((l) => l.id === b.lead_id);
                if (!lead) return null;
                return (
                  <li key={b.id} onClick={() => onOpenLead(lead.id)} className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-stone-50">
                    <div className="w-12 shrink-0 text-center">
                      <p className="text-sm font-bold tabular-nums">{fmtTime(b.at)}</p>
                      <p className="text-[10px] text-stone-400">{new Date(b.at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}</p>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{lead.name}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      {/* 9. Month by month */}
      <MonthByMonth />

      {/* 10. Timeline */}
      <UpdatesCard />
    </div>
  );
}

function OverviewActionCard({ text, why, tone, buttonLabel, onButton }: { text: string; why: string; tone: 'red' | 'amber' | 'blue' | 'orange'; buttonLabel: string; onButton: () => void }) {
  const tones = { red: 'border-red-200 bg-red-50', amber: 'border-amber-200 bg-amber-50', blue: 'border-brand/20 bg-brand/5', orange: 'border-orange-200 bg-orange-50' };
  const textTones = { red: 'text-red-900', amber: 'text-amber-900', blue: 'text-brand', orange: 'text-orange-900' };
  return (
    <div className={`flex flex-col gap-2 rounded-xl border p-3 ${tones[tone]}`}>
      <div className="min-w-0">
        <p className={`text-sm font-semibold ${textTones[tone]}`}>{text}</p>
        <p className="text-xs text-stone-500">{why}</p>
      </div>
      <button onClick={onButton} className={`${btn.secondary} self-start text-xs`}>{buttonLabel} →</button>
    </div>
  );
}

/** The Campaign tab (Sam, 2 Dec 2026: "here's all the things that we've built so far… all edits will just happen inside Claude chat,
 *  we just need to clearly see what's built in here"). Read-only: the page (its real link), offer, ad copy, creatives, the campaign in
 *  Ads Manager, the ids wired up. No editors. `?view=creatives` (approve / publish / go live board) and `?view=ads` (results) are
 *  deep links, not pills. The Status tab says what is still to do. */
function CampaignTab({ a, onNav, params }: { a: Account; onNav: (to: string) => void; params: URLSearchParams }) {
  const { campaigns, campaignsSupported, creatives, ads, templates } = useStore();
  const [showNew, setShowNew] = useState(false);
  const base = `/clients/${a.slug}`;
  const selectedSlug = params.get('campaign');
  const primary = campaigns.find((c) => c.is_primary);
  const campaign: Campaign | undefined = selectedSlug ? (campaigns.find((c) => c.slug === selectedSlug) ?? primary) : primary;
  const view = params.get('view');
  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v === null) next.delete(k); else next.set(k, v); }
    const qs = next.toString();
    onNav(`${base}/campaign${qs ? `?${qs}` : ''}`);
  };
  const L = { ...(a.launch ?? {}), ...(campaign?.launch ?? {}) };
  const origin = origine();
  const goUrl = campaign && !campaign.is_primary ? `${origin}/go/${a.slug}/${campaign.slug}` : `${origin}/go/${a.slug}`;
  const l = L.landing; const copy = L.copy; const offer = L.offer; const C = L.campaign;
  const pageUrl = l?.url || goUrl; // a bespoke page saved on the campaign wins over the app's /go/ page
  const openUrl = l?.url ? l.url : `${goUrl}?preview=1`;
  const host = pageUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const mine = campaign ? creatives.filter((c) => c.campaign_id === campaign.id || (!c.campaign_id && campaign.is_primary)) : creatives;
  const approved = mine.filter((c) => c.status === 'approved' || c.status === 'published');
  const adById = new Map(ads.map((x) => [x.id, x]));
  const liveCreatives = mine.filter((c) => c.status === 'published' && adById.get(c.meta?.ad_id ?? '')?.status === 'active');
  const builtFrom = campaign?.template_id ? templates.find((t) => t.id === campaign.template_id) : null;
  const isLive = C?.status === 'ACTIVE';
  const adCount = Object.keys(C?.ads ?? {}).length;
  const nothing = !l?.headline && !l?.url && !(offer?.headline || offer?.name) && !copy?.bodies?.length && !mine.length && !C?.campaign_id;
  const saveAsTemplate = async () => {
    if (!campaign) return;
    const name = window.prompt('Name this landing page template', `${a.trade ?? a.category ?? 'Local service'} · ${addonLabel(campaign.addons)}`);
    if (!name) return;
    const summary = window.prompt('One line on when to use it (optional)', '') ?? '';
    const r = await templateApi<{ template?: { id: string } }>({ action: 'template_save', kind: 'landing', name, summary, from_campaign_id: campaign.id, from_account_id: a.id });
    if (r.ok && r.template?.id) await templateApi({ action: 'template_use', id: r.template.id, campaignId: campaign.id }, { quiet: true });
  };
  const switcher = (campaigns.length > 1 || campaignsSupported) ? (
    <div className="flex flex-wrap items-center gap-1.5">
      {campaigns.length > 1 && campaigns.map((c) => (
        <button key={c.id} onClick={() => go({ campaign: c.slug, view: null })}
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset transition ${
            campaign?.id === c.id ? 'bg-stone-900 text-white ring-stone-900' : 'ring-stone-200 text-stone-500 hover:ring-stone-400 hover:text-stone-800'
          }`}>
          <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${c.status === 'live' ? 'bg-emerald-400' : c.status === 'paused' ? 'bg-stone-400' : 'bg-amber-400'}`} />
          {c.name}
        </button>
      ))}
      {campaignsSupported && (
        <button onClick={() => setShowNew(true)} className="text-[11px] font-medium text-stone-400 hover:text-stone-600">+ New campaign</button>
      )}
    </div>
  ) : null;

  if (view === 'ads' || view === 'creatives') {
    return (
      <div className="space-y-3">
        <button onClick={() => go({ view: null })} className={btn.ghost}><Icon name="left" className="h-3 w-3" /> Back to campaign</button>
        {view === 'ads' ? <ClientAdsView onNav={onNav} campaignFilter={campaign} /> : <CreativesTab a={a} campaign={campaign} />}
      </div>
    );
  }
  const setupBits = [a.meta?.ad_account_id ? `Ad account ${a.meta.ad_account_id}` : 'No ad account', a.meta?.page_id ? `page ${L.meta?.page_name ?? a.meta.page_id}` : 'no page id', a.meta?.pixel_id ? `pixel ${a.meta.pixel_id}` : 'no pixel', a.ghl?.location_id ? `CRM ${a.ghl.location_name ?? a.ghl.location_id}` : (a.whatsapp_number || a.contact_phone) ? `WhatsApp ${a.whatsapp_number || a.contact_phone}` : 'no CRM or WhatsApp'];
  return (
    <>
      {showNew && <NewCampaignModal a={a} onClose={() => setShowNew(false)} onCreated={(slug) => go({ view: null, campaign: slug })} />}
      <div className="space-y-4">
        {switcher && <div className="flex flex-wrap items-center justify-between gap-2">{switcher}</div>}

        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-2.5">
            <Label>Built so far{campaign && campaigns.length > 1 ? ` · ${campaign.name}` : ''}</Label>
            <button onClick={() => onNav(`${base}/status${campaign && !campaign.is_primary ? `?campaign=${campaign.slug}` : ''}`)} className={btn.ghost}>What's left <Icon name="right" className="h-3 w-3" /></button>
          </div>
          {nothing ? (
            <p className="px-4 py-8 text-center text-sm text-stone-400">Nothing built yet for {a.name}. Ask Claude in chat; pages land here as a campaign, ads as creatives.</p>
          ) : (
            <div className="divide-y divide-stone-50">
              <Built title="Landing page" ok={l?.status === 'live'} pill={l?.status === 'live' ? 'Live' : (l?.headline || l?.url) ? 'Draft' : 'None'}
                lines={(l?.headline || l?.url) ? [host, [l?.headline ? `"${l.headline}"` : null, l?.questions?.length ? `${l.questions.length} questions` : null, campaign ? addonLabel(campaign.addons) : null, builtFrom ? `from template: ${builtFrom.name}` : null].filter(Boolean).join(' · ')] : ['No page yet.']}
                actions={(l?.headline || l?.url) ? <>
                  <a href={openUrl} target="_blank" rel="noreferrer" className={btn.ghost}><Icon name="external" className="h-3 w-3" /> Open</a>
                  <button onClick={() => { void navigator.clipboard?.writeText(pageUrl); toast('Link copied'); }} className={btn.ghost}>Copy link</button>
                  {campaign && !builtFrom && <button onClick={() => void saveAsTemplate()} className={btn.ghost} title="Keep this page in the Library so Claude builds from it next time"><Icon name="pin" className="h-3 w-3" /> Save as template</button>}
                  {builtFrom && <button onClick={() => onNav('/library')} className={btn.ghost}><Icon name="pin" className="h-3 w-3" /> Library</button>}
                </> : null} />

              <Built title="Offer" ok={!!(offer?.headline || offer?.name)} pill={offer?.price ?? ''}
                lines={[offer?.headline || offer?.name || 'No offer saved yet.', [offer?.guarantee, offer?.audience].filter(Boolean).join(' · ')]} />

              <Built title="Ad copy" ok={!!copy?.bodies?.length} pill={copy?.bodies?.length ? `${copy.bodies.length} texts` : 'None'}
                lines={copy?.bodies?.length ? [copy.bodies[0].split('\n')[0].slice(0, 100), `${copy.titles?.length ?? 0} headlines · ${copy.descriptions?.length ?? 0} descriptions${copy.updated_at ? ` · ${relTime(copy.updated_at)}` : ''}`] : ['No ad copy saved yet.']} />

              <Built title="Creatives" ok={approved.length > 0} pill={mine.length ? `${mine.length} made` : 'None'}
                lines={mine.length ? [`${approved.length} approved · ${approved.filter((c) => c.client_status === 'approved').length} client-approved · ${liveCreatives.length} live`] : ['No creatives yet.']}
                thumbs={mine.length ? <Thumbs items={[...approved, ...mine.filter((c) => !approved.includes(c))]} /> : null}
                actions={mine.length ? <button onClick={() => go({ view: 'creatives' })} className={btn.ghost} title="Approve, send to the client, publish, go live">Approvals <Icon name="right" className="h-3 w-3" /></button> : null} />

              {C?.campaign_id && (
                <Built title="Campaign in Ads Manager" ok={isLive} pill={isLive ? 'Live' : 'Paused'}
                  lines={[`${C.name ?? 'Campaign'} · ${adCount} ad${adCount === 1 ? '' : 's'}${C.live_at ? ` · live since ${fmtDay(C.live_at)}` : ''}`]}
                  actions={<>
                    {C.link && <a href={C.link} target="_blank" rel="noreferrer" className={btn.ghost}><Icon name="external" className="h-3 w-3" /> Ads Manager</a>}
                    <button onClick={() => go({ view: 'ads' })} className={btn.ghost}>Results <Icon name="right" className="h-3 w-3" /></button>
                  </>} />
              )}

              <Built title="Wired up" ok={!!a.meta?.ad_account_id && !!a.meta?.pixel_id} pill="" lines={[setupBits.join(' · ')]} />
            </div>
          )}
        </Card>
        <p className="px-1 text-[11px] text-stone-400">Everything here is changed in Claude chat. Say <span className="font-semibold text-stone-500">"store this as a template"</span> to keep a page or an ad in the Library for the next client.</p>
      </div>
    </>
  );
}

function Built({ title, ok, pill, lines, thumbs, actions }: { title: string; ok: boolean; pill: string; lines: string[]; thumbs?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${ok ? 'bg-emerald-500' : 'bg-stone-300'}`} />
          <p className="text-sm font-semibold text-stone-900">{title}</p>
          {pill ? <Pill cls={ok ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-stone-100 text-stone-600 ring-stone-200'}>{pill}</Pill> : null}
        </div>
        {lines.filter(Boolean).map((t, i) => <p key={i} className={`mt-0.5 truncate pl-4 text-xs ${i === 0 ? 'text-stone-700' : 'text-stone-400'}`} title={t}>{t}</p>)}
        {thumbs ? <div className="mt-2 pl-4">{thumbs}</div> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-1 pt-0.5">{actions}</div> : null}
    </div>
  );
}

function Thumbs({ items, max = 10 }: { items: Creative[]; max?: number }) {
  const shown = items.slice(0, max);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {shown.map((c) => (
        <a key={c.id} href={c.drive_file_id ? `https://drive.google.com/file/d/${c.drive_file_id}/view` : undefined} target="_blank" rel="noreferrer" title={`${c.headline || c.name} · ${c.status}`}
          className={`block h-12 w-10 overflow-hidden rounded-md bg-stone-100 ring-1 ${c.status === 'approved' || c.status === 'published' ? 'ring-emerald-300' : c.status === 'rejected' ? 'ring-stone-200 opacity-40' : 'ring-stone-200'}`}>
          {c.thumb ? <img src={c.thumb} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-stone-300"><Icon name={c.kind === 'video' ? 'megaphone' : 'file'} className="h-4 w-4" /></div>}
        </a>
      ))}
      {items.length > max ? <span className="text-[11px] text-stone-400">+{items.length - max}</span> : null}
    </div>
  );
}

function NewCampaignModal({ a, onClose, onCreated }: { a: Account; onClose: () => void; onCreated: (slug: string) => void }) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [addons, setAddons] = useState<CampaignAddon[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setSlug(name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60));
  }, [name]);
  const toggleAddon = (a: CampaignAddon) => setAddons((prev) => prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]);
  const go = async () => {
    if (!name.trim() || !slug.trim()) return;
    setBusy(true);
    const created = await createCampaign({ name: name.trim(), slug: slug.trim(), addons });
    setBusy(false);
    onClose();
    if (created) onCreated(created.slug);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h2 className="text-base font-bold text-stone-900">New campaign</h2>
        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">Name</label>
            <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Spring offer · August push" autoFocus />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              URL slug · <span className="font-mono font-normal text-stone-500">/go/{a.slug}/{slug || '…'}</span>
            </label>
            <input className={input} value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} placeholder="auto-filled from name" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">Add-ons</label>
            <div className="flex flex-wrap gap-2">
              {(['whatsapp', 'scheduling'] as CampaignAddon[]).map((addon) => (
                <button key={addon} type="button" onClick={() => toggleAddon(addon)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset capitalize ${addons.includes(addon) ? 'bg-stone-900 text-white ring-stone-900' : 'ring-stone-200 text-stone-600 hover:ring-stone-400'}`}>
                  {addon === 'whatsapp' ? 'WhatsApp' : 'Scheduling'}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-stone-500">{addonLabel(addons)}</p>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className={btn.secondary}>Cancel</button>
          <button onClick={() => void go()} disabled={busy || !name.trim() || !slug.trim()} className={btn.dark}>{busy ? 'Creating…' : 'Create campaign'}</button>
        </div>
      </div>
    </div>
  );
}

