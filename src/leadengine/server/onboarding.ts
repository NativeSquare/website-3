// The client's onboarding. No login; the token in the link is the key. Writes with the service role.
// GET ?welcome=1 → the welcome / end videos (platform_settings.onboarding).
// GET ?token= → what we know + the client's steps + their Drive folder and portal (fast: no Google calls).
// POST { action: "start", name, trade, website, contact_name, contact_email, contact_phone, elapsed } (bare /onboard) → creates the
//   client (row + checklist, about a second) and returns their token. Same email + mobile while still onboarding resumes that client.
// POST { token, action: "provision" } → the slow part, fired by the page right after start (and on any later load until done): builds
//   the Drive tree, shares the upload folders with the client (Google emails the link) and creates their portal login (no email sent:
//   a one-time sign-in link is made on demand), then emails the client that both are ready (Resend; silent until RESEND_API_KEY is
//   set) and nudges the team (NOTIFY_EMAIL). Idempotent; a lock stops two runs overlapping.
// POST { token, step, data } → saves that step onto the account and ticks it.
// POST { token, action: "upload", key, name, type, size } → resumable upload URL into _Inbox (photos/videos) or 01 Brand (logo).
// POST { token, action: "login_link" } → one-time sign-in link straight into their portal (/c/<slug>).
import type { VercelRequest, VercelResponse } from './vercel.js';
import { writeProfileDoc } from './_doc.js';
import { admin, audit, body, buildDrive, createAccount } from './_shared.js';
import { shareWithEmail, uploadSession } from './_google.js';
import { sendEmail, signupNotice, welcomeEmail } from './_email.js';
import { stripeReady, trialCheckoutUrl } from './_stripe.js';
import { AGENCY } from './_offer.js';

