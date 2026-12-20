// The client's onboarding doc in their Drive (00 Client profile / "<name> · Client profile"), rewritten from the account every time
// something changes: onboarding answers, offer, generated copy, Meta ids, links. Sam, 18 Nov 2026: "each new client when they onboard,
// they need an onboarding doc saved in their google drive, this includes all the important information". The doc keeps its URL
// (files.update with text/html media replaces the body); a missing doc is created in 00 Client profile.
import { googleToken } from './_google.js';
import { AGENCY } from './_offer.js';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type SB = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
const nl = (v: unknown) => esc(v).replace(/\n/g, '<br>');
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

function table(rows: Array<[string, unknown]>) {
  const body = rows.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '').map(([k, v]) => `<tr><td style="width:32%;color:#666;padding:4px 8px 4px 0;vertical-align:top">${esc(k)}</td><td style="padding:4px 0">${nl(v)}</td></tr>`).join('');
  return body ? `<table style="border-collapse:collapse;width:100%">${body}</table>` : '<p style="color:#999">Not filled in yet.</p>';
}
const list = (items?: string[]) => (items?.length ? `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');

export function profileHtml(acc: Json, steps: Json[], origin: string): string {
  const p = acc.profile ?? {}, b = acc.brand ?? {}, m = acc.meta ?? {}, L = acc.launch ?? {}, d = acc.drive ?? {};
  const offer = L.offer ?? {};
  const copy = L.copy ?? {}, land = L.landing ?? {};
  const h = (t: string) => `<h2 style="margin-top:22px">${esc(t)}</h2>`;
  const folder = (id?: string) => (id ? `https://drive.google.com/drive/folders/${id}` : '');
  const parts: string[] = [];
  parts.push(`<h1>${esc(acc.name)} · Client profile</h1>`);
  parts.push(`<p style="color:#666">${esc(AGENCY.name)} onboarding doc. Rewritten automatically on ${esc(when(new Date().toISOString()))}. Edit in the app, not here: the next save overwrites this page.</p>`);
  parts.push(h('Business'));
  parts.push(table([['Business', acc.name], ['What they do', acc.trade], ['Category', acc.category], ['Website', acc.website], ['Town', p.town ?? acc.area], ['Address', p.address], ['Postcode', p.postcode], ['Travel radius', p.radius_miles ? `${p.radius_miles} miles` : ''], ['Region', p.region], ['Status', acc.status], ['Client since', when(acc.created_at)]]));
  parts.push(h('Contact'));
  parts.push(table([['Owner / contact', acc.contact_name], ['Email', acc.contact_email], ['Mobile', acc.contact_phone], ['WhatsApp (business)', acc.whatsapp_number], ['Hours', p.hours], ['Who answers the phone', p.answers_phone]]));
  parts.push(h('Offer and pricing'));
  parts.push(table([['What they want more of', p.offer], ['Price anchor', p.price_anchor], ['Target customer', p.target], ['Offer we run', offer.headline ?? offer.name], ['Price / anchor in ads', offer.price], ['Guarantee / risk reversal', offer.guarantee], ['What is included', Array.isArray(offer.includes) ? offer.includes.join('\n') : offer.includes], ['Audience', offer.audience], ['Proof to use', offer.proof ?? p.proof], ['Call to action', offer.cta], ['Tone', offer.tone], ['Offer notes', offer.notes]]));
  parts.push(h('Why people pick them'));
  parts.push(table([['Why', p.why], ['Proof', p.proof], ['Who they are', p.who], ['Never say / rules', p.rules], ['Voice', b.voice ?? p.voice], ['Tagline', b.tagline], ['Links', p.links]]));
  parts.push(h('Brand'));
  parts.push(table([['Primary colour', b.colour], ['Second colour', b.colour2], ['Font', b.font], ['Logo', b.logo_file_id ? `https://drive.google.com/file/d/${b.logo_file_id}/view` : 'Not uploaded']]));
  parts.push(h('Meta'));
  parts.push(table([['Ad account', m.ad_account_id], ['Facebook page id', m.page_id], ['Page URL', m.page_url], ['Pixel', m.pixel_id], ['Access granted', when(m.access_granted_at)], ['Campaign', L.campaign?.name], ['Campaign id', L.campaign?.campaign_id], ['Campaign status', L.campaign?.status]]));
  parts.push(h('Links'));
  parts.push(table([['Client portal', `${origin}/c/${acc.slug}`], ['Landing page', land.url ?? `${origin}/go/${acc.slug}`], ['Drive folder', folder(d.root)], ['Raw assets', folder(d.raw)], ['Creative output', folder(d.output)], ['Approved', folder(d.approved)], ['GHL location', acc.ghl?.location_name ?? acc.ghl?.location_id]]));
  if (land.headline || copy.bodies?.length) {
    parts.push(h('Generated copy'));
    if (land.headline) parts.push(`<h3>Landing page</h3>${table([['Eyebrow', land.eyebrow], ['Headline', land.headline], ['Sub', land.sub], ['Proof', land.proof], ['Reassure', land.reassure], ['Button', land.cta], ['Thanks', land.thanks_title ? `${land.thanks_title}\n${land.thanks_body ?? ''}` : land.thanks], ['Status', land.status]])}${list(land.bullets)}${(land.questions ?? []).map((q: Json) => `<p><b>${esc(q.q)}</b> · ${(q.options ?? []).map((o: Json) => esc(typeof o === 'string' ? o : o.label)).join(', ')}</p>`).join('')}`);
    if (copy.bodies?.length) parts.push(`<h3>Ad copy</h3>${copy.bodies.map((t: string, i: number) => `<p><b>Body ${i + 1}</b><br>${nl(t)}</p>`).join('')}<p><b>Headlines</b></p>${list(copy.titles)}${copy.descriptions?.length ? `<p><b>Description</b> ${esc(copy.descriptions[0])}</p>` : ''}`);
  }
  parts.push(h('Onboarding steps'));
  parts.push(`<table style="border-collapse:collapse;width:100%">${steps.map((s) => `<tr><td style="padding:3px 8px 3px 0">${s.status === 'done' ? '✅' : s.status === 'skipped' ? '➖' : '⬜️'}</td><td style="padding:3px 8px 3px 0">${esc(s.title)}</td><td style="padding:3px 0;color:#666">${esc(s.side === 'client' ? 'Client' : 'LeadEngine')}${s.completed_at ? ` · ${esc(when(s.completed_at))}` : ''}</td></tr>`).join('')}</table>`);
  const tx = L.scan?.transcripts ?? {};
  if (Object.keys(tx).length) {
    parts.push(h('Video transcripts'));
    for (const [f, t] of Object.entries(tx)) parts.push(`<p><b>${esc(f)}</b><br>${nl(String(t).slice(0, 3000))}</p>`);
  }
  if (L.scan?.notes) parts.push(`${h('Content notes')}<p>${nl(L.scan.notes)}</p>`);
  return `<html><head><meta charset="utf-8"><title>${esc(acc.name)} · Client profile</title></head><body style="font-family:Arial,sans-serif;font-size:11pt;line-height:1.45">${parts.join('\n')}</body></html>`;
}

