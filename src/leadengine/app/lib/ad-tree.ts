/**
 * The Ads tree: campaigns → ad sets → ads, with the numbers rolled up (Sam, 10 Dec 2026: "like the ads manager, so campaigns, ad sets,
 * and ads, but easier to navigate"). Pure functions; ClientAdsView only renders what comes out of here.
 *
 * Every node carries the same AdTotals an ad does (Meta side summed from ad_insights_daily, CRM side from the leads attributed to its ads),
 * so any column from lib/ad-columns.ts works at any level and a campaign's cost per lead is weighted, not averaged.
 * Ads synced before migration 0018 have no campaign_id/adset_id: they are grouped by the campaign and ad set NAMES Meta gave them
 * ("synthetic" nodes, no switch) until the next sync fills the ids in.
 */
import type { Ad, AdInsightDay, Booking, Lead, Member, MetaAdset, MetaCampaign } from './types';
import { EMPTY_TOTALS, sumInsights, type AdTotals } from './ad-columns';
import { dayInRange, range, tally, type Period } from './metrics';
import { gbp } from './format';

export type Level = 'campaign' | 'adset' | 'ad';
export type Status3 = 'active' | 'paused' | 'ended';
export type Node = {
  level: Level;
  id: string;
  name: string;
  parentId: string | null;
  status: Status3;
  own_status: 'ACTIVE' | 'PAUSED' | null;
  effective_status: string | null;
  /** Grouped by name because the ids are not synced yet: no switch, numbers still roll up. */
  synthetic: boolean;
  totals: AdTotals;
  children: Node[];
  counts: { adsets: number; ads: number; activeAds: number };
  ad?: Ad;
  campaign?: MetaCampaign;
  adset?: MetaAdset;
};
export type Show = 'active' | 'inactive' | 'all';
export type Sort = { key: string; dir: 'asc' | 'desc' };
export type Crm = { leads: Lead[]; bookings: Booking[]; members: Member[] };

export function sumTotals(list: AdTotals[]): AdTotals {
  const t: AdTotals = { ...EMPTY_TOTALS };
  for (const x of list) for (const k of Object.keys(t) as (keyof AdTotals)[]) t[k] += x[k];
  return t;
}

/** Meta totals for one ad over the period plus what its leads did afterwards. */
export function adTotals(ad: Ad, insights: AdInsightDay[], period: Period, crm: Crm): AdTotals {
  const r = range(period);
  const inD = dayInRange(r);
  const totals = sumInsights(insights.filter((i) => i.ad_id === ad.id && inD(i.date)));
  const t = tally(r, crm.leads, crm.bookings, crm.members, insights, { adId: ad.id });
  totals.leadsCrm = t.leads; totals.booked = t.booked; totals.attended = t.attended; totals.members = t.newMembers; totals.revenue = t.mrrAdded + t.oneOffAdded;
  return totals;
}

const SYN = 'name:';
const derived = (children: Node[]): Status3 => (children.some((c) => c.status === 'active') ? 'active' : children.some((c) => c.status === 'paused') ? 'paused' : 'ended');

