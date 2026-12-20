// Google Drive via the service account (no googleapis dependency: a signed JWT swapped for an access token, then REST).
// GOOGLE_SA_KEY_JSON = the service-account key file contents. The account is a Content Manager on the "Lead Engine"
// shared drive; every call passes supportsAllDrives so shared-drive items behave like normal files.
import { createSign } from 'node:crypto';

type Key = { client_email: string; private_key: string; token_uri?: string };
let cached: { token: string; exp: number } | null = null;

export async function googleToken(scope = 'https://www.googleapis.com/auth/drive'): Promise<string> {
  if (cached && cached.exp > Date.now() + 60000) return cached.token;
  const raw = process.env.GOOGLE_SA_KEY_JSON;
  if (!raw) throw new Error('GOOGLE_SA_KEY_JSON not set');
  const key = JSON.parse(raw) as Key;
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: key.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const sig = createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  const j = (await res.json()) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!j.access_token) throw new Error(`google token: ${j.error_description ?? j.error ?? res.status}`);
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return cached.token;
}

const DRIVE = 'https://www.googleapis.com/drive/v3';
export type DriveFile = { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; webViewLink?: string; thumbnailLink?: string; iconLink?: string };

async function g<T>(path: string, init?: RequestInit & { q?: Record<string, string> }): Promise<T> {
  const token = await googleToken();
  const url = new URL(path.startsWith('http') ? path : `${DRIVE}${path}`);
  url.searchParams.set('supportsAllDrives', 'true');
  for (const [k, v] of Object.entries(init?.q ?? {})) url.searchParams.set(k, v);
  const res = await fetch(url, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  if (!res.ok) throw new Error(`drive ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (res.status === 204 ? ({} as T) : ((await res.json()) as T));
}

export const FOLDER = 'application/vnd.google-apps.folder';
export const GDOC = 'application/vnd.google-apps.document';

export async function listFolder(folderId: string, driveId: string): Promise<DriveFile[]> {
  const r = await g<{ files: DriveFile[] }>('/files', {
    q: { corpora: 'drive', driveId, includeItemsFromAllDrives: 'true', q: `'${folderId}' in parents and trashed = false`, orderBy: 'folder,name', pageSize: '200', fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink,thumbnailLink,iconLink)' },
  });
  return r.files ?? [];
}

export async function ensureFolder(parentId: string, driveId: string, name: string, mimeType = FOLDER): Promise<string> {
  const existing = (await listFolder(parentId, driveId)).find((f) => f.name === name && f.mimeType === mimeType);
  if (existing) return existing.id;
  const r = await g<{ id: string }>('/files', { method: 'POST', body: JSON.stringify({ name, mimeType, parents: [parentId] }), q: { fields: 'id' } });
  return r.id;
}

export async function copyFile(fileId: string, parentId: string, name: string): Promise<string> {
  const r = await g<{ id: string }>(`/files/${fileId}/copy`, { method: 'POST', body: JSON.stringify({ name, parents: [parentId] }), q: { fields: 'id' } });
  return r.id;
}

/** Start a resumable upload into a folder; the browser PUTs the bytes straight to Google using the returned URL. */
export async function uploadSession(parentId: string, name: string, mimeType: string, size: number, origin: string): Promise<string> {
  const token = await googleToken();
  const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mimeType, 'X-Upload-Content-Length': String(size), Origin: origin },
    body: JSON.stringify({ name, parents: [parentId] }),
  });
  const loc = res.headers.get('location');
  if (!res.ok || !loc) throw new Error(`upload session ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return loc;
}

/** The bytes of a Drive file (images and videos for the Meta upload). */
export async function downloadFile(fileId: string): Promise<{ bytes: Buffer; mime: string }> {
  const token = await googleToken();
  const res = await fetch(`${DRIVE}/files/${fileId}?alt=media&supportsAllDrives=true`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`drive download ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return { bytes: Buffer.from(await res.arrayBuffer()), mime: res.headers.get('content-type') ?? 'application/octet-stream' };
}

/** Move a file between folders (approve = 05 Creative output → 06 Approved, and back). */
export async function moveFile(fileId: string, fromFolderId: string, toFolderId: string): Promise<void> {
  await g(`/files/${fileId}`, { method: 'PATCH', body: JSON.stringify({}), q: { addParents: toFolderId, removeParents: fromFolderId, fields: 'id,parents' } });
}

/** One file's metadata. */
export async function fileMeta(fileId: string): Promise<DriveFile & { parents?: string[] }> {
  return g(`/files/${fileId}`, { q: { fields: 'id,name,mimeType,size,modifiedTime,webViewLink,thumbnailLink,parents' } });
}

/** Move a file or folder to the shared drive's bin (Google keeps it 30 days; restore from the Drive UI). */
export async function trashFile(fileId: string): Promise<void> {
  await g(`/files/${fileId}`, { method: 'PATCH', body: JSON.stringify({ trashed: true }), q: { fields: 'id' } });
}

/** Share a file or folder with one person. `notify` sends Google's email with the link (required when the address has no Google account yet). */
export async function shareWithEmail(fileId: string, email: string, role: 'reader' | 'writer' | 'commenter' = 'writer', opts: { notify?: boolean; message?: string } = {}): Promise<void> {
  const q: Record<string, string> = { sendNotificationEmail: opts.notify ? 'true' : 'false' };
  if (opts.notify && opts.message) q.emailMessage = opts.message;
  await g(`/files/${fileId}/permissions`, { method: 'POST', body: JSON.stringify({ type: 'user', role, emailAddress: email }), q });
}

/** The per-client tree from the Miro board. Returns the ids the app stores on the account. */
export async function createClientFolders(opts: { driveId: string; clientsFolderId: string; templateProfileDocId?: string; clientName: string }): Promise<Record<string, string>> {
  const { driveId, clientsFolderId, templateProfileDocId, clientName } = opts;
  const root = await ensureFolder(clientsFolderId, driveId, clientName);
  const names: Array<[string, string]> = [
    ['profile', '00 Client profile'], ['brand', '01 Brand'], ['raw', '02 Raw assets'], ['research', '03 Research'],
    ['scripts', '04 Scripts & copy'], ['output', '05 Creative output'], ['approved', '06 Approved'], ['reports', '07 Reports & learnings'],
  ];
  const ids: Record<string, string> = { root };
  await Promise.all(names.map(async ([key, name]) => { ids[key] = await ensureFolder(root, driveId, name); }));
  ids.inbox = await ensureFolder(ids.raw, driveId, '_Inbox');
  const existingDoc = (await listFolder(ids.profile, driveId)).find((f) => f.mimeType === GDOC);
  ids.profile_doc = existingDoc ? existingDoc.id : templateProfileDocId ? await copyFile(templateProfileDocId, ids.profile, `${clientName} · Client profile`) : await ensureFolder(ids.profile, driveId, `${clientName} · Client profile`, GDOC);
  return ids;
}