type SB = ReturnType<typeof admin>;
type Acc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const CLIENT_STEPS = ['business', 'payment', 'area', 'offer', 'why', 'brand', 'contact', 'profile', 'meta', 'assets'];
const digits = (s: string) => s.replace(/\D/g, '');
const drop = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const originOf = (req: VercelRequest) => String(req.headers.origin ?? '') || process.env.APP_URL || `https://${String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost')}`;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const sb = admin();
  if (req.method === 'GET' && req.query.welcome) return res.status(200).json({ ok: true, videos: await videos(sb) });
  if (req.method === 'POST' && body(req).action === 'start') return start(req, res, sb);
  const token = String((req.method === 'GET' ? req.query.token : body(req).token) ?? '');
  if (!/^[a-f0-9]{16,64}$/.test(token)) return res.status(400).json({ ok: false, error: 'Bad link' });
  const { data: found } = await sb.from('accounts').select('*').eq('onboarding_token', token).maybeSingle();
  if (!found) return res.status(404).json({ ok: false, error: 'This link is not valid any more' });
  const origin = originOf(req);
  if (req.method === 'GET') return res.status(200).json({ ok: true, account: await view(sb, found), steps: await clientSteps(sb, found.id), videos: await videos(sb) });
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const acc: Acc = found;
  const b = body(req);
  try {
    if (b.action === 'upload') {
      const drive = (acc.drive ?? {}) as Record<string, string>;
      const key = b.key === 'brand' ? 'brand' : 'inbox';
      if (!drive[key]) return res.status(409).json({ ok: false, error: 'Upload folder not ready yet' });
      const url = await uploadSession(drive[key], String(b.name ?? 'upload'), String(b.type ?? 'application/octet-stream'), Number(b.size ?? 0), String(req.headers.origin ?? ''));
      await audit(sb, { account_id: acc.id, actor_email: acc.contact_email, action: 'onboarding.upload', entity: 'drive', entity_id: key, data: { name: b.name, size: b.size } });
      return res.status(200).json({ ok: true, url });
    }
    if (b.action === 'provision') {
      const fresh = await provision(sb, acc, origin);
      return res.status(200).json({ ok: true, account: await view(sb, fresh) });
    }
    if (b.action === 'login_link') {
      const email = String(acc.contact_email ?? '').toLowerCase();
      if (!email) return res.status(409).json({ ok: false, error: 'No email on file yet' });
      await provision(sb, acc, origin);
      const link = await sb.auth.admin.generateLink({ type: 'magiclink', email, options: { redirectTo: `${origin}/c/${acc.slug}` } });
      if (link.error || !link.data.properties?.action_link) return res.status(500).json({ ok: false, error: link.error?.message ?? 'Could not make a sign-in link' });
      await audit(sb, { account_id: acc.id, actor_email: email, action: 'onboarding.login_link' });
      return res.status(200).json({ ok: true, url: link.data.properties.action_link });
    }
    const steps = await clientSteps(sb, acc.id);
    const step = String(b.step ?? '');
    // Built-in steps save fields onto the account; any other client-side step on this account is a simple tick.
    if (!CLIENT_STEPS.includes(step) && !steps.some((x) => x.key === step)) return res.status(400).json({ ok: false, error: 'Unknown step' });
    if (step === 'payment') return res.status(400).json({ ok: false, error: 'The £1 is confirmed by Stripe, not ticked by hand' });
    const d = (b.data ?? {}) as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    const s = (k: string) => (d[k] === undefined || d[k] === null ? undefined : String(d[k]).trim().slice(0, 500));
    const prof = () => ({ ...(acc.profile ?? {}), ...((patch.profile as Record<string, unknown>) ?? {}) });
    if (step === 'business') {
      Object.assign(patch, drop({ name: s('name'), trade: s('trade'), area: s('area'), website: s('website'), contact_name: s('contact_name'), contact_email: s('contact_email')?.toLowerCase(), contact_phone: s('contact_phone') }));
      if (!acc.category && s('trade')) patch.category = inferCategory(s('trade') as string);
    }
    if (step === 'area') {
      const address = s('address'), radius = s('radius_miles');
      const pc = (s('postcode') || address?.match(/[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}/i)?.[0] || '').toUpperCase();
      const geo = pc ? await geocode(pc) : null;
      patch.profile = { ...prof(), ...drop({ address, postcode: geo?.postcode ?? (pc || undefined), radius_miles: radius, lat: geo?.lat, lng: geo?.lng, town: geo?.town ?? undefined, region: geo?.region ?? undefined }) };
      const area = geo?.town ?? (pc ? pc.split(' ')[0].replace(/\d[A-Z]{2}$/, '') : undefined);
      if (area) patch.area = area;
    }
    if (step === 'offer') patch.profile = { ...prof(), ...drop({ offer: s('offer'), price_anchor: s('price_anchor'), target: s('target') }) };
    if (step === 'why') patch.profile = { ...prof(), ...drop({ why: s('why'), proof: s('proof'), rules: s('rules'), who: s('who') }) };
    if (step === 'brand') patch.brand = { ...(acc.brand ?? {}), ...drop({ colour: s('colour'), colour2: s('colour2'), font: s('font'), voice: s('voice'), logo_file_id: s('logo_file_id'), tagline: s('tagline') }) };
    if (step === 'profile') patch.profile = { ...prof(), ...drop({ who: s('who'), offer: s('offer'), target: s('target'), why: s('why'), proof: s('proof'), voice: s('voice'), rules: s('rules'), links: s('links'), price_anchor: s('price_anchor') }) };
    if (step === 'meta') patch.meta = { ...(acc.meta ?? {}), ...drop({ ad_account_id: s('ad_account_id'), page_url: s('page_url') }), ...(d.access_granted ? { access_granted_at: new Date().toISOString() } : {}) };
    if (step === 'contact') {
      Object.assign(patch, drop({ whatsapp_number: s('whatsapp_number') }));
      patch.profile = { ...prof(), ...drop({ hours: s('hours'), answers_phone: s('answers_phone') }) };
      if (s('whatsapp_number')) await sb.from('account_settings').upsert({ account_id: acc.id, whatsapp_number: s('whatsapp_number') });
    }
    if (Object.keys(patch).length) {
      const { error } = await sb.from('accounts').update(patch).eq('id', acc.id);
      if (error) throw new Error(error.message);
    }
    const done = d.done !== false;
    await sb.from('onboarding_steps').upsert({ account_id: acc.id, key: step, title: steps.find((x) => x.key === step)?.title ?? step, side: 'client', status: done ? 'done' : 'todo', completed_at: done ? new Date().toISOString() : null, data: d }, { onConflict: 'account_id,key' });
    await audit(sb, { account_id: acc.id, actor_email: acc.contact_email, action: `onboarding.${step}`, data: { done } });
    const { data: fresh } = await sb.from('accounts').select('*').eq('id', acc.id).single();
    // The onboarding doc in their Drive follows every answer (Sam, 18 Nov 2026). Best effort: a Drive hiccup must not block the client.
    if (fresh) await writeProfileDoc(sb, fresh, origin).catch(() => null);
    return res.status(200).json({ ok: true, steps: await clientSteps(sb, acc.id), account: await view(sb, fresh ?? acc) });
  } catch (e) {
    return res.status(500).json({ ok: false, error: (e as Error).message });
  }
}

