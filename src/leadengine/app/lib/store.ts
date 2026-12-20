// One in-memory store for the whole app. Everything renders from here: cached data paints first,
import { asClient } from './preview';
// the source refreshes it, realtime (live mode) keeps every phone in step, every edit is optimistic.
import { useSyncExternalStore } from 'react';
import { accountId as currentAccountId, api, setAccount, source, type Snapshot } from './source';
import { BRAND, PLANS } from './brand';
import type { Plan } from './brand-types';
import { groupOf, isOpen, statusMeta, stepSort } from './types';
import type { Account, AccountNote, AccountNoteKind, AccountPage, AccountStats, Ad, AuditEntry, Booking, BookingStatus, Campaign, CampaignAddon, Lead, LeadStatus, Member, Note, NoteKind, OnboardingStep, PageStats, Payment, PaymentKind, PaymentMethod, Creative, Settings, TeamMember, Template, TemplateStep } from './types';
import { uuid } from './format';
import { applyVocab } from './vocab';
import { TRIAL } from './offer';

export type State = Snapshot & {
  /** Platform level: every client this login can see, and the one currently open. */
  accounts: Account[];
  stats: AccountStats[];
  account: Account | null;
  isStaff: boolean;
  /** Staff looking at a portal as the client sees it (?as=client), this tab only. */
  asClient: boolean;
  loaded: boolean;
  fresh: boolean;
  syncing: boolean;
  error: string | null;
  toast: string | null;
  arrival: Lead | null; // the newest lead that came in while the app was open (bottom-right card)
  /** Staff only, for the client management view: internal updates, landing pages + their lead counts, the audit trail. */
  accountNotes: AccountNote[];
  /** Statics and videos made for the open client (Launch). */
  creatives: Creative[];
  pages: AccountPage[];
  pageStats: PageStats[];
  audit: AuditEntry[];
  /** Staff, platform level: the default checklist and every client's steps (the board reads these). */
  template: TemplateStep[];
  allSteps: OnboardingStep[];
  /** Staff, platform level: every payment every client has made (the Clients board, Home and the Money card read this). */
  payments: Payment[];
  /** Settings → Health: the cost-per-lead target a client falls back to (platform_settings.health). */
  targetCpl: number;
  /** Campaigns for the open client (migration 0013). Empty array before 0013 is applied. */
  campaigns: Campaign[];
  /** false when migration 0013 has not been applied (campaigns table missing). */
  campaignsSupported: boolean;
  /** The Library (migration 0014): every template Claude builds from, staff only. used_by = clients built from it (API list). */
  templates: (Template & { used_by?: number })[];
};

const initial: State = {
  me: null,
  team: [],
  leads: [],
  notes: [],
  bookings: [],
  members: [],
  ads: [],
  insights: [],
  metaCampaigns: [],
  metaAdsets: [],
  settings: { whatsapp_number: '', notify_new_lead: true, notify_booking_reminder: true, notify_no_show: true, reminder_minutes: 60 },
  services: PLANS,
  steps: [],
  label: null,
  lastAdSync: null,
  accounts: [],
  stats: [],
  account: null,
  isStaff: false,
  asClient: false,
  loaded: false,
  fresh: false,
  syncing: false,
  error: null,
  toast: null,
  arrival: null,
  accountNotes: [],
  creatives: [],
  pages: [],
  pageStats: [],
  audit: [],
  template: [],
  allSteps: [],
  payments: [],
  targetCpl: 30,
  campaigns: [],
  campaignsSupported: true,
  templates: [],
};

let state: State = initial;
const listeners = new Set<() => void>();
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export const getState = () => state;
export const useStore = (): State => useSyncExternalStore(subscribe, getState, getState);
export const toast = (msg: string | null) => set({ toast: msg });
export const dismissArrival = () => set({ arrival: null });
/** The services the business sells (Services tab), falling back to the brand's seed list. */
export const planById = (id: string | null | undefined): Plan | null => (state.services.length ? state.services : PLANS).find((p) => p.id === id) ?? null;

// ---------- cache (paints the last snapshot of this client before the network answers) ----------
const cacheKey = (aid: string) => `leadengine:cache:v2:${aid}`;
function loadCache(aid: string) {
  try {
    const raw = localStorage.getItem(cacheKey(aid));
    if (!raw) return;
    const c = JSON.parse(raw) as Partial<Snapshot>;
    if (Array.isArray(c.leads)) set({ ...c, loaded: true });
  } catch {
    /* ignore */
  }
}
function saveCache() {
  const aid = currentAccountId();
  if (!aid) return;
  try {
    const { me, team, leads, notes, bookings, members, ads, insights, metaCampaigns, metaAdsets, settings, services, steps, lastAdSync } = state;
    localStorage.setItem(cacheKey(aid), JSON.stringify({ me, team, leads, notes, bookings, members, ads, insights, metaCampaigns, metaAdsets, settings, services, steps, lastAdSync }));
  } catch {
    /* ignore */
  }
}

// ---------- lifecycle ----------
let started = false;
let unsub: (() => void) | null = null;
let refreshTimer: number | null = null;

