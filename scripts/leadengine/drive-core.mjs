// drive-core.mjs: the one Drive engine behind drive-setup.mjs (the Drive kit) and app/scripts/drive-setup.mjs (the system).
// Canonical copy: the Drive kit (drive-kit/drive-core.mjs). The build refuses to package when the two copies differ.
// Node 18+, no dependencies. Google Drive v3 over fetch; the service account signs its own JWT.
//
// How a run works, in order, and why:
//   survey  → read what is already in the drive (or in --root) and match it against structure.json. Reads only.
//   plan    → the exact list of changes: reuse / adopt / create / rename / doc. Still nothing written.
//   apply   → do the plan. Only ever called when the user has said yes to that plan (the CLIs gate it behind --apply).
// Folders that merely LOOK like one of ours ("Clients" → 02 Clients) are never adopted or duplicated by guesswork: they become
// questions, and apply refuses until each is decided with --use (adopt) or --new (create beside it). Nothing is deleted or moved, ever.
import { createSign } from 'node:crypto';

export const FOLDER = 'application/vnd.google-apps.folder';
export const GDOC = 'application/vnd.google-apps.document';

// ---------- arguments ----------
/** --flag, --key value, repeatable --use/--new/--client. `node x.mjs --drive ID --use "02 Clients=ID" --use ... --apply` */
export function parseArgs(argv = process.argv.slice(2), multi = ['use', 'new', 'client']) {
  const o = { flags: new Set(), opts: {}, multi: Object.fromEntries(multi.map((m) => [m, []])), _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { o._.push(a); continue; }
    const k = a.slice(2);
    const hasVal = i + 1 < argv.length && !argv[i + 1].startsWith('--');
    if (multi.includes(k)) { if (!hasVal) throw new Error(`--${k} needs a value`); o.multi[k].push(argv[++i]); }
    else if (hasVal) o.opts[k] = argv[++i];
    else o.flags.add(k);
  }
  return o;
}
/** A Drive id from an id or any Drive URL. */
export const driveIdFrom = (s) => { const m = String(s ?? '').match(/[-\w]{20,}/); return m ? m[0] : String(s ?? '').trim(); };
/** "02 Clients=<id or url>" → ['02 Clients', '<id>'] */
export function parseUse(s) {
  const i = s.lastIndexOf('=');
  if (i < 1) throw new Error(`--use wants "<structure path>=<folder id>", got ${JSON.stringify(s)}`);
  return [s.slice(0, i).trim(), driveIdFrom(s.slice(i + 1))];
}

