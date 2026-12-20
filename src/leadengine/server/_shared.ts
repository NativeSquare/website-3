import type { VercelRequest } from './vercel.js';
import { createClient } from './supabase.js';
import { createClientFolders } from './_google.js';

export const admin = () => createClient();
export const body = (req: VercelRequest) => (typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}) as Record<string, unknown>;

export type Auth = { ok: true; memberId: string | null; email: string | null; isStaff: boolean; accountIds: string[]; cron: boolean } | { ok: false; status: number; error: string };

/** Cron (Bearer CRON_SECRET) or a signed-in person (Bearer Supabase JWT). Staff see every account; client users their own. */
export async function authorise(req: VercelRequest): Promise<Auth> {
  const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return { ok: false, status: 401, error: 'No token' };
  if (process.env.CRON_SECRET && token === process.env.CRON_SECRET) return { ok: true, memberId: null, email: null, isStaff: true, accountIds: [], cron: true };
  // The chat-side runner (launch/launch.py): staff access without a browser session. The secret lives in the OS folder's .env.
  if (process.env.LAUNCH_SECRET && token === process.env.LAUNCH_SECRET) return { ok: true, memberId: null, email: 'launch-runner', isStaff: true, accountIds: [], cron: false };
  const sb = admin();
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) return { ok: false, status: 401, error: 'Bad token' };
  const email = data.user.email?.toLowerCase() ?? null;
  const { data: rows } = await sb.from('team_members').select('id,account_id,platform_role,auth_user_id,email').eq('active', true);
  const mine = (rows ?? []).filter((r) => r.auth_user_id === data.user.id || (!r.auth_user_id && email && String(r.email ?? '').toLowerCase() === email));
  if (!mine.length) return { ok: false, status: 403, error: 'Not on the team' };
  const isStaff = mine.some((r) => r.platform_role);
  return { ok: true, memberId: mine[0].id as string, email, isStaff, accountIds: mine.map((r) => r.account_id as string).filter(Boolean), cron: false };
}
export const canAccess = (a: Auth, accountId: string) => a.ok && (a.isStaff || a.accountIds.includes(accountId));

export async function audit(sb: ReturnType<typeof admin>, e: { account_id?: string | null; actor_id?: string | null; actor_email?: string | null; action: string; entity?: string; entity_id?: string; data?: unknown }) {
  await sb.from('audit_log').insert({ account_id: e.account_id ?? null, actor_id: e.actor_id ?? null, actor_email: e.actor_email ?? null, action: e.action, entity: e.entity ?? null, entity_id: e.entity_id ?? null, data: e.data ?? null });
}

/** Push to every device of one account (or everyone when accountId is null). */
export async function sendPush(sb: ReturnType<typeof admin>, payload: { title: string; body: string; url?: string; tag?: string }, accountId: string | null = null, opts: { staffOnly?: boolean } = {}) {
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return { sent: 0, skipped: 'no VAPID keys' };
  const webpush = (await import('web-push')).default;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? 'mailto:hello@example.com', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  let q = sb.from('push_subscriptions').select('endpoint,keys,account_id,team_member_id');
  if (accountId) q = q.eq('account_id', accountId);
  const { data: subs } = await q;
  let list = subs ?? [];
  if (opts.staffOnly) {
    // LeadEngine staff only (team members with a platform role), never a client's phone.
    const { data: staff } = await sb.from('team_members').select('id').not('platform_role', 'is', null);
    const ids = new Set((staff ?? []).map((m) => m.id as string));
    list = list.filter((s) => s.team_member_id && ids.has(s.team_member_id as string));
  }
  let sent = 0;
  for (const s of list) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint as string, keys: s.keys as { p256dh: string; auth: string } }, JSON.stringify(payload));
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await sb.from('push_subscriptions').delete().eq('endpoint', s.endpoint as string);
    }
  }
  return { sent };
}

/** The default onboarding checklist for a new client. Client-side steps are completed through the public link. */
export const ONBOARDING_STEPS: Array<{ key: string; title: string; side: 'client' | 'team'; sort: number }> = [
  { key: 'business', title: 'Business details', side: 'client', sort: 10 },
  { key: 'brand', title: 'Brand: logo, colours, voice', side: 'client', sort: 20 },
  { key: 'profile', title: 'Offer, customers and proof', side: 'client', sort: 30 },
  { key: 'meta', title: 'Meta ad account access', side: 'client', sort: 40 },
  { key: 'assets', title: 'Photos and videos uploaded', side: 'client', sort: 50 },
  { key: 'contact', title: 'WhatsApp number and hours', side: 'client', sort: 60 },
  { key: 'drive', title: 'Drive folder created', side: 'team', sort: 110 },
  { key: 'ads_connected', title: 'Ad account connected and syncing', side: 'team', sort: 120 },
  { key: 'ghl', title: 'GHL sub-account connected', side: 'team', sort: 125 },
  { key: 'funnel', title: 'Funnel built and tested', side: 'team', sort: 130 },
  { key: 'creative', title: 'First ad batch approved', side: 'team', sort: 140 },
  { key: 'crm_login', title: 'Client CRM login sent', side: 'team', sort: 150 },
  { key: 'live', title: 'Campaign live', side: 'team', sort: 160 },
];
export const slugify = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/** The live checklist template (Settings → Onboarding template). Falls back to the built-in list if the table is empty. */
export async function loadTemplate(sb: ReturnType<typeof admin>): Promise<Array<{ key: string; title: string; side: 'client' | 'team'; sort: number; hint?: string | null }>> {
  const { data } = await sb.from('onboarding_template').select('key,title,side,sort,hint').eq('active', true).order('sort');
  return data && data.length ? (data as Array<{ key: string; title: string; side: 'client' | 'team'; sort: number; hint: string | null }>) : ONBOARDING_STEPS;
}

