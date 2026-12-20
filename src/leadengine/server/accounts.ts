// Staff only. POST { action: "create", name, trade?, category?, area?, contact_name?, contact_email?, contact_phone?, website? }
//   → account row, onboarding checklist, Drive folder tree (copied from the board's _Client template), audit entry.
// POST { action: "drive", accountId }  → (re)build the Drive folders for an existing account.
// POST { action: "status", accountId, status, reason? } → onboarding | trial | trial_ended | paid | paused | churned.
//   trial starts the 7-day clock (trial_starts_at / trial_ends_at), paid stamps paid_from, churned stamps churned_at + reason.
//   26 Nov 2026: this is the MANUAL path (pause / resume / churn / mark paid off Stripe). It no longer ticks onboarding steps:
//   the Launch readiness checklist (src/lib/readiness.ts) is worked out from data. Launch (api/launch go_live) and Stripe move
//   clients to Live and Paid on their own.
//   Every change is written as an internal update (account_notes, kind "status") and an audit entry.
// POST { action: "ghl", accountId, location_id, pit? } → verifies the sub-account with GHL (GET /locations/{id}), stores the
//   private integration token in account_secrets (service role only) and the location on accounts.ghl.
// POST { action: "ghl_disconnect", accountId } → forgets the token and the location.
// POST { action: "b2b_status" } → the Sales CRM's GHL connection (no secrets). "b2b_connect" {location_id, pit} verifies the agency's own
//   sub-account, keeps the token on the agency row's account_secrets and returns its pipelines. "b2b_save" {pipeline_id, stage_map} picks the
//   pipeline and how its stages map to our statuses. "b2b_pull" GHL → prospects. "b2b_push" {prospectId} prospect → GHL. "b2b_disconnect".
// POST { action: "apply_template", accountId? } → adds any template step a client in `onboarding` is missing (one client, or all of them).
// POST { action: "delete", accountId, confirm } → LeadEngine owners only, `confirm` = the client's name typed back. Removes the account row
//   (every tenant table cascades: leads, bookings, ads, steps, notes, pages, payments, logins), bins the client's Drive folder and deletes
//   the portal auth users no other account uses. Refused for LeadEngine itself and for a client with a live Stripe subscription.
import type { VercelRequest, VercelResponse } from './vercel.js';
import { trashFile } from './_google.js';
import { admin, audit, authorise, body, buildDrive, createAccount, loadTemplate } from './_shared.js';
import { AGENCY, TRIAL } from './_offer.js';
import { agencyAccount, guessStageMap, listPipelines, loadConfig, loadPit, pullProspects, pushProspect, saveConfig, verifyLocation, type B2BConfig } from './_ghl.js';
import { isProspectStatus, type ProspectStatus } from './_prospects.js';

