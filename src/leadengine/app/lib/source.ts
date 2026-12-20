// Where the data comes from: one Supabase project, one `accounts` row per client. Every tenant query is scoped to
// the account selected in the store (setAccount). Staff (team_members.platform_role) can read every account; a client
// user is a team_members row with account_id set and sees only theirs (RLS, supabase/migrations/0001_accounts.sql).
import type { B2BRows } from './b2b';
import { PLANS } from './brand';
import type { Plan } from './brand-types';
import type { Account, AccountNote, AccountPage, AccountSettings, AccountStats, Ad, MetaAdset, MetaCampaign, AdInsightDay, AuditEntry, Booking, Campaign, CampaignAddon, Invite, Lead, Member, Note, OnboardingStep, PageStats, Payment, Settings, TeamMember, Template, TemplateStep, Creative } from './types';
import { DEFAULT_SETTINGS } from './types';
import type { Prospect, ProspectNote } from './crm';
import { supabase } from './supabase';

export type Snapshot = {
  me: TeamMember | null;
  team: TeamMember[];
  leads: Lead[];
  notes: Note[];
  bookings: Booking[];
  members: Member[];
  ads: Ad[];
  insights: AdInsightDay[];
  /** Migration 0018: the Meta campaigns and ad sets the ads sit in (the Ads tree). Empty on an install without the migration. */
  metaCampaigns: MetaCampaign[];
  metaAdsets: MetaAdset[];
  settings: Settings;
  services: Plan[];
  steps: OnboardingStep[];
  label: string | null;
  lastAdSync: string | null;
};

export const MODE = 'live' as const;
const sb = () => supabase();

let currentAccount: string | null = null;
export const setAccount = (id: string | null) => {
  currentAccount = id;
};
export const accountId = () => currentAccount;
const must = () => {
  if (!currentAccount) throw new Error('No client selected');
  return currentAccount;
};

type ServiceRow = { id: string; name: string; kind: Plan['kind']; monthly: number; one_off: number; weeks: number | null; sort: number; account_id?: string };
const fromRow = (r: ServiceRow): Plan => ({ id: r.id, name: r.name, kind: r.kind, monthly: Number(r.monthly) || 0, oneOff: Number(r.one_off) || 0, weeks: r.weeks ?? undefined });
const toRow = (p: Plan, sort = 0): ServiceRow => ({ id: p.id, name: p.name, kind: p.kind, monthly: p.monthly, one_off: p.oneOff, weeks: p.weeks ?? null, sort });

const del = async (table: string, id: string, idCol = 'id') => {
  const { error } = await sb().from(table).delete().eq(idCol, id);
  if (error) throw new Error(error.message);
};
/** Upsert with the current account stamped on (the one place tenancy is enforced client-side; RLS enforces it server-side). */
const up = async (table: string, row: object, opts?: { onConflict?: string; noAccount?: boolean }) => {
  const r = opts?.noAccount ? row : { account_id: must(), ...row };
  const { error } = await sb().from(table).upsert(r, opts?.onConflict ? { onConflict: opts.onConflict } : undefined);
  if (error) throw new Error(error.message);
};

