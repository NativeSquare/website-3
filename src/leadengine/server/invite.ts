// Staff only. POST { email, name, accountId | null, platform_role?, role? } → team_members row (so RLS links on first sign-in)
// + Supabase invite email (magic link to this app). Re-sending is safe: the row is upserted by email + account.
import type { VercelRequest, VercelResponse } from './vercel.js';
import { admin, audit, authorise, body } from './_shared.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const auth = await authorise(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
  if (!auth.isStaff) return res.status(403).json({ ok: false, error: 'Staff only' });
  const b = body(req);
  const email = String(b.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ ok: false, error: 'Valid email required' });
  const accountId = b.accountId ? String(b.accountId) : null;
  const platformRole = accountId ? null : (['owner', 'ops', 'setter'].includes(String(b.platform_role)) ? String(b.platform_role) : 'ops');
  const sb = admin();
  try {
    // `.is()` only takes null/booleans: a client invite must match on the uuid, a staff invite on account_id null.
    const existingQ = sb.from('team_members').select('id').eq('email', email);
    const { data: existing } = await (accountId ? existingQ.eq('account_id', accountId) : existingQ.is('account_id', null)).maybeSingle();
    const row = { name: String(b.name ?? email.split('@')[0]).trim(), email, role: accountId ? (String(b.role ?? 'owner')) : 'manager', account_id: accountId, platform_role: platformRole, colour: '#FF3100', active: true };
    const { data: tm, error } = existing ? await sb.from('team_members').update(row).eq('id', existing.id).select('id').single() : await sb.from('team_members').insert(row).select('id').single();
    if (error) throw new Error(error.message);
    await sb.from('invites').insert({ email, name: row.name, account_id: accountId, platform_role: platformRole, role: row.role, invited_by: auth.memberId });
    const origin = String(req.headers.origin ?? process.env.APP_URL ?? '');
    const { error: invErr } = await sb.auth.admin.inviteUserByEmail(email, { redirectTo: origin ? `${origin}/` : undefined, data: { name: row.name } });
    const note = invErr ? (/already/i.test(invErr.message) ? 'They already have a login; they can sign in with the link button.' : invErr.message) : 'Invite email sent';
    await audit(sb, { account_id: accountId, actor_id: auth.memberId, actor_email: auth.email, action: 'team.invited', entity: 'team_member', entity_id: tm.id, data: { email, platformRole, role: row.role, note } });
    return res.status(200).json({ ok: true, message: note, id: tm.id });
  } catch (e) {
    return res.status(500).json({ ok: false, error: (e as Error).message });
  }
}