/** The default link, <APP_URL>/onboard: the "you" screen creates the client. */
async function start(req: VercelRequest, res: VercelResponse, sb: SB) {
  const b = body(req);
  const s = (k: string) => String(b[k] ?? '').trim().slice(0, 200);
  const name = s('name'), trade = s('trade'), website = s('website'), contact_name = s('contact_name'), contact_email = s('contact_email').toLowerCase(), contact_phone = s('contact_phone');
  if (name.length < 2) return res.status(400).json({ ok: false, error: 'We need your business name' });
  if (trade.length < 2) return res.status(400).json({ ok: false, error: 'Tell us what you do' });
  if (contact_name.length < 2) return res.status(400).json({ ok: false, error: 'We need your name' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contact_email)) return res.status(400).json({ ok: false, error: 'That email looks wrong' });
  if (digits(contact_phone).length < 10) return res.status(400).json({ ok: false, error: 'That mobile number looks wrong' });
  // People take longer than two seconds to fill three screens; scripts don't.
  if (!(Number(b.elapsed) >= 2500)) return res.status(400).json({ ok: false, error: 'That was quick. Check your answers and try again.' });
  try {
    const { count } = await sb.from('audit_log').select('id', { count: 'exact', head: true }).eq('action', 'account.self_signup').gte('at', new Date(Date.now() - 3600000).toISOString());
    if ((count ?? 0) >= 20) return res.status(429).json({ ok: false, error: 'Too many sign-ups right now. Try again in a bit.' });
    // Same email AND mobile while still onboarding = the same person coming back (refresh, other device): resume, don't duplicate.
    const { data: open } = await sb.from('accounts').select('id,onboarding_token,contact_email,contact_phone').eq('status', 'onboarding');
    const same = (open ?? []).find((a) => String(a.contact_email ?? '').toLowerCase() === contact_email && digits(String(a.contact_phone ?? '')).slice(-10) === digits(contact_phone).slice(-10));
    if (same) {
      await audit(sb, { account_id: same.id, actor_email: contact_email, action: 'onboarding.resumed' });
      return res.status(200).json({ ok: true, token: same.onboarding_token, resumed: true });
    }
    // Drive tree, share and login happen in the `provision` request the page fires next, so this answers in about a second.
    const { account } = await createAccount(sb, { name, trade, category: inferCategory(trade), website: website || undefined, contact_name, contact_email, contact_phone }, { memberId: null, email: contact_email, via: 'self', drive: false });
    // The first screens are the business step itself, so it is done on arrival.
    await sb.from('onboarding_steps').update({ status: 'done', completed_at: new Date().toISOString(), data: { name, trade, website, contact_name, contact_email, contact_phone } }).eq('account_id', account.id).eq('key', 'business');
    // When the £1 step is switched on, the next thing they see is Stripe Checkout; the engine starts when they come back.
    let checkout_url: string | null = null;
    if (stripeReady()) {
      const steps = await clientSteps(sb, account.id);
      if (steps.some((s) => s.key === 'payment' && s.status !== 'done')) checkout_url = await trialCheckoutUrl(sb, account, originOf(req)).catch(() => null);
    }
    return res.status(200).json({ ok: true, token: account.onboarding_token, checkout_url });
  } catch (e) {
    return res.status(500).json({ ok: false, error: (e as Error).message });
  }
}

/** While the client is still typing: build their Drive tree, share the upload folders with them (edit access) and create their portal
 *  login. Idempotent; the page calls it until everything is done, so a client staff added by hand gets the same treatment. */