// ---------- auth + transport ----------
export function parseKey(raw) {
  let key;
  try { key = JSON.parse(raw); } catch { throw new Error('That key is not JSON. Download it again: Google Cloud → IAM & Admin → Service accounts → Keys → Add key → JSON.'); }
  if (!key.client_email || !key.private_key) throw new Error('That JSON is not a service-account key (no client_email / private_key).');
  return key;
}
export async function getToken(key) {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/drive', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const sig = createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }) });
  const j = await r.json();
  if (!j.access_token) throw new Error(`Google would not sign the service account in: ${j.error_description ?? j.error}. Is the Drive API enabled on that Cloud project?`);
  return j.access_token;
}
/** A Drive v3 caller bound to a token. g('/files', { q: {...} }) · g('/files', { method: 'POST', body }) */
export function client(TOKEN) {
  return async function g(path, { method = 'GET', body, q = {} } = {}) {
    const u = new URL(`https://www.googleapis.com/drive/v3${path}`);
    u.searchParams.set('supportsAllDrives', 'true');
    for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
    const r = await fetch(u, { method, headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Drive ${r.status}: ${(j.error && j.error.message) || JSON.stringify(j).slice(0, 200)}`);
    return j;
  };
}
/** Replace a Google Doc's content with HTML (Drive converts it). The doc keeps its id and link. */
export async function writeDoc(TOKEN, docId, html) {
  const u = new URL(`https://www.googleapis.com/upload/drive/v3/files/${docId}`);
  u.searchParams.set('uploadType', 'media'); u.searchParams.set('supportsAllDrives', 'true');
  const r = await fetch(u, { method: 'PATCH', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'text/html' }, body: html });
  if (!r.ok) throw new Error(`Drive map doc: ${r.status} ${(await r.text()).slice(0, 200)}`);
}

// ---------- reads ----------
export async function openDrive(g, driveId, who) {
  try { return await g(`/drives/${driveId}`, { q: { fields: 'id,name' } }); }
  catch (e) { throw new Error(`Cannot open shared drive ${driveId} as ${who}.\nCheck: (1) it is a SHARED drive, not a folder in My Drive; (2) the service-account email above was added to it as Content manager; (3) the id is the one in the URL.\nGoogle said: ${e.message}`); }
}
export async function openFolder(g, driveId, folderId) {
  const f = await g(`/files/${folderId}`, { q: { fields: 'id,name,mimeType,driveId' } });
  if (f.mimeType !== FOLDER) throw new Error(`--root ${folderId} is not a folder.`);
  if (f.driveId && f.driveId !== driveId) throw new Error(`--root ${folderId} ("${f.name}") is not inside shared drive ${driveId}.`);
  return f;
}
/** Every direct child (folders and files), all pages. */
export async function listChildren(g, driveId, parentId) {
  const out = []; let pageToken;
  do {
    const r = await g('/files', { q: { corpora: 'drive', driveId, includeItemsFromAllDrives: 'true', pageSize: '1000', orderBy: 'folder,name', q: `'${parentId}' in parents and trashed = false`, fields: 'nextPageToken,files(id,name,mimeType)', ...(pageToken ? { pageToken } : {}) } });
    out.push(...(r.files || [])); pageToken = r.nextPageToken;
  } while (pageToken);
  return out;
}

// ---------- the structure ----------
/** structure.json → flat list of folders (top + client template, parent-first) and docs, each with path, name, parentPath, also[]. */
export function flatten(structure) {
  const T = '02 Clients/_Client template';
  const mk = (path, f) => ({ path, name: path.split('/').at(-1), parentPath: path.includes('/') ? path.split('/').slice(0, -1).join('/') : null, for: f.for ?? '', also: f.also ?? [] });
  const folders = [...structure.folders.map((f) => mk(f.path, f)), ...structure.client_template.map((f) => mk(`${T}/${f.path}`, f))];
  folders.sort((a, b) => a.path.split('/').length - b.path.split('/').length); // parents before children, stable
  const docs = structure.docs.map((d) => mk(d.path, d));
  return { folders, docs, templatePath: T, clientsPath: '02 Clients', template: structure.client_template.map((f) => mk(f.path, f)) };
}
/** "02 Raw Assets" → "raw assets"; "_Inbox" → "inbox"; "Scripts & Copy" → "scripts and copy" */
export const norm = (s) => String(s).toLowerCase().replace(/^[\d\s._\-–—]+/, '').replace(/&/g, ' and ').replace(/[_\-–—/]+/g, ' ').replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
const sing = (s) => s.replace(/s$/, '');
/** exact: same name (case and spaces aside). like: same words minus the number, a known alias, or singular/plural of either. */
export function match(entry, childName) {
  if (childName.trim().toLowerCase() === entry.name.trim().toLowerCase()) return 'exact';
  const n = norm(childName), e = norm(entry.name);
  if (!n) return null;
  if (n === e || sing(n) === sing(e)) return 'like';
  const also = new Set(entry.also.map(norm));
  if (also.has(n) || also.has(sing(n)) || [...also].some((a) => sing(a) === sing(n))) return 'like';
  return null;
}

// ---------- survey ----------
/**
 * Read the drive and work out, for every structure folder: present (exact name, reused), adopted (--use), fresh (--new), question
 * (looks like ours, undecided), missing (nowhere, will be created), or blocked (its parent is a question). Reads only.
 * decisions = { use: { '02 Clients': '<id>' }, fresh: Set(['99 Archive']) }
 */
export async function survey({ g, driveId, rootId, structure, decisions = { use: {}, fresh: new Set() }, clients = [] }) {
  const S = flatten(structure);
  const ids = {}; const status = {}; const found = {}; const extras = {}; const children = {};
  const kids = async (id) => (children[id] ??= await listChildren(g, driveId, id));
  const resolveIn = async (parentId, entries, prefix = '') => {
    const list = (await kids(parentId)).filter((f) => f.mimeType === FOLDER);
    const taken = new Set();
    for (const en of entries) {
      const key = prefix + en.path;
      if (decisions.use[key]) {
        const f = await g(`/files/${decisions.use[key]}`, { q: { fields: 'id,name,mimeType' } }).catch(() => null);
        if (!f || f.mimeType !== FOLDER) throw new Error(`--use "${key}=${decisions.use[key]}": that id is not a folder I can see.`);
        ids[key] = f.id; status[key] = 'adopted'; found[key] = f; taken.add(f.id); continue;
      }
      const exact = list.find((f) => !taken.has(f.id) && match(en, f.name) === 'exact');
      if (exact) { ids[key] = exact.id; status[key] = 'present'; found[key] = exact; taken.add(exact.id); continue; }
      if (decisions.fresh.has(key)) { status[key] = 'missing'; continue; }
      const like = list.filter((f) => !taken.has(f.id) && match(en, f.name) === 'like');
      if (like.length) { status[key] = 'question'; found[key] = like; for (const f of like) taken.add(f.id); continue; }
      status[key] = 'missing';
    }
    extras[parentId] = list.filter((f) => !taken.has(f.id));
    return list;
  };
  // Top level and the two nested levels of the agency tree, then the client template, parent first.
  const byParent = new Map();
  for (const f of S.folders) { const k = f.parentPath ?? ''; byParent.set(k, [...(byParent.get(k) ?? []), f]); }
  for (const [parentPath, entries] of byParent) {
    const parentId = parentPath === '' ? rootId : ids[parentPath];
    // No parent id yet: either the parent will be created (so will its children) or it is an open question (children wait).
    if (!parentId) { for (const en of entries) status[en.path] = status[parentPath] === 'missing' ? 'missing' : 'blocked'; continue; }
    await resolveIn(parentId, entries);
  }
  // Docs
  const docs = {};
  for (const d of S.docs) {
    const parentId = ids[d.parentPath];
    if (!parentId) { docs[d.path] = { status: status[d.parentPath] === 'missing' ? 'missing' : 'blocked' }; continue; }
    const hit = (await kids(parentId)).find((f) => f.mimeType === GDOC && f.name.trim().toLowerCase() === d.name.toLowerCase());
    docs[d.path] = hit ? { status: 'present', id: hit.id } : { status: 'missing' };
    if (hit) ids[d.path] = hit.id;
  }
  // Existing client folders inside the clients folder (whatever it is called), minus the template.
  let clientFolders = [];
  if (ids[S.clientsPath]) clientFolders = (await kids(ids[S.clientsPath])).filter((f) => f.mimeType === FOLDER && f.id !== ids[S.templatePath] && match({ name: '_Client template', also: S.folders.find((x) => x.path === S.templatePath).also }, f.name) === null);
  // --client <name>: look inside that existing client folder for the template's subfolders.
  const mirrors = {};
  for (const name of clients) {
    const hit = clientFolders.find((f) => f.name.trim().toLowerCase() === name.trim().toLowerCase()) || clientFolders.find((f) => norm(f.name) === norm(name));
    if (!hit) throw new Error(`--client "${name}": no folder with that name under ${S.clientsPath}. There: ${clientFolders.map((f) => f.name).join(', ') || '(none)'}`);
    const prefix = `${S.clientsPath}/${hit.name}/`;
    ids[`${S.clientsPath}/${hit.name}`] = hit.id;
    const tpl = S.template.map((t) => ({ ...t }));
    const byP = new Map(); for (const t of tpl) { const k = t.parentPath ?? ''; byP.set(k, [...(byP.get(k) ?? []), t]); }
    for (const [pp, entries] of byP) {
      const parentId = pp === '' ? hit.id : ids[prefix + pp];
      if (!parentId) { for (const en of entries) status[prefix + en.path] = status[prefix + pp] === 'missing' ? 'missing' : 'blocked'; continue; }
      await resolveIn(parentId, entries, prefix);
    }
    const profDoc = `${prefix}00 Client profile/Client profile`;
    const pid = ids[`${prefix}00 Client profile`];
    if (pid) { const d = (await kids(pid)).find((f) => f.mimeType === GDOC && f.name.trim().toLowerCase() === 'client profile'); docs[profDoc] = d ? { status: 'present', id: d.id } : { status: 'missing' }; if (d) ids[profDoc] = d.id; }
    else docs[profDoc] = { status: status[`${prefix}00 Client profile`] === 'missing' ? 'missing' : 'blocked' };
    mirrors[hit.name] = { id: hit.id, paths: tpl.map((t) => prefix + t.path) };
  }
  const rootKids = await kids(rootId);
  return {
    driveId, rootId, S, ids, status, found, docs, clientFolders, mirrors,
    rootExtras: extras[rootId] ?? [], rootFiles: rootKids.filter((f) => f.mimeType !== FOLDER).length,
    extrasIn: (path) => extras[ids[path]] ?? [],
  };
}

// ---------- plan ----------
/** The survey → ordered steps + open questions. opts: { renameAdopted, rewriteMap, noDoc } */
export function plan(sv, opts = {}) {
  const steps = []; const questions = [];
  const paths = Object.keys(sv.status).sort((a, b) => a.split('/').length - b.split('/').length || Object.keys(sv.status).indexOf(a) - Object.keys(sv.status).indexOf(b));
  for (const p of paths) {
    const st = sv.status[p]; const name = p.split('/').at(-1); const parentPath = p.includes('/') ? p.split('/').slice(0, -1).join('/') : null;
    if (st === 'present') steps.push({ op: 'reuse', path: p, id: sv.ids[p] });
    else if (st === 'adopted') {
      steps.push({ op: 'adopt', path: p, id: sv.ids[p], as: sv.found[p].name });
      if (opts.renameAdopted && sv.found[p].name !== name) steps.push({ op: 'rename', path: p, id: sv.ids[p], from: sv.found[p].name, to: name });
    }
    else if (st === 'missing') steps.push({ op: 'create', path: p, parentPath });
    else if (st === 'question') questions.push({ path: p, candidates: sv.found[p].map((f) => ({ id: f.id, name: f.name })) });
    else if (st === 'blocked') steps.push({ op: 'blocked', path: p, parentPath });
  }
  if (!opts.noDoc) for (const [p, d] of Object.entries(sv.docs)) {
    const parentPath = p.split('/').slice(0, -1).join('/');
    if (d.status === 'present') steps.push({ op: 'doc-keep', path: p, id: d.id, write: !!opts.rewriteMap && p.endsWith('/Drive map') });
    else if (d.status === 'missing') steps.push({ op: 'doc-create', path: p, parentPath, write: p.endsWith('/Drive map') });
    else steps.push({ op: 'blocked', path: p, parentPath });
  }
  return { steps, questions, changes: steps.filter((s) => ['create', 'rename', 'doc-create'].includes(s.op) || (s.op === 'doc-keep' && s.write)).length };
}

// ---------- apply ----------
/** Do the plan, parent-first. Returns the full id map. Refuses when questions are open. */
export async function apply(g, sv, pl) {
  if (pl.questions.length) throw new Error(`Decide these first (--use "<path>=<id>" to adopt, --new "<path>" to create beside it): ${pl.questions.map((q) => q.path).join(' · ')}`);
  const ids = { ...sv.ids };
  for (const s of pl.steps) {
    if (s.op === 'create' || s.op === 'doc-create') {
      const parent = s.parentPath ? ids[s.parentPath] : sv.rootId;
      if (!parent) throw new Error(`No parent for ${s.path}`);
      const name = s.path.split('/').at(-1);
      ids[s.path] = (await g('/files', { method: 'POST', body: { name, mimeType: s.op === 'create' ? FOLDER : GDOC, parents: [parent] }, q: { fields: 'id' } })).id;
      s.done = true;
    } else if (s.op === 'rename') {
      await g(`/files/${s.id}`, { method: 'PATCH', body: { name: s.to }, q: { fields: 'id' } }); s.done = true;
    }
  }
  return ids;
}

// ---------- outputs ----------
/** The app's key scheme: `_Client template/...` instead of `02 Clients/_Client template/...`; everything else by full path. */
export function appIds(ids, S) {
  const out = {};
  for (const [k, v] of Object.entries(ids)) out[k.startsWith(S.templatePath + '/') ? k.replace(S.templatePath + '/', '_Client template/') : k] = v;
  return out;
}
export function mapHtml(structure, ids, { adopted = {} } = {}) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const link = (p) => `https://drive.google.com/drive/folders/${ids[p]}`;
  const label = (p, shown) => adopted[p] && adopted[p] !== shown ? `${shown} (your folder "${adopted[p]}")` : shown;
  const row = (p, shown, why) => `<tr><td style="padding:6px 8px;border:1px solid #ddd;white-space:nowrap">${ids[p] ? `<a href="${link(p)}">${esc(label(p, shown))}</a>` : esc(shown)}</td><td style="padding:6px 8px;border:1px solid #ddd">${esc(why)}</td></tr>`;
  const top = structure.folders.map((f) => row(f.path, f.path, f.for)).join('');
  const client = structure.client_template.map((f) => row(`02 Clients/_Client template/${f.path}`, f.path, f.for)).join('');
  return `<html><body style="font-family:Arial,sans-serif;font-size:11pt;color:#1f1f1f">
<h1>Drive map</h1>
<p>How this Drive is organised, with a link to every folder. Numbers keep the order. Nothing is deleted: finished or churned work goes to 99 Archive.</p>
<h2>The agency</h2>
<table style="border-collapse:collapse;width:100%">${top}</table>
<h2>Inside every client folder</h2>
<p>Each client under 02 Clients is a copy of _Client template. Files move one way: _Inbox → 02 Raw assets → 05 Creative output → 06 Approved.</p>
<table style="border-collapse:collapse;width:100%">${client}</table>
<h2>Rules</h2>
<ol>
<li>One folder per client, named exactly as the client is named in the app or CRM.</li>
<li>The client is shared on 01 Brand and 02 Raw assets only. Never share 02 Clients itself.</li>
<li>A file is in 06 Approved only after the client said yes. Everything else stays in 05.</li>
<li>Keep _Inbox empty: sort uploads into 02 Raw assets the day they arrive.</li>
<li>Reports are Google Docs in 07, named "Client · Month Year".</li>
<li>Never delete. Move to 99 Archive.</li>
</ol>
<p style="color:#5a5a5a;font-size:9pt">Built by drive-setup.mjs on ${new Date().toISOString().slice(0, 10)}. Run it again any time: it surveys first and only adds what is missing, with your say-so.</p>
</body></html>`;
}

/** The survey + plan as text a person (or Claude) reads back. */
export function report(sv, pl, { driveName, rootName, apply: applying = false } = {}) {
  const L = [];
  const by = (st) => Object.keys(sv.status).filter((p) => sv.status[p] === st);
  L.push(`Shared drive: ${driveName ?? sv.driveId}${rootName ? `  ·  looking in folder: ${rootName}` : '  ·  looking at the top level'}`);
  const present = by('present'), adopted = by('adopted'), missing = by('missing'), blocked = by('blocked');
  if (present.length) { L.push('', 'Already there, reused untouched:'); for (const p of present) L.push(`  ✓ ${p}`); }
  if (adopted.length) { L.push('', 'Adopted (your folder, kept as it is, our name for it in brackets):'); for (const p of adopted) L.push(`  ✓ "${sv.found[p].name}"  [${p}]${pl.steps.some((s) => s.op === 'rename' && s.path === p) ? `  → will be renamed to "${p.split('/').at(-1)}"` : ''}`); }
  if (pl.questions.length) {
    L.push('', 'Looks like one of ours. Decide each one: adopt it (--use "<path>=<id>") or make ours beside it (--new "<path>"):');
    for (const q of pl.questions) for (const c of q.candidates) L.push(`  ? "${c.name}"  looks like  ${q.path}      id ${c.id}`);
  }
  if (missing.length) { L.push('', 'Missing, would be created:'); for (const p of missing) L.push(`  + ${p}`); }
  if (blocked.length) L.push('', `Inside an undecided folder, waiting on the decision above: ${blocked.length} folder${blocked.length === 1 ? '' : 's'}`);
  const ex = sv.rootExtras;
  L.push('', `Not part of the structure, left exactly as they are: ${ex.length ? ex.map((f) => `"${f.name}"`).join(', ') : 'no other folders'}${sv.rootFiles ? `, plus ${sv.rootFiles} loose file${sv.rootFiles === 1 ? '' : 's'}` : ''}`);
  if (sv.ids[sv.S.clientsPath]) L.push(`Client folders already inside ${sv.S.clientsPath}: ${sv.clientFolders.length}${sv.clientFolders.length ? ` (${sv.clientFolders.slice(0, 12).map((f) => f.name).join(', ')}${sv.clientFolders.length > 12 ? ', …' : ''}). They stay as they are; --client "<name>" adds any missing subfolders inside one.` : ''}`);
  for (const [name, m] of Object.entries(sv.mirrors)) {
    const st = (p) => sv.status[p]; const c = m.paths.filter((p) => st(p) === 'missing').length, q = m.paths.filter((p) => st(p) === 'question').length, ok = m.paths.filter((p) => st(p) === 'present').length;
    L.push(`Client "${name}": ${ok} subfolder${ok === 1 ? '' : 's'} already right, ${c} to add${q ? `, ${q} to decide` : ''}. Nothing inside it is moved.`);
  }
  for (const [p, d] of Object.entries(sv.docs)) {
    if (!p.endsWith('/Drive map')) continue;
    L.push(d.status === 'present' ? `Drive map doc: exists already${pl.steps.some((s) => s.op === 'doc-keep' && s.write) ? ' and will be rewritten (--rewrite-map)' : ', kept as it is (add --rewrite-map to refresh it)'}` : d.status === 'missing' ? 'Drive map doc: none yet, would be created and filled' : 'Drive map doc: waiting on 00 Start here');
  }
  L.push('', applying ? 'Applying:' : `Plan (${pl.changes} change${pl.changes === 1 ? '' : 's'}; nothing has been touched${pl.questions.length ? '' : '; add --apply to do it'}):`);
  for (const s of pl.steps) {
    if (s.op === 'create') L.push(`  CREATE  ${s.path}`);
    else if (s.op === 'rename') L.push(`  RENAME  "${s.from}" → "${s.to}"`);
    else if (s.op === 'doc-create') L.push(`  DOC     ${s.path}${s.write ? '  (and fill it)' : ''}`);
    else if (s.op === 'doc-keep' && s.write) L.push(`  REWRITE ${s.path}`);
  }
  if (!pl.changes) L.push('  nothing to do');
  if (pl.questions.length) L.push('', `${pl.questions.length} decision${pl.questions.length === 1 ? '' : 's'} needed before --apply will run.`);
  return L.join('\n');
}