/** Build the client's Drive tree from the board's _Client template and remember the folder ids on the account. */
export async function buildDrive(sb: ReturnType<typeof admin>, accountId: string, name: string) {
  const { data: ps } = await sb.from('platform_settings').select('value').eq('key', 'drive').maybeSingle();
  const map = (ps?.value ?? {}) as { drive_id?: string; ids?: Record<string, string> };
  const driveId = map.drive_id, clientsFolderId = map.ids?.['02 Clients'], templateDoc = map.ids?.['_Client template/00 Client profile/Client profile'];
  if (!driveId || !clientsFolderId) throw new Error('Drive map missing in platform_settings');
  const ids = await createClientFolders({ driveId, clientsFolderId, templateProfileDocId: templateDoc, clientName: name });
  const drive = { ...ids, drive_id: driveId, url: `https://drive.google.com/drive/folders/${ids.root}` };
  await sb.from('accounts').update({ drive }).eq('id', accountId);
  await sb.from('onboarding_steps').update({ status: 'done', completed_at: new Date().toISOString() }).eq('account_id', accountId).eq('key', 'drive');
  return drive;
}

type Str = string | null | undefined;
export type NewAccountInput = { name: string; slug?: Str; trade?: Str; category?: Str; area?: Str; website?: Str; contact_name?: Str; contact_email?: Str; contact_phone?: Str; owner_id?: Str; plan?: Str; colour?: Str };
/** The one way a client is created: by staff (Clients → New client) or by the client at /onboard. Row + checklist + Drive tree + note + audit. */
export async function createAccount(sb: ReturnType<typeof admin>, input: NewAccountInput, by: { memberId: string | null; email: string | null; via: 'staff' | 'self'; drive?: boolean }) {
  const name = input.name.trim();
  let slug = slugify(input.slug ?? name);
  const { data: taken } = await sb.from('accounts').select('slug').like('slug', `${slug}%`);
  if ((taken ?? []).some((r) => r.slug === slug)) slug = `${slug}-${(taken ?? []).length + 1}`;
  const row = {
    slug, name, status: 'onboarding',
    trade: input.trade, category: input.category, area: input.area, website: input.website,
    contact_name: input.contact_name, contact_email: input.contact_email, contact_phone: input.contact_phone,
    owner_id: input.owner_id ?? by.memberId, plan: input.plan,
    brand: { colour: input.colour ?? '#1B1B1B' },
  };
  const { data: acc, error } = await sb.from('accounts').insert(row).select('*').single();
  if (error) throw new Error(error.message);
  await sb.from('account_settings').upsert({ account_id: acc.id, whatsapp_number: input.contact_phone ?? '' });
  const tpl = await loadTemplate(sb);
  await sb.from('onboarding_steps').upsert(tpl.map((s) => ({ key: s.key, title: s.title, side: s.side, sort: s.sort, hint: s.hint ?? null, account_id: acc.id })), { onConflict: 'account_id,key' });
  let drive: Record<string, string> | null = null;
  let driveError: string | null = null;
  if (by.drive !== false) {
    try { drive = await buildDrive(sb, acc.id, name); } catch (e) { driveError = (e as Error).message; }
  }
  const how = by.via === 'self' ? 'Signed up through the onboarding link' : 'Client created';
  await sb.from('account_notes').insert({ account_id: acc.id, author_id: by.memberId, kind: 'system', body: `${how}${drive ? ', Drive folders built' : ''}` });
  await audit(sb, { account_id: acc.id, actor_id: by.memberId, actor_email: by.email, action: by.via === 'self' ? 'account.self_signup' : 'account.created', entity: 'account', entity_id: acc.id, data: { name, slug, drive: !!drive, driveError } });
  const { data: fresh } = await sb.from('accounts').select('*').eq('id', acc.id).single();
  // Auto-create a Main campaign for this account (migration 0013). Wrapped so a missing table (42P01) never breaks account creation.
  try {
    await sb.from('campaigns').insert({ account_id: acc.id, name: 'Main campaign', slug: 'main', is_primary: true, addons: [], status: 'in_build', launch: acc.launch ?? {} });
  } catch (e) {
    const msg = `${(e as { code?: string }).code ?? ''} ${(e as Error).message ?? ''}`;
    if (!msg.includes('42P01') && !/does not exist/i.test(msg)) {
      /* ignore unexpected errors too — never fail client creation on this insert */
    }
  }
  return { account: fresh, driveError };
}
