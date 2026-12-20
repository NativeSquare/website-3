// Shared by the API (api/_ghl.ts, api/accounts.ts) and the app (src/lib/crm.ts): the Sales CRM statuses.
// No imports, so it bundles into the browser without dragging server code along.
export const PROSPECT_STATUSES = ['new', 'contacted', 'call_booked', 'no_show', 'pitched', 'follow_up', 'won', 'not_now', 'lost'] as const;
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number];
export const isProspectStatus = (s: unknown): s is ProspectStatus => PROSPECT_STATUSES.includes(s as ProspectStatus);
