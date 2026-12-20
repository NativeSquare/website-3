// The client's ad approval page (Sam, 26 Nov 2026: "internal approval, then client approval"). No login; the review token in
// the link (/review/<token>) is the key. Only creatives we approved internally are shown. Writes with the service role.
// GET  ?token=                   → the client + their creatives with any answer so far.
// GET  ?token=&file=<creativeId> → the ad's bytes from Drive through the service account (image or video, Range aware).
// GET  ?token=&thumb=<creativeId>→ the small stored thumbnail (JPEG) for posters and lazy lists.
// POST { token, id, decision: 'approved' | 'changes', feedback?, name? } → saves the answer, pings the team.
import type { VercelRequest, VercelResponse } from './vercel.js';

import { admin, audit, body, sendPush } from './_shared.js';
import { googleToken } from './_google.js';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const SHOWN = ['approved', 'published'];

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ ok: false, error: 'GET or POST' });
  const sb = admin();
  const b = req.method === 'POST' ? body(req) : {};
  const token = str(req.method === 'GET' ? req.query.token : b.token);
  if (!/^[a-f0-9]{16,64}$/.test(token)) return res.status(400).json({ ok: false, error: 'Bad link' });
  const { data: acc } = await sb.from('accounts').select('id,name,slug,contact_name,brand').eq('review_token', token).maybeSingle();
  if (!acc) return res.status(404).json({ ok: false, error: 'This link is not valid any more. Ask us for a new one.' });
  try {
    if (req.method === 'GET') {
      const fileId = str(req.query.file), thumbId = str(req.query.thumb);
      if (fileId || thumbId) {
        const { data: c } = await sb.from('creatives').select('id,kind,name,drive_file_id,thumb,status,meta').eq('id', fileId || thumbId).eq('account_id', acc.id).maybeSingle();
        if (!c || !SHOWN.includes(c.status)) return res.status(404).end();
        if (thumbId) {
          const m = /^data:(image\/\w+);base64,(.+)$/.exec(c.thumb ?? '');
          if (!m) return res.status(404).end();
          res.setHeader('content-type', m[1]);
          res.setHeader('cache-control', 'private, max-age=86400');
          return res.status(200).send(Buffer.from(m[2], 'base64'));
        }
        // &card=<n> serves one card of a carousel
        const cardList = (((c.meta ?? {}) as Json).cards ?? []) as Json[];
        const cardN = Number(str(req.query.card));
        const driveId = str(req.query.card) && cardList[cardN] ? str(cardList[cardN].drive_file_id) : c.drive_file_id;
        if (!driveId) return res.status(404).end();
        // Stream straight from Drive. Forwarding Range lets the browser's video player seek and lets Safari play at all.
        const headers: Record<string, string> = { authorization: `Bearer ${await googleToken()}` };
        // Une reponse Convex est limitee en taille : la video part par tranches de 4 Mo.
        const demande = /^bytes=(\d+)-(\d*)$/.exec(str(req.headers.range));
        const debut = demande ? Number(demande[1]) : 0;
        const fin = Math.min(demande?.[2] ? Number(demande[2]) : Infinity, debut + 4 * 1024 * 1024 - 1);
        const range = `bytes=${debut}-${fin}`;
        if (range) headers.range = range;
        const up = await fetch(`https://www.googleapis.com/drive/v3/files/${driveId}?alt=media&supportsAllDrives=true`, { headers });
        if (!up.ok || !up.body) return res.status(up.status === 416 ? 416 : 502).end();
        for (const h of ['content-type', 'content-length', 'content-range']) { const v = up.headers.get(h); if (v) res.setHeader(h, v); }
        res.setHeader('accept-ranges', 'bytes');
        res.setHeader('cache-control', 'private, max-age=3600');
        res.status(up.status);
        res.send(new Uint8Array(await up.arrayBuffer()));
        return;
      }
      const { data: rows } = await sb.from('creatives')
        .select('id,kind,name,headline,format,width,height,duration_s,status,drive_file_id,thumb,meta,sent_to_client_at,client_status,client_feedback,client_reviewed_at,client_reviewed_by')
        .eq('account_id', acc.id).in('status', SHOWN).order('created_at');
      const creatives = ((rows ?? []) as Json[]).map((c) => ({
        id: c.id, kind: c.kind, name: c.name, headline: c.headline, format: c.format, width: c.width, height: c.height, duration_s: c.duration_s,
        has_file: !!c.drive_file_id, has_thumb: !!c.thumb, cards: Array.isArray(c.meta?.cards) ? c.meta.cards.length : 0, locked: c.status === 'published',
        sent_to_client_at: c.sent_to_client_at, client_status: c.client_status, client_feedback: c.client_feedback, client_reviewed_at: c.client_reviewed_at, client_reviewed_by: c.client_reviewed_by,
      }));
      const brand = (acc.brand ?? {}) as Json;
      return res.status(200).json({ ok: true, account: { name: acc.name, contact_name: acc.contact_name, colour: (brand.colour as string | undefined) ?? null, logo: brand.logo_file_id ? `/api/launch?logo=${encodeURIComponent(acc.slug)}` : null }, creatives });
    }

    // POST: one answer
    const id = str(b.id), decision = str(b.decision);
    if (!['approved', 'changes'].includes(decision)) return res.status(400).json({ ok: false, error: 'decision' });
    const feedback = str(b.feedback).trim().slice(0, 2000);
    if (decision === 'changes' && !feedback) return res.status(400).json({ ok: false, error: 'Tell us what to change' });
    const name = str(b.name).trim().slice(0, 80) || str(acc.contact_name) || 'Client';
    const { data: c } = await sb.from('creatives').select('id,name,status').eq('id', id).eq('account_id', acc.id).maybeSingle();
    if (!c) return res.status(404).json({ ok: false, error: 'No such ad' });
    if (c.status === 'published') return res.status(409).json({ ok: false, error: 'This ad is already running. Message us to change it.' });
    if (c.status !== 'approved') return res.status(409).json({ ok: false, error: 'This ad is not ready for review' });
    const { error } = await sb.from('creatives').update({ client_status: decision, client_feedback: feedback || null, client_reviewed_at: new Date().toISOString(), client_reviewed_by: name }).eq('id', c.id);
    if (error) throw new Error(error.message);
    await audit(sb, { account_id: acc.id, action: `creative.client_${decision}`, entity: 'creative', entity_id: c.id, data: { name: c.name, by: name, feedback: feedback || null } });
    void sendPush(sb, {
      title: `${acc.name}: ${decision === 'approved' ? 'ad approved' : 'changes requested'}`,
      body: decision === 'approved' ? `${name} approved "${c.name}"` : `${name} on "${c.name}": ${feedback.slice(0, 140)}`,
      url: `/clients/${acc.slug}/creatives`, tag: `review-${c.id}`,
    }, null, { staffOnly: true }).catch(() => undefined);
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(500).json({ ok: false, error: (e as Error).message });
  }
}
