// The launch pipeline for one client (18 Nov 2026, Sam: "launch a new client's ads in under an hour").
// Staff POST actions:
//   google_token                 → a short-lived Drive token for the chat-side runner (launch/launch.py).
//   assets {accountId}           → what is in 02 Raw assets / _Inbox / 01 Brand; summary saved to accounts.launch.scan.
//   scan_note {accountId, transcripts?, notes?} → the runner's transcripts / findings, merged into launch.scan.
//   meta_connect {accountId, ad_account_id, page_id, pixel_id?} → verified against the Graph API, saved on accounts.meta + launch.meta.
//   copy {accountId, copy:{bodies,titles,descriptions}} → the DCT copy every ad uses (launch.copy).
//   register {accountId, rows:[...]} → creatives the runner put in 05 Creative output (static / video, Drive file id, thumb).
//   creative {id, status, notes?, resend?} → approve (file moves to 06 Approved, goes to the client's review link) / reject / back to draft.
//   landing {accountId, landing}   → the public page at /go/<slug>: headline, sub, bullets, questions, status (+ account_pages row).
//   test_lead {accountId}          → a TEST lead through the same route the page uses, so the CRM wiring is proven.
//   offer {accountId, offer}         → the offer we run for this client (launch.offer), the input to generate.
//   generate {accountId, what?}       → Claude writes the landing page (copy + quiz) and the ad copy from profile + offer + transcripts.
//   doc {accountId}                   → rewrite the client's onboarding doc in Drive (api/_doc.ts); also happens after every save here.
//   publish {accountId, daily_budget_pence, age_min?, age_max?, radius_miles?, include_unreviewed?} → campaign + ad set + one PAUSED DCT ad per approved (and client-approved)
//                                     creative in the client's ad account. Incremental: call again until remaining = 0.
//   go_live {accountId} / pause {accountId} → flips campaign, ad set and ads.
//   check {accountId, campaignId?}  → the Status tab's server checks (read-only Meta): ad account live, pixel last fired, landing page
//                                     loads, campaign status vs ours, UTMs + link on every ad, review status. Saved to launch.checks.items.
//                                     Returns `golive`: the full go-live checklist (api/_golive.ts) after the check.
//   golive {accountId, campaignId?} → the go-live checklist without talking to Meta (what the Status tab shows).
//   check_mark {accountId, campaignId?, key, done, note?} → tick / untick a checklist row by hand (launch.checks.manual). Never
//                                     changes what the app verifies on its own.
//   templates {kind?, status?}       → the Library (table templates, migration 0014): what Claude builds from.
//   template_save {id?, kind, name, summary?, tags?, spec?, source?, preview?, preview_url?, from_account_id?, from_campaign_id?, from_creative_id?}
//                                     → add or update one template. With from_campaign_id and no spec, the campaign's page becomes the spec.
//   template_status {id, status, verdict?} → retire ("we don't like that one any more") or restore. Never deletes.
//   template_use {id, campaignId?, creativeId?} → stamp "built from" on a page or a creative.
//   template_drive {id}             → the template's own Drive folder (01 Agency OS / Templates / <kind> / <name>), made on first ask.
//   template_upload {id, name, type, size} → a resumable upload URL into that folder (the browser PUTs the file).
//   env_status                      → which connections are set on the server (true / false only, never a value): Settings → Connections.
//   prospects {group?, q?}          → the Sales CRM for the runner (open | won | lost | all).
//   prospect_save {id?|name, …fields, status?, note?, only_existing?} → add or update one prospect from chat; a status change is noted and
//                                     pushed to GHL when a pipeline is connected. only_existing refuses to create (move / note / edit).
// Public:
//   GET ?page=<slug>  → what the landing page needs.   GET ?logo=<slug> → the client's logo bytes (01 Brand).
//   POST {action:'lead', slug, name, phone, ...} → lead into the client's CRM via /api/lead (their webhook secret, server side).
import type { VercelRequest, VercelResponse } from './vercel.js';
import { admin, audit, authorise, body } from './_shared.js';
import { copyFile, downloadFile, ensureFolder, fileMeta, googleToken, listFolder, moveFile, uploadSession, type DriveFile } from './_google.js';
import { writeProfileDoc } from './_doc.js';
import { goLiveChecks, goLiveSummary, GO_LIVE_KEYS, type ChecksInput } from './_golive.js';
import { AGENCY, TRIAL } from './_offer.js';
import { loadConfig, pushProspect } from './_ghl.js';
import { isProspectStatus } from './_prospects.js';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type SB = ReturnType<typeof admin>;
const G = 'https://graph.facebook.com/v21.0';
const URL_TAGS = 'utm_source=meta&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{ad.name}}&campaign_id={{campaign.id}}&adset_id={{adset.id}}&ad_id={{ad.id}}';
// Accepted by the API with OPT_OUT on 22 Oct 2026 (memory: meta-marketing-api-access). Anything Meta rejects by name is dropped and retried.
const FEATURES = ['advantage_plus_creative', 'image_touchups', 'image_brightness_and_contrast', 'enhance_cta', 'text_optimizations', 'inline_comment', 'image_uncrop', 'adapt_to_placement', 'media_type_automation', 'product_extensions', 'description_automation', 'add_text_overlay', 'site_extensions', 'image_background_gen', 'image_templates', 'cv_transformation', 'video_auto_crop', 'video_filtering', 'ig_video_native_subtitle', 'image_animation', 'text_overlay_translation', 'profile_card', 'pac_relaxation', 'product_tags', 'image_enhancement', 'text_generation', 'catalog_feed_tag', 'feed_caption_optimization', 'media_order', 'local_store_extension', 'text_translation', 'image_auto_crop', 'video_highlight', 'ig_glados_feed'];
const IMG = /\.(png|jpe?g|webp|heic|heif)$/i;
const VID = /\.(mp4|mov|m4v|webm)$/i;
const DOC = /\.(pdf|docx?|txt|md)$|application\/vnd\.google-apps\.document/i;
const str = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());
const clean = (s: string) => s.replace(/—|–/g, ', ').replace(/\s+,/g, ',').trim();
const origin = (req: VercelRequest) => `${(req.headers['x-forwarded-proto'] as string) ?? 'https'}://${req.headers.host}`;
const slugify = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const sb = admin();
  try {
    if (req.method === 'GET') {
      const page = str(req.query.page);
      if (page) {
        const campaignSlug = str(req.query.campaign) || null;
        return res.status(200).json(await landingConfig(sb, page, origin(req), campaignSlug));
      }
      const img = str(req.query.img), fileId = str(req.query.id);
      if (img && fileId) {
        const { data: acc } = await sb.from('accounts').select('brand,launch').eq('slug', img).maybeSingle();
        const allowed = new Set([((acc?.brand ?? {}) as Json).logo_file_id, (((acc?.launch ?? {}) as Json).landing ?? {}).hero_file_id].filter(Boolean));
        if (!allowed.has(fileId)) return res.status(404).end();
        const f = await downloadFile(fileId);
        res.setHeader('content-type', f.mime);
        res.setHeader('cache-control', 'public, max-age=3600');
        return res.status(200).send(f.bytes);
      }
      const logo = str(req.query.logo);
      if (logo) {
        const { data: acc } = await sb.from('accounts').select('brand').eq('slug', logo).maybeSingle();
        const id = ((acc?.brand ?? {}) as Json).logo_file_id as string | undefined;
        if (!id) return res.status(404).end();
        const f = await downloadFile(id);
        res.setHeader('content-type', f.mime);
        res.setHeader('cache-control', 'public, max-age=3600');
        return res.status(200).send(f.bytes);
      }
      return res.status(400).json({ ok: false, error: 'page or logo' });
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
    const b = body(req);
    if (b.action === 'lead') return publicLead(sb, req, res, b);
    const auth = await authorise(req);
    if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
    if (!auth.isStaff) return res.status(403).json({ ok: false, error: 'Staff only' });
    const actor = { actor_id: auth.memberId, actor_email: auth.email };

    if (b.action === 'google_token') return res.status(200).json({ ok: true, token: await googleToken(), expires_in: 3300 });

    if (b.action === 'anthropic_status' || b.action === 'anthropic_key') {
      // Settings → Claude. The key is kept in platform_settings and never leaves the server: status returns the last four characters only.
      const { data: row } = await sb.from('platform_settings').select('value').eq('key', 'anthropic').maybeSingle();
      const cur = (row?.value ?? {}) as Json;
      const env = !!process.env.ANTHROPIC_API_KEY;
      if (b.action === 'anthropic_key') {
        const key = str(b.key);
        if (!key) {
          await sb.from('platform_settings').upsert({ key: 'anthropic', value: { api_key: '', cleared_at: new Date().toISOString(), by: auth.email } });
          await audit(sb, { ...actor, action: 'anthropic.key_cleared' });
          return res.status(200).json({ ok: true, set: false, env, message: 'Claude key removed' });
        }
        if (!/^sk-ant-/.test(key) || key.length < 40) return res.status(400).json({ ok: false, error: 'That does not look like an Anthropic key (they start sk-ant-)' });
        const check = await fetch('https://api.anthropic.com/v1/models?limit=1', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } });
        if (!check.ok) return res.status(400).json({ ok: false, error: `Anthropic rejected that key (${check.status}). Copy it again from console.anthropic.com` });
        const value = { api_key: key, last4: key.slice(-4), set_at: new Date().toISOString(), by: auth.email };
        const { error } = await sb.from('platform_settings').upsert({ key: 'anthropic', value });
        if (error) throw new Error(error.message);
        await audit(sb, { ...actor, action: 'anthropic.key_set', data: { last4: value.last4 } });
        return res.status(200).json({ ok: true, set: true, last4: value.last4, set_at: value.set_at, by: value.by, env, message: 'Claude key saved and checked. Write with Claude works now.' });
      }
      return res.status(200).json({ ok: true, set: !!str(cur.api_key), last4: str(cur.last4), set_at: str(cur.set_at), by: str(cur.by), env });
    }

    if (b.action === 'get') {
      // The runner's view of one client: the account (no secrets), its creatives, its onboarding steps.
      const q = sb.from('accounts').select('*');
      const { data: acc } = await (b.slug ? q.eq('slug', str(b.slug)) : q.eq('id', str(b.accountId))).maybeSingle();
      if (!acc) return res.status(404).json({ ok: false, error: 'No such client' });
      const { data: creatives } = await sb.from('creatives').select('*').eq('account_id', acc.id).order('created_at');
      const { data: campaigns } = await sb.from('campaigns').select('*').eq('account_id', acc.id).order('created_at');
      const { webhook_secret: _w, onboarding_token: _t, ...safe } = acc as Json; // eslint-disable-line @typescript-eslint/no-unused-vars
      return res.status(200).json({ ok: true, account: safe, creatives: creatives ?? [], campaigns: campaigns ?? [] });
    }
    if (b.action === 'templates') return templatesList(sb, res, b);
    if (b.action === 'template_save') return templateSave(sb, res, auth.memberId, actor, b);
    if (b.action === 'template_status') return templateStatus(sb, res, actor, b);
    if (b.action === 'template_use') return templateUse(sb, res, actor, b);
    if (b.action === 'template_drive' || b.action === 'template_upload') {
      const { data: t } = await sb.from('templates').select('*').eq('id', str(b.id)).maybeSingle();
      if (!t) return res.status(404).json({ ok: false, error: 'No such template' });
      const folder = await templateFolder(sb, t as Json);
      if (b.action === 'template_drive') return res.status(200).json({ ok: true, ...folder, message: 'Drive folder ready' });
      const url = await uploadSession(folder.drive_folder_id, str(b.name) || 'file', str(b.type) || 'application/octet-stream', Number(b.size ?? 0), String(req.headers.origin ?? ''));
      return res.status(200).json({ ok: true, url, ...folder });
    }
    if (b.action === 'prospects') {
      const { data, error } = await sb.from('prospects').select('*').order('updated_at', { ascending: false }).limit(2000);
      if (error) return res.status(error.code === '42P01' ? 503 : 500).json({ ok: false, error: error.code === '42P01' ? 'Sales CRM needs migration 0016' : error.message });
      const group = str(b.group) || 'open';
      const q = str(b.q).toLowerCase();
      const grp = (s: string) => (s === 'won' ? 'won' : s === 'lost' || s === 'not_now' ? 'lost' : 'open');
      const rows = (data ?? []).filter((p) => (group === 'all' || grp(String(p.status)) === group) && (!q || [p.name, p.contact_name, p.email, p.phone, p.trade, p.area].filter(Boolean).join(' ').toLowerCase().includes(q)));
      return res.status(200).json({ ok: true, prospects: rows });
    }
    if (b.action === 'prospect_save') {
      const fields: Json = {};
      for (const k of ['name', 'contact_name', 'email', 'phone', 'trade', 'area', 'website', 'source', 'next_action', 'notes']) if (b[k] !== undefined) fields[k] = str(b[k]) || null;
      if (b.value_gbp !== undefined) fields.value_gbp = Number(String(b.value_gbp).replace(/[$,\s]/g, '')) || 0;
      for (const k of ['call_at', 'next_at']) if (b[k] !== undefined) { const d = str(b[k]) ? new Date(str(b[k])) : null; fields[k] = d && !isNaN(d.getTime()) ? d.toISOString() : null; }
      if (b.owner_id !== undefined) fields.owner_id = str(b.owner_id) || null;
      // Find the row: by id, else exact name, else one clear partial match. Never guess between several.
      let cur: Json | null = null;
      if (str(b.id)) cur = (await sb.from('prospects').select('*').eq('id', str(b.id)).maybeSingle()).data as Json | null;
      else if (str(b.name)) {
        cur = (await sb.from('prospects').select('*').ilike('name', str(b.name)).limit(1).maybeSingle()).data as Json | null;
        if (!cur && b.only_existing) {
          const { data: like } = await sb.from('prospects').select('*').ilike('name', `%${str(b.name)}%`).limit(8);
          if ((like ?? []).length === 1) cur = like![0] as Json;
          else if ((like ?? []).length > 1) return res.status(409).json({ ok: false, error: `${like!.length} prospects match "${str(b.name)}": ${like!.map((p) => p.name).join(' | ')}` });
        }
      }
      if (!cur && b.only_existing) return res.status(404).json({ ok: false, error: `No prospect called "${str(b.name) || str(b.id)}"` });
      const status = isProspectStatus(b.status) ? b.status : null;
      const now = new Date().toISOString();
      if (status && status !== cur?.status) {
        fields.status = status;
        if (status === 'won') fields.won_at = cur?.won_at ?? now;
        if (status === 'lost' || status === 'not_now') fields.lost_at = now;
      }
      if (cur) delete fields.name; // the name was the lookup key, not a rename
      let saved: Json;
      if (cur) {
        const { data, error } = await sb.from('prospects').update(fields).eq('id', cur.id).select('*').single();
        if (error) throw new Error(error.message);
        saved = data as Json;
      } else {
        if (!fields.name) return res.status(400).json({ ok: false, error: 'name is needed' });
        const { data, error } = await sb.from('prospects').insert({ ...fields, status: status ?? 'new', source: fields.source ?? 'chat', created_by: auth.memberId }).select('*').single();
        if (error) throw new Error(error.message);
        saved = data as Json;
        await sb.from('prospect_notes').insert({ prospect_id: saved.id, author_id: auth.memberId, kind: 'system', body: 'Added from chat' });
      }
      if (cur && fields.status) await sb.from('prospect_notes').insert({ prospect_id: saved.id, author_id: auth.memberId, kind: 'status', body: `${cur.status} → ${fields.status}${str(b.note) ? ` · ${str(b.note)}` : ''}` });
      else if (str(b.note)) await sb.from('prospect_notes').insert({ prospect_id: saved.id, author_id: auth.memberId, kind: 'note', body: str(b.note) });
      let ghl = '';
      try { const cfg = await loadConfig(sb); if (cfg.pipeline_id) ghl = ` · ${(await pushProspect(sb, saved.id)).message}`; } catch (e) { ghl = ` · GHL: ${(e as Error).message}`; }
      await audit(sb, { ...actor, action: cur ? 'prospect.updated' : 'prospect.added', entity: 'prospect', entity_id: saved.id as string, data: { name: saved.name, status: saved.status } });
      return res.status(200).json({ ok: true, prospect: saved, message: `${saved.name}: ${cur ? 'updated' : 'added to the pipeline'}${fields.status ? ` · ${fields.status}` : ''}${ghl}` });
    }
    if (b.action === 'env_status') {
      // Settings → Connections. Booleans only: the values never leave the server.
      const [{ data: drv }, { data: ak }, { data: gb }] = await Promise.all([
        sb.from('platform_settings').select('value').eq('key', 'drive').maybeSingle(),
        sb.from('platform_settings').select('value').eq('key', 'anthropic').maybeSingle(),
        sb.from('platform_settings').select('value').eq('key', 'ghl_b2b').maybeSingle(),
      ]);
      const drive = (drv?.value ?? {}) as Json; const ids = (drive.ids ?? {}) as Record<string, string>; const g = (gb?.value ?? {}) as Json;
      const driveRoot = ids['02 Clients'] ?? drive.drive_id ?? null;
      return res.status(200).json({ ok: true, env: {
        meta: !!process.env.META_ACCESS_TOKEN, stripe: !!process.env.STRIPE_SECRET_KEY, stripe_webhook: !!process.env.STRIPE_WEBHOOK_SECRET,
        resend: !!process.env.RESEND_API_KEY, google: !!process.env.GOOGLE_SA_KEY_JSON, drive: !!drive.drive_id, drive_url: driveRoot ? `https://drive.google.com/drive/folders/${driveRoot}` : null,
        anthropic: !!process.env.ANTHROPIC_API_KEY || !!str((ak?.value as Json | null)?.api_key), push: !!process.env.VAPID_PUBLIC_KEY && !!process.env.VAPID_PRIVATE_KEY,
        app_url: process.env.APP_URL ?? null, launch_secret: !!process.env.LAUNCH_SECRET, cron: !!process.env.CRON_SECRET,
        ghl: !!g.location_id, ghl_location: g.location_name ?? null, ghl_pipeline: g.pipeline_name ?? null, ghl_last_pull: g.last_pull_at ?? null, ghl_error: g.last_error ?? null,
      } });
    }
    const accountId = str(b.accountId);
    if (b.action === 'creative') {
      const { data: c } = await sb.from('creatives').select('*').eq('id', str(b.id)).maybeSingle();
      if (!c) return res.status(404).json({ ok: false, error: 'No such creative' });
      const { data: acc } = await sb.from('accounts').select('*').eq('id', c.account_id).single();
      const status = ['draft', 'approved', 'rejected'].includes(str(b.status)) ? str(b.status) : c.status;
      const drive = (acc.drive ?? {}) as Record<string, string>;
      let folder = c.drive_folder as string;
      const warn: string[] = [];
      if (c.drive_file_id && drive.output && drive.approved) {
        try {
          // a carousel is one creative with several files (meta.cards): they all move together
          const ids: string[] = [c.drive_file_id, ...(((c.meta ?? {}).cards ?? []) as Json[]).map((x) => str(x.drive_file_id)).filter((x) => x && x !== c.drive_file_id)];
          if (status === 'approved' && folder !== 'approved') { for (const fid of ids) await moveFile(fid, drive.output, drive.approved); folder = 'approved'; }
          if (status !== 'approved' && folder === 'approved') { for (const fid of ids) await moveFile(fid, drive.approved, drive.output); folder = 'output'; }
        } catch (e) { warn.push(`Drive move failed: ${(e as Error).message.slice(0, 120)}`); }
      }
      const patch: Json = { status, drive_folder: folder };
      // Internal approve sends it to the client's review link (/review/<token>); a fresh approve, or `resend`, asks them again.
      if (status === 'approved' && (c.status !== 'approved' || b.resend === true)) Object.assign(patch, { sent_to_client_at: new Date().toISOString(), client_status: null, client_reviewed_at: null, client_reviewed_by: null });
      if (status !== 'approved') Object.assign(patch, { sent_to_client_at: null, client_status: null, client_reviewed_at: null, client_reviewed_by: null });
      if (b.notes !== undefined) patch.notes = str(b.notes) || null;
      const { error } = await sb.from('creatives').update(patch).eq('id', c.id);
      if (error) throw new Error(error.message);
      if (status === 'approved') await tick(sb, acc.id, 'creative', auth.memberId);
      await audit(sb, { account_id: acc.id, ...actor, action: `creative.${status}`, entity: 'creative', entity_id: c.id, data: { name: c.name } });
      return res.status(200).json({ ok: true, message: `${c.name}: ${status}${warn.length ? ` · ${warn.join(' · ')}` : ''}` });
    }

    const { data: acc } = await sb.from('accounts').select('*').eq('id', accountId).maybeSingle();
    if (!acc) return res.status(404).json({ ok: false, error: 'No such client' });
    const launch = (acc.launch ?? {}) as Json;
    // campaignId: when present, merge into campaigns.launch via campaign_launch_merge (which also back-syncs
    // accounts.launch for the primary). Falls back to the account-level launch_merge when the RPC or table is absent.
    const campaignId = typeof b.campaignId === 'string' ? b.campaignId : null;
    // Atomic jsonb merge (launch_merge, migration 0008): the runner and the page write different keys at the same time.
    const saveLaunch = async (patch: Json) => {
      if (campaignId) {
        try {
          const { data: campCheck } = await sb.from('campaigns').select('id').eq('id', campaignId).eq('account_id', acc.id).maybeSingle();
          if (campCheck) {
            const { data, error } = await sb.rpc('campaign_launch_merge', { p_campaign: campaignId, p_patch: patch });
            if (!error) {
              Object.assign(launch, (data ?? {}) as Json);
              return launch;
            }
            // PGRST202 = function not found (RPC not yet deployed), fall through to account-level
            if (!String(error.code).includes('PGRST202') && !String(error.code).includes('42883')) throw new Error(error.message);
          }
        } catch (e) {
          // 42P01 = table not found (migration not applied), fall through
          if (!(e as Error).message?.includes('42P01')) throw e;
        }
      }
      const { data, error } = await sb.rpc('launch_merge', { p_account: acc.id, p_patch: patch });
      if (error) throw new Error(error.message);
      Object.assign(launch, (data ?? {}) as Json);
      return launch;
    };
    const drive = (acc.drive ?? {}) as Record<string, string>;
    const refreshDoc = async () => {
      const { data: fresh } = await sb.from('accounts').select('*').eq('id', acc.id).single();
      return fresh ? writeProfileDoc(sb, fresh, origin(req)).catch(() => null) : null;
    };

    if (b.action === 'doc') {
      const r = await refreshDoc();
      if (!r) return res.status(409).json({ ok: false, error: 'No Drive folder yet, so no doc' });
      return res.status(200).json({ ok: true, url: r.url, message: 'Onboarding doc rewritten' });
    }
    if (b.action === 'offer') {
      const o = (b.offer ?? {}) as Json;
      const arr = (v: unknown) => (Array.isArray(v) ? v : String(v ?? '').split('\n')).map((x) => clean(str(x))).filter(Boolean).slice(0, 8);
      const offer = { name: clean(str(o.name)).slice(0, 80), headline: clean(str(o.headline)).slice(0, 140), price: clean(str(o.price)).slice(0, 120), guarantee: clean(str(o.guarantee)).slice(0, 200), includes: arr(o.includes), audience: clean(str(o.audience)).slice(0, 200), proof: clean(str(o.proof)).slice(0, 200), cta: clean(str(o.cta)).slice(0, 40), tone: clean(str(o.tone)).slice(0, 120), notes: clean(str(o.notes)).slice(0, 1000), updated_at: new Date().toISOString() };
      await saveLaunch({ offer });
      await refreshDoc();
      return res.status(200).json({ ok: true, offer, message: 'Offer saved' });
    }
    if (b.action === 'generate') return generate(sb, req, res, acc, launch, saveLaunch, refreshDoc, b);

    if (b.action === 'assets') {
      if (!drive.drive_id || !drive.raw) return res.status(409).json({ ok: false, error: 'Drive folders not created yet' });
      const files: Array<DriveFile & { folder: string }> = [];
      for (const key of ['raw', 'inbox', 'brand'] as const) {
        if (!drive[key]) continue;
        const list = await listFolder(drive[key], drive.drive_id).catch(() => [] as DriveFile[]);
        for (const f of list) {
          if (f.mimeType === 'application/vnd.google-apps.folder') {
            if (key === 'raw' && f.id === drive.inbox) continue;
            const sub = await listFolder(f.id, drive.drive_id).catch(() => [] as DriveFile[]);
            for (const g of sub) if (g.mimeType !== 'application/vnd.google-apps.folder') files.push({ ...g, folder: `${key}/${f.name}` });
            continue;
          }
          files.push({ ...f, folder: key });
        }
      }
      const kind = (f: DriveFile) => (f.mimeType.startsWith('image/') || IMG.test(f.name) ? 'image' : f.mimeType.startsWith('video/') || VID.test(f.name) ? 'video' : DOC.test(f.name) || DOC.test(f.mimeType) ? 'doc' : 'other');
      const summary = { images: 0, videos: 0, docs: 0, other: 0 } as Record<string, number>;
      const rows = files.map((f) => { const k = kind(f); summary[`${k}s`] = (summary[`${k}s`] ?? 0) + 1; return { id: f.id, name: f.name, mime: f.mimeType, size: Number(f.size ?? 0), modified: f.modifiedTime ?? null, folder: f.folder, kind: k }; });
      const scan = { ...(launch.scan ?? {}), at: new Date().toISOString(), ...summary, files: rows };
      await saveLaunch({ scan });
      if (summary.images + summary.videos > 0) await tick(sb, acc.id, 'assets', auth.memberId);
      // Finished creatives that landed in Drive by any route (Claude in chat, the runner, a hand upload): list them in the app.
      let registered = 0;
      const { data: known } = await sb.from('creatives').select('drive_file_id').eq('account_id', acc.id);
      const seen = new Set((known ?? []).map((r) => r.drive_file_id as string));
      for (const [key, folderKey] of [['output', 'output'], ['approved', 'approved']] as const) {
        if (!drive[key]) continue;
        const list = await listFolder(drive[key], drive.drive_id).catch(() => [] as DriveFile[]);
        for (const f of list) {
          if (seen.has(f.id) || f.mimeType === 'application/vnd.google-apps.folder') continue;
          const k = kind(f);
          if (k !== 'image' && k !== 'video') continue;
          const thumb = await driveThumb(f.id).catch(() => null);
          const { error } = await sb.from('creatives').insert({ account_id: acc.id, kind: k === 'image' ? 'static' : 'video', name: f.name, format: null, drive_file_id: f.id, drive_folder: folderKey, thumb, headline: f.name.replace(/\.[a-z0-9]+$/i, '').replace(/^\d+[-_ ]/, '').replace(/[-_]+/g, ' ').trim(), status: folderKey === 'approved' ? 'approved' : 'draft', meta: { via: 'scan' }, created_by: auth.memberId });
          if (!error) registered++;
        }
      }
      return res.status(200).json({ ok: true, scan, registered, message: `${summary.images} photos · ${summary.videos} videos · ${summary.docs} docs${registered ? ` · ${registered} new creative${registered === 1 ? '' : 's'} found in Drive` : ''}` });
    }
    if (b.action === 'scan_note') {
      const scan = { ...(launch.scan ?? {}) };
      if (b.transcripts && typeof b.transcripts === 'object') scan.transcripts = { ...(scan.transcripts ?? {}), ...(b.transcripts as Json) };
      if (b.notes !== undefined) scan.notes = str(b.notes).slice(0, 4000);
      if (b.picks && Array.isArray(b.picks)) scan.picks = b.picks;
      await saveLaunch({ scan });
      return res.status(200).json({ ok: true, message: 'Scan notes saved' });
    }
    if (b.action === 'meta_connect') {
      const token = process.env.META_ACCESS_TOKEN;
      if (!token) return res.status(503).json({ ok: false, error: 'META_ACCESS_TOKEN not set' });
      const raw = str(b.ad_account_id).replace(/^act_/, '');
      if (!/^\d{6,}$/.test(raw)) return res.status(400).json({ ok: false, error: 'Ad account id looks wrong (digits only, with or without act_)' });
      const act = `act_${raw}`;
      const a = await mget(token, `${act}?fields=name,currency,account_status,business{name},timezone_name`);
      if (a.error) return res.status(400).json({ ok: false, error: `Meta: ${a.error.message}. Partner access to this ad account has not reached our Business portfolio yet (set-up guide 01).` });
      const warnings: string[] = [];
      const px = await mget(token, `${act}/adspixels?fields=id,name`);
      const pixels = ((px.data ?? []) as Json[]).map((p) => ({ id: String(p.id), name: String(p.name ?? '') }));
      let pixel_id = str(b.pixel_id);
      if (pixel_id && !pixels.some((p) => p.id === pixel_id)) warnings.push(`Pixel ${pixel_id} is not on this ad account`);
      if (!pixel_id && pixels.length) pixel_id = pixels[0].id;
      if (!pixel_id) warnings.push('No pixel on this ad account: the ad set will optimise for landing page views until one exists');
      const page_id = str(b.page_id).replace(/\D/g, '');
      let page_name = '';
      if (page_id) {
        const p = await mget(token, `${page_id}?fields=name`);
        if (p.error) warnings.push(`Page ${page_id} is not readable with our token (${String(p.error.message).split('.')[0]}). Normal for a client page: publishing uses the id, and works once the page is shared with our Business portfolio.`);
        else page_name = String(p.name ?? '');
      } else warnings.push('No Facebook page id yet: needed before publishing');
      const meta = { ...(acc.meta ?? {}), ad_account_id: act, page_id: page_id || undefined, pixel_id: pixel_id || undefined, access_granted_at: (acc.meta ?? {}).access_granted_at ?? new Date().toISOString() };
      const check = { checked_at: new Date().toISOString(), account_name: a.name, currency: a.currency, account_status: a.account_status, business: a.business?.name ?? null, timezone: a.timezone_name, pixels, pixel_name: pixels.find((p) => p.id === pixel_id)?.name ?? null, page_name, warnings, ok: !!page_id && !a.error };
      const { error } = await sb.from('accounts').update({ meta }).eq('id', acc.id);
      if (error) throw new Error(error.message);
      await saveLaunch({ meta: check });
      await tick(sb, acc.id, 'meta', auth.memberId);
      await tick(sb, acc.id, 'ads_connected', auth.memberId);
      await sb.from('account_notes').insert({ account_id: acc.id, author_id: auth.memberId, kind: 'system', body: `Meta connected · ${a.name} (${act}, ${a.currency})${page_name ? ` · page ${page_name}` : ''}${pixel_id ? ` · pixel ${pixel_id}` : ''}` });
      await audit(sb, { account_id: acc.id, ...actor, action: 'meta.connected', data: { act, page_id, pixel_id } });
      await refreshDoc();
      return res.status(200).json({ ok: true, meta, check, message: `${a.name} · ${a.currency}${warnings.length ? ` · ${warnings.length} warning${warnings.length === 1 ? '' : 's'}` : ''}` });
    }
    if (b.action === 'copy') {
      const c = (b.copy ?? {}) as Json;
      const arr = (v: unknown, max: number, len: number) => (Array.isArray(v) ? v : []).map((x) => clean(str(x))).filter(Boolean).slice(0, max).map((x) => x.slice(0, len));
      const copy = { bodies: arr(c.bodies, 5, 2000), titles: arr(c.titles, 5, 255), descriptions: arr(c.descriptions, 5, 255), updated_at: new Date().toISOString(), by: auth.email };
      if (!copy.bodies.length || !copy.titles.length) return res.status(400).json({ ok: false, error: 'At least one body and one headline' });
      await saveLaunch({ copy });
      await refreshDoc();
      return res.status(200).json({ ok: true, copy, message: `Copy saved · ${copy.bodies.length} bodies · ${copy.titles.length} headlines` });
    }
    if (b.action === 'register') {
      const rows = (Array.isArray(b.rows) ? b.rows : []) as Json[];
      const ids = rows.map((r) => str(r.drive_file_id)).filter(Boolean);
      const { data: have } = ids.length ? await sb.from('creatives').select('id,drive_file_id').eq('account_id', acc.id).in('drive_file_id', ids) : { data: [] };
      const byFile = new Map((have ?? []).map((r) => [r.drive_file_id as string, r.id as string]));
      let added = 0, updated = 0;
      for (const r of rows) {
        const fid = str(r.drive_file_id);
        if (!fid || !['static', 'video'].includes(str(r.kind))) continue;
        const row: Json = { account_id: acc.id, kind: str(r.kind), name: str(r.name).slice(0, 120) || fid, format: str(r.format) || null, width: Number(r.width) || null, height: Number(r.height) || null, duration_s: Number(r.duration_s) || null, drive_file_id: fid, drive_folder: str(r.drive_folder) === 'approved' ? 'approved' : 'output', thumb: typeof r.thumb === 'string' && r.thumb.startsWith('data:image/') && r.thumb.length < 120000 ? r.thumb : null, headline: str(r.headline).slice(0, 200) || null, meta: { ...(r.meta && typeof r.meta === 'object' ? r.meta : {}) } };
        const ex = byFile.get(fid);
        if (ex) { const { error } = await sb.from('creatives').update({ name: row.name, format: row.format, width: row.width, height: row.height, duration_s: row.duration_s, thumb: row.thumb ?? undefined, headline: row.headline }).eq('id', ex); if (error) throw new Error(error.message); updated++; }
        else { const { error } = await sb.from('creatives').insert({ ...row, created_by: auth.memberId }); if (error) throw new Error(error.message); added++; }
      }
      await audit(sb, { account_id: acc.id, ...actor, action: 'creatives.registered', data: { added, updated } });
      return res.status(200).json({ ok: true, added, updated, message: `${added} new creative${added === 1 ? '' : 's'}${updated ? ` · ${updated} updated` : ''}` });
    }
    if (b.action === 'landing') {
      const l = (b.landing ?? {}) as Json;
      const arr = (v: unknown, max: number) => (Array.isArray(v) ? v : []).map((x) => clean(str(x))).filter(Boolean).slice(0, max);
      const questions = (Array.isArray(l.questions) ? l.questions : []).slice(0, 4).map((q: Json) => ({ q: clean(str(q.q)).slice(0, 120), options: arr((q.options ?? []).map((o: Json) => (typeof o === 'string' ? o : o?.label)), 6) })).filter((q: Json) => q.q && q.options.length);
      const url = `${origin(req)}/go/${acc.slug}`;
      const landing = {
        ...((launch.landing ?? {}) as Json),
        eyebrow: clean(str(l.eyebrow)).slice(0, 80), headline: clean(str(l.headline)).slice(0, 120), headline_accent: clean(str(l.headline_accent)).slice(0, 40),
        sub: clean(str(l.sub)).slice(0, 240), bullets: arr(l.bullets, 5), proof: clean(str(l.proof)).slice(0, 200), reassure: clean(str(l.reassure)).slice(0, 160),
        reviews_score: clean(str(l.reviews_score)).slice(0, 5), reviews_count: clean(str(l.reviews_count)).slice(0, 20),
        cta: clean(str(l.cta)).slice(0, 40) || 'Check availability', questions: questions.map((q: Json, i: number) => ({ ...q, hint: clean(str((Array.isArray(l.questions) ? l.questions[i] : {})?.hint)).slice(0, 120), options: q.options.map((o: string, j: number) => ({ label: o, emoji: clean(str((((Array.isArray(l.questions) ? l.questions[i] : {})?.options ?? [])[j] ?? {}).emoji)).slice(0, 4) })) })),
        form_title: clean(str(l.form_title)).slice(0, 120), form_hint: clean(str(l.form_hint)).slice(0, 160),
        thanks_title: clean(str(l.thanks_title)).slice(0, 120), thanks_body: clean(str(l.thanks_body ?? l.thanks)).slice(0, 300), whatsapp_prefill: clean(str(l.whatsapp_prefill)).slice(0, 240),
        hero_file_id: str(l.hero_file_id).slice(0, 80),
        status: str(l.status) === 'live' ? 'live' : 'draft', url, updated_at: new Date().toISOString(),
      };
      await saveLaunch({ landing });
      await refreshDoc();
      const { data: pg } = await sb.from('account_pages').select('id').eq('account_id', acc.id).eq('url', url).maybeSingle();
      if (pg) await sb.from('account_pages').update({ status: landing.status === 'live' ? 'live' : 'draft', name: 'Launch page' }).eq('id', pg.id);
      else await sb.from('account_pages').insert({ account_id: acc.id, name: 'Launch page', url, kind: 'qualifier', status: landing.status === 'live' ? 'live' : 'draft', notes: 'Built by Launch' });
      if (landing.status === 'live') await tick(sb, acc.id, 'funnel', auth.memberId);
      return res.status(200).json({ ok: true, landing, message: landing.status === 'live' ? 'Landing page live' : 'Landing page saved (draft)' });
    }
    if (b.action === 'test_lead') {
      const r = await fetch(`${origin(req)}/api/lead`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${acc.webhook_secret}` }, body: JSON.stringify({ name: 'TEST Launch check', phone: '(555) 010-0123', source: 'website', page: `${origin(req)}/go/${acc.slug}`, interest: 'Launch test', answers: [{ q: 'Test', a: 'Delete me' }] }) });
      const j = (await r.json().catch(() => ({}))) as Json;
      if (r.ok) await saveLaunch({ crm: { ...(launch.crm ?? {}), tested_at: new Date().toISOString() } });
      return res.status(r.ok ? 200 : 500).json({ ok: r.ok, id: j.id, message: r.ok ? 'TEST lead landed in Leads. Delete it when you have seen it.' : `Lead route said ${r.status}: ${j.error ?? ''}` });
    }
    if (b.action === 'check') return runChecks(sb, req, res, acc, launch, saveLaunch, campaignId, auth.email);
    if (b.action === 'golive') return res.status(200).json({ ok: true, golive: await goLive(sb, req, acc, campaignId) });
    if (b.action === 'check_mark') {
      const key = str(b.key);
      if (!(GO_LIVE_KEYS as readonly string[]).includes(key)) return res.status(400).json({ ok: false, error: `key must be one of ${GO_LIVE_KEYS.join(', ')}` });
      const camp = campaignId ? (await sb.from('campaigns').select('launch').eq('id', campaignId).eq('account_id', acc.id).maybeSingle()).data : null;
      const prev = ((camp?.launch as Json | undefined)?.checks ?? launch.checks ?? {}) as Json;
      const manual = { ...((prev.manual ?? {}) as Record<string, Json>) };
      if (b.done === false) delete manual[key];
      else manual[key] = { at: new Date().toISOString(), by: auth.email, ...(str(b.note) ? { note: str(b.note).slice(0, 200) } : {}) };
      await saveLaunch({ checks: { ...prev, manual } });
      await audit(sb, { ...actor, account_id: acc.id, action: b.done === false ? 'check.unticked' : 'check.ticked', entity: 'check', entity_id: key, data: { campaign_id: campaignId, note: str(b.note) || undefined } });
      const golive = await goLive(sb, req, acc, campaignId);
      const label = golive.find((x) => x.key === key)?.label ?? key;
      return res.status(200).json({ ok: true, golive, message: b.done === false ? `Unticked: ${label}` : `Ticked: ${label}` });
    }
    if (b.action === 'publish') return publish(sb, req, res, acc, launch, saveLaunch, auth.memberId, actor, b);
    if (b.action === 'go_live') {
      // Only the account owner (platform_role = 'owner') can go live.
      const { data: me } = await sb.from('team_members').select('platform_role').eq('id', auth.memberId).maybeSingle();
      if (!me || me.platform_role !== 'owner') return res.status(403).json({ ok: false, error: 'Only the account owner can launch' });
    }
    if (b.action === 'go_live' || b.action === 'pause') {
      const token = process.env.META_ACCESS_TOKEN;
      // When a campaignId is set, the campaign's own launch JSONB holds the right Meta campaign/adset/ads —
      // acc.launch only back-syncs the primary campaign. Fall back gracefully when the table is missing.
      let goLiveLaunch = launch;
      if (campaignId) {
        try {
          const { data: campRow } = await sb.from('campaigns').select('launch').eq('id', campaignId).eq('account_id', acc.id).maybeSingle();
          if (campRow?.launch) goLiveLaunch = { ...launch, ...(campRow.launch as Json) };
        } catch { /* 42P01: table missing, fall through to acc.launch */ }
      }
      const camp = (goLiveLaunch.campaign ?? {}) as Json;
      if (!token || !camp.campaign_id) return res.status(409).json({ ok: false, error: 'Publish first' });
      const status = b.action === 'go_live' ? 'ACTIVE' : 'PAUSED';
      const errs: string[] = [];
      for (const id of [camp.campaign_id, camp.adset_id, ...Object.values((camp.ads ?? {}) as Record<string, string>)]) {
        if (!id) continue;
        const j = await mpost(token, String(id), { status });
        if (j.error) errs.push(`${id}: ${j.error.message}`);
      }
      const next = { ...camp, status, ...(status === 'ACTIVE' ? { live_at: camp.live_at ?? new Date().toISOString() } : {}) };
      await saveLaunch({ campaign: next });
      if (status === 'ACTIVE') {
        await tick(sb, acc.id, 'live', auth.memberId);
        // Launch is what moves a client out of onboarding (26 Nov 2026): Live (Test Drive), 7-day clock from now.
        if (acc.status === 'onboarding') {
          const start = new Date();
          const { error: stErr } = await sb.from('accounts').update({ status: 'trial', trial_starts_at: start.toISOString(), trial_ends_at: new Date(start.getTime() + 7 * 86400000).toISOString(), go_live_at: start.toISOString() }).eq('id', acc.id);
          if (stErr) errs.push(`stage: ${stErr.message}`);
          else {
            await sb.from('account_notes').insert({ account_id: acc.id, author_id: auth.memberId, kind: 'status', body: `Onboarding → Live (${TRIAL.shortLabel}) · launched` });
            await audit(sb, { account_id: acc.id, ...actor, action: 'account.trial', data: { via: 'launch' } });
          }
        }
      }
      await sb.from('ads').update({ status: status === 'ACTIVE' ? 'active' : 'paused' }).eq('account_id', acc.id).in('id', Object.values((camp.ads ?? {}) as Record<string, string>));
      await sb.from('account_notes').insert({ account_id: acc.id, author_id: auth.memberId, kind: 'system', body: status === 'ACTIVE' ? `Campaign LIVE · ${camp.name}` : `Campaign paused · ${camp.name}` });
      await audit(sb, { account_id: acc.id, ...actor, action: status === 'ACTIVE' ? 'campaign.live' : 'campaign.paused', data: { campaign_id: camp.campaign_id, errors: errs } });
      return res.status(errs.length ? 207 : 200).json({ ok: !errs.length, errors: errs, message: errs.length ? `Some objects did not change: ${errs.join(' · ')}` : status === 'ACTIVE' ? 'Campaign is live. Ads go through Meta review now.' : 'Campaign paused' });
    }
    return res.status(400).json({ ok: false, error: 'Unknown action' });
  } catch (e) {
    return res.status(500).json({ ok: false, error: (e as Error).message });
  }
}

/** Tick one onboarding step for this client (no-op when already done). */
async function tick(sb: SB, accountId: string, key: string, by: string | null) {
  await sb.from('onboarding_steps').update({ status: 'done', completed_at: new Date().toISOString(), completed_by: by }).eq('account_id', accountId).eq('key', key).eq('status', 'todo');
}

// ---------- the public landing page ----------
async function landingConfig(sb: SB, slug: string, base: string, campaignSlug: string | null = null) {
  let { data: acc } = await sb.from('accounts').select('*').eq('slug', slug).maybeSingle();
  if (!acc) {
    // <client>.<pageDomain> sends the subdomain, which has no hyphens (acmegym = acme-gym).
    const { data: all } = await sb.from('accounts').select('slug');
    const hit = (all ?? []).find((a) => String(a.slug).replace(/-/g, '') === slug);
    if (hit) ({ data: acc } = await sb.from('accounts').select('*').eq('slug', hit.slug).maybeSingle());
  }
  if (!acc || acc.status === 'churned') return { ok: false, error: 'Not found' };

  // If a campaign slug is given, try to load its config (graceful: missing table → fall back to account launch).
  let campaignRow: Json | null = null;
  let leCampaignId: string | null = null;
  try {
    if (campaignSlug) {
      const { data: camp, error } = await sb.from('campaigns').select('*').eq('account_id', acc.id).eq('slug', campaignSlug).maybeSingle();
      if (!error && camp) { campaignRow = camp as Json; leCampaignId = String(camp.id); }
      else if (!error && !camp) return { ok: false, error: 'Not found' };
    } else {
      const { data: camp, error } = await sb.from('campaigns').select('*').eq('account_id', acc.id).eq('is_primary', true).maybeSingle();
      if (!error && camp) { campaignRow = camp as Json; leCampaignId = String(camp.id); }
    }
  } catch { /* 42P01: table missing, fall through to accounts.launch */ }

  // Use the campaign's launch JSONB when available, otherwise the account's.
  const L = campaignRow ? ({ ...(acc.launch ?? {}), ...(campaignRow.launch ?? {}) } as Json) : ((acc.launch ?? {}) as Json);
  const addons: string[] = campaignRow ? (Array.isArray(campaignRow.addons) ? (campaignRow.addons as string[]) : []) : [];
  const schedulingUrl: string | null = campaignRow ? (String(campaignRow.scheduling_url ?? '') || null) : null;

  const l = L.landing ?? {};
  const o = L.offer ?? {};
  const p = (acc.profile ?? {}) as Json;
  const brand = (acc.brand ?? {}) as Json;
  const town = p.town ?? acc.area ?? '';
  return {
    ok: true, name: acc.name, slug: acc.slug, trade: acc.trade, category: acc.category, town, website: acc.website,
    brand: { colour: brand.colour ?? '#1B1B1B', colour2: brand.colour2 ?? '#FF3100', font: brand.font ?? '', tagline: brand.tagline ?? '' },
    logo: brand.logo_file_id ? `${base}/api/launch?logo=${encodeURIComponent(acc.slug)}` : null,
    hero: l.hero_file_id ? `${base}/api/launch?img=${encodeURIComponent(acc.slug)}&id=${encodeURIComponent(l.hero_file_id)}` : null,
    landing: {
      eyebrow: l.eyebrow || [acc.trade, town].filter(Boolean).join(' · '),
      headline: l.headline || `${p.offer || acc.trade || 'Our service'} in ${town || 'your area'}`, headline_accent: l.headline_accent || '',
      sub: l.sub || '', bullets: l.bullets ?? [], proof: l.proof || o.proof || p.proof || '', reassure: l.reassure || '',
      reviews_score: l.reviews_score || '', reviews_count: l.reviews_count || '',
      cta: l.cta || o.cta || 'Check availability', questions: l.questions ?? [],
      form_title: l.form_title || 'Where should we send the details?', form_hint: l.form_hint || '',
      thanks_title: l.thanks_title || '', thanks_body: l.thanks_body || l.thanks || '', whatsapp_prefill: l.whatsapp_prefill || '',
      status: l.status ?? 'draft', url: l.url || '',
    },
    offer: o.headline || p.offer || '', price_anchor: o.price || p.price_anchor || '', hours: p.hours ?? '',
    whatsapp: acc.whatsapp_number || acc.contact_phone || '', phone: acc.contact_phone || '',
    pixel_id: ((acc.meta ?? {}) as Json).pixel_id ?? null,
    // Campaign-level fields (undefined when no campaign slug given, so existing clients are unaffected)
    addons: addons.length ? addons : undefined,
    le_campaign_id: leCampaignId,
    scheduling_url: schedulingUrl,
  };
}

async function publicLead(sb: SB, req: VercelRequest, res: VercelResponse, b: Json) {
  if (str(b.website)) return res.status(200).json({ ok: true, id: null }); // honeypot
  const slug = str(b.slug);
  const name = str(b.name);
  const phone = str(b.phone);
  if (!slug || name.length < 2 || phone.replace(/\D/g, '').length < 10) return res.status(400).json({ ok: false, error: 'Name and a mobile number, please' });
  const { data: acc } = await sb.from('accounts').select('id,slug,webhook_secret,status').eq('slug', slug).maybeSingle();
  if (!acc || acc.status === 'churned') return res.status(404).json({ ok: false, error: 'Not found' });
  const utm = b.utm && typeof b.utm === 'object' ? (b.utm as Json) : {};
  const answers = (Array.isArray(b.answers) ? b.answers : []).slice(0, 6).map((a: Json) => ({ q: str(a.q).slice(0, 120), a: str(a.a).slice(0, 200) }));
  const leCampaignId = str(b.le_campaign_id) || undefined;
  const payload = {
    name, phone, email: str(b.email) || undefined, source: 'website',
    ad_id: str(b.ad_id) || undefined, campaign: str(b.campaign) || utm.utm_campaign || undefined, adset: str(b.adset) || undefined, ad_name: utm.utm_content || undefined,
    page: str(b.page) || `${origin(req)}/go/${slug}`, interest: answers[0]?.a || str(b.interest) || undefined, answers, utm: { ...utm, fbclid: str(b.fbclid) || undefined },
    ...(leCampaignId ? { le_campaign_id: leCampaignId } : {}),
  };
  const r = await fetch(`${origin(req)}/api/lead`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${acc.webhook_secret}` }, body: JSON.stringify(payload) });
  const j = (await r.json().catch(() => ({}))) as Json;
  return res.status(r.ok ? 200 : 500).json({ ok: r.ok, id: j.id ?? null, error: r.ok ? undefined : 'Could not save, please text us instead' });
}

