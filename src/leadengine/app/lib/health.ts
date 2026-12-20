// Health = a computed suggestion (Good / Watch / At risk) from leads and cost per lead, with a manual override kept beside it.
// Pure: shared by the app, the API and scripts.
import type { Account, AccountHealth, AccountStats } from './types';
import type { Stage } from './readiness';

export const DEFAULT_TARGET_CPL_GBP = 30;
export const WATCH_AFTER_DAYS = 7;
export const RISK_AFTER_DAYS = 14;

export type HealthInput = {
  stage: Stage;
  /** Newest lead for this client, any source. */
  lastLeadAt: string | null;
  /** When the ads went live; the "no lead" clock starts here when there has never been a lead. */
  liveSince: string | null;
  /** Cost per lead over the last 30 days (spend ÷ ad leads), null when there is no spend or no leads. */
  cpl30: number | null;
  /** Client target, else the Settings default. null = skip the CPL rule. */
  targetCpl: number | null;
};
export type HealthSuggestion = { level: AccountHealth | null; reason: string };

export function suggestHealth(h: HealthInput, now = new Date()): HealthSuggestion {
  if (h.stage !== 'live' && h.stage !== 'paid') return { level: null, reason: 'Not live yet' };
  const since = h.lastLeadAt ?? h.liveSince;
  const days = since ? Math.floor((now.getTime() - new Date(since).getTime()) / 86400000) : null;
  const what = h.lastLeadAt ? 'since the last lead' : 'live with no lead yet';
  if (h.cpl30 != null && h.targetCpl != null && h.cpl30 > h.targetCpl) return { level: 'risk', reason: `Cost per lead $${h.cpl30.toFixed(2)} is above the $${h.targetCpl} target` };
  if (days != null && days >= RISK_AFTER_DAYS) return { level: 'risk', reason: `${days} days ${what}` };
  if (days != null && days >= WATCH_AFTER_DAYS) return { level: 'watch', reason: `${days} days ${what}` };
  return { level: 'good', reason: days == null ? 'Live, no lead data yet' : `Lead ${days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`}${h.cpl30 != null ? ` · $${h.cpl30.toFixed(2)} per lead` : ''}` };
}

/** Cost per lead over the last 30 days from account_stats: spend ÷ ad leads. Null without spend or without ad leads. */
export const cpl30Of = (s: Pick<AccountStats, 'spend_30d' | 'ad_leads_30d'> | undefined): number | null => (s && s.spend_30d > 0 && s.ad_leads_30d > 0 ? s.spend_30d / s.ad_leads_30d : null);

export type Health = HealthSuggestion & {
  /** A person's override is in force: `level` is theirs, `suggested` is what the rules say. */
  overridden: boolean;
  suggested: AccountHealth | null;
  by?: string | null;
  at?: string | null;
};
/** What to show: the override when one is set (with who / when / why), else the computed suggestion. */
export function effectiveHealth(a: Pick<Account, 'health_override'>, suggestion: HealthSuggestion): Health {
  const o = a.health_override;
  if (o?.level) return { level: o.level, reason: o.reason || 'Set by hand', overridden: true, suggested: suggestion.level, by: o.by_name ?? o.by ?? null, at: o.at };
  return { ...suggestion, overridden: false, suggested: suggestion.level };
}
/** Everything the Health pill needs for one client, from list-level data. */
export function healthFor(a: Account, stage: Stage, stat: Pick<AccountStats, 'spend_30d' | 'ad_leads_30d' | 'last_lead_at'> | undefined, defaultTarget: number | null, now = new Date()): Health {
  const target = a.target_cpl_gbp != null && Number(a.target_cpl_gbp) > 0 ? Number(a.target_cpl_gbp) : defaultTarget;
  return effectiveHealth(a, suggestHealth({ stage, lastLeadAt: stat?.last_lead_at ?? null, liveSince: a.go_live_at ?? a.trial_starts_at ?? a.paid_from ?? null, cpl30: cpl30Of(stat), targetCpl: target }, now));
}