/** Call one of our /api routes with the session token. */
export async function api<T = { ok: boolean; message?: string; error?: string }>(path: string, body?: unknown): Promise<T & { ok: boolean; message?: string; error?: string }> {
  const { data } = await sb().auth.getSession();
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token ?? ''}` }, body: JSON.stringify(body ?? {}) });
  const json = (await r.json().catch(() => ({}))) as T & { ok?: boolean; message?: string; error?: string };
  return { ...json, ok: r.ok && json.ok !== false, message: json.message ?? json.error ?? (r.ok ? 'Done' : `HTTP ${r.status}`) };
}

export const source = {
  mode: MODE,
  hasSession: async () => !!(await sb().auth.getSession()).data.session,
  signInWithLink: async (email: string) => {
    const { error } = await sb().auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: location.origin } });
    return error ? error.message : null;
  },
  signOut: async () => {
    await sb().auth.signOut();
  },
  onAuthChange: (cb: () => void) => {
    const { data } = sb().auth.onAuthStateChange(() => cb());
    return () => data.subscription.unsubscribe();
  },
  sessionEmail: async () => (await sb().auth.getSession()).data.session?.user.email ?? null,

  // ── Platform level ────────────────────────────────────────────────────────────────
  /** Every account this login can see (RLS: all of them for staff, one for a client user). */
  loadAccounts: async (): Promise<Account[]> => {
    // Archived clients (accounts.archived_at, soft delete) stay in the database with everything attached but leave every list.
    const { data, error } = await sb().from('accounts').select('*').is('archived_at', null).order('created_at');
    if (error) throw new Error(error.message);
    return (data ?? []) as Account[];
  },
  /** Who am I: the team_members row for this login (staff rows have platform_role, no account). */
  loadMe: async (): Promise<TeamMember | null> => {
    const { data: s } = await sb().auth.getSession();
    const uid = s.session?.user.id ?? null;
    const email = s.session?.user.email?.toLowerCase() ?? null;
    const { data } = await sb().from('team_members').select('*').eq('active', true);
    const rows = (data ?? []) as TeamMember[];
    return rows.find((m) => m.auth_user_id === uid) ?? rows.find((m) => m.email && m.email.toLowerCase() === email) ?? null;
  },
  /** LeadEngine staff (platform_role set). Loaded at platform level so the client cards can name the account manager. */
  loadStaff: async (): Promise<TeamMember[]> => {
    const { data } = await sb().from('team_members').select('*').not('platform_role', 'is', null).eq('active', true).order('created_at');
    return (data ?? []) as TeamMember[];
  },
  loadStats: async (): Promise<AccountStats[]> => {
    const { data } = await sb().from('account_stats').select('*');
    return (data ?? []).map((r) => ({ ...r, leads_30d: Number(r.leads_30d), booked_30d: Number(r.booked_30d), spend_30d: Number(r.spend_30d), steps_done: Number(r.steps_done), steps_total: Number(r.steps_total), leads_7d: Number(r.leads_7d ?? 0), booked_7d: Number(r.booked_7d ?? 0), spend_7d: Number(r.spend_7d ?? 0), live_ads: Number(r.live_ads ?? 0), leads_total: Number(r.leads_total ?? 0), ad_leads_30d: Number(r.ad_leads_30d ?? 0), approved_creatives: Number(r.approved_creatives ?? 0), creatives_total: Number(r.creatives_total ?? 0) })) as AccountStats[];
  },
  /** platform_settings (staff RLS): one key's value. */
  loadSetting: async (key: string): Promise<Record<string, unknown> | null> => {
    const { data } = await sb().from('platform_settings').select('value').eq('key', key).maybeSingle();
    return (data?.value as Record<string, unknown> | undefined) ?? null;
  },
  saveSetting: async (key: string, value: Record<string, unknown>) => {
    const { error } = await sb().from('platform_settings').upsert({ key, value });
    if (error) throw new Error(error.message);
  },
  /** Partial update of a client row (staff, RLS). An upsert would need every not-null column, so this is an update. */
  upsertAccount: async (a: Partial<Account> & { id: string }) => {
    const { id, ...patch } = a;
    const { error } = await sb().from('accounts').update(patch).eq('id', id);
    if (error) throw new Error(error.message);
  },
  loadInvites: async (): Promise<Invite[]> => {
    const { data } = await sb().from('invites').select('*').is('accepted_at', null).order('created_at', { ascending: false });
    return (data ?? []) as Invite[];
  },
  loadAudit: async (accountId: string, limit = 50): Promise<AuditEntry[]> => {
    const { data } = await sb().from('audit_log').select('*').eq('account_id', accountId).order('at', { ascending: false }).limit(limit);
    return (data ?? []) as AuditEntry[];
  },
  audit: async (e: Omit<AuditEntry, 'id' | 'at'>) => {
    await sb().from('audit_log').insert(e);
  },

  // ── Client management (staff only tables; clients never see these) ───────────────
  loadAccountNotes: async (accountId: string): Promise<AccountNote[]> => {
    const { data } = await sb().from('account_notes').select('*').eq('account_id', accountId).order('created_at', { ascending: false }).limit(300);
    return (data ?? []) as AccountNote[];
  },
  upsertAccountNote: (n: AccountNote) => up('account_notes', n),
  deleteAccountNote: (id: string) => del('account_notes', id),
  loadPages: async (accountId: string): Promise<AccountPage[]> => {
    const { data } = await sb().from('account_pages').select('*').eq('account_id', accountId).order('created_at');
    return (data ?? []) as AccountPage[];
  },
  /** Statics and videos made for one client (staff). */
  loadCreatives: async (accountId: string): Promise<Creative[]> => {
    const { data } = await sb().from('creatives').select('*').eq('account_id', accountId).order('created_at');
    return (data ?? []) as Creative[];
  },
  upsertPage: (p: AccountPage) => up('account_pages', p),
  deletePage: (id: string) => del('account_pages', id),
  loadPageStats: async (accountId: string): Promise<PageStats[]> => {
    const { data } = await sb().from('account_page_stats').select('*').eq('account_id', accountId);
    return (data ?? []).map((r) => ({ ...r, leads_total: Number(r.leads_total), leads_7d: Number(r.leads_7d) })) as PageStats[];
  },

  /** The payments ledger across every client (staff). Newest first; the board and the Money card both read this one list. */
  loadPayments: async (): Promise<Payment[]> => {
    const { data } = await sb().from('payments').select('*').order('paid_at', { ascending: false }).limit(3000);
    return (data ?? []).map((r) => ({ ...r, amount_pence: Number(r.amount_pence) })) as Payment[];
  },

  /** B2B dashboard (staff): slim rows across EVERY account, paged past the 1,000-row cap. Insights only from `sinceDay` on. */
  loadB2BRows: async (sinceDay: string | null): Promise<B2BRows> => {
    const page = async <T,>(table: string, cols: string, order: string, gte?: [string, string]): Promise<T[]> => {
      const out: T[] = [];
      for (let from = 0; from < 200000; from += 1000) {
        let q = sb().from(table).select(cols).order(order, { ascending: false }).range(from, from + 999);
        if (gte) q = q.gte(gte[0], gte[1]);
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        out.push(...((data ?? []) as T[]));
        if (!data || data.length < 1000) break;
      }
      return out;
    };
    const [leads, bookings, members, insights] = await Promise.all([
      page<B2BRows['leads'][number]>('leads', 'id,account_id,name,email,source,ad_id,status,owner_id,joined_at,lost_at,created_at', 'created_at'),
      page<B2BRows['bookings'][number]>('bookings', 'id,account_id,lead_id,at,status', 'at'),
      page<B2BRows['members'][number]>('members', 'id,account_id,started_at,mrr_gbp,one_off_gbp,ad_id,owner_id', 'started_at'),
      page<B2BRows['insights'][number]>('ad_insights_daily', 'account_id,ad_id,date,spend,impressions,clicks,leads', 'date', sinceDay ? ['date', sinceDay] : undefined),
    ]);
    return {
      leads,
      bookings,
      members: members.map((m) => ({ ...m, mrr_gbp: Number(m.mrr_gbp), one_off_gbp: Number(m.one_off_gbp) })),
      insights: insights.map((i) => ({ ...i, spend: Number(i.spend), impressions: Number(i.impressions), clicks: Number(i.clicks), leads: Number(i.leads) })),
    };
  },

  /** The default checklist (staff). */
  loadTemplate: async (): Promise<TemplateStep[]> => {
    const { data } = await sb().from('onboarding_template').select('*').order('sort');
    return (data ?? []) as TemplateStep[];
  },
  upsertTemplateStep: (t: TemplateStep) => up('onboarding_template', { ...t, updated_at: new Date().toISOString() }, { onConflict: 'key', noAccount: true }),
  deleteTemplateStep: (key: string) => del('onboarding_template', key, 'key'),
  /** Every client's checklist in one read, for the board (staff; RLS scopes a client login to its own). */
  loadAllSteps: async (): Promise<OnboardingStep[]> => {
    const { data } = await sb().from('onboarding_steps').select('*').order('sort');
    return (data ?? []) as OnboardingStep[];
  },
  /** A step on any client: the row carries its own account_id. */
  upsertStepFor: (s: OnboardingStep) => up('onboarding_steps', s, { onConflict: 'account_id,key', noAccount: true }),
  deleteStep: (id: string) => del('onboarding_steps', id),

  // ── Account level ─────────────────────────────────────────────────────────────────
  load: async (): Promise<Snapshot> => {
    const aid = must();
    const { data: session } = await sb().auth.getSession();
    const uid = session.session?.user.id ?? null;
    // Tables added by a later migration may be missing on an older install: treat "relation does not exist" as empty, not fatal.
    const soft = async <T,>(p: PromiseLike<{ data: T[] | null; error: { message: string } | null }>) => { const r = await p; return r.error && /does not exist|42P01/.test(r.error.message) ? { data: [] as T[], error: null } : r; };
    const [team, leads, notes, bookings, members, ads, insights, settings, services, steps, metaCampaigns, metaAdsets] = await Promise.all([
      sb().from('team_members').select('*').or(`account_id.eq.${aid},platform_role.not.is.null`).order('created_at'),
      sb().from('leads').select('*').eq('account_id', aid).order('created_at', { ascending: false }).limit(10000),
      sb().from('notes').select('*').eq('account_id', aid).order('created_at', { ascending: false }).limit(20000),
      sb().from('bookings').select('*').eq('account_id', aid).order('at', { ascending: false }).limit(10000),
      sb().from('members').select('*').eq('account_id', aid).order('started_at', { ascending: false }).limit(10000),
      sb().from('ads').select('*').eq('account_id', aid).order('started_at', { ascending: false }),
      sb().from('ad_insights_daily').select('*').eq('account_id', aid).order('date', { ascending: false }).limit(20000),
      sb().from('account_settings').select('*').eq('account_id', aid).maybeSingle(),
      sb().from('services').select('*').eq('account_id', aid).order('sort').order('created_at'),
      sb().from('onboarding_steps').select('*').eq('account_id', aid).order('sort'),
      soft<MetaCampaign>(sb().from('meta_campaigns').select('*').eq('account_id', aid).order('created_time', { ascending: false })),
      soft<MetaAdset>(sb().from('meta_adsets').select('*').eq('account_id', aid).order('created_time', { ascending: false })),
    ]);
    const firstErr = [team, leads, notes, bookings, members, ads, insights, settings, services, steps, metaCampaigns, metaAdsets].find((r) => r.error)?.error;
    if (firstErr) throw new Error(firstErr.message);
    const t = (team.data ?? []) as TeamMember[];
    const me = t.find((m) => m.auth_user_id === uid) ?? t.find((m) => m.email && m.email.toLowerCase() === session.session?.user.email?.toLowerCase()) ?? null;
    const st = (settings.data ?? null) as (AccountSettings & { last_ad_sync?: string | null }) | null;
    return {
      me,
      team: t,
      leads: (leads.data ?? []) as Lead[],
      notes: (notes.data ?? []) as Note[],
      bookings: (bookings.data ?? []) as Booking[],
      members: (members.data ?? []) as Member[],
      ads: (ads.data ?? []) as Ad[],
      insights: (insights.data ?? []) as AdInsightDay[],
      metaCampaigns: (metaCampaigns.data ?? []) as MetaCampaign[],
      metaAdsets: (metaAdsets.data ?? []) as MetaAdset[],
      settings: st ? { ...DEFAULT_SETTINGS, ...st } : DEFAULT_SETTINGS,
      services: services.data && services.data.length ? (services.data as ServiceRow[]).map(fromRow) : PLANS,
      steps: (steps.data ?? []) as OnboardingStep[],
      label: null,
      lastAdSync: st?.last_ad_sync ?? null,
    };
  },
  /** Live changes. With a client selected, tenant tables are filtered to that account_id (RLS already hides other clients'
   *  rows; the filter also stops a staff member on one client reloading on every other client's traffic). Deletes stay
   *  unfiltered because Postgres only exposes the old row's account_id with REPLICA IDENTITY FULL. Re-subscribe after setAccount. */
  subscribe: (cb: () => void) => {
    const aid = currentAccount;
    const ch = sb().channel(`live-${aid ?? 'all'}`);
    const TENANT = new Set(['leads', 'notes', 'bookings', 'members', 'ads', 'ad_insights_daily', 'meta_campaigns', 'meta_adsets', 'account_settings', 'services', 'onboarding_steps', 'account_notes', 'account_pages', 'creatives']);
    for (const table of ['accounts', 'team_members', 'leads', 'notes', 'bookings', 'members', 'ads', 'ad_insights_daily', 'meta_campaigns', 'meta_adsets', 'account_settings', 'services', 'onboarding_steps', 'invites', 'account_notes', 'account_pages', 'onboarding_template', 'payments', 'creatives']) {
      if (aid && TENANT.has(table)) {
        const filter = `account_id=eq.${aid}`;
        ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter }, () => cb());
        ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter }, () => cb());
        ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, () => cb());
      } else {
        ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => cb());
      }
    }
    ch.subscribe();
    return () => {
      void ch.unsubscribe();
    };
  },
  upsertLead: (l: Lead) => up('leads', l),
  deleteLead: (id: string) => del('leads', id),
  addNote: (n: Note) => up('notes', n),
  deleteNote: (id: string) => del('notes', id),
  upsertBooking: (b: Booking) => up('bookings', b),
  deleteBooking: (id: string) => del('bookings', id),
  upsertMember: (m: Member) => up('members', m),
  deleteMember: (id: string) => del('members', id),
  /** Staff rows carry their own account_id (null); client people get the current account. */
  upsertTeam: (t: TeamMember) => up('team_members', t, { noAccount: !!t.platform_role || t.account_id === null }),
  deleteTeam: (id: string) => del('team_members', id),
  saveSettings: (st: Settings) => up('account_settings', { account_id: must(), ...st }, { onConflict: 'account_id' }),
  upsertService: (p: Plan) => up('services', toRow(p)),
  deleteService: (id: string) => del('services', id),
  upsertStep: (s: OnboardingStep) => up('onboarding_steps', s, { onConflict: 'account_id,key' }),
  syncAds: () => api('/api/meta', { accountId: currentAccount }),
  savePushSubscription: async (sub: { endpoint?: string; keys?: unknown }, memberId: string | null) => {
    if (!sub.endpoint) return;
    await up('push_subscriptions', { endpoint: sub.endpoint, keys: sub.keys ?? {}, team_member_id: memberId, user_agent: navigator.userAgent }, { onConflict: 'endpoint' });
  },

  // ── Campaigns (migration 0013; graceful fallback when table does not exist) ────────────────
  /** Load all campaigns for an account. Returns supported:false when the table is not yet created (error 42P01). */
  loadCampaigns: async (accountId: string): Promise<{ campaigns: Campaign[]; supported: boolean }> => {
    try {
      const { data, error } = await sb().from('campaigns').select('*').eq('account_id', accountId).order('created_at');
      if (error) {
        // 42P01 = relation not found (migration not applied)
        if (error.code === '42P01') return { campaigns: [], supported: false };
        return { campaigns: [], supported: true };
      }
      return { campaigns: (data ?? []) as Campaign[], supported: true };
    } catch {
      return { campaigns: [], supported: false };
    }
  },
  /** Insert a new campaign row. */
  insertCampaign: async (c: { account_id: string; name: string; slug: string; is_primary: boolean; addons: CampaignAddon[]; status?: string }): Promise<Campaign> => {
    const { data, error } = await sb().from('campaigns').insert(c).select().single();
    if (error) throw new Error(error.message);
    return data as Campaign;
  },
  /** Partial update of a campaign row. */
  updateCampaignField: async (id: string, patch: Partial<Campaign>): Promise<void> => {
    const { error } = await sb().from('campaigns').update(patch).eq('id', id);
    if (error) throw new Error(error.message);
  },

  // ── Sales CRM (migration 0016): the agency's own prospects. Staff only (RLS crm_is_staff). ───
  loadProspects: async (): Promise<Prospect[]> => {
    const { data, error } = await sb().from('prospects').select('*').order('updated_at', { ascending: false }).limit(5000);
    if (error) { if (error.code === '42P01') return []; throw new Error(error.message); }
    return (data ?? []) as Prospect[];
  },
  upsertProspect: async (p: Partial<Prospect>): Promise<Prospect> => {
    const { data, error } = await sb().from('prospects').upsert(p).select('*').single();
    if (error) throw new Error(error.message);
    return data as Prospect;
  },
  loadProspectNotes: async (prospectId: string): Promise<ProspectNote[]> => {
    const { data } = await sb().from('prospect_notes').select('*').eq('prospect_id', prospectId).order('created_at', { ascending: false }).limit(300);
    return (data ?? []) as ProspectNote[];
  },
  addProspectNote: async (n: Omit<ProspectNote, 'id' | 'created_at'>): Promise<ProspectNote> => {
    const { data, error } = await sb().from('prospect_notes').insert(n).select('*').single();
    if (error) throw new Error(error.message);
    return data as ProspectNote;
  },
  /** Re-run cb whenever a table changes (pages that keep their own data, e.g. the Sales CRM). Returns the unsubscribe. */
  onTable: (table: string, cb: () => void): (() => void) => {
    const ch = sb().channel(`watch-${table}-${Math.random().toString(36).slice(2, 8)}`);
    ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => cb());
    ch.subscribe();
    return () => { void ch.unsubscribe(); };
  },
  // ── Library (migration 0014): templates Claude builds from. Staff only. ──────────────────────
  loadTemplates: async (): Promise<Template[]> => {
    const { data, error } = await sb().from('templates').select('*').order('kind').order('status').order('name');
    if (error) { if (error.code === '42P01') return []; throw new Error(error.message); }
    return (data ?? []) as Template[];
  },
  updateTemplate: async (id: string, patch: Partial<Template>): Promise<void> => {
    const { error } = await sb().from('templates').update(patch).eq('id', id);
    if (error) throw new Error(error.message);
  },
};
export type Source = typeof source;