/** A small JPEG of a Drive file (image or video) as a data URL, from Drive's own thumbnail renderer. */
async function driveThumb(fileId: string): Promise<string | null> {
  const meta = await fileMeta(fileId);
  if (!meta.thumbnailLink) return null;
  const token = await googleToken();
  const r = await fetch(meta.thumbnailLink.replace(/=s\d+(-c)?$/, '=s400'), { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 90000) return null;
  return `data:${r.headers.get('content-type') ?? 'image/jpeg'};base64,${buf.toString('base64')}`;
}

// ---------- Claude writes the page and the ads ----------
const RULES = `You write direct-response copy for US local service businesses, mostly HVAC companies, advertising on Meta. American English. Confident, expert tone, led by data and customer proof. Never an em dash or en dash: use a comma or a full stop. Never the words cheap, cheapest, discover, unlock, transform, seamless, passionate, premium quality, elevate, journey. Never invent numbers, reviews, awards, years, guarantees or prices: use only the facts given; if a fact is missing, write without it. Respect the "never say" rules word for word. Specific beats clever: the town, the dollar figure given, the time frame, the guarantee. One CTA, soft, matched to a page that checks availability and then opens a text message. Hook categories: warning, curiosity, story, specific number, question, bold or contrarian, direct offer; vary them across the three bodies. Headlines pass the 4 Us: useful, urgent, unique, ultra specific, 3 to 7 words. Primary text: 1 to 2 lines per paragraph, an emoji at the start or end of each paragraph, a ✅ list of 2 to 4 things they get, a reason why, then the CTA line ending with 👇. Landing page copy is calm and plain, no emoji except in quiz options. Quiz: 3 or 4 qualifying questions a real customer can answer in a tap, first the service they need (options from what the business sells), then a property, size or situation question, then timing; 3 to 6 options each, 1 to 4 words, each with one fitting emoji; no disqualifying options. Text message prefill (field whatsapp_prefill): first person, one sentence, uses {first} and {answers} tokens.`;

/** The Claude key behind generate(): ANTHROPIC_API_KEY on Vercel wins; otherwise the one pasted in Settings → Claude (platform_settings.anthropic). */
async function anthropicKey(sb: SB) {
  const { data } = await sb.from('platform_settings').select('value').eq('key', 'anthropic').maybeSingle();
  return str(((data?.value ?? {}) as Json).api_key);
}

async function generate(sb: SB, req: VercelRequest, res: VercelResponse, acc: Json, launch: Json, saveLaunch: (p: Json) => Promise<Json>, refreshDoc: () => Promise<unknown>, b: Json) {
  const key = process.env.ANTHROPIC_API_KEY || (await anthropicKey(sb)) || str(b.anthropic_key);
  if (!key) return res.status(503).json({ ok: false, error: 'No Claude key yet: paste one in Settings → Claude' });
  const p = (acc.profile ?? {}) as Json, o = (launch.offer ?? {}) as Json, br = (acc.brand ?? {}) as Json, scan = (launch.scan ?? {}) as Json;
  const town = p.town ?? acc.area ?? '';
  const facts: string[] = [
    `Business: ${acc.name}`, `What they do: ${acc.trade ?? ''} (${acc.category ?? 'local service'})`, `Town / area: ${town}${p.radius_miles ? `, ${p.radius_miles} miles around` : ''}${p.region ? `, ${p.region}` : ''}`,
    `Website: ${acc.website ?? 'none'}`, `Owner / who they are: ${p.who ?? ''}`, `Service they want more of: ${p.offer ?? ''}`, `Price anchor they gave: ${p.price_anchor ?? ''}`,
    `Target customer: ${p.target ?? ''}`, `Why people pick them: ${p.why ?? ''}`, `Proof they gave: ${p.proof ?? ''}`, `Never say / rules: ${p.rules ?? 'none'}`, `Voice: ${br.voice ?? p.voice ?? ''}`, `Tagline: ${br.tagline ?? ''}`,
    `Hours: ${p.hours ?? ''}`, `Who answers: ${p.answers_phone ?? ''}`,
    o.headline || o.name ? `OFFER WE ARE RUNNING: ${o.headline || o.name}. Price: ${o.price ?? ''}. Guarantee: ${o.guarantee ?? ''}. Includes: ${(o.includes ?? []).join('; ')}. Audience: ${o.audience ?? ''}. Proof: ${o.proof ?? ''}. CTA: ${o.cta ?? ''}. Tone: ${o.tone ?? ''}. Notes: ${o.notes ?? ''}` : 'OFFER: none set yet, use the service they want more of and the price anchor.',
  ];
  const tx = Object.entries(scan.transcripts ?? {}).map(([f, t]) => `${f}: ${String(t).slice(0, 1200)}`).join('\n');
  const user = `${facts.join('\n')}\n${scan.notes ? `\nNotes from their photos and videos: ${String(scan.notes).slice(0, 1500)}` : ''}${tx ? `\n\nWhat they say in their own videos (use their real phrases):\n${tx.slice(0, 3000)}` : ''}\n\nWrite the landing page and the Meta ad copy. Return ONLY JSON in this exact shape:\n{"landing":{"eyebrow":"<trade · town>","headline":"<6 to 10 words>","headline_accent":"<one word from the headline to italicise, or empty>","sub":"<one or two plain sentences>","bullets":["<3 short ticks>"],"reassure":"<one calm line, e.g. Free and no obligation. Fixed price by message, no pushy visit.>","questions":[{"q":"...","hint":"<optional>","options":[{"label":"...","emoji":"..."}]}],"form_title":"<e.g. Where should we send your price?>","form_hint":"<one line>","cta":"<2 to 4 words>","thanks_title":"<e.g. Thanks {first}, one last step>","thanks_body":"<what happens next, one or two sentences>","whatsapp_prefill":"<Hi, I'm {first}. ... ({answers}).>"},"ads":{"bodies":["<3 primary texts, 50 to 110 words each>"],"titles":["<3 headlines>"],"descriptions":["<one line>"]},"offer_summary":"<one line: the offer as you understood it>"}`;
  const model = process.env.LAUNCH_MODEL || 'claude-opus-5-5';
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model, max_tokens: 8000, system: RULES, messages: [{ role: 'user', content: user }] }) });
  const j = (await r.json().catch(() => ({}))) as Json;
  if (!r.ok) return res.status(502).json({ ok: false, error: `Claude: ${j.error?.message ?? r.status}` });
  const text = (j.content ?? []).map((c: Json) => c.text ?? '').join('');
  // Accept a fenced block or prose around the JSON; say why when it still fails (a cut-off reply shows as stop max_tokens).
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const m = (fenced ? fenced[1] : text).match(/\{[\s\S]*\}/);
  let out: Json;
  try { out = JSON.parse(m ? m[0] : text); } catch { return res.status(502).json({ ok: false, error: `Claude did not return clean JSON (stop: ${j.stop_reason ?? 'unknown'}, ${text.length} chars), try again` }); }
  const clean2 = (v: unknown, n: number) => clean(str(v)).slice(0, n);
  const what = str(b.what) || 'all';
  const prev = (launch.landing ?? {}) as Json;
  const patch: Json = { generated_at: new Date().toISOString(), generated_model: model, offer_summary: clean2(out.offer_summary, 200) };
  if (what !== 'ads' && out.landing) {
    const ld = out.landing as Json;
    const questions = (Array.isArray(ld.questions) ? ld.questions : []).slice(0, 4).map((q: Json) => ({ q: clean2(q.q, 120), hint: clean2(q.hint, 120), options: (Array.isArray(q.options) ? q.options : []).slice(0, 6).map((op: Json) => ({ label: clean2(typeof op === 'string' ? op : op.label, 40), emoji: clean2(typeof op === 'string' ? '' : op.emoji, 4) })).filter((op: Json) => op.label) })).filter((q: Json) => q.q && q.options.length >= 2);
    // First real photo in Drive becomes the hero unless one was chosen already: never the logo or anything from 01 Brand, a file named hero first.
    const logoId = str(((acc.brand ?? {}) as Json).logo_file_id);
    const photos = (scan.files ?? []).filter((f: Json) => f.kind === 'image' && f.id !== logoId && f.folder !== 'brand' && !/logo|symbol|lockup|wordmark|icon/i.test(f.name));
    const firstImage = photos.find((f: Json) => /hero/i.test(f.name)) ?? photos[0];
    patch.landing = {
      ...prev, eyebrow: clean2(ld.eyebrow, 80), headline: clean2(ld.headline, 120), headline_accent: clean2(ld.headline_accent, 40), sub: clean2(ld.sub, 240),
      bullets: (Array.isArray(ld.bullets) ? ld.bullets : []).map((x: unknown) => clean2(x, 90)).filter(Boolean).slice(0, 5), reassure: clean2(ld.reassure, 160),
      proof: prev.proof || clean2(o.proof || p.proof, 200), questions, form_title: clean2(ld.form_title, 120), form_hint: clean2(ld.form_hint, 160), cta: clean2(ld.cta, 40) || 'Check availability',
      thanks_title: clean2(ld.thanks_title, 120), thanks_body: clean2(ld.thanks_body, 300), whatsapp_prefill: clean2(ld.whatsapp_prefill, 240),
      hero_file_id: prev.hero_file_id || firstImage?.id || '', status: prev.status ?? 'draft', url: prev.url ?? `${origin(req)}/go/${acc.slug}`, updated_at: new Date().toISOString(),
    };
  }
  if (what !== 'landing' && out.ads) {
    const ad = out.ads as Json;
    patch.copy = { bodies: (ad.bodies ?? []).map((x: unknown) => clean2(x, 2000)).filter(Boolean).slice(0, 5), titles: (ad.titles ?? []).map((x: unknown) => clean2(x, 255)).filter(Boolean).slice(0, 5), descriptions: (ad.descriptions ?? []).map((x: unknown) => clean2(x, 255)).filter(Boolean).slice(0, 2), updated_at: new Date().toISOString(), by: 'claude' };
  }
  await saveLaunch(patch);
  await refreshDoc();
  await sb.from('account_notes').insert({ account_id: acc.id, author_id: null, kind: 'system', body: `Copy generated (${model}): ${patch.landing ? 'landing page + quiz' : ''}${patch.landing && patch.copy ? ' + ' : ''}${patch.copy ? 'ad copy' : ''}` });
  return res.status(200).json({ ok: true, landing: patch.landing, copy: patch.copy, offer_summary: patch.offer_summary, message: `Copy written: ${patch.landing ? `${patch.landing.questions.length} questions, ` : ''}${patch.copy ? `${patch.copy.bodies.length} bodies, ${patch.copy.titles.length} headlines` : 'landing page'}` });
}