/** Sign-in done: learn who this is and which clients they can see. The URL (or the only account) picks the client. */
export async function start(slugFromUrl: string | null) {
  if (started) return;
  started = true;
  try {
    const [me, accounts, stats, staff] = await Promise.all([source.loadMe(), source.loadAccounts(), source.loadStats().catch(() => [] as AccountStats[]), source.loadStaff().catch(() => [] as TeamMember[])]);
    const preview = !!me?.platform_role && asClient();
    const isStaff = !!me?.platform_role && !preview;
    set({ me, accounts, stats, isStaff, asClient: preview, team: staff, loaded: !slugFromUrl && isStaff ? true : state.loaded, error: null });
    if (isStaff) void loadPlatform();
    const pick = (slugFromUrl && accounts.find((a) => a.slug === slugFromUrl)) || (!isStaff ? accounts[0] : null) || null;
    if (pick) await selectAccount(pick.slug);
    else if (!isStaff && !accounts.length) set({ loaded: true, error: 'This login is not linked to a client yet.' });
    else set({ loaded: true });
  } catch (e) {
    set({ error: (e as Error).message, loaded: true });
  }
  resubscribe();
}
/** (Re)open the realtime channel for the selected client: source.subscribe filters tenant tables to it. */
function resubscribe() {
  unsub?.();
  unsub =
    source.subscribe(() => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void refreshAll(), 400);
    }) ?? null;
}
/** Open a client: scope every query to it, paint its cache, then load. */
export async function selectAccount(slug: string | null) {
  const acc = slug ? state.accounts.find((a) => a.slug === slug) ?? null : null;
  setAccount(acc?.id ?? null);
  if (unsub) resubscribe(); // channel filters follow the selected client
  applyVocab(acc);
  if (!acc) {
    set({ account: null, leads: [], notes: [], bookings: [], members: [], ads: [], insights: [], metaCampaigns: [], metaAdsets: [], steps: [], services: PLANS, fresh: true, team: state.team.filter((t) => t.platform_role), accountNotes: [], pages: [], pageStats: [], audit: [], creatives: [] });
    return;
  }
  set({ account: acc, fresh: false, campaigns: [], campaignsSupported: true });
  loadCache(acc.id);
  await refresh();
}
export function stop() {
  unsub?.();
  unsub = null;
  started = false;
  setAccount(null);
  state = initial;
  listeners.forEach((l) => l());
}
async function refreshAll() {
  try {
    const [accounts, stats] = await Promise.all([source.loadAccounts(), source.loadStats().catch(() => state.stats)]);
    const account = state.account ? accounts.find((a) => a.id === state.account!.id) ?? state.account : null;
    set({ accounts, stats, account });
    void loadPlatform();
  } catch {
    /* keep what we have */
  }
  if (currentAccountId()) await refresh();
}
/** Staff only: the template and every client's checklist, for the board and Settings. */
async function loadPlatform() {
  if (!state.isStaff) return;
  const [template, allSteps, payments, health, templates] = await Promise.all([source.loadTemplate().catch(() => state.template), source.loadAllSteps().catch(() => state.allSteps), source.loadPayments().catch(() => state.payments), source.loadSetting('health').catch(() => null), source.loadTemplates().catch(() => state.templates)]);
  const targetCpl = Number((health as { target_cpl_gbp?: number } | null)?.target_cpl_gbp ?? state.targetCpl) || 30;
  set({ template, allSteps, payments, targetCpl, templates });
}

// ---------- Library (migration 0014) ----------
/** Re-read the Library through the API so each template carries used_by (how many clients were built from it). */
export async function reloadTemplates() {
  const r = await api<{ templates?: State['templates'] }>('/api/launch', { action: 'templates' });
  if (r.ok && r.templates) set({ templates: r.templates });
  else if (!r.ok) set({ templates: await source.loadTemplates().catch(() => state.templates) });
}
/** One Library call (template_save / template_status / template_use), toast the answer, re-read the Library. */
export async function templateApi<T = Record<string, unknown>>(payload: Record<string, unknown>, opts: { quiet?: boolean } = {}): Promise<T & { ok: boolean; message?: string; error?: string }> {
  const r = await api<T>('/api/launch', payload);
  if (!opts.quiet) set({ toast: r.ok ? r.message ?? 'Done' : r.error ?? r.message ?? 'Failed' });
  await reloadTemplates();
  if (payload.action === 'template_use' || payload.action === 'template_save') await loadManage();
  return r;
}
// ---------- Sales CRM (migration 0016): GHL connection + sync live in api/accounts ----------
export async function crmApi<T = Record<string, unknown>>(payload: Record<string, unknown>, opts: { quiet?: boolean } = {}): Promise<T & { ok: boolean; message?: string; error?: string }> {
  const r = await api<T>('/api/accounts', payload);
  if (!opts.quiet) set({ toast: r.ok ? r.message ?? 'Done' : r.error ?? r.message ?? 'Failed' });
  return r;
}
/** Files in one client's Drive folder (key: root | brand | raw | inbox | research | scripts | output | approved | reports). */
export async function driveFiles(accountId: string, key: string): Promise<{ ok: boolean; files?: Array<{ id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; webViewLink?: string; thumbnailLink?: string; iconLink?: string }>; folderUrl?: string; error?: string }> {
  return api('/api/drive', { accountId, action: 'list', key });
}
export async function refresh() {
  if (!currentAccountId()) return;
  try {
    const before = state.fresh ? new Set(state.leads.map((l) => l.id)) : null;
    const snap = await source.load();
    set({ ...snap, loaded: true, fresh: true, error: null });
    saveCache();
    void loadManage();
    if (before) {
      const arrived = snap.leads.filter((l) => !before.has(l.id));
      if (arrived.length === 1) set({ arrival: arrived[0] });
      else if (arrived.length > 1) set({ arrival: arrived[arrived.length - 1], toast: `${arrived.length} new leads` });
    }
  } catch (e) {
    set({ error: (e as Error).message, loaded: true });
  }
}

