#!/usr/bin/env node
// Version Convex du script du template (app/scripts/drive-setup.mjs).
// Set up (or complete) the agency's Google Drive tree in a SHARED DRIVE and tell the app where it is (platform_settings.drive).
// Looks first, writes only with --apply.
//
//   node scripts/leadengine/drive-setup.mjs --drive <id> --key <fichier.json>          regarde et affiche le plan. Ne change RIEN.
//   node scripts/leadengine/drive-setup.mjs --drive <id> --key <fichier.json> --apply  applique le plan et l'enregistre dans Convex
//     --root <folderId>            build inside this existing folder of the shared drive instead of its top level
//     --use "02 Clients=<id>"      adopt an existing folder as that structure folder (kept, not renamed); repeatable
//     --new "99 Archive"           make ours beside a look-alike instead of adopting it; repeatable
//     --rename-adopted             also rename adopted folders to the structure names (ids, links and sharing survive)
//     --client "<name>"            add the missing template subfolders inside an existing client folder; repeatable
//     --rewrite-map                refresh an existing Drive map doc (a new one is always filled; an existing one is kept)
//     --no-doc                     no Google Docs at all
//     --json                       the survey and plan as JSON (for Claude)
//     --dry-run                    print the tree only, no Google calls
// --key : le fichier JSON du compte de service (a garder hors du depot). --apply l'ecrit aussi dans l'environnement
// Convex du deploiement de .env.local (GOOGLE_SA_KEY_JSON). Le compte de service doit etre Content manager du drive partage.
// The tree comes from scripts/drive-structure.json; the engine is scripts/drive-core.mjs (same files as the Drive kit's).
// Never deletes, never moves a file. Folders that merely look like ours are questions, not guesses.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseUse, driveIdFrom, parseKey, getToken, client, openDrive, openFolder, survey, plan, apply, report, mapHtml, writeDoc, flatten, appIds } from './drive-core.mjs';

const ICI = dirname(fileURLToPath(import.meta.url));
const RACINE = resolve(ICI, '../..');
const convex = (...a) => execFileSync(process.execPath, [resolve(RACINE, 'node_modules/convex/bin/main.js'), ...a], { cwd: RACINE, encoding: 'utf8' });
const A = parseArgs();
const structure = JSON.parse(readFileSync(resolve(ICI, 'drive-structure.json'), 'utf8'));
const S = flatten(structure);
const fail = (m) => { console.error(`\n${m}\n`); process.exit(1); };

if (A.flags.has('dry-run')) {
  console.log('The structure (existing folders with these names are reused; look-alikes are asked about; nothing is deleted):');
  for (const f of S.folders) console.log('  📁', f.path);
  for (const d of S.docs) console.log('  📄', d.path);
  console.log('\nA real run (--drive <id>) surveys the drive and prints the plan. Nothing is written until --apply.');
  process.exit(0);
}
const driveId = driveIdFrom(A.opts.drive);
if (!driveId) fail('usage: node scripts/leadengine/drive-setup.mjs --drive <sharedDriveId> --key <fichier.json>   (the id in the URL: drive.google.com/drive/folders/<id> when the shared drive is open)');
const fichierCle = A.opts.key || process.env.GOOGLE_SA_KEY_FILE;
if (!fichierCle || !existsSync(fichierCle)) fail('Donne le fichier de cle du compte de service : --key <chemin du .json>');
const raw = readFileSync(fichierCle, 'utf8');
let key; try { key = parseKey(raw); } catch (e) { fail(e.message); }

try {
  const TOKEN = await getToken(key); const g = client(TOKEN);
  const drive = await openDrive(g, driveId, key.client_email);
  const rootId = A.opts.root ? driveIdFrom(A.opts.root) : driveId;
  const root = A.opts.root ? await openFolder(g, driveId, rootId) : null;
  const decisions = { use: Object.fromEntries(A.multi.use.map(parseUse)), fresh: new Set(A.multi.new) };
  const sv = await survey({ g, driveId, rootId, structure, decisions, clients: A.multi.client });
  const pl = plan(sv, { renameAdopted: A.flags.has('rename-adopted'), rewriteMap: A.flags.has('rewrite-map'), noDoc: A.flags.has('no-doc') });
  const applying = A.flags.has('apply');
  if (A.flags.has('json') && !applying) { console.log(JSON.stringify({ drive: { id: drive.id, name: drive.name }, root: root ? { id: root.id, name: root.name } : null, status: sv.status, ids: sv.ids, docs: sv.docs, questions: pl.questions, steps: pl.steps, changes: pl.changes, root_extras: sv.rootExtras, root_files: sv.rootFiles, client_folders: sv.clientFolders, mirrors: sv.mirrors }, null, 2)); process.exit(pl.questions.length ? 2 : 0); }
  console.log(report(sv, pl, { driveName: drive.name, rootName: root?.name, apply: applying }));
  if (!applying) process.exit(pl.questions.length ? 2 : 0);

  const ids = await apply(g, sv, pl);
  for (const s of pl.steps) if (s.done) console.log('  ✓', s.op === 'rename' ? `renamed to "${s.to}"` : s.path);
  const adopted = Object.fromEntries(Object.keys(sv.status).filter((p) => sv.status[p] === 'adopted').map((p) => [p, sv.found[p].name]));
  const mapStep = pl.steps.find((s) => s.path.endsWith('/Drive map') && s.write);
  if (mapStep) { await writeDoc(TOKEN, ids[mapStep.path], mapHtml(structure, ids, { adopted })); console.log('  ✓ Drive map written'); }
  // The app reads platform_settings.drive: drive_id + ids['02 Clients'] + ids['_Client template/00 Client profile/Client profile'] + ids['01 Agency OS/Templates'].
  const value = { drive_id: driveId, root_id: rootId, ids: appIds(ids, S), adopted, set_at: new Date().toISOString() };
  convex('run', 'leadengine/db:ecrire', JSON.stringify({ table: 'platform_settings', op: 'upsert', valeurs: { key: 'drive', value }, filtres: [], conflit: 'key', ignorerDoublons: false }));
  convex('env', 'set', '--force', 'GOOGLE_SA_KEY_JSON', '--from-file', resolve(fichierCle));
  console.log(`\nDrive map saved to the app (platform_settings.drive). New clients get a folder under ${S.clientsPath}.`);
  if (ids['00 Start here/Drive map']) console.log(`Open the Drive map: https://docs.google.com/document/d/${ids['00 Start here/Drive map']}/edit`);
  if (ids[S.clientsPath]) console.log(`Clients go under: https://drive.google.com/drive/folders/${ids[S.clientsPath]}`);
} catch (e) { fail(e.message); }
