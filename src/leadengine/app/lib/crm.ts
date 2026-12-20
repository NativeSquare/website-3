// The built-in Sales CRM (the agency's own pipeline, table prospects, migration 0016). Nine statuses, three groups.
// Won / lost dates and the "won → client" link are set by the page; GHL sync lives in api/_ghl.ts.
import type { TeamMember } from './types';

export { PROSPECT_STATUSES, type ProspectStatus } from '../../server/_prospects';
import { PROSPECT_STATUSES, type ProspectStatus } from '../../server/_prospects';

export type ProspectGroup = 'open' | 'won' | 'lost';
export const PROSPECT_STATUS: Record<ProspectStatus, { label: string; group: ProspectGroup; pill: string; dot: string; hint: string }> = {
  new: { label: 'New', group: 'open', pill: 'bg-sky-50 text-sky-800 ring-sky-200', dot: 'bg-sky-500', hint: 'Just in, nobody has spoken to them' },
  contacted: { label: 'Contacted', group: 'open', pill: 'bg-stone-100 text-stone-700 ring-stone-200', dot: 'bg-stone-400', hint: 'First message or call made' },
  call_booked: { label: 'Call booked', group: 'open', pill: 'bg-violet-50 text-violet-800 ring-violet-200', dot: 'bg-violet-500', hint: 'A call is on the calendar' },
  no_show: { label: 'No show', group: 'open', pill: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500', hint: 'Missed the call, chase to rebook' },
  pitched: { label: 'Pitched', group: 'open', pill: 'bg-orange-50 text-orange-800 ring-orange-200', dot: 'bg-orange-500', hint: 'Offer made, waiting on them' },
  follow_up: { label: 'Follow up', group: 'open', pill: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500', hint: 'They asked for time; a date is set' },
  won: { label: 'Won', group: 'won', pill: 'bg-emerald-50 text-emerald-800 ring-emerald-200', dot: 'bg-emerald-500', hint: 'Signed. Becomes a client' },
  not_now: { label: 'Not now', group: 'lost', pill: 'bg-stone-100 text-stone-600 ring-stone-200', dot: 'bg-stone-400', hint: 'Not the right time; keep in touch' },
  lost: { label: 'Lost', group: 'lost', pill: 'bg-red-50 text-red-800 ring-red-200', dot: 'bg-red-500', hint: 'Said no, or went quiet for good' },
};
export const OPEN_STATUSES: ProspectStatus[] = PROSPECT_STATUSES.filter((s) => PROSPECT_STATUS[s].group === 'open');

export type Prospect = {
  id: string;
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  trade: string | null;
  area: string | null;
  website: string | null;
  source: string;
  status: ProspectStatus;
  owner_id: string | null;
  value_gbp: number;
  call_at: string | null;
  next_action: string | null;
  next_at: string | null;
  won_at: string | null;
  lost_at: string | null;
  account_id: string | null;
  ghl_contact_id: string | null;
  ghl_opportunity_id: string | null;
  ghl_stage: string | null;
  ghl_synced_at: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};
export type ProspectNote = { id: string; prospect_id: string; author_id: string | null; kind: 'note' | 'status' | 'system'; body: string; created_at: string };

export const prospectGroup = (p: Pick<Prospect, 'status'>): ProspectGroup => PROSPECT_STATUS[p.status]?.group ?? 'open';

/** What the strip at the top says: open deals, calls on the calendar, won this month, pipeline value, close rate. */
export function crmNumbers(rows: Prospect[], now = new Date()) {
  const month = now.toISOString().slice(0, 7);
  const open = rows.filter((p) => prospectGroup(p) === 'open');
  const won = rows.filter((p) => p.status === 'won');
  const lost = rows.filter((p) => prospectGroup(p) === 'lost');
  const wonMonth = won.filter((p) => (p.won_at ?? p.updated_at).slice(0, 7) === month);
  const calls = open.filter((p) => p.status === 'call_booked' && p.call_at && new Date(p.call_at).getTime() >= now.getTime() - 86400000);
  const decided = won.length + lost.length;
  return {
    open: open.length,
    calls: calls.length,
    wonMonth: wonMonth.length,
    wonMonthValue: wonMonth.reduce((s, p) => s + Number(p.value_gbp || 0), 0),
    pipelineValue: open.reduce((s, p) => s + Number(p.value_gbp || 0), 0),
    closeRate: decided > 0 ? won.length / decided : null,
    overdue: open.filter((p) => p.next_at && new Date(p.next_at).getTime() < now.getTime()).length,
  };
}

export const ownerName = (team: TeamMember[], id: string | null) => (id ? team.find((t) => t.id === id)?.name ?? null : null);