// ---------- clients (platform) ----------
export async function createAccount(fields: { name: string; trade?: string; category?: string; area?: string; contact_name?: string; contact_email?: string; contact_phone?: string; website?: string; plan?: string; colour?: string }) {
  const r = await api<{ account?: Account; driveError?: string | null }>('/api/accounts', { action: 'create', ...fields });
  if (!r.ok || !r.account) throw new Error(r.error ?? r.message ?? 'Could not create client');
  set({ accounts: [...state.accounts, r.account] });
  if (r.driveError) set({ toast: `Client created. Drive folders failed: ${r.driveError}` });
  return r.account;
}
/** Re-read every client from the server (after a server-side change such as Stripe) and keep the selected one current. */
export async function reloadAccounts() {
  const accounts = await source.loadAccounts();
  set({ accounts, account: state.account ? accounts.find((a) => a.id === state.account?.id) ?? state.account : null });
}
export async function patchAccount(id: string, patch: Partial<Account>) {
  const before = state.accounts.find((a) => a.id === id);
  if (!before) return;
  const after = { ...before, ...patch };
  set({ accounts: state.accounts.map((a) => (a.id === id ? after : a)), account: state.account?.id === id ? after : state.account });
  await run('Saving client', () => source.upsertAccount({ id, ...patch }));
  void logAudit({ account_id: id, action: 'account.updated', data: Object.keys(patch) });
}
export async function setAccountStatus(id: string, status: Account['status'], reason?: string) {
  const r = await api('/api/accounts', { action: 'status', accountId: id, status, reason });
  set({ toast: r.message ?? null });
  await refreshAll();
}
/** Launch, the one button: build the campaign in Ads Manager when it is not built yet (looping under the 60 s limit), then set it live.
 *  The API moves an onboarding client to Live (Test Drive). Returns true when the campaign is live. */
export async function launchNow(id: string, p: { daily_budget_pence: number; radius_miles: number }, log?: (line: string) => void): Promise<boolean> {
  const a = state.accounts.find((x) => x.id === id);
  if (!a) return false;
  const camp = a.launch?.campaign;
  const waiting = currentAccountId() === id ? state.creatives.some((c) => c.status === 'approved' && !c.meta?.ad_id) : false;
  if (!camp?.campaign_id || waiting) {
    for (let i = 0; i < 12; i++) {
      const r = await launchApi<{ remaining?: number }>({ action: 'publish', accountId: id, daily_budget_pence: p.daily_budget_pence, radius_miles: p.radius_miles, age_min: camp?.targeting?.ageMin ?? 25, age_max: camp?.targeting?.ageMax ?? 65 }, { quiet: true });
      log?.(r.message ?? r.error ?? '');
      if (!r.ok) {
        set({ toast: r.error ?? r.message ?? 'Could not build the campaign' });
        return false;
      }
      if (!r.remaining) break;
    }
  }
  const r = await launchApi({ action: 'go_live', accountId: id });
  log?.(r.message ?? r.error ?? '');
  if (r.ok) await refreshAll();
  return r.ok;
}
/** Health override: a person's call kept beside the computed suggestion (who, when, why). null clears it. */
export async function overrideHealth(id: string, o: Account['health_override']) {
  await patchAccount(id, { health_override: o });
  void logAudit({ account_id: id, action: o ? 'health.overridden' : 'health.cleared', data: o ? { level: o.level, reason: o.reason } : undefined });
}
/** Settings → Health: the platform default cost-per-lead target. */
export async function setDefaultTargetCpl(n: number) {
  set({ targetCpl: n });
  await run('Saving setting', () => source.saveSetting('health', { target_cpl_gbp: n }));
}
/** Owner only. Removes the client and everything under it, bins their Drive folder, deletes portal logins nobody else uses. `confirm` = the name typed back. */
export async function deleteAccount(id: string, confirm: string): Promise<boolean> {
  const r = await api('/api/accounts', { action: 'delete', accountId: id, confirm });
  if (!r.ok) {
    set({ toast: r.error ?? r.message ?? 'Delete failed' });
    return false;
  }
  set({ accounts: state.accounts.filter((a) => a.id !== id), account: state.account?.id === id ? null : state.account, toast: r.message ?? 'Client deleted' });
  void loadPlatform();
  return true;
}
// ---------- campaigns (migration 0013) ----------
export async function createCampaign(fields: { name: string; slug: string; addons: CampaignAddon[] }): Promise<Campaign | null> {
  const aid = currentAccountId();
  if (!aid || !state.campaignsSupported) return null;
  const c = await source.insertCampaign({ account_id: aid, name: fields.name, slug: fields.slug, is_primary: state.campaigns.length === 0, addons: fields.addons, status: 'in_build' });
  set({ campaigns: [...state.campaigns, c] });
  void logAudit({ account_id: aid, action: 'campaign.created', entity: 'campaign', entity_id: c.id, data: { name: c.name } });
  return c;
}
export async function patchCampaign(id: string, patch: Partial<Campaign>) {
  const before = state.campaigns.find((c) => c.id === id);
  if (!before) return;
  const after = { ...before, ...patch };
  set({ campaigns: state.campaigns.map((c) => (c.id === id ? after : c)) });
  await run('Saving campaign', () => source.updateCampaignField(id, patch));
}