async function provision(sb: SB, acc: Acc, origin: string): Promise<Acc> {
  const email = String(acc.contact_email ?? '').trim().toLowerCase();
  const now = new Date().toISOString();
  let drive = { ...((acc.drive ?? {}) as Record<string, string>) };
  // Lock: a second call while the first is still building (double tap, two tabs) returns what we have so far.
  if (drive.provisioning_at && Date.now() - new Date(drive.provisioning_at).getTime() < 90000) return acc;
  await sb.from('accounts').update({ drive: { ...drive, provisioning_at: now } }).eq('id', acc.id);
  try {
    if (!drive.root) {
      try {
        drive = { ...drive, ...(await buildDrive(sb, acc.id, String(acc.name))) };
        await note(sb, acc.id, 'Drive folders built');
      } catch (e) {
        await note(sb, acc.id, `Drive folders failed: ${(e as Error).message.slice(0, 300)}. Use Create on the client page.`);
      }
    }
    if (!email) return { ...acc, drive };
  if (drive.raw && !drive.shared_at && !drive.share_error) {
    try {
      await shareWithEmail(drive.raw, email, 'writer', { notify: true, message: `Your ${AGENCY.name} folder. Drop your photos, videos and logo in here, as many as you like. We build your ads from what's in here.` });
      if (drive.brand) await shareWithEmail(drive.brand, email, 'writer', { notify: false }).catch(() => undefined);
      drive.shared_at = now;
      drive.shared_with = email;
      await note(sb, acc.id, `Drive folder shared with ${email} (edit access to 02 Raw assets and 01 Brand)`);
      await sb.from('onboarding_steps').update({ status: 'done', completed_at: now }).eq('account_id', acc.id).eq('key', 'drive');
    } catch (e) {
      drive.share_error = (e as Error).message.slice(0, 300);
      await note(sb, acc.id, `Drive share failed for ${email}: ${drive.share_error}. Share 02 Raw assets with them by hand.`);
    }
    await sb.from('accounts').update({ drive }).eq('id', acc.id);
  }
  const { data: tm } = await sb.from('team_members').select('id').eq('account_id', acc.id).eq('email', email).maybeSingle();
  // A LeadEngine staff email (Sam testing with his own) must never get a second, client-level row: it would turn that login into a portal.
  const { data: staff } = await sb.from('team_members').select('id').eq('email', email).not('platform_role', 'is', null).maybeSingle();
  if (!tm && staff) await note(sb, acc.id, `${email} is a ${AGENCY.name} staff login, so no client login was created. Invite a different email from the Team tab.`);
  if (!tm && !staff) {
    try {
      const row = { name: String(acc.contact_name || email.split('@')[0]), email, role: 'owner', account_id: acc.id, platform_role: null, colour: (acc.brand ?? {}).colour ?? '#FF3100', active: true };
      const { error } = await sb.from('team_members').insert(row);
      if (error) throw new Error(error.message);
      // generateLink makes the auth user without sending anything; the sign-in link is made when they ask for it.
      const inv = await sb.auth.admin.generateLink({ type: 'invite', email, options: { data: { name: row.name }, redirectTo: `${origin}/c/${acc.slug}` } });
      if (inv.error && !/already|exist|registered/i.test(inv.error.message)) throw new Error(inv.error.message);
      await sb.from('onboarding_steps').update({ status: 'done', completed_at: now }).eq('account_id', acc.id).eq('key', 'crm_login');
      await note(sb, acc.id, `Portal login created for ${email}`);
      await audit(sb, { account_id: acc.id, actor_email: email, action: 'team.invited', data: { email, role: 'owner', via: 'onboarding' } });
    } catch (e) {
      await note(sb, acc.id, `Portal login failed for ${email}: ${(e as Error).message.slice(0, 300)}. Invite them from the Team tab.`);
    }
  }
  // The welcome email, once: when the folder is shared and a client login exists. Silent until RESEND_API_KEY is on Vercel.
  if (!drive.welcome_email_at && !drive.welcome_email_error) {
    const { data: login } = await sb.from('team_members').select('id').eq('account_id', acc.id).eq('email', email).maybeSingle();
    if (login && drive.shared_at) {
      const first = String(acc.contact_name || acc.name).split(' ')[0];
      const mail = welcomeEmail({ first, business: String(acc.name), portalUrl: `${origin}/c/${acc.slug}`, driveUrl: drive.raw ? `https://drive.google.com/drive/folders/${drive.raw}` : null, resumeUrl: `${origin}/onboard/${acc.onboarding_token}`, whatsapp: (process.env.AGENCY_WHATSAPP ?? process.env.LEADENGINE_WHATSAPP) ?? null });
      const sent = await sendEmail({ to: email, ...mail });
      if (sent.ok) {
        drive.welcome_email_at = now;
        await note(sb, acc.id, `Welcome email sent to ${email} (portal + Drive folder)`);
      } else if (sent.error !== 'no RESEND_API_KEY') {
        drive.welcome_email_error = sent.error.slice(0, 200);
        await note(sb, acc.id, `Welcome email failed for ${email}: ${drive.welcome_email_error}`);
      }
      if (process.env.NOTIFY_EMAIL && sent.ok) {
        await sendEmail({ to: process.env.NOTIFY_EMAIL, ...signupNotice({ business: String(acc.name), contact: String(acc.contact_name ?? ''), email, phone: String(acc.contact_phone ?? ''), trade: String(acc.trade ?? ''), manageUrl: `${origin}/clients/${acc.slug}` }) });
      }
    }
  }
  return { ...acc, drive };
  } finally {
    delete drive.provisioning_at;
    await sb.from('accounts').update({ drive }).eq('id', acc.id);
  }
}

