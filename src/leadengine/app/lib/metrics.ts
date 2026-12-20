// Period maths shared by Dashboard, Ads and Members so every number is attributed the same way:
// leads by created_at · bookings by at · members by started_at · spend by date · wins by joined_at · losses by lost_at.
import type { Account, Ad, AdInsightDay, Booking, Lead, LeadStatus, Member } from './types';
import { isLost, isWon } from './types';
import { planMonthly } from './client-plans';
import { fmtDay, gbp, gbp2, num, relTime } from './format';
import { TRIAL } from './offer';

/** A status set by hand counts too: "booked" (or anything past it) means the lead got to a booking even with no diary row. */
export const POST_BOOKING_STATUSES: LeadStatus[] = ['booked', 'rescheduled', 'no_show', 'attended', 'offer_made', 'follow_up'];
export const ATTENDED_STATUSES: LeadStatus[] = ['attended', 'offer_made', 'follow_up'];
export const bookedLike = (s: LeadStatus) => POST_BOOKING_STATUSES.includes(s) || isWon(s);
export const attendedLike = (s: LeadStatus) => ATTENDED_STATUSES.includes(s) || isWon(s);

export type Period = 'today' | '7d' | 'month' | 'last_month' | '30d' | '90d' | 'quarter' | 'year' | 'all';
export const PERIODS: { key: Period; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7 days' },
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: '30d', label: '30 days' },
  { key: '90d', label: '90 days' },
  { key: 'quarter', label: 'Quarter' },
  { key: 'year', label: 'Year' },
  { key: 'all', label: 'Lifetime' },
];

export type Range = { from: number; to: number };
export function range(p: Period, now = new Date()): Range {
  // Calendar arithmetic, not N × 24h: across a clock change that drifts an hour and drops a day's insight row.
  const daysAgo = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n).getTime();
  if (p === 'all') return { from: 0, to: Infinity };
  if (p === 'today') return { from: daysAgo(0), to: Infinity };
  if (p === '7d') return { from: daysAgo(6), to: Infinity };
  if (p === '30d') return { from: daysAgo(29), to: Infinity };
  if (p === '90d') return { from: daysAgo(89), to: Infinity };
  if (p === 'year') return { from: new Date(now.getFullYear(), 0, 1).getTime(), to: Infinity };
  if (p === 'quarter') {
    const q = Math.floor(now.getMonth() / 3);
    return { from: new Date(now.getFullYear(), q * 3, 1).getTime(), to: Infinity };
  }
  const start = new Date(now.getFullYear(), now.getMonth() + (p === 'last_month' ? -1 : 0), 1).getTime();
  const end = p === 'last_month' ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : Infinity;
  return { from: start, to: end };
}
export const inRange = (r: Range) => (iso: string | null | undefined) => {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= r.from && t < r.to;
};
/** Insight rows are keyed by day (YYYY-MM-DD); compare on local midnight of that day. */
export const dayInRange = (r: Range) => (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(y, m - 1, d).getTime();
  return t >= r.from && t < r.to;
};
/** Days covered by a period, for daily averages (lifetime/large periods clamp to the data). */
export function daysIn(r: Range, now = new Date()): number {
  const to = r.to === Infinity ? now.getTime() + 1 : r.to;
  const from = r.from === 0 ? now.getTime() - 365 * 86400000 : r.from;
  return Math.max(1, Math.ceil((to - from) / 86400000));
}

export type FunnelTotals = {
  leads: number;
  adLeads: number;
  booked: number; // bookings made (not cancelled) in period
  attended: number;
  noShow: number;
  joined: number; // won in period
  lost: number;
  newMembers: number;
  mrrAdded: number;
  oneOffAdded: number;
  spend: number;
  impressions: number;
  clicks: number;
  metaLeads: number;
};

export const isTestLead = (l: { name: string; email?: string | null }): boolean =>
  /\bTEST\b/i.test(l.name) || /^e2e-/.test(l.email ?? '');

