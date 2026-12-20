// Transactional email through Resend (https://resend.com). Nothing is sent until RESEND_API_KEY is set on Vercel; every send
// returns { ok:false, error:'no RESEND_API_KEY' } until then so callers can note it and carry on. RESEND_FROM defaults to the
// agency address from api/_offer.ts (the domain must be verified in Resend first).
import { AGENCY } from './_offer.js';
const FROM = process.env.RESEND_FROM ?? `${AGENCY.name} <${AGENCY.email}>`;

export async function sendEmail(msg: { to: string | string[]; subject: string; html: string; text?: string; replyTo?: string }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, error: 'no RESEND_API_KEY' };
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: Array.isArray(msg.to) ? msg.to : [msg.to], subject: msg.subject, html: msg.html, text: msg.text, reply_to: msg.replyTo }),
    });
    const j = (await r.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (!r.ok || !j.id) return { ok: false, error: j.message ?? j.name ?? `resend ${r.status}` };
    return { ok: true, id: j.id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

/** The one email a new client gets: their portal and their folder are ready. Plain, branded, two buttons. */
export function welcomeEmail(o: { first: string; business: string; portalUrl: string; driveUrl: string | null; resumeUrl: string; whatsapp?: string | null }) {
  const btn = (href: string, label: string, dark = true) =>
    `<a href="${href}" style="display:inline-block;padding:14px 22px;border-radius:12px;background:${dark ? AGENCY.colours.ink : '#ffffff'};color:${dark ? '#ffffff' : AGENCY.colours.ink};border:1px solid ${dark ? AGENCY.colours.ink : '#d6d3d1'};font-weight:700;font-size:15px;text-decoration:none;margin:0 8px 8px 0">${label}</a>`;
  const html = `<!doctype html><html><body style="margin:0;background:${AGENCY.colours.page};font-family:Inter,-apple-system,Segoe UI,Roboto,sans-serif;color:${AGENCY.colours.ink}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:20px;border:1px solid #e7e5e4" cellpadding="0" cellspacing="0"><tr><td style="padding:32px">
<p style="margin:0 0 18px;font-family:ui-monospace,Menlo,monospace;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:${AGENCY.colours.accent}">${esc(AGENCY.name)}</p>
<h1 style="margin:0 0 10px;font-size:26px;line-height:1.15;letter-spacing:-.01em">Your portal is ready, ${esc(o.first)}.</h1>
<p style="margin:0 0 22px;font-size:15px;line-height:1.55;color:#57534e">Every enquiry for ${esc(o.business)} lands in one place: who they are, what they want, where they are in the diary. Sign in with this email address, no password needed.</p>
<p style="margin:0 0 26px">${btn(o.portalUrl, 'Open your portal')}${o.driveUrl ? btn(o.driveUrl, 'Open your Drive folder', false) : ''}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #f5f5f4"><tr><td style="padding:20px 0 0">
<p style="margin:0 0 8px;font-size:14px;line-height:1.55"><strong>1. Add your photos and videos.</strong> Real jobs, your team, your van, your place. Phone footage is perfect. As many as you can. ${o.driveUrl ? 'Your folder is shared with this email with edit access.' : ''}</p>
<p style="margin:0 0 8px;font-size:14px;line-height:1.55"><strong>2. We build.</strong> Your ads and your funnel come from what you told us. Live within 24 hours of go-ahead.</p>
<p style="margin:0;font-size:14px;line-height:1.55"><strong>3. Anything to add?</strong> <a href="${o.resumeUrl}" style="color:${AGENCY.colours.ink}">Your onboarding link</a> stays open. Change an answer any time.</p>
</td></tr></table>
</td></tr></table>
<p style="max-width:560px;margin:16px 0 0;font-size:12px;line-height:1.5;color:#a8a29e">${esc(AGENCY.name)} · ${esc(AGENCY.description)}${o.whatsapp ? ` Questions? WhatsApp us on ${esc(o.whatsapp)}.` : ''}</p>
</td></tr></table></body></html>`;
  const text = `Your portal is ready, ${o.first}.\n\nSign in with this email address, no password needed: ${o.portalUrl}\n${o.driveUrl ? `Your Drive folder (edit access): ${o.driveUrl}\n` : ''}\n1. Add your photos and videos to your folder. Phone footage is perfect.\n2. We build your ads and funnel from what you told us.\n3. Your onboarding link stays open: ${o.resumeUrl}\n\n${AGENCY.name}`;
  return { subject: `Your ${AGENCY.name} portal is ready, ${o.first}`, html, text };
}

/** Internal nudge to the team when a client signs themselves up. */
export function signupNotice(o: { business: string; contact: string; email: string; phone: string; trade: string; manageUrl: string }) {
  const html = `<div style="font-family:Inter,-apple-system,sans-serif;color:#201E1F;font-size:15px;line-height:1.5"><p style="margin:0 0 6px;font-family:ui-monospace,monospace;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#FF3102">New client</p><h2 style="margin:0 0 12px">${esc(o.business)}</h2><p style="margin:0 0 4px">${esc(o.contact)} · ${esc(o.trade)}</p><p style="margin:0 0 16px;color:#57534e">${esc(o.email)} · ${esc(o.phone)}</p><p><a href="${o.manageUrl}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#201E1F;color:#fff;text-decoration:none;font-weight:700">Open in the app</a></p></div>`;
  return { subject: `New client: ${o.business}`, html, text: `New client: ${o.business}\n${o.contact} · ${o.trade}\n${o.email} · ${o.phone}\n${o.manageUrl}` };
}