const note = (sb: SB, accountId: string, text: string) => sb.from('account_notes').insert({ account_id: accountId, author_id: null, kind: 'system', body: text });

async function clientSteps(sb: SB, accountId: string) {
  const { data } = await sb.from('onboarding_steps').select('key,title,status,sort,data,hint').eq('account_id', accountId).eq('side', 'client').order('sort');
  return data ?? [];
}

/** What the public page may know about the client. */
async function view(sb: SB, acc: Acc) {
  const drive = (acc.drive ?? {}) as Record<string, string>;
  const { data: tm } = acc.contact_email ? await sb.from('team_members').select('id').eq('account_id', acc.id).eq('email', String(acc.contact_email).toLowerCase()).maybeSingle() : { data: null };
  return {
    name: acc.name, slug: acc.slug, status: acc.status, trade: acc.trade, category: acc.category, area: acc.area, website: acc.website,
    contact_name: acc.contact_name, contact_email: acc.contact_email, contact_phone: acc.contact_phone, whatsapp_number: acc.whatsapp_number,
    brand: acc.brand ?? {}, profile: acc.profile ?? {},
    meta: { ad_account_id: (acc.meta ?? {}).ad_account_id ?? '', page_url: (acc.meta ?? {}).page_url ?? '', access_granted: !!(acc.meta ?? {}).access_granted_at },
    hasDrive: !!drive.inbox,
    drive: { url: drive.raw ? `https://drive.google.com/drive/folders/${drive.raw}` : drive.url ?? null, shared: !!drive.shared_at, shared_with: drive.shared_with ?? null },
    portal_url: `/c/${acc.slug}`,
    login: !!tm,
    welcome_email: !!drive.welcome_email_at,
    billing: { trial_paid: !!((acc.billing ?? {}) as Record<string, string>).trial_paid_at, via: ((acc.billing ?? {}) as Record<string, string>).trial_via ?? null },
    payments: stripeReady(),
  };
}

async function videos(sb: SB): Promise<{ start?: string; end?: string }> {
  const { data } = await sb.from('platform_settings').select('value').eq('key', 'onboarding').maybeSingle();
  const v = (data?.value ?? {}) as Record<string, string>;
  return { start: v.video_start_url || undefined, end: v.video_end_url || undefined };
}

/** Which vocabulary the client's portal speaks (fitness / medical / everything else). Staff can change it on the client page. */
function inferCategory(trade: string): string {
  const t = trade.toLowerCase();
  if (/gym|fitness|personal train|\bpt\b|pilates|yoga|crossfit|boxing|martial|bootcamp|studio|hiit|barre|climbing|swim/.test(t)) return 'Fitness';
  if (/med ?spa|injectab|microneedl|iv (?:drip|therap)|weight loss|semaglutide|mounjaro|dent|clinic|aesthetic|physio|chiro|osteo|medical|doctor|laser|skin|cosmetic|botox|filler|hair transplant|optician|hearing|podiatr/.test(t)) return 'Medical or dental';
  if (/roof|kitchen|bathroom|drive|window|door|solar|heat pump|garden|landscap|tree|paint|plaster|plumb|electric|build|extension|loft|floor|clean|gutter|fascia|render|damp|insulat|shutter|blind|conservator|fenc|paving|patio|tiling|carpet|removal|locksmith|pest|glaz|resin|decorat|joiner|carpent|scaffold|boiler|heating|wall coat|epoxy|lift/.test(t)) return 'Home services';
  return 'Other local service';
}

/** UK postcode → centre point and town, from postcodes.io (free, no key). Null when it isn't a postcode. */
async function geocode(pc: string): Promise<{ lat: number; lng: number; town: string | null; region: string | null; postcode: string } | null> {
  const clean = pc.toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(clean)) return null;
  try {
    const r = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(clean)}`);
    if (!r.ok) return null;
    const j = (await r.json()) as { result?: { latitude: number; longitude: number; admin_district?: string; parish?: string; region?: string; postcode: string } };
    const x = j.result;
    if (!x) return null;
    return { lat: x.latitude, lng: x.longitude, town: x.admin_district ?? x.parish ?? null, region: x.region ?? null, postcode: x.postcode };
  } catch {
    return null;
  }
}