/** The whole tree for one client. `scope` (optional) keeps only these ad ids (the Campaign tab's filter). */
export function buildTree(input: { ads: Ad[]; insights: AdInsightDay[]; campaigns: MetaCampaign[]; adsets: MetaAdset[]; period: Period; crm: Crm; scope?: Set<string> | null }): Node[] {
  const ads = input.scope ? input.ads.filter((a) => input.scope!.has(a.id)) : input.ads;
  const campById = new Map(input.campaigns.map((c) => [c.id, c]));
  const setById = new Map(input.adsets.map((s) => [s.id, s]));
  const leaf = (ad: Ad): Node => ({
    level: 'ad', id: ad.id, name: ad.name, parentId: null, status: ad.status, own_status: ad.own_status ?? null, effective_status: ad.effective_status ?? null, synthetic: false,
    totals: adTotals(ad, input.insights, input.period, input.crm), children: [], counts: { adsets: 0, ads: 1, activeAds: ad.status === 'active' ? 1 : 0 }, ad,
  });
  // Group ads under their ad set (by id when synced, by name otherwise), ad sets under their campaign.
  const setNodes = new Map<string, Node>();
  const campNodes = new Map<string, Node>();
  const campKeyOf = (ad: Ad) => (ad.campaign_id && campById.has(ad.campaign_id) ? ad.campaign_id : `${SYN}${ad.campaign || 'No campaign'}`);
  const setKeyOf = (ad: Ad, campKey: string) => (ad.adset_id && setById.has(ad.adset_id) ? ad.adset_id : `${SYN}${campKey}/${ad.adset || 'No ad set'}`);
  const ensureCamp = (key: string, ad?: Ad): Node => {
    let n = campNodes.get(key);
    if (n) return n;
    const c = campById.get(key);
    n = c
      ? { level: 'campaign', id: c.id, name: c.name, parentId: null, status: c.status, own_status: c.own_status ?? null, effective_status: c.effective_status ?? null, synthetic: false, totals: { ...EMPTY_TOTALS }, children: [], counts: { adsets: 0, ads: 0, activeAds: 0 }, campaign: c }
      : { level: 'campaign', id: key, name: ad?.campaign || 'No campaign', parentId: null, status: 'ended', own_status: null, effective_status: null, synthetic: true, totals: { ...EMPTY_TOTALS }, children: [], counts: { adsets: 0, ads: 0, activeAds: 0 } };
    campNodes.set(key, n);
    return n;
  };
  const ensureSet = (key: string, camp: Node, ad?: Ad): Node => {
    let n = setNodes.get(key);
    if (n) return n;
    const s = setById.get(key);
    n = s
      ? { level: 'adset', id: s.id, name: s.name, parentId: camp.id, status: s.status, own_status: s.own_status ?? null, effective_status: s.effective_status ?? null, synthetic: false, totals: { ...EMPTY_TOTALS }, children: [], counts: { adsets: 0, ads: 0, activeAds: 0 }, adset: s }
      : { level: 'adset', id: key, name: ad?.adset || 'No ad set', parentId: camp.id, status: 'ended', own_status: null, effective_status: null, synthetic: true, totals: { ...EMPTY_TOTALS }, children: [], counts: { adsets: 0, ads: 0, activeAds: 0 } };
    setNodes.set(key, n);
    camp.children.push(n);
    return n;
  };
  for (const ad of ads) {
    const ck = campKeyOf(ad);
    const camp = ensureCamp(ck, ad);
    const set = ensureSet(setKeyOf(ad, ck), camp, ad);
    const n = leaf(ad); n.parentId = set.id; set.children.push(n);
  }
  // Campaigns and ad sets with no ads in scope still show (a built but empty campaign is a real thing to see), unless a scope is set.
  if (!input.scope) {
    for (const c of input.campaigns) ensureCamp(c.id);
    for (const s of input.adsets) { const camp = campNodes.get(s.campaign_id); if (camp) ensureSet(s.id, camp); }
  }
  // Roll up, bottom first.
  for (const set of setNodes.values()) {
    set.totals = sumTotals(set.children.map((c) => c.totals));
    set.counts = { adsets: 0, ads: set.children.length, activeAds: set.children.filter((c) => c.status === 'active').length };
    if (set.synthetic) set.status = derived(set.children);
  }
  for (const camp of campNodes.values()) {
    camp.totals = sumTotals(camp.children.map((c) => c.totals));
    camp.counts = { adsets: camp.children.length, ads: camp.children.reduce((n, s) => n + s.counts.ads, 0), activeAds: camp.children.reduce((n, s) => n + s.counts.activeAds, 0) };
    if (camp.synthetic) camp.status = derived(camp.children);
  }
  return [...campNodes.values()];
}