// ---------- onboarding checklist ----------
export async function setStep(key: string, status: OnboardingStep['status'], data?: Record<string, unknown>) {
  const aid = currentAccountId();
  if (!aid) return;
  const cur = state.steps.find((s) => s.key === key);
  if (!cur) return;
  const next: OnboardingStep = { ...cur, status, completed_at: status === 'done' ? nowIso() : null, completed_by: status === 'done' ? state.me?.id ?? null : null, data: { ...cur.data, ...(data ?? {}) } };
  set({ steps: state.steps.map((s) => (s.key === key ? next : s)), allSteps: state.allSteps.map((s) => (s.account_id === aid && s.key === key ? next : s)) });
  await run('Saving checklist', () => source.upsertStep(next));
  void logAudit({ account_id: aid, action: `onboarding.${key}.${status}` });
  await afterStepChange(aid);
}
/** Staff, from the board: tick a step on any client without opening it. */
export async function setStepFor(step: OnboardingStep, status: OnboardingStep['status']) {
  const next: OnboardingStep = { ...step, status, completed_at: status === 'done' ? nowIso() : null, completed_by: status === 'done' ? state.me?.id ?? null : null };
  const same = (s: OnboardingStep) => s.account_id === step.account_id && s.key === step.key;
  set({ allSteps: state.allSteps.map((s) => (same(s) ? next : s)), steps: state.steps.map((s) => (same(s) ? next : s)) });
  await run('Saving checklist', () => source.upsertStepFor(next));
  void logAudit({ account_id: step.account_id, action: `onboarding.${step.key}.${status}` });
  await afterStepChange(step.account_id);
}
/** Steps feed the Launch readiness checklist; nothing moves stage on a tick any more (the auto-live trigger went in migration 0010). */
async function afterStepChange(_accountId: string) {
  void loadPlatform();
}
export async function addStep(title: string, side: OnboardingStep['side'], hint?: string) {
  const aid = currentAccountId();
  const t = title.trim();
  if (!aid || !t) return;
  const same = state.steps.filter((s) => s.side === side);
  const sort = same.length ? Math.max(...same.map((s) => s.sort)) + 10 : side === 'client' ? 10 : 110;
  const step: OnboardingStep = { id: uuid(), account_id: aid, key: `custom-${uuid().slice(0, 8)}`, title: t, side, sort, status: 'todo', completed_at: null, completed_by: null, hint: hint?.trim() || null, data: {} };
  set({ steps: [...state.steps, step].sort(stepSort), allSteps: [...state.allSteps, step] });
  await run('Adding step', () => source.upsertStep(step));
  void logAudit({ account_id: aid, action: `onboarding.${step.key}.added`, data: { title: t } });
}
export async function updateStep(key: string, patch: Partial<Pick<OnboardingStep, 'title' | 'hint' | 'side'>>) {
  const aid = currentAccountId();
  const cur = state.steps.find((s) => s.key === key);
  if (!aid || !cur) return;
  const next: OnboardingStep = { ...cur, ...patch, title: (patch.title ?? cur.title).trim() || cur.title };
  set({ steps: state.steps.map((s) => (s.key === key ? next : s)), allSteps: state.allSteps.map((s) => (s.account_id === aid && s.key === key ? next : s)) });
  await run('Saving step', () => source.upsertStep(next));
}
export async function removeStep(key: string) {
  const aid = currentAccountId();
  const cur = state.steps.find((s) => s.key === key);
  if (!aid || !cur) return;
  set({ steps: state.steps.filter((s) => s.key !== key), allSteps: state.allSteps.filter((s) => !(s.account_id === aid && s.key === key)) });
  await run('Removing step', () => (cur.id ? source.deleteStep(cur.id) : Promise.resolve()));
  void logAudit({ account_id: aid, action: `onboarding.${key}.removed`, data: { title: cur.title } });
  await afterStepChange(aid);
}
export async function moveStep(key: string, dir: -1 | 1) {
  const aid = currentAccountId();
  const cur = state.steps.find((s) => s.key === key);
  if (!aid || !cur) return;
  const list = state.steps.filter((s) => s.side === cur.side).sort(stepSort);
  const i = list.findIndex((s) => s.key === key);
  const other = list[i + dir];
  if (!other) return;
  const a: OnboardingStep = { ...cur, sort: other.sort === cur.sort ? cur.sort + dir : other.sort };
  const b: OnboardingStep = { ...other, sort: cur.sort };
  const swap = (s: OnboardingStep) => (s.key === a.key ? a : s.key === b.key ? b : s);
  set({ steps: state.steps.map(swap).sort(stepSort), allSteps: state.allSteps.map((s) => (s.account_id === aid ? swap(s) : s)) });
  await run('Reordering', async () => {
    await source.upsertStep(a);
    await source.upsertStep(b);
  });
}

// ---------- onboarding template (staff) ----------
export async function saveTemplateStep(t: { key?: string; title: string; side: TemplateStep['side']; hint?: string | null; active?: boolean; sort?: number }) {
  const title = t.title.trim();
  if (!title) return;
  const key = t.key ?? `custom-${uuid().slice(0, 8)}`;
  const cur = state.template.find((x) => x.key === key);
  const same = state.template.filter((x) => x.side === t.side && x.key !== key);
  const nextSort = same.length ? Math.max(...same.map((x) => x.sort)) + 10 : t.side === 'client' ? 10 : 110;
  const row: TemplateStep = { key, title, side: t.side, sort: t.sort ?? cur?.sort ?? nextSort, hint: t.hint === undefined ? cur?.hint ?? null : t.hint, active: t.active ?? cur?.active ?? true };
  set({ template: (cur ? state.template.map((x) => (x.key === key ? row : x)) : [...state.template, row]).sort(stepSort) });
  await run('Saving template', () => source.upsertTemplateStep(row));
}
export async function deleteTemplateStep(key: string) {
  set({ template: state.template.filter((x) => x.key !== key) });
  await run('Removing template step', () => source.deleteTemplateStep(key));
}
export async function moveTemplateStep(key: string, dir: -1 | 1) {
  const cur = state.template.find((x) => x.key === key);
  if (!cur) return;
  const list = state.template.filter((x) => x.side === cur.side).sort(stepSort);
  const i = list.findIndex((x) => x.key === key);
  const other = list[i + dir];
  if (!other) return;
  const a: TemplateStep = { ...cur, sort: other.sort === cur.sort ? cur.sort + dir : other.sort };
  const b: TemplateStep = { ...other, sort: cur.sort };
  set({ template: state.template.map((x) => (x.key === a.key ? a : x.key === b.key ? b : x)).sort(stepSort) });
  await run('Reordering', async () => {
    await source.upsertTemplateStep(a);
    await source.upsertTemplateStep(b);
  });
}
/** Add any template step that clients still onboarding are missing (one client, or all of them). */
export async function applyTemplate(accountId?: string) {
  const r = await api('/api/accounts', { action: 'apply_template', accountId });
  set({ toast: r.message ?? null });
  await refreshAll();
}
export const logAudit = (e: Omit<AuditEntry, 'id' | 'at' | 'actor_id' | 'actor_email'>) => source.audit({ ...e, actor_id: state.me?.id ?? null, actor_email: state.me?.email ?? null }).catch(() => undefined);