const STATUSES = ['onboarding', 'trial', 'trial_ended', 'paid', 'paused', 'churned'] as const;
type Status = (typeof STATUSES)[number];
const LABEL: Record<Status, string> = { onboarding: 'Onboarding', trial: `Live (${TRIAL.shortLabel})`, trial_ended: `Live · ${TRIAL.shortLabel} ended`, paid: 'Paid', paused: 'Paused', churned: 'Churned' };
const TRIAL_DAYS = TRIAL.days;
const GHL_API = 'https://services.leadconnectorhq.com';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const auth = await authorise(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
  if (!auth.isStaff) return res.status(403).json({ ok: false, error: 'Staff only' });
  const b = body(req);
  const sb = admin();
  const now = new Date().toISOString();
  try {
    if (b.action === 'create') {
      const name = String(b.name ?? '').trim();
      if (name.length < 2) return res.status(400).json({ ok: false, error: 'Name required' });
      const { account, driveError } = await createAccount(sb, {
        name, slug: str(b.slug), trade: str(b.trade), category: str(b.category), area: str(b.area), website: str(b.website),
        contact_name: str(b.contact_name), contact_email: str(b.contact_email), contact_phone: str(b.contact_phone),
        owner_id: str(b.owner_id) ?? auth.memberId, plan: str(b.plan), colour: str(b.colour),
      }, { memberId: auth.memberId, email: auth.email, via: 'staff' });
      return res.status(200).json({ ok: true, account, driveError });
    }
    if (b.action === 'drive') {
      const accountId = String(b.accountId ?? '');
      const { data: acc } = await sb.from('accounts').select('id,name').eq('id', accountId).maybeSingle();
      if (!acc) return res.status(404).json({ ok: false, error: 'No such client' });
      const drive = await buildDrive(sb, acc.id, acc.name);
      await audit(sb, { account_id: acc.id, actor_id: auth.memberId, actor_email: auth.email, action: 'drive.built', data: drive });
      return res.status(200).json({ ok: true, drive, message: 'Drive folders ready' });
    }
    if (b.action === 'status') {
      const accountId = String(b.accountId ?? '');
      const status = String(b.status ?? '') as Status;
      if (!STATUSES.includes(status)) return res.status(400).json({ ok: false, error: 'Bad status' });
      const { data: cur } = await sb.from('accounts').select('status,trial_starts_at,trial_ends_at,paid_from,go_live_at,name').eq('id', accountId).maybeSingle();
      if (!cur) return res.status(404).json({ ok: false, error: 'No such client' });
      const reason = str(b.reason);
      const patch: Record<string, unknown> = { status };
      if (status === 'trial') {
        const start = cur.trial_starts_at ? new Date(cur.trial_starts_at) : new Date();
        if (!cur.trial_starts_at) patch.trial_starts_at = start.toISOString();
        if (!cur.trial_ends_at || new Date(cur.trial_ends_at).getTime() <= Date.now()) patch.trial_ends_at = new Date(start.getTime() + TRIAL_DAYS * 86400000).toISOString();
        if (!cur.go_live_at) patch.go_live_at = now;
      }
      if (status === 'paid') {
        if (!cur.paid_from) patch.paid_from = now;
        if (!cur.go_live_at) patch.go_live_at = now;
        patch.churned_at = null;
      }
      if (status === 'churned') {
        patch.churned_at = now;
        if (reason) patch.churn_reason = reason;
      }
      const { error } = await sb.from('accounts').update(patch).eq('id', accountId);
      if (error) throw new Error(error.message);
      const from = (cur.status as Status) in LABEL ? LABEL[cur.status as Status] : String(cur.status);
      await sb.from('account_notes').insert({ account_id: accountId, author_id: auth.memberId, kind: 'status', body: `${from} → ${LABEL[status]}${reason ? ` · ${reason}` : ''}` });
      await audit(sb, { account_id: accountId, actor_id: auth.memberId, actor_email: auth.email, action: `account.${status}`, data: reason ? { reason } : undefined });
      return res.status(200).json({ ok: true, message: `${cur.name}: ${LABEL[status]}` });
    }
    if (b.action === 'ghl') {
      const accountId = String(b.accountId ?? '');
      const location_id = String(b.location_id ?? '').trim();
      if (!location_id) return res.status(400).json({ ok: false, error: 'Location ID required' });
      let pit = str(b.pit);
      if (!pit) {
        const { data: sec } = await sb.from('account_secrets').select('ghl_pit').eq('account_id', accountId).maybeSingle();
        pit = (sec?.ghl_pit as string | undefined) ?? null;
      }
      if (!pit) return res.status(400).json({ ok: false, error: 'Private integration token required' });
      const r = await fetch(`${GHL_API}/locations/${encodeURIComponent(location_id)}`, { headers: { Authorization: `Bearer ${pit}`, Version: '2021-07-28', Accept: 'application/json' } });
      const json = (await r.json().catch(() => ({}))) as { location?: { id?: string; name?: string }; name?: string; message?: string | string[]; error?: string };
      if (!r.ok) {
        const why = Array.isArray(json.message) ? json.message.join(', ') : json.message ?? json.error ?? 'check the location id and that the token has locations.readonly';
        return res.status(400).json({ ok: false, error: `GHL said ${r.status}: ${why}` });
      }
      const location_name = json.location?.name ?? json.name ?? null;
      const { error: secErr } = await sb.from('account_secrets').upsert({ account_id: accountId, ghl_pit: pit, updated_at: now });
      if (secErr) throw new Error(secErr.message);
      const ghl = { location_id, location_name, connected_at: now, verified_at: now };
      const { error } = await sb.from('accounts').update({ ghl }).eq('id', accountId);
      if (error) throw new Error(error.message);
      await sb.from('onboarding_steps').upsert({ account_id: accountId, key: 'ghl', title: 'GHL sub-account connected', side: 'team', sort: 125, status: 'done', completed_at: now, completed_by: auth.memberId }, { onConflict: 'account_id,key' });
      await sb.from('account_notes').insert({ account_id: accountId, author_id: auth.memberId, kind: 'system', body: `GHL connected · ${location_name ?? location_id}` });
      await audit(sb, { account_id: accountId, actor_id: auth.memberId, actor_email: auth.email, action: 'ghl.connected', data: { location_id, location_name } });
      return res.status(200).json({ ok: true, ghl, message: `Connected to ${location_name ?? location_id}` });
    }
    if (b.action === 'ghl_disconnect') {
      const accountId = String(b.accountId ?? '');
      await sb.from('account_secrets').delete().eq('account_id', accountId);
      await sb.from('accounts').update({ ghl: {} }).eq('id', accountId);
      await sb.from('onboarding_steps').update({ status: 'todo', completed_at: null, completed_by: null }).eq('account_id', accountId).eq('key', 'ghl');
      await audit(sb, { account_id: accountId, actor_id: auth.memberId, actor_email: auth.email, action: 'ghl.disconnected' });
      return res.status(200).json({ ok: true, message: 'GHL disconnected' });
    }
    if (b.action === 'b2b_status') {
      const cfg = await loadConfig(sb);
      const tok = await loadPit(sb);
      return res.status(200).json({ ok: true, connected: !!(tok && cfg.location_id), config: cfg });
    }
    if (b.action === 'b2b_connect') {
      const location_id = String(b.location_id ?? '').trim();
      const pit = str(b.pit);
      if (!location_id) return res.status(400).json({ ok: false, error: 'Location ID required' });
      const agency = await agencyAccount(sb);
      if (!agency) return res.status(409).json({ ok: false, error: `No agency row yet (an account with category Agency). Run scripts/seed-owner.mjs or create one named ${AGENCY.name}.` });
      const token = pit || (await loadPit(sb))?.pit || null;
      if (!token) return res.status(400).json({ ok: false, error: 'Private integration token required' });
      let location_name: string | null;
      try { location_name = await verifyLocation(token, location_id); } catch (e) { return res.status(400).json({ ok: false, error: `${(e as Error).message}. Check the location id and that the token has locations.readonly` }); }
      let pipelines: Awaited<ReturnType<typeof listPipelines>> = [];
      try { pipelines = await listPipelines(token, location_id); } catch (e) { return res.status(400).json({ ok: false, error: `${(e as Error).message}. The token needs opportunities.readonly / opportunities.write and contacts.write` }); }
      const { error: secErr } = await sb.from('account_secrets').upsert({ account_id: agency.id, ghl_pit: token, updated_at: now });
      if (secErr) throw new Error(secErr.message);
      await sb.from('accounts').update({ ghl: { ...(agency.ghl ?? {}), location_id, location_name, connected_at: now, verified_at: now } }).eq('id', agency.id);
      const cfg = await saveConfig(sb, { location_id, location_name: location_name ?? undefined, connected_at: now, connected_by: auth.email, last_error: null });
      await audit(sb, { account_id: agency.id, actor_id: auth.memberId, actor_email: auth.email, action: 'b2b.ghl_connected', data: { location_id, location_name } });
      return res.status(200).json({ ok: true, config: cfg, pipelines: pipelines.map((p) => ({ ...p, guess: guessStageMap(p.stages) })), message: `Connected to ${location_name ?? location_id}. Now pick the pipeline.` });
    }
    if (b.action === 'b2b_pipelines') {
      const cfg = await loadConfig(sb);
      const tok = await loadPit(sb);
      if (!tok || !cfg.location_id) return res.status(409).json({ ok: false, error: 'GHL is not connected yet' });
      const pipelines = await listPipelines(tok.pit, cfg.location_id);
      return res.status(200).json({ ok: true, pipelines: pipelines.map((p) => ({ ...p, guess: guessStageMap(p.stages) })) });
    }
    if (b.action === 'b2b_save') {
      const cfg = await loadConfig(sb);
      const tok = await loadPit(sb);
      if (!tok || !cfg.location_id) return res.status(409).json({ ok: false, error: 'GHL is not connected yet' });
      const pipeline_id = String(b.pipeline_id ?? '').trim();
      const pipelines = await listPipelines(tok.pit, cfg.location_id);
      const pipe = pipelines.find((p) => p.id === pipeline_id);
      if (!pipe) return res.status(400).json({ ok: false, error: 'Pick a pipeline' });
      const raw = (b.stage_map ?? {}) as Record<string, unknown>;
      const stage_map: Record<string, ProspectStatus> = {};
      for (const s of pipe.stages) if (isProspectStatus(raw[s.id])) stage_map[s.id] = raw[s.id] as ProspectStatus;
      const next: Partial<B2BConfig> = { pipeline_id, pipeline_name: pipe.name, stages: pipe.stages, stage_map };
      const saved = await saveConfig(sb, next);
      await audit(sb, { actor_id: auth.memberId, actor_email: auth.email, action: 'b2b.pipeline_set', data: { pipeline: pipe.name, mapped: Object.keys(stage_map).length } });
      return res.status(200).json({ ok: true, config: saved, message: `Syncing with ${pipe.name} (${Object.keys(stage_map).length} of ${pipe.stages.length} stages mapped)` });
    }
    if (b.action === 'b2b_disconnect') {
      const agency = await agencyAccount(sb);
      if (agency) {
        await sb.from('account_secrets').delete().eq('account_id', agency.id);
        await sb.from('accounts').update({ ghl: {} }).eq('id', agency.id);
      }
      await sb.from('platform_settings').upsert({ key: 'ghl_b2b', value: {} });
      await audit(sb, { actor_id: auth.memberId, actor_email: auth.email, action: 'b2b.ghl_disconnected' });
      return res.status(200).json({ ok: true, message: 'GHL disconnected. Prospects stay here; nothing is deleted.' });
    }
    if (b.action === 'b2b_pull') {
      try {
        const r = await pullProspects(sb);
        return res.status(200).json({ ok: true, ...r });
      } catch (e) {
        await saveConfig(sb, { last_error: (e as Error).message });
        return res.status(400).json({ ok: false, error: (e as Error).message });
      }
    }
    if (b.action === 'b2b_push') {
      const r = await pushProspect(sb, String(b.prospectId ?? ''));
      return res.status(200).json({ ok: true, ...r });
    }
    if (b.action === 'apply_template') {
      const tpl = await loadTemplate(sb);
      let q = sb.from('accounts').select('id,name,status').eq('status', 'onboarding').is('archived_at', null);
      if (b.accountId) q = q.eq('id', String(b.accountId));
      const { data: accs } = await q;
      let added = 0;
      for (const acc of accs ?? []) {
        const { data: have } = await sb.from('onboarding_steps').select('key').eq('account_id', acc.id);
        const keys = new Set((have ?? []).map((r) => r.key as string));
        const missing = tpl.filter((s) => !keys.has(s.key)).map((s) => ({ key: s.key, title: s.title, side: s.side, sort: s.sort, hint: s.hint ?? null, account_id: acc.id }));
        if (!missing.length) continue;
        const { error } = await sb.from('onboarding_steps').insert(missing);
        if (error) throw new Error(error.message);
        added += missing.length;
        await sb.from('account_notes').insert({ account_id: acc.id, author_id: auth.memberId, kind: 'system', body: `${missing.length} step${missing.length === 1 ? '' : 's'} added from the template` });
      }
      await audit(sb, { actor_id: auth.memberId, actor_email: auth.email, action: 'template.applied', data: { clients: (accs ?? []).length, added } });
      return res.status(200).json({ ok: true, added, clients: (accs ?? []).length, message: added ? `${added} step${added === 1 ? '' : 's'} added across ${(accs ?? []).length} client${(accs ?? []).length === 1 ? '' : 's'}` : 'Every onboarding client already has all template steps' });
    }
    if (b.action === 'delete') {
      const accountId = String(b.accountId ?? '');
      const { data: me } = auth.memberId ? await sb.from('team_members').select('platform_role').eq('id', auth.memberId).maybeSingle() : { data: null };
      if (me?.platform_role !== 'owner') return res.status(403).json({ ok: false, error: `Only a ${AGENCY.name} owner can delete a client` });
      const { data: acc } = await sb.from('accounts').select('*').eq('id', accountId).maybeSingle();
      if (!acc) return res.status(404).json({ ok: false, error: 'No such client' });
      if (acc.category === 'Agency') return res.status(400).json({ ok: false, error: `That is ${AGENCY.name} itself` });
      if (String(b.confirm ?? '').trim().toLowerCase() !== String(acc.name).trim().toLowerCase()) return res.status(400).json({ ok: false, error: 'Type the client name exactly to confirm' });
      const bill = (acc.billing ?? {}) as { subscription_id?: string; subscription_status?: string };
      if (bill.subscription_id && ['active', 'trialing', 'past_due'].includes(bill.subscription_status ?? '')) return res.status(400).json({ ok: false, error: 'This client has a live Stripe subscription. Cancel it from Money first.' });
      const done: string[] = [];
      const problems: string[] = [];
      const root = ((acc.drive ?? {}) as { root?: string }).root;
      if (root) {
        try {
          await trashFile(root);
          done.push('Drive folder binned');
        } catch (e) {
          problems.push(`Drive: ${(e as Error).message.slice(0, 120)}`);
        }
      }
      // Portal logins: the auth user goes too, unless the same email is on another account or on the LeadEngine team.
      const { data: logins } = await sb.from('team_members').select('email').eq('account_id', acc.id).is('platform_role', null);
      const emails = [...new Set((logins ?? []).map((r) => String(r.email ?? '').toLowerCase()).filter(Boolean))];
      if (emails.length) {
        const { data: others } = await sb.from('team_members').select('email').or(`account_id.is.null,account_id.neq.${acc.id}`);
        const keep = new Set((others ?? []).map((r) => String(r.email ?? '').toLowerCase()));
        const { data: list } = await sb.auth.admin.listUsers({ perPage: 1000 });
        let removed = 0;
        for (const email of emails) {
          if (keep.has(email)) continue;
          const u = (list?.users ?? []).find((x) => (x.email ?? '').toLowerCase() === email);
          if (!u) continue;
          const { error } = await sb.auth.admin.deleteUser(u.id);
          if (error) problems.push(`Login ${email}: ${error.message}`);
          else removed++;
        }
        if (removed) done.push(`${removed} portal login${removed === 1 ? '' : 's'} removed`);
      }
      const { error } = await sb.from('accounts').delete().eq('id', acc.id);
      if (error) throw new Error(error.message);
      await audit(sb, { account_id: null, actor_id: auth.memberId, actor_email: auth.email, action: 'account.deleted', entity: 'account', entity_id: acc.id, data: { name: acc.name, slug: acc.slug, status: acc.status, contact_email: acc.contact_email, drive_root: root ?? null, done, problems } });
      const tail = [...done, ...problems].join(' · ');
      return res.status(200).json({ ok: true, problems, message: `${acc.name} deleted${tail ? ` · ${tail}` : ''}` });
    }
    return res.status(400).json({ ok: false, error: 'Unknown action' });
  } catch (e) {
    return res.status(500).json({ ok: false, error: (e as Error).message });
  }
}

const str = (v: unknown) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());