/** Every ad as a flat list (the "Ads only" view), parents attached for the sub-line. */
export function flatAds(tree: Node[]): Node[] {
  const out: Node[] = [];
  for (const c of tree) for (const s of c.children) for (const a of s.children) out.push(a);
  return out;
}

export const isOn = (n: Node) => (n.own_status ? n.own_status === 'ACTIVE' : n.status === 'active');

/** The small line under a name: running or not, and if not, why not. Same words at every level. */
export function delivery(n: Node): { label: string; cls: string; dot: string } {
  const e = n.effective_status ?? '';
  if (n.status === 'active') {
    if (['PENDING_REVIEW', 'IN_PROCESS', 'PREAPPROVED'].includes(e)) return { label: 'In review', cls: 'text-amber-700', dot: 'bg-amber-400' };
    if (e === 'WITH_ISSUES') return { label: 'Has issues', cls: 'text-amber-700', dot: 'bg-amber-400' };
    return { label: 'Active', cls: 'text-emerald-700', dot: 'bg-emerald-500' };
  }
  if (n.status === 'paused') {
    const on = isOn(n);
    if (e === 'CAMPAIGN_PAUSED') return { label: on ? 'On, campaign off' : 'Off, campaign off', cls: 'text-stone-500', dot: 'bg-stone-300' };
    if (e === 'ADSET_PAUSED') return { label: on ? 'On, ad set off' : 'Off, ad set off', cls: 'text-stone-500', dot: 'bg-stone-300' };
    return { label: 'Off', cls: 'text-stone-500', dot: 'bg-stone-300' };
  }
  if (e === 'DISAPPROVED') return { label: 'Rejected by Meta', cls: 'text-red-600', dot: 'bg-red-500' };
  if (n.synthetic && n.children.length === 0) return { label: 'Empty', cls: 'text-stone-400', dot: 'bg-stone-200' };
  return { label: e === 'ARCHIVED' ? 'Archived' : e === 'DELETED' ? 'Deleted' : 'Ended', cls: 'text-stone-400', dot: 'bg-stone-200' };
}

/** "$20/day · CBO", "$500 lifetime", "Budget on ad sets" for a campaign; "$10/day" or null for an ad set. */
export function budgetLine(n: Node): string | null {
  if (n.level === 'campaign' && n.campaign) {
    const c = n.campaign;
    if (c.daily_budget_pence) return `${gbp(c.daily_budget_pence / 100)}/day · campaign budget`;
    if (c.lifetime_budget_pence) return `${gbp(c.lifetime_budget_pence / 100)} lifetime · campaign budget`;
    return n.children.some((s) => s.adset?.daily_budget_pence || s.adset?.lifetime_budget_pence) ? 'Budget on the ad sets' : null;
  }
  if (n.level === 'adset' && n.adset) {
    const s = n.adset;
    if (s.daily_budget_pence) return `${gbp(s.daily_budget_pence / 100)}/day`;
    if (s.lifetime_budget_pence) return `${gbp(s.lifetime_budget_pence / 100)} lifetime`;
  }
  return null;
}