async function run(label: string, fn: () => Promise<void>) {
  try {
    await fn();
    saveCache();
  } catch (e) {
    set({ toast: `${label} failed: ${(e as Error).message}` });
    void refresh();
  }
}
const nowIso = () => new Date().toISOString();
const upsert = <T extends { id: string }>(arr: T[], row: T) => (arr.some((x) => x.id === row.id) ? arr.map((x) => (x.id === row.id ? row : x)) : [row, ...arr]);

// ---------- notes ----------
export function addNote(leadId: string, body: string, kind: NoteKind = 'note') {
  const n: Note = { id: uuid(), lead_id: leadId, author_id: state.me?.id ?? null, kind, body, created_at: nowIso() };
  set({ notes: [n, ...state.notes] });
  return run('Saving note', () => source.addNote(n));
}
export function deleteNote(id: string) {
  set({ notes: state.notes.filter((n) => n.id !== id) });
  return run('Deleting note', () => source.deleteNote(id));
}

// ---------- leads ----------
export function createLead(fields: Partial<Lead> & { name: string }): Lead {
  const lead: Lead = {
    id: uuid(),
    name: fields.name.trim(),
    email: fields.email?.trim() || null,
    phone: fields.phone?.trim() || null,
    source: fields.source ?? 'other',
    ad_id: fields.ad_id ?? null,
    status: fields.status ?? 'new',
    owner_id: fields.owner_id ?? null,
    interest: fields.interest?.trim() || null,
    value_gbp: fields.value_gbp ?? planById(BRAND.defaultPlanId)?.monthly ?? 0,
    joined_at: null,
    lost_at: null,
    member_id: null,
    meta: fields.meta ?? null,
    campaign_id: fields.campaign_id ?? null,
    created_at: nowIso(),
    updated_at: nowIso(),
  };
  set({ leads: [lead, ...state.leads] });
  void run('Adding lead', () => source.upsertLead(lead));
  return lead;
}

export function patchLead(id: string, patch: Partial<Lead>) {
  const before = state.leads.find((l) => l.id === id);
  if (!before) return;
  const after: Lead = { ...before, ...patch, updated_at: nowIso() };
  if (patch.status && patch.status !== before.status) {
    const g = groupOf(patch.status);
    if (g === 'lost' || g === 'out') after.lost_at = nowIso();
    else after.lost_at = null;
    if (g === 'won' && !after.joined_at) after.joined_at = nowIso();
    if (g !== 'won') after.joined_at = null;
    void addNote(id, `${statusMeta(before.status).label} → ${statusMeta(patch.status).label}`, 'status');
  }
  if ('owner_id' in patch && patch.owner_id !== before.owner_id) {
    const who = state.team.find((t) => t.id === patch.owner_id)?.name ?? 'Unassigned';
    void addNote(id, `Owner → ${who}`, 'owner');
  }
  set({ leads: state.leads.map((l) => (l.id === id ? after : l)) });
  void run('Saving lead', () => source.upsertLead(after));
}
export const setStatus = (id: string, status: LeadStatus) => patchLead(id, { status });
export const setOwner = (id: string, owner_id: string | null) => patchLead(id, { owner_id });

export function deleteLead(id: string) {
  set({ leads: state.leads.filter((l) => l.id !== id), notes: state.notes.filter((n) => n.lead_id !== id), bookings: state.bookings.filter((b) => b.lead_id !== id) });
  return run('Deleting lead', () => source.deleteLead(id));
}

// ---------- bookings ----------
export function createBooking(fields: { lead_id: string; type: Booking['type']; class_name: string | null; at: string; duration_min: number; coach_id: string | null }): Booking {
  const b: Booking = { id: uuid(), status: 'scheduled', created_at: nowIso(), ...fields };
  set({ bookings: [b, ...state.bookings] });
  void run('Booking', () => source.upsertBooking(b));
  const lead = state.leads.find((l) => l.id === fields.lead_id);
  if (lead && isOpen(lead.status) && !['attended', 'offer_made', 'follow_up'].includes(lead.status)) {
    const had = state.bookings.some((x) => x.lead_id === lead.id && x.id !== b.id);
    patchLead(lead.id, { status: had ? 'rescheduled' : 'booked' });
  }
  return b;
}
export function patchBooking(id: string, patch: Partial<Booking>) {
  const before = state.bookings.find((b) => b.id === id);
  if (!before) return;
  const after = { ...before, ...patch };
  set({ bookings: state.bookings.map((b) => (b.id === id ? after : b)) });
  void run('Saving booking', () => source.upsertBooking(after));
  if (patch.status && patch.status !== before.status) {
    const lead = state.leads.find((l) => l.id === before.lead_id);
    if (lead && isOpen(lead.status)) {
      const map: Partial<Record<BookingStatus, LeadStatus>> = { attended: 'attended', no_show: 'no_show' };
      const next = map[patch.status];
      if (next && lead.status !== next && !['offer_made', 'follow_up'].includes(lead.status)) patchLead(lead.id, { status: next });
      if (patch.status === 'cancelled' && ['booked', 'rescheduled'].includes(lead.status)) patchLead(lead.id, { status: 'contacted' });
    }
  }
}
export function deleteBooking(id: string) {
  set({ bookings: state.bookings.filter((b) => b.id !== id) });
  return run('Deleting booking', () => source.deleteBooking(id));
}

