// Files for one client. POST { accountId, action: "list", key }  → files in that folder (key: root|brand|raw|inbox|research|scripts|output|approved|reports)
// POST { accountId, action: "upload", key, name, type, size } → a resumable upload URL the browser PUTs the file to.
import type { VercelRequest, VercelResponse } from './vercel.js';
import { admin, audit, authorise, body, canAccess } from './_shared.js';
import { listFolder, uploadSession } from './_google.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const auth = await authorise(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
  const b = body(req);
  const accountId = String(b.accountId ?? '');
  if (!canAccess(auth, accountId)) return res.status(403).json({ ok: false, error: 'No access to this client' });
  const sb = admin();
  const { data: acc } = await sb.from('accounts').select('id,name,drive').eq('id', accountId).maybeSingle();
  const drive = (acc?.drive ?? {}) as Record<string, string>;
  const key = String(b.key ?? 'root');
  const folderId = drive[key];
  if (!folderId || !drive.drive_id) return res.status(409).json({ ok: false, error: 'Drive folders not created yet' });
  try {
    if (b.action === 'list') {
      const files = await listFolder(folderId, drive.drive_id);
      return res.status(200).json({ ok: true, files, folderUrl: `https://drive.google.com/drive/folders/${folderId}` });
    }
    if (b.action === 'upload') {
      // Client users may only upload into the Inbox and Brand folders; staff anywhere.
      if (!auth.isStaff && !['inbox', 'brand'].includes(key)) return res.status(403).json({ ok: false, error: 'Upload to Inbox or Brand' });
      const origin = String(req.headers.origin ?? '');
      const url = await uploadSession(folderId, String(b.name ?? 'upload'), String(b.type ?? 'application/octet-stream'), Number(b.size ?? 0), origin);
      await audit(sb, { account_id: accountId, actor_id: auth.memberId, actor_email: auth.email, action: 'file.upload', entity: 'drive', entity_id: key, data: { name: b.name, size: b.size } });
      return res.status(200).json({ ok: true, url });
    }
    return res.status(400).json({ ok: false, error: 'Unknown action' });
  } catch (e) {
    return res.status(500).json({ ok: false, error: (e as Error).message });
  }
}