/** "Leeds +15 mi · 25 to 65 · Facebook, Instagram" from the trimmed targeting object. */
export function targetingLine(s: MetaAdset | undefined): string | null {
  const t = (s?.targeting ?? null) as { geo_locations?: Record<string, unknown>; age_min?: number; age_max?: number; genders?: number[]; publisher_platforms?: string[] } | null;
  if (!t) return null;
  const parts: string[] = [];
  const g = t.geo_locations ?? {};
  const places: string[] = [];
  for (const c of ((g.custom_locations ?? []) as Array<{ name?: string; address_string?: string; radius?: number; distance_unit?: string }>)) places.push(`${c.name ?? c.address_string ?? 'pin'}${c.radius ? ` +${c.radius} ${c.distance_unit === 'kilometer' ? 'km' : 'mi'}` : ''}`);
  for (const c of ((g.cities ?? []) as Array<{ name?: string; radius?: number; distance_unit?: string }>)) places.push(`${c.name ?? 'city'}${c.radius ? ` +${c.radius} ${c.distance_unit === 'kilometer' ? 'km' : 'mi'}` : ''}`);
  for (const r of ((g.regions ?? []) as Array<{ name?: string }>)) if (r.name) places.push(r.name);
  for (const z of ((g.zips ?? []) as Array<{ name?: string }>)) if (z.name) places.push(z.name);
  if (!places.length && Array.isArray(g.countries) && g.countries.length) places.push((g.countries as string[]).join(', '));
  if (places.length) parts.push(places.slice(0, 3).join(', ') + (places.length > 3 ? ` +${places.length - 3}` : ''));
  if (t.age_min || t.age_max) parts.push(`${t.age_min ?? 18} to ${t.age_max ?? 65}${t.age_max && t.age_max >= 65 ? '+' : ''}`);
  if (t.genders?.length === 1) parts.push(t.genders[0] === 1 ? 'Men' : 'Women');
  if (t.publisher_platforms?.length) parts.push(t.publisher_platforms.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(', '));
  return parts.length ? parts.join(' · ') : null;
}

const matches = (n: Node, show: Show) => (show === 'all' ? true : show === 'active' ? n.status === 'active' : n.status !== 'active');
const hits = (n: Node, needle: string) => [n.name, n.ad?.hook ?? ''].join(' ').toLowerCase().includes(needle);

/**
 * Keep the nodes that pass the Active / Inactive / All filter and the search, at every level. A parent stays when it or anything
 * under it passes; when the parent itself matched the search, all its children stay with it.
 */
export function filterTree(tree: Node[], show: Show, q: string): Node[] {
  const needle = q.trim().toLowerCase();
  const walk = (n: Node, parentHit: boolean): Node | null => {
    const selfHit = !needle || parentHit || hits(n, needle);
    const kids = n.children.map((c) => walk(c, selfHit && !!needle)).filter((c): c is Node => !!c);
    const selfOk = matches(n, show) && selfHit;
    if (!selfOk && !kids.length) return null;
    return { ...n, children: kids };
  };
  return tree.map((n) => walk(n, false)).filter((n): n is Node => !!n);
}

/** Sort each sibling group by a column (or by name), recursively. */
export function sortTree(tree: Node[], sort: Sort, value: (t: AdTotals) => number | null): Node[] {
  const cmp = (a: Node, b: Node) => {
    let c: number;
    if (sort.key === 'name') c = a.name.localeCompare(b.name);
    else {
      const va = value(a.totals), vb = value(b.totals);
      if (va === null && vb === null) c = 0; else if (va === null) return 1; else if (vb === null) return -1; else c = va - vb;
    }
    return sort.dir === 'asc' ? c : -c;
  };
  const walk = (list: Node[]): Node[] => [...list].sort(cmp).map((n) => ({ ...n, children: walk(n.children) }));
  return walk(tree);
}

/** Ads Manager deep link for a node of any level. */
export function managerLink(adAccountId: string | null, n?: Node): string | null {
  if (!adAccountId) return null;
  const base = `https://adsmanager.facebook.com/adsmanager/manage`;
  if (!n) return `${base}/campaigns?act=${adAccountId}`;
  if (n.synthetic) return `${base}/ads?act=${adAccountId}`;
  if (n.level === 'campaign') return `${base}/campaigns?act=${adAccountId}&selected_campaign_ids=${n.id}`;
  if (n.level === 'adset') return `${base}/adsets?act=${adAccountId}&selected_adset_ids=${n.id}`;
  return `${base}/ads?act=${adAccountId}&selected_ad_ids=${n.id}`;
}

/** Counts for the Active / Inactive / All chips: ads at the leaf level, which is what people mean by "how many are running". */
export function counts(tree: Node[]): { active: number; inactive: number; all: number } {
  const all = flatAds(tree);
  const active = all.filter((a) => a.status === 'active').length;
  return { active, inactive: all.length - active, all: all.length };
}