// ---------- Meta ----------
async function mget(token: string, path: string): Promise<Json> {
  const u = new URL(`${G}/${path}`);
  u.searchParams.set('access_token', token);
  return (await fetch(u).then((r) => r.json()).catch((e) => ({ error: { message: String(e) } }))) as Json;
}
async function mpost(token: string, path: string, data: Json, file?: { field: string; bytes: Buffer; name: string; mime: string }): Promise<Json> {
  let init: RequestInit;
  if (file) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(data)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
    fd.append('access_token', token);
    fd.append(file.field, new Blob([new Uint8Array(file.bytes)], { type: file.mime }), file.name);
    init = { method: 'POST', body: fd };
  } else {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(data)) p.set(k, typeof v === 'string' ? v : JSON.stringify(v));
    p.set('access_token', token);
    init = { method: 'POST', body: p };
  }
  return (await fetch(`${G}/${path}`, init).then((r) => r.json()).catch((e) => ({ error: { message: String(e) } }))) as Json;
}
const merr = (j: Json) => `${j.error?.error_user_msg ?? j.error?.message ?? 'Meta error'}${j.error?.error_subcode ? ` (${j.error.error_subcode})` : ''}`;

async function publish(sb: SB, req: VercelRequest, res: VercelResponse, acc: Json, launch: Json, saveLaunch: (p: Json) => Promise<Json>, memberId: string | null, actor: Json, b: Json) {
  const t0 = Date.now();
  const left = () => 48000 - (Date.now() - t0);
  const token = process.env.META_ACCESS_TOKEN;
  if (!token) return res.status(503).json({ ok: false, error: 'META_ACCESS_TOKEN not set' });
  const meta = (acc.meta ?? {}) as Json;
  const act: string | undefined = meta.ad_account_id;
  if (!act) return res.status(409).json({ ok: false, error: 'Connect the ad account first' });
  if (!meta.page_id) return res.status(409).json({ ok: false, error: 'A Facebook page id is needed (Ad account step)' });
  const copy = (launch.copy ?? {}) as Json;
  if (!copy.bodies?.length || !copy.titles?.length) return res.status(409).json({ ok: false, error: 'Save the ad copy first' });
  const landing = (launch.landing ?? {}) as Json;
  // campaignId is threaded from the caller (the const at the top of the handler)
  const campaignId = typeof b.campaignId === 'string' ? b.campaignId : null;
  // Ad destination: primary (or no campaign) → /go/<account-slug>, others → /go/<account-slug>/<campaign-slug>
  let campaignSlug: string | null = null;
  let isCampaignPrimary = true;
  if (campaignId) {
    try {
      const { data: campRow } = await sb.from('campaigns').select('slug,is_primary').eq('id', campaignId).eq('account_id', acc.id).maybeSingle();
      if (campRow) { campaignSlug = String(campRow.slug ?? ''); isCampaignPrimary = !!campRow.is_primary; }
    } catch { /* 42P01: table missing, ignore */ }
  }
  const link: string = landing.url ?? (isCampaignPrimary || !campaignSlug ? `${origin(req)}/go/${acc.slug}` : `${origin(req)}/go/${acc.slug}/${campaignSlug}`);
  // Filter creatives by campaign: null campaign_id counts as the primary only.
  // A second campaign must not pick up the primary's untagged or tagged creatives.
  let creativesQ = sb.from('creatives').select('*').eq('account_id', acc.id).in('status', ['approved', 'published']).order('created_at');
  if (campaignId && isCampaignPrimary) {
    creativesQ = (creativesQ as typeof creativesQ).or(`campaign_id.eq.${campaignId},campaign_id.is.null`);
  } else if (campaignId) {
    creativesQ = (creativesQ as typeof creativesQ).eq('campaign_id', campaignId);
  }
  const { data: list } = await creativesQ;
  // Client approval gate: build what the client said yes to (plus anything already built). "Changes requested" never builds.
  // include_unreviewed = also build ads the client has not answered on yet (Sam's call, ticked in the app).
  const includeUnreviewed = b.include_unreviewed === true;
  const approved = ((list ?? []) as Json[]).filter((c) => c.status === 'published' || (c.client_status !== 'changes' && (c.client_status === 'approved' || includeUnreviewed)));
  if (!approved.length) return res.status(409).json({ ok: false, error: includeUnreviewed ? 'Approve at least one creative first' : 'Nothing the client has approved yet. Send them the review link, or include unanswered ads.' });
  const date = new Date().toISOString().slice(0, 10);
  const NAME = slugify(acc.name);
  const p = (acc.profile ?? {}) as Json;
  const camp: Json = { ...(launch.campaign ?? {}) };
  const budget = Math.max(500, Math.round(Number(b.daily_budget_pence) || Number(camp.daily_budget_pence) || 2000));
  // 1. campaign
  if (!camp.campaign_id) {
    const name = `${NAME} | LEADS | CBO | ${date}`;
    const j = await mpost(token, `${act}/campaigns`, { name, objective: 'OUTCOME_LEADS', status: 'PAUSED', special_ad_categories: '[]', daily_budget: String(budget), bid_strategy: 'LOWEST_COST_WITHOUT_CAP' });
    if (j.error) return res.status(400).json({ ok: false, error: `Campaign: ${merr(j)}` });
    Object.assign(camp, { campaign_id: j.id, name, daily_budget_pence: budget, status: 'PAUSED', created_at: new Date().toISOString(), ads: {}, link: `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${act.replace('act_', '')}&selected_campaign_ids=${j.id}` });
    await saveLaunch({ campaign: camp });
    // Persist meta_campaign_id on the campaign row (once only)
    if (campaignId) {
      try { await sb.from('campaigns').update({ meta_campaign_id: j.id }).eq('id', campaignId).is('meta_campaign_id', null); } catch { /* ignore if table missing */ }
    }
  } else if (budget !== Number(camp.daily_budget_pence)) {
    const j = await mpost(token, String(camp.campaign_id), { daily_budget: String(budget) });
    if (!j.error) { camp.daily_budget_pence = budget; await saveLaunch({ campaign: camp }); }
  }
  // 2. ad set
  if (!camp.adset_id) {
    const radius = Math.min(50, Math.max(1, Math.round(Number(b.radius_miles) || Number(p.radius_miles) || 15)));
    const ageMin = Math.min(64, Math.max(18, Math.round(Number(b.age_min) || 25)));
    const ageMax = Math.min(65, Math.max(ageMin + 1, Math.round(Number(b.age_max) || 65)));
    const lat = Number(p.lat), lng = Number(p.lng);
    const geo = isFinite(lat) && isFinite(lng) && lat ? { custom_locations: [{ latitude: lat, longitude: lng, radius, distance_unit: 'mile' }], location_types: ['home', 'recent'] } : { countries: ['US'], location_types: ['home', 'recent'] };
    const targeting = { geo_locations: geo, age_min: ageMin, age_max: ageMax, targeting_automation: { advantage_audience: 0 } };
    const where = isFinite(lat) && lat ? `${(p.town ?? acc.area ?? 'AREA').toString().toUpperCase()} ${radius}MI` : 'US';
    const name = `${NAME} | ${where} | ${ageMin}-${ageMax} | ${date}`;
    const data: Json = { name, campaign_id: camp.campaign_id, status: 'PAUSED', billing_event: 'IMPRESSIONS', targeting };
    if (meta.pixel_id) { data.optimization_goal = 'OFFSITE_CONVERSIONS'; data.promoted_object = { pixel_id: meta.pixel_id, custom_event_type: 'LEAD' }; }
    else data.optimization_goal = 'LANDING_PAGE_VIEWS';
    const j = await mpost(token, `${act}/adsets`, data);
    if (j.error) return res.status(400).json({ ok: false, error: `Ad set: ${merr(j)}` });
    Object.assign(camp, { adset_id: j.id, adset_name: name, targeting: { radius, ageMin, ageMax, where }, optimisation: meta.pixel_id ? 'LEAD (pixel)' : 'Landing page views' });
    await saveLaunch({ campaign: camp });
  }
  // 3. ads, one per approved creative, until time runs out
  const dof = (feats: string[]) => ({ creative_features_spec: Object.fromEntries(feats.map((f) => [f, { enroll_status: 'OPT_OUT' }])) });
  let feats: string[] = Array.isArray(camp.features) ? camp.features : FEATURES;
  const afs = { bodies: copy.bodies.map((t: string) => ({ text: t })), titles: copy.titles.map((t: string) => ({ text: t })), descriptions: (copy.descriptions?.length ? copy.descriptions : ['']).filter(Boolean).map((t: string) => ({ text: t })), optimization_type: 'DEGREES_OF_FREEDOM' };
  const pending = approved.filter((c) => !c.meta?.ad_id);
  let done = 0;
  const errors: string[] = [];
  for (const c of pending) {
    if (left() < (c.kind === 'video' ? 25000 : 9000)) break;
    try {
      const cm: Json = { ...(c.meta ?? {}) };
      const tag = slugify(c.headline || c.name).slice(0, 28) || 'AD';
      let oss: Json;
      const cards = (Array.isArray(cm.cards) ? cm.cards : []) as Json[];
      if (c.kind === 'static' && cards.length > 1) {
        // carousel: every card is uploaded once, then one ad with the cards in order (no text mixing on carousels)
        for (const card of cards) {
          if (card.image_hash) continue;
          const f = await downloadFile(str(card.drive_file_id));
          const j = await mpost(token, `${act}/adimages`, {}, { field: 'file', bytes: f.bytes, name: str(card.name) || c.name, mime: f.mime });
          if (j.error) throw new Error(`card upload: ${merr(j)}`);
          card.image_hash = String(Object.values(j.images as Json)[0].hash);
          await sb.from('creatives').update({ meta: cm }).eq('id', c.id);
        }
        oss = { page_id: meta.page_id, link_data: { link, message: copy.bodies[0], multi_share_optimized: false, multi_share_end_card: false,
          child_attachments: cards.map((card) => ({ link, image_hash: card.image_hash, name: copy.titles[0], call_to_action: { type: 'LEARN_MORE', value: { link } } })) } };
      } else if (c.kind === 'static') {
        if (!cm.image_hash) {
          const f = await downloadFile(c.drive_file_id);
          const j = await mpost(token, `${act}/adimages`, {}, { field: 'file', bytes: f.bytes, name: c.name, mime: f.mime });
          if (j.error) throw new Error(`image upload: ${merr(j)}`);
          cm.image_hash = String(Object.values(j.images as Json)[0].hash);
          await sb.from('creatives').update({ meta: cm }).eq('id', c.id);
        }
        oss = { page_id: meta.page_id, link_data: { link, image_hash: cm.image_hash, call_to_action: { type: 'LEARN_MORE', value: { link } } } };
      } else {
        if (!cm.video_id) {
          const f = await downloadFile(c.drive_file_id);
          if (f.bytes.length > 95 * 1024 * 1024) throw new Error('video over 95 MB: export smaller');
          const j = await mpost(token, `${act}/advideos`, { name: c.name }, { field: 'source', bytes: f.bytes, name: c.name, mime: f.mime || 'video/mp4' });
          if (j.error) throw new Error(`video upload: ${merr(j)}`);
          cm.video_id = String(j.id);
          await sb.from('creatives').update({ meta: cm }).eq('id', c.id);
        }
        if (!cm.thumb_hash) {
          const m = /^data:(image\/\w+);base64,(.+)$/.exec(c.thumb ?? '');
          if (!m) throw new Error('video has no thumbnail (runner registers one)');
          const j = await mpost(token, `${act}/adimages`, {}, { field: 'file', bytes: Buffer.from(m[2], 'base64'), name: `${c.name}-thumb.jpg`, mime: m[1] });
          if (j.error) throw new Error(`thumbnail upload: ${merr(j)}`);
          cm.thumb_hash = String(Object.values(j.images as Json)[0].hash);
          await sb.from('creatives').update({ meta: cm }).eq('id', c.id);
        }
        for (let i = 0; i < 12; i++) {
          const v = await mget(token, `${cm.video_id}?fields=status`);
          if (v.status?.video_status === 'ready' || v.error) break;
          await new Promise((r) => setTimeout(r, 1500));
        }
        oss = { page_id: meta.page_id, video_data: { video_id: cm.video_id, image_hash: cm.thumb_hash, call_to_action: { type: 'LEARN_MORE', value: { link } } } };
      }
      const isCar = cards.length > 1;
      const adName = `${isCar ? 'CAR' : c.kind === 'video' ? 'VID' : 'IMG'} | ${tag} | ${date} | ${isCar ? 'STD' : 'DCT'}`;
      let cj: Json = {};
      for (let attempt = 0; attempt < 6; attempt++) {
        cj = await mpost(token, `${act}/adcreatives`, isCar ? { name: adName, object_story_spec: oss, url_tags: URL_TAGS } : { name: adName, object_story_spec: oss, asset_feed_spec: afs, degrees_of_freedom_spec: dof(feats), url_tags: URL_TAGS });
        if (!cj.error) break;
        const msg = JSON.stringify(cj.error);
        const bad = feats.filter((f) => msg.includes(f) || msg.toLowerCase().includes(f.replace(/_/g, ' ')));
        if (!bad.length) break;
        feats = feats.filter((f) => !bad.includes(f));
      }
      if (cj.error) throw new Error(`creative: ${merr(cj)}`);
      if (feats !== camp.features) { camp.features = feats; }
      const aj = await mpost(token, `${act}/ads`, { name: adName, adset_id: camp.adset_id, creative: { creative_id: cj.id }, status: 'PAUSED' });
      if (aj.error) throw new Error(`ad: ${merr(aj)}`);
      cm.creative_id = cj.id; cm.ad_id = aj.id; cm.ad_name = adName;
      await sb.from('creatives').update({ meta: cm, status: 'published' }).eq('id', c.id);
      camp.ads = { ...(camp.ads ?? {}), [c.id]: aj.id };
      await saveLaunch({ campaign: camp });
      await sb.from('ads').upsert({ id: aj.id, account_id: acc.id, name: adName, campaign: camp.name, adset: camp.adset_name ?? '', status: 'paused', objective: 'leads', thumbnail_url: null, swatch: ['#0540f2', '#8b5cf6', '#ec4899', '#f97316', '#14b8a6', '#f59e0b'][done % 6], hook: String(copy.titles[0] ?? '').slice(0, 140), started_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      done++;
    } catch (e) {
      errors.push(`${c.name}: ${(e as Error).message.slice(0, 160)}`);
    }
  }
  const remaining = pending.length - done - errors.length;
  const total = approved.length;
  const published = Object.keys(camp.ads ?? {}).length;
  await audit(sb, { account_id: acc.id, ...actor, action: 'campaign.published', data: { campaign_id: camp.campaign_id, done, remaining, errors } });
  if (done && !remaining && !errors.length) await sb.from('account_notes').insert({ account_id: acc.id, author_id: memberId, kind: 'system', body: `Campaign built in Ads Manager · ${published} ad${published === 1 ? '' : 's'} PAUSED · ${camp.name}` });
  const msg = errors.length ? `${done} ad${done === 1 ? '' : 's'} built · ${errors.length} failed: ${errors[0]}` : remaining > 0 ? `${done} built · ${remaining} to go, click again` : `${published} of ${total} ads in Ads Manager, paused`;
  return res.status(200).json({ ok: !errors.length, done, remaining, errors, published, total, campaign: camp, message: msg });
}


// ── Status board: the checks that need Meta or a live fetch (2 Dec 2026) ─────────────────────────────────────────────────────
// Read-only against Meta. Results are merged into launch.checks (campaign row when campaignId is set) and read by StatusBoard.tsx.
type CheckRow = { key: string; label: string; ok: boolean | null; detail: string; link?: string | null };
async function runChecks(sb: SB, req: VercelRequest, res: VercelResponse, acc: Json, launch: Json, saveLaunch: (p: Json) => Promise<Json>, campaignId: string | null, by: string | null) {
  const token = process.env.META_ACCESS_TOKEN;
  const meta = (acc.meta ?? {}) as Json;
  let camp: Json | null = null;
  if (campaignId) {
    const { data } = await sb.from('campaigns').select('*').eq('id', campaignId).eq('account_id', acc.id).maybeSingle();
    camp = (data as Json | null) ?? null;
  }
  const L = { ...launch, ...((camp?.launch ?? {}) as Json) } as Json;
  const C = (L.campaign ?? {}) as Json;
  const goUrl = camp && !camp.is_primary ? `${origin(req)}/go/${acc.slug}/${camp.slug}` : `${origin(req)}/go/${acc.slug}`;
  const externalUrl = String(((L.landing ?? {}) as Json).url ?? '').trim();
  const isExternal = !!externalUrl && !externalUrl.startsWith(origin(req));
  const expectedLink = externalUrl || goUrl; // the page the ads must point at (publish uses the same rule)
  const items: CheckRow[] = [];
  const ago = (iso?: string | null) => { if (!iso) return ''; const h = Math.round((Date.now() - new Date(iso).getTime()) / 3600000); return h < 1 ? 'under an hour ago' : h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`; };

  // 1. Ad account in Meta
  if (!meta.ad_account_id) items.push({ key: 'meta_account', label: 'Ad account live in Meta', ok: false, detail: 'No ad account saved' });
  else if (!token) items.push({ key: 'meta_account', label: 'Ad account live in Meta', ok: null, detail: 'META_ACCESS_TOKEN not set on the server' });
  else {
    const j = await mget(token, `${meta.ad_account_id}?fields=name,account_status,disable_reason,currency,amount_spent`);
    const statusName: Record<number, string> = { 1: 'active', 2: 'disabled', 3: 'unsettled', 7: 'pending risk review', 8: 'pending settlement', 9: 'in grace period', 100: 'pending closure', 101: 'closed', 201: 'any active', 202: 'any closed' };
    items.push(j.error ? { key: 'meta_account', label: 'Ad account live in Meta', ok: false, detail: `Meta: ${j.error.message}` }
      : { key: 'meta_account', label: 'Ad account live in Meta', ok: Number(j.account_status) === 1, detail: `${j.name ?? meta.ad_account_id} · ${statusName[Number(j.account_status)] ?? `status ${j.account_status}`} · ${j.currency ?? ''} · spent ${j.amount_spent ? (Number(j.amount_spent) / 100).toFixed(0) : '0'} all time` });
  }
  // 2. Pixel last fired
  if (!meta.pixel_id) items.push({ key: 'pixel_fired', label: 'Pixel firing', ok: false, detail: 'No pixel id saved' });
  else if (!token) items.push({ key: 'pixel_fired', label: 'Pixel firing', ok: null, detail: 'META_ACCESS_TOKEN not set on the server' });
  else {
    const j = await mget(token, `${meta.pixel_id}?fields=name,last_fired_time,is_unavailable`);
    const fired = j.last_fired_time ? new Date(j.last_fired_time) : null;
    items.push(j.error ? { key: 'pixel_fired', label: 'Pixel firing', ok: false, detail: `Meta: ${j.error.message}` }
      : { key: 'pixel_fired', label: 'Pixel firing', ok: !!fired && Date.now() - fired.getTime() < 3 * 86400000, detail: fired ? `${j.name ?? meta.pixel_id} · last fired ${ago(j.last_fired_time)}` : `${j.name ?? meta.pixel_id} · never fired` });
  }
  // 3. Landing page loads: a bespoke page (landing.url) is fetched as a visitor would; the app's own /go/ page via its public config
  if (isExternal) {
    try {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 8000);
      const r = await fetch(externalUrl, { redirect: 'follow', signal: ctrl.signal, headers: { 'user-agent': `${AGENCY.name} check` } }); clearTimeout(t);
      const html = r.ok ? (await r.text()).slice(0, 400000) : '';
      const title = (html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? '').trim().slice(0, 60);
      const pixelSeen = meta.pixel_id ? html.includes(String(meta.pixel_id)) : null;
      const live = ((L.landing ?? {}) as Json).status === 'live';
      items.push({ key: 'page_loads', label: 'Landing page loads', ok: r.ok && live, link: externalUrl,
        detail: !r.ok ? `${externalUrl.replace(/^https?:\/\//, '')} answered ${r.status}` : `${live ? 'Live' : 'Draft in the app'} · ${externalUrl.replace(/^https?:\/\//, '')} loads${title ? ` · "${title}"` : ''}${pixelSeen === null ? ' · no pixel id saved to look for' : pixelSeen ? ' · pixel id on the page' : ' · pixel id NOT found in the page source'}` });
    } catch (e) { items.push({ key: 'page_loads', label: 'Landing page loads', ok: false, detail: `${externalUrl.replace(/^https?:\/\//, '')} did not load: ${(e as Error).message.slice(0, 80)}`, link: externalUrl }); }
  } else try {
    const cfg = await landingConfig(sb, acc.slug, origin(req), camp && !camp.is_primary ? String(camp.slug) : null) as Json;
    const l = (cfg.landing ?? {}) as Json;
    const live = cfg.ok && l.status === 'live';
    const problems = [!l.headline ? 'no headline' : null, !(l.questions ?? []).length ? 'no quiz questions' : null, (cfg.addons ?? []).includes('whatsapp') && !cfg.whatsapp ? 'Text add-on without a number' : null, (cfg.addons ?? []).includes('scheduling') && !cfg.scheduling_url ? 'Scheduling add-on without a booking link' : null, !cfg.pixel_id ? 'no pixel' : null].filter(Boolean);
    items.push({ key: 'page_loads', label: 'Landing page loads', ok: !!cfg.ok && live && !problems.length, link: expectedLink,
      detail: !cfg.ok ? `Did not load: ${cfg.error ?? 'unknown'}` : `${live ? 'Live' : 'Draft'} · "${String(l.headline ?? '').slice(0, 50)}" · ${(l.questions ?? []).length} questions${cfg.addons?.length ? ` · ${(cfg.addons as string[]).join(' + ')}` : ''}${problems.length ? ` · ${problems.join(', ')}` : ''}` });
  } catch (e) { items.push({ key: 'page_loads', label: 'Landing page loads', ok: false, detail: `Did not load: ${(e as Error).message.slice(0, 100)}`, link: expectedLink }); }
  // 4 + 5 + 6. Campaign, ads: status vs Meta, UTMs + link, review
  const adIds = Object.values((C.ads ?? {}) as Record<string, string>).filter(Boolean).slice(0, 25);
  if (!C.campaign_id) {
    items.push({ key: 'campaign_meta', label: 'Campaign status matches Meta', ok: null, detail: 'Not published yet' });
    items.push({ key: 'ads_utm', label: 'UTMs and link on every ad', ok: null, detail: 'No ads built yet' });
    items.push({ key: 'ads_review', label: 'Ads approved by Meta', ok: null, detail: 'No ads built yet' });
  } else if (!token) {
    for (const [key, label] of [['campaign_meta', 'Campaign status matches Meta'], ['ads_utm', 'UTMs and link on every ad'], ['ads_review', 'Ads approved by Meta']]) items.push({ key, label, ok: null, detail: 'META_ACCESS_TOKEN not set on the server' });
  } else {
    const [cj, sj, ...ads] = await Promise.all([
      mget(token, `${C.campaign_id}?fields=name,status,effective_status,daily_budget,objective`),
      C.adset_id ? mget(token, `${C.adset_id}?fields=name,status,effective_status,daily_budget`) : Promise.resolve({} as Json),
      ...adIds.map((id) => mget(token, `${id}?fields=name,status,effective_status,ad_review_feedback,creative{url_tags,object_story_spec,asset_feed_spec}`)),
    ]);
    const ours = C.status ?? 'PAUSED';
    const theirs = cj.error ? null : String(cj.effective_status ?? cj.status ?? '');
    const budget = Number(cj.daily_budget ?? sj.daily_budget ?? 0);
    items.push(cj.error ? { key: 'campaign_meta', label: 'Campaign status matches Meta', ok: false, detail: `Meta: ${cj.error.message}`, link: C.link ?? null }
      : { key: 'campaign_meta', label: 'Campaign status matches Meta', ok: theirs === ours || (ours === 'ACTIVE' && theirs === 'ACTIVE'), link: C.link ?? null,
          detail: `App says ${ours} · Meta says ${theirs}${budget ? ` · $${(budget / 100).toFixed(0)} a day` : ''}${sj.effective_status && sj.effective_status !== theirs ? ` · ad set ${sj.effective_status}` : ''}` });
    const bad: string[] = []; const review: Record<string, number> = {}; const disapproved: string[] = []; let checked = 0;
    for (const aj of ads) {
      if (aj.error) { bad.push(`${aj.error.message.slice(0, 60)}`); continue; }
      checked++;
      const cr = (aj.creative ?? {}) as Json;
      const tags = String(cr.url_tags ?? '');
      const links: string[] = [];
      const oss = (cr.object_story_spec ?? {}) as Json;
      if (oss.link_data?.link) links.push(String(oss.link_data.link));
      if (oss.video_data?.call_to_action?.value?.link) links.push(String(oss.video_data.call_to_action.value.link));
      for (const u of (((cr.asset_feed_spec ?? {}) as Json).link_urls ?? []) as Json[]) if (u.website_url) links.push(String(u.website_url));
      const utmOk = /utm_source=/.test(tags) && /ad_id=/.test(tags);
      const linkOk = links.length > 0 && links.every((u) => u.split('?')[0].replace(/\/$/, '') === expectedLink.replace(/\/$/, ''));
      if (!utmOk || !linkOk) bad.push(`${aj.name ?? 'ad'}: ${[!utmOk ? 'no UTMs' : null, !linkOk ? (links.length ? `link → ${links[0].split('?')[0].replace(/^https?:\/\//, '')}` : 'no link') : null].filter(Boolean).join(', ')}`);
      const es = String(aj.effective_status ?? aj.status ?? 'UNKNOWN'); review[es] = (review[es] ?? 0) + 1;
      if (es === 'DISAPPROVED' || es === 'WITH_ISSUES') disapproved.push(`${aj.name ?? 'ad'}${aj.ad_review_feedback?.global ? ` (${Object.values(aj.ad_review_feedback.global as Record<string, string>)[0] ?? ''})` : ''}`);
    }
    items.push({ key: 'ads_utm', label: 'UTMs and link on every ad', ok: checked > 0 && !bad.length, link: C.link ?? null,
      detail: !adIds.length ? 'No ads built yet' : !bad.length ? `${checked} of ${checked} ads carry UTMs and point at ${expectedLink.replace(/^https?:\/\//, '')}` : `${checked - bad.length} of ${checked} OK · ${bad.slice(0, 3).join(' · ')}${bad.length > 3 ? ` · +${bad.length - 3} more` : ''}` });
    items.push({ key: 'ads_review', label: 'Ads approved by Meta', ok: checked > 0 && !disapproved.length && !review.PENDING_REVIEW, link: C.link ?? null,
      detail: !adIds.length ? 'No ads built yet' : `${Object.entries(review).map(([k, v]) => `${v} ${k.toLowerCase().replace(/_/g, ' ')}`).join(' · ')}${disapproved.length ? ` · ${disapproved.slice(0, 2).join(' · ')}` : ''}` });
  }
  const prev = (L.checks ?? {}) as Json;
  const checks = { at: new Date().toISOString(), by, items, ...(prev.manual ? { manual: prev.manual } : {}) };
  await saveLaunch({ checks });
  const golive = await goLive(sb, req, acc, campaignId);
  const sum = goLiveSummary(golive);
  return res.status(200).json({ ok: true, checks, golive, message: sum.done === sum.total ? 'Checked · everything ticked' : `Checked · ${sum.done} of ${sum.total} done · next: ${sum.next?.label ?? ''}` });
}

/** The go-live checklist as the Status tab computes it, from the current rows (the account passed in may be stale after saveLaunch, so re-read). */
async function goLive(sb: SB, req: VercelRequest, acc: Json, campaignId: string | null) {
  const [{ data: fresh }, { data: camp }, { data: creatives }, { data: ads }] = await Promise.all([
    sb.from('accounts').select('slug,meta,launch,whatsapp_number,contact_phone,ghl').eq('id', acc.id).maybeSingle(),
    campaignId ? sb.from('campaigns').select('id,slug,is_primary,addons,scheduling_url,launch').eq('id', campaignId).eq('account_id', acc.id).maybeSingle() : sb.from('campaigns').select('id,slug,is_primary,addons,scheduling_url,launch').eq('account_id', acc.id).eq('is_primary', true).maybeSingle(),
    sb.from('creatives').select('campaign_id,status,client_status').eq('account_id', acc.id),
    sb.from('ads').select('id,status').eq('account_id', acc.id),
  ]);
  const input: ChecksInput = { account: (fresh ?? acc) as ChecksInput['account'], campaign: (camp ?? null) as ChecksInput['campaign'], creatives: (creatives ?? []) as ChecksInput['creatives'], ads: (ads ?? []) as ChecksInput['ads'], origin: origin(req) };
  return goLiveChecks(input);
}

// ── Library (templates, migration 0014) ──────────────────────────────────────────────────────────────────────────────────────
const TEMPLATE_KINDS = ['landing', 'video', 'static', 'copy', 'other'];
async function templatesList(sb: SB, res: VercelResponse, b: Json) {
  let q = sb.from('templates').select('*').order('kind').order('name');
  if (TEMPLATE_KINDS.includes(str(b.kind))) q = q.eq('kind', str(b.kind));
  if (['active', 'retired'].includes(str(b.status))) q = q.eq('status', str(b.status));
  const { data, error } = await q;
  if (error) return res.status(error.code === '42P01' ? 503 : 500).json({ ok: false, error: error.code === '42P01' ? 'Library needs migration 0014' : error.message });
  const ids = (data ?? []).map((t) => t.id as string);
  const uses: Record<string, Set<string>> = {};
  if (ids.length) {
    const [{ data: camps }, { data: crs }] = await Promise.all([sb.from('campaigns').select('template_id,account_id').in('template_id', ids), sb.from('creatives').select('template_id,account_id').in('template_id', ids)]);
    for (const r of [...(camps ?? []), ...(crs ?? [])]) (uses[r.template_id as string] ??= new Set()).add(r.account_id as string);
  }
  return res.status(200).json({ ok: true, templates: (data ?? []).map((t) => ({ ...t, used_by: uses[t.id as string]?.size ?? 0 })) });
}
async function templateSave(sb: SB, res: VercelResponse, memberId: string | null, actor: Json, b: Json) {
  const kind = TEMPLATE_KINDS.includes(str(b.kind)) ? str(b.kind) : null;
  const row: Json = {};
  if (kind) row.kind = kind;
  if (b.name !== undefined) row.name = str(b.name).slice(0, 120);
  if (b.summary !== undefined) row.summary = str(b.summary).slice(0, 400) || null;
  if (b.tags !== undefined) row.tags = (Array.isArray(b.tags) ? b.tags : str(b.tags).split(',')).map((t: unknown) => str(t).toLowerCase()).filter(Boolean).slice(0, 12);
  if (b.spec !== undefined && b.spec && typeof b.spec === 'object') row.spec = b.spec;
  if (b.source !== undefined) row.source = str(b.source).slice(0, 400) || null;
  if (b.preview !== undefined) row.preview = typeof b.preview === 'string' && b.preview.startsWith('data:image/') && b.preview.length < 160000 ? b.preview : null;
  if (b.preview_url !== undefined) row.preview_url = str(b.preview_url).slice(0, 400) || null;
  if (b.notes !== undefined) row.notes = str(b.notes).slice(0, 1000) || null;
  for (const k of ['from_account_id', 'from_campaign_id', 'from_creative_id']) if (b[k] !== undefined) row[k] = str(b[k]) || null;
  // A page saved from a campaign: the campaign's landing + offer + add-ons become the spec, the live page the preview.
  if (row.from_campaign_id && !row.spec) {
    const { data: camp } = await sb.from('campaigns').select('*, accounts!inner(slug,name,trade,category)').eq('id', row.from_campaign_id).maybeSingle();
    if (camp) {
      const acc = (camp as Json).accounts as Json; const L = ((camp as Json).launch ?? {}) as Json;
      row.spec = { landing: L.landing ?? {}, offer: L.offer ?? {}, addons: (camp as Json).addons ?? [], scheduling_url: (camp as Json).scheduling_url ?? null, from: { client: acc.name, slug: acc.slug, trade: acc.trade, category: acc.category, campaign: (camp as Json).slug } };
      row.from_account_id ??= (camp as Json).account_id;
      row.kind ??= 'landing';
      const appBase = (process.env.APP_URL ?? '').replace(/\/$/, ''); // relative when APP_URL is not set; the app resolves it
      row.preview_url ??= (camp as Json).is_primary ? `${appBase}/go/${acc.slug}` : `${appBase}/go/${acc.slug}/${(camp as Json).slug}`;
      row.name ??= `${acc.name} · ${(camp as Json).name}`;
      if (!row.tags?.length && acc.category) row.tags = [String(acc.category).toLowerCase()];
    }
  }
  // A creative saved as a template: kind, format and thumb come from the row; the Drive file is the source (copied into the template folder).
  let creativeFile: { id: string; name: string } | null = null;
  if (row.from_creative_id) {
    const { data: cr } = await sb.from('creatives').select('*, accounts!inner(slug,name,category)').eq('id', row.from_creative_id).maybeSingle();
    if (cr) {
      const c = cr as Json; const acc = c.accounts as Json;
      row.kind ??= c.kind; row.from_account_id ??= c.account_id; row.name ??= c.headline || c.name;
      row.preview ??= c.thumb ?? null; row.source ??= c.drive_file_id ? `https://drive.google.com/file/d/${c.drive_file_id}/view` : null;
      if (c.drive_file_id) creativeFile = { id: c.drive_file_id, name: c.name };
      row.spec = { ...(row.spec ?? {}), creative: { name: c.name, format: c.format, width: c.width, height: c.height, duration_s: c.duration_s, headline: c.headline, notes: c.notes }, from: { client: acc.name, slug: acc.slug, category: acc.category } };
      if (!row.tags?.length && acc.category) row.tags = [String(acc.category).toLowerCase()];
    }
  }
  if (!str(b.id) && (!row.kind || !row.name)) return res.status(400).json({ ok: false, error: 'kind and name are needed' });
  let saved: Json | null;
  if (str(b.id)) {
    const { data, error } = await sb.from('templates').update(row).eq('id', str(b.id)).select('*').maybeSingle();
    if (error) throw new Error(error.message);
    saved = data as Json | null;
    if (!saved) return res.status(404).json({ ok: false, error: 'No such template' });
  } else {
    const { data, error } = await sb.from('templates').insert({ ...row, created_by: memberId, created_by_name: actor.actor_email ?? null }).select('*').single();
    if (error) throw new Error(error.message);
    saved = data as Json;
  }
  // Every template gets its own Drive folder (Sam, 9 Dec 2026: "it saves into a Google Drive folder… they can click into it").
  // Best effort: no Drive set up yet = no folder, the template still saves.
  if (saved && !saved.drive_folder_id) {
    try {
      const f = await templateFolder(sb, saved);
      saved = { ...saved, ...f };
      if (creativeFile) await copyFile(creativeFile.id, f.drive_folder_id, creativeFile.name).catch(() => undefined);
    } catch { /* Drive not configured */ }
  }
  await audit(sb, { account_id: (saved.from_account_id as string) ?? null, ...actor, action: str(b.id) ? 'template.updated' : 'template.saved', entity: 'template', entity_id: saved.id as string, data: { name: saved.name, kind: saved.kind } });
  return res.status(200).json({ ok: true, template: saved, message: `${saved.name} ${str(b.id) ? 'updated' : 'saved to the Library'}` });
}
/** The template's own Drive folder: 01 Agency OS / Templates / <Kind> / <name>. Needs platform_settings.drive (scripts/drive-setup.mjs). */
async function templateFolder(sb: SB, t: Json): Promise<{ drive_folder_id: string; drive_url: string }> {
  if (t.drive_folder_id) return { drive_folder_id: t.drive_folder_id, drive_url: t.drive_url ?? `https://drive.google.com/drive/folders/${t.drive_folder_id}` };
  const { data: row } = await sb.from('platform_settings').select('value').eq('key', 'drive').maybeSingle();
  const drive = (row?.value ?? {}) as Json;
  const ids = { ...((drive.ids ?? {}) as Record<string, string>) };
  if (!drive.drive_id) throw new Error('Drive is not set up yet (scripts/drive-setup.mjs)');
  let root = ids['01 Agency OS/Templates'];
  if (!root) {
    const os = ids['01 Agency OS'] ?? (await ensureFolder(drive.drive_id, drive.drive_id, '01 Agency OS'));
    root = await ensureFolder(os, drive.drive_id, 'Templates');
    ids['01 Agency OS'] = os; ids['01 Agency OS/Templates'] = root;
    await sb.from('platform_settings').upsert({ key: 'drive', value: { ...drive, ids } });
  }
  const kindName: Record<string, string> = { landing: 'Landing pages', video: 'Video ads', static: 'Static ads', copy: 'Copy', other: 'Other' };
  const kindId = await ensureFolder(root, drive.drive_id, kindName[String(t.kind)] ?? 'Other');
  const id = await ensureFolder(kindId, drive.drive_id, String(t.name ?? '').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Template');
  const drive_url = `https://drive.google.com/drive/folders/${id}`;
  await sb.from('templates').update({ drive_folder_id: id, drive_url }).eq('id', t.id);
  return { drive_folder_id: id, drive_url };
}
async function templateStatus(sb: SB, res: VercelResponse, actor: Json, b: Json) {
  const status = str(b.status) === 'retired' ? 'retired' : 'active';
  const patch: Json = { status, retired_at: status === 'retired' ? new Date().toISOString() : null, retired_by: status === 'retired' ? actor.actor_email ?? null : null };
  if (b.verdict !== undefined) patch.verdict = str(b.verdict).slice(0, 400) || null;
  const { data, error } = await sb.from('templates').update(patch).eq('id', str(b.id)).select('*').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return res.status(404).json({ ok: false, error: 'No such template' });
  await audit(sb, { account_id: null, ...actor, action: `template.${status}`, entity: 'template', entity_id: data.id as string, data: { name: data.name, verdict: patch.verdict } });
  return res.status(200).json({ ok: true, template: data, message: status === 'retired' ? `${data.name} retired. Claude will not build from it again.` : `${data.name} is back in the Library` });
}
async function templateUse(sb: SB, res: VercelResponse, actor: Json, b: Json) {
  const id = str(b.id) || null;
  if (id) { const { data } = await sb.from('templates').select('id,name').eq('id', id).maybeSingle(); if (!data) return res.status(404).json({ ok: false, error: 'No such template' }); }
  const touched: string[] = [];
  if (str(b.campaignId)) { const { error } = await sb.from('campaigns').update({ template_id: id }).eq('id', str(b.campaignId)); if (error) throw new Error(error.message); touched.push('campaign'); }
  if (str(b.creativeId)) { const { error } = await sb.from('creatives').update({ template_id: id }).eq('id', str(b.creativeId)); if (error) throw new Error(error.message); touched.push('creative'); }
  await audit(sb, { account_id: null, ...actor, action: 'template.used', entity: 'template', entity_id: id ?? undefined, data: { campaignId: b.campaignId, creativeId: b.creativeId } });
  return res.status(200).json({ ok: true, message: touched.length ? `Built-from set on ${touched.join(' + ')}` : 'Nothing to stamp' });
}