// ---------- members ----------
export function convertToMember(leadId: string, planId: string, startedAt: string = nowIso()): Member | null {
  const lead = state.leads.find((l) => l.id === leadId);
  const plan = planById(planId);
  if (!lead || !plan) return null;
  const m: Member = {
    id: uuid(),
    lead_id: lead.id,
    name: lead.name,
    email: lead.email,
    phone: lead.phone,
    plan_id: plan.id,
    mrr_gbp: plan.monthly,
    one_off_gbp: plan.oneOff,
    status: 'active',
    started_at: startedAt,
    cancelled_at: null,
    ad_id: lead.ad_id,
    source: lead.source,
    owner_id: lead.owner_id,
    last_visit_at: null,
    visits_30d: 0,
    created_at: nowIso(),
  };
  set({ members: upsert(state.members, m) });
  void run('Creating member', () => source.upsertMember(m));
  const status: LeadStatus = plan.kind === 'membership' ? 'joined' : plan.kind === 'intro' ? 'intro_offer' : 'credits';
  patchLead(lead.id, { status, member_id: m.id, joined_at: startedAt, value_gbp: plan.monthly || plan.oneOff });
  void addNote(lead.id, `Signed up · ${plan.name}`, 'system');
  return m;
}
export function createMember(fields: Partial<Member> & { name: string; plan_id: string }): Member {
  const plan = planById(fields.plan_id);
  const m: Member = {
    id: uuid(),
    lead_id: null,
    name: fields.name.trim(),
    email: fields.email?.trim() || null,
    phone: fields.phone?.trim() || null,
    plan_id: fields.plan_id,
    mrr_gbp: fields.mrr_gbp ?? plan?.monthly ?? 0,
    one_off_gbp: fields.one_off_gbp ?? plan?.oneOff ?? 0,
    status: fields.status ?? 'active',
    started_at: fields.started_at ?? nowIso(),
    cancelled_at: null,
    ad_id: fields.ad_id ?? null,
    source: fields.source ?? 'walk_in',
    owner_id: fields.owner_id ?? state.me?.id ?? null,
    last_visit_at: null,
    visits_30d: 0,
    created_at: nowIso(),
  };
  set({ members: [m, ...state.members] });
  void run('Adding member', () => source.upsertMember(m));
  return m;
}
export function patchMember(id: string, patch: Partial<Member>) {
  const before = state.members.find((m) => m.id === id);
  if (!before) return;
  const after: Member = { ...before, ...patch };
  if (patch.plan_id && patch.plan_id !== before.plan_id) {
    const plan = planById(patch.plan_id);
    if (plan) {
      after.mrr_gbp = plan.monthly;
      after.one_off_gbp = plan.oneOff;
    }
  }
  if (patch.status === 'cancelled' && before.status !== 'cancelled') after.cancelled_at = nowIso();
  if (patch.status && patch.status !== 'cancelled') after.cancelled_at = null;
  set({ members: state.members.map((m) => (m.id === id ? after : m)) });
  void run('Saving member', () => source.upsertMember(after));
  if (before.lead_id && patch.status && patch.status !== before.status) void addNote(before.lead_id, `Membership → ${patch.status}`, 'system');
}
export function deleteMember(id: string) {
  const m = state.members.find((x) => x.id === id);
  set({ members: state.members.filter((x) => x.id !== id) });
  if (m?.lead_id) patchLead(m.lead_id, { member_id: null });
  return run('Deleting member', () => source.deleteMember(id));
}

// ---------- team ----------
export function saveTeamMember(t: Partial<TeamMember> & { name: string }) {
  const existing = t.id ? state.team.find((x) => x.id === t.id) : null;
  const row: TeamMember = {
    id: existing?.id ?? uuid(),
    name: t.name.trim(),
    role: t.role ?? existing?.role ?? 'coach',
    colour: t.colour ?? existing?.colour ?? '#0ea5e9',
    email: t.email?.trim() || existing?.email || null,
    phone: t.phone?.trim() || existing?.phone || null,
    avatar_url: t.avatar_url ?? existing?.avatar_url ?? null,
    auth_user_id: existing?.auth_user_id ?? null,
    active: t.active ?? existing?.active ?? true,
    created_at: existing?.created_at ?? nowIso(),
    account_id: t.account_id !== undefined ? t.account_id : existing?.account_id ?? (t.platform_role || existing?.platform_role ? null : state.account?.id ?? null),
    platform_role: t.platform_role !== undefined ? t.platform_role : existing?.platform_role ?? null,
  };
  set({ team: existing ? state.team.map((x) => (x.id === row.id ? row : x)) : [...state.team, row], me: state.me?.id === row.id ? row : state.me });
  void run('Saving team member', () => source.upsertTeam(row));
  return row;
}
export function removeTeamMember(id: string) {
  set({ team: state.team.filter((x) => x.id !== id) });
  return run('Removing team member', () => source.deleteTeam(id));
}