export function tally(r: Range, leads: Lead[], bookings: Booking[], members: Member[], insights: AdInsightDay[], filter?: { adId?: string; ownerId?: string | null }): FunnelTotals {
  const inP = inRange(r);
  const inD = dayInRange(r);
  const keep = (l: { ad_id?: string | null; owner_id?: string | null }) => {
    if (filter?.adId && l.ad_id !== filter.adId) return false;
    if (filter && 'ownerId' in filter && filter.ownerId !== undefined && l.owner_id !== filter.ownerId) return false;
    return true;
  };
  const ls = leads.filter(keep).filter((l) => !isTestLead(l));
  const leadById = new Map(ls.map((l) => [l.id, l]));
  const bs = bookings.filter((b) => leadById.has(b.lead_id) && inP(b.at) && b.status !== 'cancelled');
  const ms = members.filter(keep).filter((m) => inP(m.started_at));
  const ins = filter?.adId ? insights.filter((i) => i.ad_id === filter.adId) : filter?.ownerId !== undefined ? [] : insights;
  const insP = ins.filter((i) => inD(i.date));
  const created = ls.filter((l) => inP(l.created_at));
  const wins = ls.filter((l) => isWon(l.status) && inP(l.joined_at));
  // Leads moved to a booked / attended status by hand, with no diary row, still count.
  const hasBooking = new Set(bookings.map((b) => b.lead_id));
  const statusBooked = created.filter((l) => !hasBooking.has(l.id) && bookedLike(l.status)).length;
  const statusAttended = created.filter((l) => !hasBooking.has(l.id) && attendedLike(l.status)).length;
  return {
    leads: created.length,
    adLeads: created.filter((l) => l.source === 'meta_ad').length,
    booked: bs.length + statusBooked,
    attended: bs.filter((b) => b.status === 'attended').length + statusAttended,
    noShow: bs.filter((b) => b.status === 'no_show').length,
    joined: wins.length,
    lost: ls.filter((l) => isLost(l.status) && inP(l.lost_at)).length,
    newMembers: ms.length,
    mrrAdded: ms.reduce((a, m) => a + m.mrr_gbp, 0),
    oneOffAdded: ms.reduce((a, m) => a + m.one_off_gbp, 0),
    spend: insP.reduce((a, i) => a + i.spend, 0),
    impressions: insP.reduce((a, i) => a + i.impressions, 0),
    clicks: insP.reduce((a, i) => a + i.clicks, 0),
    metaLeads: insP.reduce((a, i) => a + i.leads, 0),
  };
}

export const safeDiv = (a: number, b: number): number | null => (b > 0 ? a / b : null);

// ---------- ONE set of numbers for every screen (26 Nov 2026, Sam's brief: internal app and portal must agree) ----------
// The internal client page, the Clients list, Home and the portal all read these. Nothing re-implements a formula in a page.
export const PERIOD_LABEL: Record<Period, string> = { today: 'Today', '7d': 'Last 7 days', month: 'This month', last_month: 'Last month', '30d': 'Last 30 days', '90d': 'Last 90 days', quarter: 'This quarter', year: 'This year', all: 'Lifetime' };
/** Cost per lead = ad spend ÷ leads that came from ads. Lists apply it to account_stats (spend_30d, ad_leads_30d); pages to clientNumbers. */
export const costPerLead = (spend: number, adLeads: number): number | null => safeDiv(spend, adLeads);
export type ClientNumbers = FunnelTotals & {
  period: Period;
  /** "Last 30 days": shown next to every number that comes from here. */
  label: string;
  /** When the Meta sync last wrote insight rows for this client. null = never. */
  syncedAt: string | null;
  cpl: number | null;
  /** Ad spend ÷ customers won who came from an ad (lead has an ad id or source meta_ad). */
  costPerCustomer: number | null;
  /** The client's revenue from us: value_gbp of the leads won in the period. */
  clientRevenue: number;
  adWins: number;
  /** Click-through rate: clicks ÷ impressions. */
  ctr: number | null;
  lastLeadAt: string | null;
};
export function clientNumbers(period: Period, d: { leads: Lead[]; bookings: Booking[]; members: Member[]; insights: AdInsightDay[]; lastAdSync: string | null }, now = new Date()): ClientNumbers {
  const r = range(period, now);
  const t = tally(r, d.leads, d.bookings, d.members, d.insights);
  const inP = inRange(r);
  const won = d.leads.filter((l) => isWon(l.status) && inP(l.joined_at));
  const adWins = won.filter((l) => l.ad_id || l.source === 'meta_ad').length;
  const lastLeadAt = d.leads.reduce<string | null>((m, l) => (!m || l.created_at > m ? l.created_at : m), null);
  return {
    ...t, period, label: PERIOD_LABEL[period], syncedAt: d.lastAdSync,
    cpl: costPerLead(t.spend, t.adLeads), costPerCustomer: safeDiv(t.spend, adWins),
    clientRevenue: won.reduce((a, l) => a + Number(l.value_gbp || 0), 0), adWins, ctr: safeDiv(t.clicks, t.impressions), lastLeadAt,
  };
}
/** "In the last 30 days, Acme Gym got 21 leads (18 from ads) at £27.78 per ad lead from £500 of ad spend." or "No leads in the last 30 days. Last lead: Mon 16 Nov." */
export function summarySentence(name: string, n: ClientNumbers): string {
  const when = n.period === 'all' ? 'All time' : n.period === 'today' ? 'Today' : `In the ${n.label.toLowerCase()}`;
  if (!n.leads) return `${n.period === 'all' ? 'No leads yet' : `No leads in the ${n.label.toLowerCase()}`}.${n.lastLeadAt ? ` Last lead: ${fmtDay(n.lastLeadAt)}.` : ''}`;
  const adPart = n.adLeads > 0 && n.adLeads < n.leads ? ` (${num(n.adLeads)} from ads)` : n.adLeads === n.leads ? ' (all from ads)' : '';
  const cplPart = n.cpl != null ? ` at ${gbp2(n.cpl)} per ad lead` : '';
  const spendPart = n.spend > 0 ? ` from ${gbp(n.spend)} of ad spend` : '';
  return `${when}, ${name} got ${num(n.leads)} lead${n.leads === 1 ? '' : 's'}${adPart}${cplPart}${spendPart}.`;
}
export const syncedAgo = (iso: string | null) => (iso ? `synced ${relTime(iso)}` : 'ad data not synced yet');

