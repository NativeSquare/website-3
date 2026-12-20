// Customisable columns for the Ads tables (Sam, 9 Dec 2026: "customisable columns… CPM or really anything we want").
// Every column is a pure function of the totals for an ad (or a client) over the chosen period. The Meta sync stores the raw
// daily numbers (spend, impressions, clicks, leads) plus `extra` (reach, link clicks, ThruPlays, every action type), so a new
// column is one line here. Which columns show is remembered per table in this browser.
import type { AdInsightDay } from './types';
import { gbp, gbp2, num, pct } from './format';

export type AdTotals = {
  spend: number; impressions: number; clicks: number; reach: number; link_clicks: number; unique_clicks: number; thruplays: number;
  landing_page_views: number; conversations: number; post_engagement: number; video_views: number;
  /** Leads Meta reports (lead forms, pixel lead events). */
  leadsMeta: number;
  /** Leads that reached the CRM from this ad. */
  leadsCrm: number;
  booked: number; attended: number; members: number; revenue: number;
  /** Days with any delivery in the period. */
  days: number;
};
export const EMPTY_TOTALS: AdTotals = { spend: 0, impressions: 0, clicks: 0, reach: 0, link_clicks: 0, unique_clicks: 0, thruplays: 0, landing_page_views: 0, conversations: 0, post_engagement: 0, video_views: 0, leadsMeta: 0, leadsCrm: 0, booked: 0, attended: 0, members: 0, revenue: 0, days: 0 };

const n = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : Number(v) || 0);
/** Sum the Meta side of the totals from daily insight rows (the CRM side is added by the caller). */
export function sumInsights(rows: AdInsightDay[], into: AdTotals = { ...EMPTY_TOTALS }): AdTotals {
  for (const i of rows) {
    const x = (i.extra ?? {}) as Record<string, unknown>;
    into.spend += n(i.spend); into.impressions += n(i.impressions); into.clicks += n(i.clicks); into.leadsMeta += n(i.leads);
    into.reach += n(x.reach); into.link_clicks += n(x.link_clicks); into.unique_clicks += n(x.unique_clicks); into.thruplays += n(x.thruplays);
    into.landing_page_views += n(x.landing_page_views); into.conversations += n(x.conversations); into.post_engagement += n(x.post_engagement); into.video_views += n(x.video_views);
    if (n(i.spend) > 0 || n(i.impressions) > 0) into.days += 1;
  }
  return into;
}

export type ColFmt = 'gbp' | 'gbp2' | 'num' | 'pct' | 'x' | 'num1';
export type ColGroup = 'delivery' | 'clicks' | 'leads' | 'results' | 'cost';
export type ColDef = { key: string; label: string; short: string; group: ColGroup; fmt: ColFmt; hint: string; value: (t: AdTotals) => number | null; good?: 'up' | 'down' };
const div = (a: number, b: number) => (b > 0 ? a / b : null);