// ---------- services (what the business sells) ----------
export function saveService(p: Partial<Plan> & { name: string; kind: Plan['kind']; monthly: number; oneOff: number }) {
  const existing = p.id ? state.services.find((x) => x.id === p.id) : null;
  const row: Plan = { id: existing?.id ?? p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 40) + '-' + uuid().slice(0, 4), name: p.name, kind: p.kind, monthly: p.monthly, oneOff: p.oneOff, weeks: p.weeks };
  set({ services: existing ? state.services.map((x) => (x.id === row.id ? row : x)) : [...state.services, row] });
  void run('Saving service', () => source.upsertService(row));
  return row;
}
export function removeService(id: string) {
  set({ services: state.services.filter((x) => x.id !== id) });
  return run('Deleting service', () => source.deleteService(id));
}

// ---------- settings / ads / demo ----------
export function saveSettings(patch: Partial<Settings>) {
  const s = { ...state.settings, ...patch };
  set({ settings: s });
  return run('Saving settings', () => source.saveSettings(s));
}
export async function syncAds() {
  if (state.syncing) return;
  set({ syncing: true });
  const r = await source.syncAds();
  set({ syncing: false, toast: r.message });
  if (r.ok && source.mode === 'live') await refresh();
}
/** The Ads view switch, at any level: one campaign, ad set or ad on or off in Meta (staff, api/meta.ts meta_status). Optimistic on
 *  the row itself; what Meta reports back for it AND everything under it wins (an ad inside a paused campaign reads CAMPAIGN_PAUSED). */
export async function setMetaStatus(level: 'campaign' | 'adset' | 'ad', id: string, on: boolean) {
  const aid = currentAccountId();
  if (!aid) return false;
  const before = { ads: state.ads, metaCampaigns: state.metaCampaigns, metaAdsets: state.metaAdsets };
  const flip = <T extends { id: string; own_status?: 'ACTIVE' | 'PAUSED' | null; status: 'active' | 'paused' | 'ended' }>(list: T[]): T[] => list.map((x) => (x.id === id ? { ...x, own_status: on ? 'ACTIVE' : 'PAUSED', status: on ? 'active' : 'paused' } : x));
  if (level === 'ad') set({ ads: flip(state.ads) }); else if (level === 'adset') set({ metaAdsets: flip(state.metaAdsets) }); else set({ metaCampaigns: flip(state.metaCampaigns) });
  type Kid = { level: 'campaign' | 'adset' | 'ad'; id: string; status: Ad['status']; own_status: Ad['own_status']; effective_status: string };
  const r = await api<{ status?: Ad['status']; own_status?: Ad['own_status']; effective_status?: string; children?: Kid[] }>('/api/meta', { action: 'meta_status', level, id, accountId: aid, on });
  if (!r.ok) {
    set({ ...before, toast: r.error ?? r.message ?? 'Meta refused the change' });
    return false;
  }
  const patch = new Map<string, Kid>([[id, { level, id, status: r.status ?? 'paused', own_status: r.own_status ?? null, effective_status: r.effective_status ?? '' }], ...(r.children ?? []).map((k) => [k.id, k] as [string, Kid])]);
  const apply = <T extends { id: string; status: Ad['status']; own_status?: Ad['own_status']; effective_status?: string | null }>(list: T[]): T[] => list.map((x) => { const k = patch.get(x.id); return k ? { ...x, status: k.status, own_status: k.own_status, effective_status: k.effective_status } : x; });
  set({ ads: apply(state.ads), metaAdsets: apply(state.metaAdsets), metaCampaigns: apply(state.metaCampaigns), toast: r.message ?? null });
  return true;
}
/** The older ad-only form, kept for callers that have it. */
export const setAdStatus = (adId: string, on: boolean) => setMetaStatus('ad', adId, on);
/** Demo: a lead "arrives" from the top ad and the phone gets the notification the live webhook would send. */