/** Rewrite (or create) the client's profile doc. Returns the doc id + url, or null when the client has no Drive yet. */
export async function writeProfileDoc(sb: SB, acc: Json, origin: string): Promise<{ id: string; url: string } | null> {
  const d = (acc.drive ?? {}) as Record<string, string>;
  if (!d.profile && !d.profile_doc) return null;
  const { data: steps } = await sb.from('onboarding_steps').select('key,title,side,status,completed_at,sort').eq('account_id', acc.id).order('sort');
  const html = profileHtml(acc, steps ?? [], origin);
  const token = await googleToken();
  let id = d.profile_doc;
  if (id) {
    const meta = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?fields=mimeType,trashed&supportsAllDrives=true`, { headers: { authorization: `Bearer ${token}` } }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Json | null;
    if (!meta || meta.trashed || meta.mimeType !== 'application/vnd.google-apps.document') id = '';
  }
  if (id) {
    const r = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media&supportsAllDrives=true`, { method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'text/html; charset=UTF-8' }, body: html });
    if (!r.ok) throw new Error(`doc update ${r.status}: ${(await r.text()).slice(0, 200)}`);
  } else {
    const boundary = 'le_doc_' + Math.random().toString(36).slice(2);
    const meta = JSON.stringify({ name: `${acc.name} · Client profile`, mimeType: 'application/vnd.google-apps.document', parents: [d.profile] });
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n${html}\r\n--${boundary}--`;
    const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': `multipart/related; boundary=${boundary}` }, body });
    if (!r.ok) throw new Error(`doc create ${r.status}: ${(await r.text()).slice(0, 200)}`);
    id = ((await r.json()) as Json).id;
    await sb.from('accounts').update({ drive: { ...d, profile_doc: id, profile_doc_url: `https://docs.google.com/document/d/${id}/edit` } }).eq('id', acc.id);
  }
  const url = `https://docs.google.com/document/d/${id}/edit`;
  if (d.profile_doc_url !== url) await sb.from('accounts').update({ drive: { ...d, profile_doc: id, profile_doc_url: url } }).eq('id', acc.id);
  return { id, url };
}