export type Mrr = { mrr: number; source: 'stripe' | 'plan' | 'manual' | null; note: string };
/** LeadEngine's monthly revenue from one client. Stripe's subscription amount once it bills; else the plan price for a Paid client
 *  ("from plan, no subscription yet"); else a fee typed in by hand. Callers leave demo and test clients out (countsAsClient). */
export function leadEngineMrr(a: Pick<Account, 'status' | 'billing' | 'plan' | 'mrr_gbp'>): Mrr {
  const b = a.billing ?? {};
  if (b.subscription_id && ['active', 'past_due'].includes(b.subscription_status ?? '') && b.amount) return { mrr: b.amount / 100, source: 'stripe', note: 'from Stripe' };
  if (a.status !== 'paid') return { mrr: 0, source: null, note: a.status === 'trial' || a.status === 'trial_ended' ? `${TRIAL.label}` : '' };
  const plan = planMonthly(a.plan);
  if (plan > 0) return { mrr: plan, source: 'plan', note: 'from plan, no subscription yet' };
  if (Number(a.mrr_gbp) > 0) return { mrr: Number(a.mrr_gbp), source: 'manual', note: 'typed in, no subscription yet' };
  return { mrr: 0, source: null, note: 'no plan set' };
}

export function adStatus(ad: Ad): { label: string; cls: string } {
  if (ad.status === 'active') return { label: 'Active', cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200' };
  if (ad.status === 'paused') return { label: 'Paused', cls: 'bg-amber-50 text-amber-800 ring-amber-200' };
  return { label: 'Ended', cls: 'bg-stone-100 text-stone-600 ring-stone-200' };
}

/** Next scheduled booking for a lead (soonest first), or null. */
export function nextBooking(leadId: string, bookings: Booking[], now = Date.now()): Booking | null {
  let best: Booking | null = null;
  for (const b of bookings) {
    if (b.lead_id !== leadId || b.status !== 'scheduled') continue;
    if (new Date(b.at).getTime() < now - 2 * 3600000) continue; // 2h grace for "in progress"
    if (!best || b.at < best.at) best = b;
  }
  return best;
}
export function lastBooking(leadId: string, bookings: Booking[]): Booking | null {
  let best: Booking | null = null;
  for (const b of bookings) {
    if (b.lead_id !== leadId) continue;
    if (!best || b.at > best.at) best = b;
  }
  return best;
}