// ---------- client management (staff) ----------
/** The internal layer of the open client: updates, landing pages, their lead counts, the audit trail. Staff only. */
async function loadManage() {
  const aid = currentAccountId();
  if (!aid || !state.isStaff) return;
  const [accountNotes, pages, pageStats, audit, creatives, campaignResult] = await Promise.all([
    source.loadAccountNotes(aid).catch(() => [] as AccountNote[]),
    source.loadPages(aid).catch(() => [] as AccountPage[]),
    source.loadPageStats(aid).catch(() => [] as PageStats[]),
    source.loadAudit(aid, 60).catch(() => [] as AuditEntry[]),
    source.loadCreatives(aid).catch(() => [] as Creative[]),
    source.loadCampaigns(aid).catch(() => ({ campaigns: [] as Campaign[], supported: true })),
  ]);
  if (currentAccountId() !== aid) return;
  set({ accountNotes, pages, pageStats, audit, creatives, campaigns: campaignResult.campaigns, campaignsSupported: campaignResult.supported });
}
/** Launch (api/launch.ts): one call, toast the answer, re-read the client + its creatives. Returns the raw response. */
export async function launchApi<T = Record<string, unknown>>(payload: Record<string, unknown>, opts: { quiet?: boolean } = {}): Promise<T & { ok: boolean; message?: string; error?: string }> {
  const r = await api<T>('/api/launch', payload);
  if (!opts.quiet) set({ toast: r.ok ? r.message ?? 'Done' : r.error ?? r.message ?? 'Failed' });
  await Promise.all([reloadAccounts(), loadManage()]);
  return r;
}
export function addAccountNote(body: string, kind: AccountNoteKind = 'note') {
  const aid = currentAccountId();
  const text = body.trim();
  if (!aid || !text) return;
  const n: AccountNote = { id: uuid(), account_id: aid, author_id: state.me?.id ?? null, kind, body: text, pinned: false, created_at: nowIso() };
  set({ accountNotes: [n, ...state.accountNotes] });
  return run('Saving update', () => source.upsertAccountNote(n));
}
export function patchAccountNote(id: string, patch: Partial<AccountNote>) {
  const before = state.accountNotes.find((n) => n.id === id);
  if (!before) return;
  const after = { ...before, ...patch };
  set({ accountNotes: state.accountNotes.map((n) => (n.id === id ? after : n)) });
  return run('Saving update', () => source.upsertAccountNote(after));
}
export function deleteAccountNote(id: string) {
  set({ accountNotes: state.accountNotes.filter((n) => n.id !== id) });
  return run('Deleting update', () => source.deleteAccountNote(id));
}
export function savePage(fields: Partial<AccountPage> & { name: string; url: string }) {
  const aid = currentAccountId();
  if (!aid) return null;
  const existing = fields.id ? state.pages.find((p) => p.id === fields.id) : null;
  const row: AccountPage = {
    id: existing?.id ?? uuid(),
    account_id: aid,
    name: fields.name.trim(),
    url: fields.url.trim(),
    kind: fields.kind ?? existing?.kind ?? 'test-drive',
    status: fields.status ?? existing?.status ?? 'live',
    notes: fields.notes ?? existing?.notes ?? null,
    created_at: existing?.created_at ?? nowIso(),
    updated_at: nowIso(),
  };
  set({ pages: existing ? state.pages.map((p) => (p.id === row.id ? row : p)) : [...state.pages, row] });
  void run('Saving page', () => source.upsertPage(row));
  if (!existing) void logAudit({ account_id: aid, action: 'page.added', entity: 'page', entity_id: row.id, data: { name: row.name, url: row.url } });
  return row;
}
export function deletePage(id: string) {
  set({ pages: state.pages.filter((p) => p.id !== id) });
  return run('Deleting page', () => source.deletePage(id));
}
/** Push the Test Drive end date out (from today if it has already passed) and put it back into "running". */
export async function extendTrial(id: string, days = 7) {
  const a = state.accounts.find((x) => x.id === id);
  if (!a) return;
  const now = Date.now();
  const from = Math.max(now, a.trial_ends_at ? new Date(a.trial_ends_at).getTime() : now);
  const ends = new Date(from + days * 86400000).toISOString();
  await patchAccount(id, { trial_ends_at: ends, ...(a.status === 'trial_ended' ? { status: 'trial' as const } : {}) });
  if (state.account?.id === id) void addAccountNote(`${TRIAL.shortLabel} extended by ${days} days, now ends ${new Date(ends).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`, 'system');
}
/** Save + verify the client's GHL sub-account (location id + private integration token). The token never comes back to the browser. */
// ---------- payments ledger (staff) ----------
/** A payment taken off Stripe (bank transfer, cash). Stripe payments arrive on their own through the webhook. */
export async function recordPayment(accountId: string, p: { amount: number; kind: PaymentKind; method: PaymentMethod; paid_at: string; description?: string }) {
  const r = await api('/api/payments', { action: 'record', accountId, ...p });
  set({ toast: r.message ?? null });
  if (r.ok) await refreshAll();
  return r.ok;
}
export async function deletePayment(id: string) {
  const r = await api('/api/payments', { action: 'delete', id });
  set({ toast: r.message ?? null });
  if (r.ok) await refreshAll();
}
/** Pull this client's invoices, charges and refunds from Stripe into the ledger (backfill for payment links sent by hand). */
export async function syncPayments(accountId?: string) {
  const r = await api('/api/payments', { action: accountId ? 'sync' : 'sync_all', accountId });
  set({ toast: r.message ?? null });
  if (r.ok) await refreshAll();
  return r.ok;
}

// ---------- the payment log (Payments page) ----------
export type WaitingPayment = { stripe_ref: string; amount_pence: number; currency: string; description: string | null; payer_email: string | null; payer_name: string | null; paid_at: string; refunded: boolean; dismissed_at: string | null; receipt: string | null };
export type PaymentLog = { stripe: boolean; mode: 'live' | 'test' | null; synced_at: string | null; partial?: boolean; waiting: WaitingPayment[]; ignored: WaitingPayment[]; setup?: string; syncError?: string };
/** What Stripe holds that no client owns yet. The server re-reads Stripe when its copy is over an hour old, or now with `refresh`. */
export async function loadPaymentLog(refresh = false): Promise<PaymentLog | null> {
  const r = await api<PaymentLog>('/api/payments', { action: 'log', refresh });
  if (!r.ok) { set({ toast: r.error ?? 'Could not load payments' }); return null; }
  if (refresh) set({ toast: r.syncError ? `Stripe: ${r.syncError}` : r.message ?? null });
  await refreshAll();
  return r;
}
/** Give a waiting payment to a client. The payer is remembered, so their next payment lands on that client by itself. */
export async function matchPayment(ref: string, accountId: string) {
  const r = await api('/api/payments', { action: 'match', ref, accountId });
  set({ toast: r.message ?? r.error ?? null });
  if (r.ok) await refreshAll();
  return r.ok;
}
export async function dismissPayment(ref: string, restore = false) {
  const r = await api('/api/payments', { action: restore ? 'restore' : 'dismiss', ref });
  set({ toast: r.message ?? r.error ?? null });
  return r.ok;
}

export async function connectGhl(accountId: string, location_id: string, pit: string) {
  const r = await api('/api/accounts', { action: 'ghl', accountId, location_id, pit: pit || undefined });
  set({ toast: r.message ?? null });
  if (r.ok) await refreshAll();
  return r.ok;
}
export async function disconnectGhl(accountId: string) {
  const r = await api('/api/accounts', { action: 'ghl_disconnect', accountId });
  set({ toast: r.message ?? null });
  await refreshAll();
}