export const AD_COLUMNS: ColDef[] = [
  { key: 'spend', label: 'Spend', short: 'Spend', group: 'delivery', fmt: 'gbp', hint: 'Amount spent', value: (t) => t.spend },
  { key: 'impressions', label: 'Impressions', short: 'Impr.', group: 'delivery', fmt: 'num', hint: 'Times the ad was shown', value: (t) => t.impressions },
  { key: 'reach', label: 'Reach', short: 'Reach', group: 'delivery', fmt: 'num', hint: 'People reached (daily reach summed, so a little high over long periods)', value: (t) => t.reach },
  { key: 'frequency', label: 'Frequency', short: 'Freq.', group: 'delivery', fmt: 'num1', hint: 'Impressions ÷ reach: how often each person saw it', value: (t) => div(t.impressions, t.reach), good: 'down' },
  { key: 'cpm', label: 'CPM', short: 'CPM', group: 'cost', fmt: 'gbp2', hint: 'Cost per 1,000 impressions', value: (t) => (t.impressions > 0 ? (t.spend / t.impressions) * 1000 : null), good: 'down' },
  { key: 'clicks', label: 'Clicks (all)', short: 'Clicks', group: 'clicks', fmt: 'num', hint: 'Every click, including likes and expands', value: (t) => t.clicks },
  { key: 'link_clicks', label: 'Link clicks', short: 'Link clk', group: 'clicks', fmt: 'num', hint: 'Clicks through to the page', value: (t) => t.link_clicks },
  { key: 'ctr', label: 'CTR (all)', short: 'CTR', group: 'clicks', fmt: 'pct', hint: 'Clicks ÷ impressions', value: (t) => div(t.clicks, t.impressions), good: 'up' },
  { key: 'link_ctr', label: 'Link CTR', short: 'Link CTR', group: 'clicks', fmt: 'pct', hint: 'Link clicks ÷ impressions', value: (t) => div(t.link_clicks, t.impressions), good: 'up' },
  { key: 'cpc', label: 'CPC', short: 'CPC', group: 'cost', fmt: 'gbp2', hint: 'Cost per click (all clicks)', value: (t) => div(t.spend, t.clicks), good: 'down' },
  { key: 'cost_link_click', label: 'Cost / link click', short: '£/link', group: 'cost', fmt: 'gbp2', hint: 'Spend ÷ link clicks', value: (t) => div(t.spend, t.link_clicks), good: 'down' },
  { key: 'landing_page_views', label: 'Landing page views', short: 'LPV', group: 'clicks', fmt: 'num', hint: 'Page loads Meta counted after a click', value: (t) => t.landing_page_views },
  { key: 'thruplays', label: 'ThruPlays', short: 'ThruPlay', group: 'delivery', fmt: 'num', hint: 'Video watched to 15 s or the end', value: (t) => t.thruplays },
  { key: 'thruplay_rate', label: 'ThruPlay rate', short: 'TP %', group: 'delivery', fmt: 'pct', hint: 'ThruPlays ÷ impressions (hook strength)', value: (t) => div(t.thruplays, t.impressions), good: 'up' },
  { key: 'video_views', label: 'Video plays (3 s)', short: '3s plays', group: 'delivery', fmt: 'num', hint: '3-second video plays', value: (t) => t.video_views },
  { key: 'post_engagement', label: 'Post engagement', short: 'Engage', group: 'clicks', fmt: 'num', hint: 'Likes, comments, shares, clicks', value: (t) => t.post_engagement },
  { key: 'conversations', label: 'Conversations', short: 'Convos', group: 'leads', fmt: 'num', hint: 'Messaging conversations started', value: (t) => t.conversations },
  { key: 'leads', label: 'Leads (Meta)', short: 'Leads', group: 'leads', fmt: 'num', hint: 'Leads Meta reports for this ad', value: (t) => t.leadsMeta },
  { key: 'leads_crm', label: 'Leads (CRM)', short: 'CRM leads', group: 'leads', fmt: 'num', hint: 'Leads that landed in the CRM from this ad', value: (t) => t.leadsCrm },
  { key: 'cpl', label: 'Cost / lead', short: 'CPL', group: 'cost', fmt: 'gbp2', hint: 'Spend ÷ Meta leads', value: (t) => div(t.spend, t.leadsMeta), good: 'down' },
  { key: 'cpl_crm', label: 'Cost / CRM lead', short: 'CPL (CRM)', group: 'cost', fmt: 'gbp2', hint: 'Spend ÷ CRM leads', value: (t) => div(t.spend, t.leadsCrm), good: 'down' },
  { key: 'lead_rate', label: 'Lead rate', short: 'Lead %', group: 'leads', fmt: 'pct', hint: 'Meta leads ÷ link clicks', value: (t) => div(t.leadsMeta, t.link_clicks), good: 'up' },
  { key: 'booked', label: 'Booked', short: 'Booked', group: 'results', fmt: 'num', hint: 'Leads with a booking', value: (t) => t.booked },
  { key: 'cost_booking', label: 'Cost / booking', short: '£/booking', group: 'cost', fmt: 'gbp2', hint: 'Spend ÷ bookings', value: (t) => div(t.spend, t.booked), good: 'down' },
  { key: 'attended', label: 'Showed up', short: 'Showed', group: 'results', fmt: 'num', hint: 'Bookings that turned up', value: (t) => t.attended },
  { key: 'members', label: 'Won', short: 'Won', group: 'results', fmt: 'num', hint: 'Leads that became customers', value: (t) => t.members },
  { key: 'cost_member', label: 'Cost / won', short: '£/won', group: 'cost', fmt: 'gbp', hint: 'Spend ÷ customers won', value: (t) => div(t.spend, t.members), good: 'down' },
  { key: 'revenue', label: 'Revenue', short: 'Revenue', group: 'results', fmt: 'gbp', hint: 'First-month value of customers won', value: (t) => t.revenue },
  { key: 'roas', label: 'Return', short: 'ROAS', group: 'results', fmt: 'x', hint: 'Revenue ÷ spend', value: (t) => div(t.revenue, t.spend), good: 'up' },
  { key: 'days', label: 'Days running', short: 'Days', group: 'delivery', fmt: 'num', hint: 'Days with delivery in the period', value: (t) => t.days },
];
export const COLUMN_GROUPS: { key: ColGroup; label: string }[] = [
  { key: 'delivery', label: 'Delivery' }, { key: 'clicks', label: 'Clicks' }, { key: 'leads', label: 'Leads' }, { key: 'results', label: 'Pipeline (CRM)' }, { key: 'cost', label: 'Costs' },
];
export const colByKey = (k: string) => AD_COLUMNS.find((c) => c.key === k);
/** Columns that come from the CRM (what the leads did after the click), not from Meta. The Ads table tints them so the two halves read apart. */
export const PIPELINE_KEYS = new Set(['leads_crm', 'cpl_crm', 'booked', 'cost_booking', 'attended', 'members', 'cost_member', 'revenue', 'roas']);
export const isPipelineCol = (key: string) => PIPELINE_KEYS.has(key);

export function fmtCol(c: ColDef, v: number | null): string {
  if (v === null || !isFinite(v)) return '—';
  if (c.fmt === 'gbp') return gbp(v);
  if (c.fmt === 'gbp2') return gbp2(v);
  if (c.fmt === 'pct') return pct(v);
  if (c.fmt === 'x') return `${v.toFixed(1)}×`;
  if (c.fmt === 'num1') return v.toFixed(1);
  return num(Math.round(v));
}

/** Column choices are a per-browser convenience (localStorage); the default set is what a new install shows. */
export function loadCols(tableKey: string, fallback: string[]): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(`leadengine:columns:${tableKey}`) ?? 'null');
    if (Array.isArray(raw) && raw.every((k) => typeof k === 'string' && colByKey(k))) return raw.length ? raw : fallback;
  } catch { /* private mode */ }
  return fallback;
}
export function saveCols(tableKey: string, cols: string[]) {
  try { localStorage.setItem(`leadengine:columns:${tableKey}`, JSON.stringify(cols)); } catch { /* ignore */ }
}
