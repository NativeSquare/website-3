// The Library (Sam, 9 Dec 2026: "really, really simple. Click into a template, give it a name. It saves into a Google Drive folder").
// A card per template: a real preview, the kind, the name, one line. Open one: rename it, open its Drive folder, open the
// example, drop a file in, retire it. Everything Claude needs to rebuild from it (source, recipe, tags, notes) is tucked under
// "Details for Claude". In chat: "store this as a template" (Claude asks for the name), "we don't like that one any more".
// Table templates (migration 0014 + 0016 for the Drive folder).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { reloadTemplates, templateApi, toast, useStore } from '../lib/store';
import { TEMPLATE_KIND, TEMPLATE_KINDS, type Template, type TemplateKind } from '../lib/types';
import { relTime } from '../lib/format';
import { Card, Empty, Icon, Pill, Sheet, btn, input } from './ui';

type Row = Template & { used_by?: number };

export default function LibraryPage() {
  const { templates, accounts } = useStore();
  const [kind, setKind] = useState<TemplateKind | 'all'>('all');
  const [retired, setRetired] = useState(false);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => { void reloadTemplates(); }, []);
  const rows = templates as Row[];
  const shown = useMemo(() => rows.filter((t) => (retired ? t.status === 'retired' : t.status === 'active') && (kind === 'all' || t.kind === kind) && (!q.trim() || `${t.name} ${t.summary ?? ''} ${t.tags.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()))), [rows, retired, kind, q]);
  const counts = useMemo(() => { const c: Record<string, number> = {}; for (const t of rows) if (t.status === (retired ? 'retired' : 'active')) c[t.kind] = (c[t.kind] ?? 0) + 1; return c; }, [rows, retired]);
  const clientName = (id: string | null) => (id ? accounts.find((a) => a.id === id)?.name ?? null : null);
  const retiredCount = rows.filter((t) => t.status === 'retired').length;
  const selected = open ? rows.find((x) => x.id === open) ?? null : null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="display text-2xl">Library</h1>
          <p className="text-xs text-stone-500">What Claude builds from. Each template has its own Drive folder. In chat: "store this as a template" · "we don't like that one any more".</p>
        </div>
        <button onClick={() => setAdding(true)} className={btn.primary}><Icon name="plus" className="h-4 w-4" /> Add a template</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg bg-stone-100 p-1">
          <button onClick={() => setKind('all')} className={`rounded-md px-2.5 py-1 text-xs font-semibold ${kind === 'all' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'}`}>All · {Object.values(counts).reduce((x, y) => x + y, 0)}</button>
          {TEMPLATE_KINDS.filter((k) => k !== 'other' || counts.other).map((k) => (
            <button key={k} onClick={() => setKind(k)} className={`rounded-md px-2.5 py-1 text-xs font-semibold ${kind === k ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'}`}>{TEMPLATE_KIND[k].plural}{counts[k] ? ` · ${counts[k]}` : ''}</button>
          ))}
        </div>
        <input className={`${input} max-w-xs`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" />
        {retiredCount > 0 && <button onClick={() => setRetired((v) => !v)} className={`${btn.ghost} ml-auto`}>{retired ? 'Show active' : `Retired · ${retiredCount}`}</button>}
      </div>
      {!shown.length ? (
        <Card className="p-8">
          <Empty>
            {retired ? 'Nothing retired yet.' : rows.length ? 'Nothing matches.' : <>Empty for now. When Claude builds a page or an ad you like, say <b>"store this as a template"</b> and give it a name. It lands here with its own Drive folder, and Claude reads this list before building for the next client.</>}
          </Empty>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((t) => <TemplateCard key={t.id} t={t} from={clientName(t.from_account_id)} onOpen={() => setOpen(t.id)} />)}
        </div>
      )}
      {selected && <TemplateSheet t={selected} from={clientName(selected.from_account_id)} onClose={() => setOpen(null)} />}
      {adding && <AddSheet onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); setOpen(id); }} />}
    </div>
  );
}

/** A real look at the thing: the live page scaled down for a landing template, the thumbnail for an ad, a plain card otherwise. */
function Preview({ t, big }: { t: Row; big?: boolean }) {
  const h = big ? 'h-72' : 'h-44';
  const pageUrl = t.kind === 'landing' && t.preview_url && /^https?:\/\//.test(t.preview_url) ? t.preview_url : null;
  if (pageUrl) {
    const scale = big ? 0.5 : 0.25;
    return (
      <div className={`${h} relative w-full overflow-hidden bg-stone-100`}>
        <iframe src={pageUrl} title={t.name} loading="lazy" tabIndex={-1} aria-hidden sandbox="allow-scripts allow-same-origin" className="pointer-events-none absolute left-0 top-0 origin-top-left border-0" style={{ width: `${100 / scale}%`, height: `${100 / scale}%`, transform: `scale(${scale})` }} />
      </div>
    );
  }
  if (t.preview) return <img src={t.preview} alt="" className={`${h} w-full object-cover`} />;
  const l = (t.spec as { landing?: { headline?: string; eyebrow?: string } }).landing;
  return (
    <div className={`${h} flex w-full flex-col items-center justify-center gap-1 bg-stone-50 px-6 text-center`}>
      <Icon name={t.kind === 'video' ? 'megaphone' : t.kind === 'copy' ? 'file' : t.kind === 'static' ? 'spark' : 'layers'} className="h-7 w-7 text-stone-300" />
      {l?.headline ? <p className="line-clamp-2 text-xs font-semibold text-stone-500">{l.headline}</p> : <p className="text-[11px] text-stone-400">No preview yet</p>}
    </div>
  );
}

function TemplateCard({ t, from, onOpen }: { t: Row; from: string | null; onOpen: () => void }) {
  const k = TEMPLATE_KIND[t.kind] ?? TEMPLATE_KIND.other;
  return (
    <button onClick={onOpen} className={`overflow-hidden rounded-2xl bg-white text-left shadow-sm ring-1 ring-stone-200 transition hover:shadow-md ${t.status === 'retired' ? 'opacity-70' : ''}`}>
      <Preview t={t} />
      <div className="space-y-1 p-3.5">
        <div className="flex items-center gap-2">
          <Pill cls={k.pill}>{k.label}</Pill>
          {t.status === 'retired' && <Pill cls="bg-red-50 text-red-700 ring-red-200">Retired</Pill>}
          {t.drive_url && <Icon name="folder" className="ml-auto h-3.5 w-3.5 text-stone-300" />}
        </div>
        <p className="truncate text-sm font-semibold text-stone-900">{t.name}</p>
        {t.summary && <p className="line-clamp-2 text-xs text-stone-500">{t.summary}</p>}
        <p className="truncate text-[11px] text-stone-400">{[from ? `From ${from}` : null, t.used_by ? `used by ${t.used_by} client${t.used_by === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ') || relTime(t.created_at)}</p>
      </div>
    </button>
  );
}

/** Send a file into the template's Drive folder: the API opens a resumable upload, the browser PUTs the bytes straight to Google. */
async function uploadToTemplate(t: Row, file: File): Promise<void> {
  const r = await templateApi<{ url?: string }>({ action: 'template_upload', id: t.id, name: file.name, type: file.type || 'application/octet-stream', size: file.size }, { quiet: true });
  if (!r.ok || !r.url) throw new Error(r.error ?? 'Could not start the upload');
  const put = await fetch(r.url, { method: 'PUT', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file });
  if (!put.ok) throw new Error(`Upload failed (${put.status})`);
}
/** A small JPEG of an image file for the card (kept under the API's size cap). */
async function thumbOf(file: File): Promise<string | null> {
  if (!/^image\//.test(file.type)) return null;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const w = 480, h = Math.round((img.height / img.width) * w);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d')?.drawImage(img, 0, 0, w, h);
    const out = c.toDataURL('image/jpeg', 0.72);
    return out.length < 150000 ? out : c.toDataURL('image/jpeg', 0.45);
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

function FileDrop({ t, onDone }: { t: Row; onDone: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const go = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const f of Array.from(files)) {
      setBusy(f.name);
      try {
        await uploadToTemplate(t, f);
        const preview = !t.preview && !t.preview_url ? await thumbOf(f) : null;
        if (preview) await templateApi({ action: 'template_save', id: t.id, preview }, { quiet: true });
      } catch (e) { toast((e as Error).message); }
    }
    setBusy(null);
    toast(`${files.length === 1 ? files[0].name : `${files.length} files`} in the Drive folder`);
    onDone();
  };
  return (
    <>
      <input ref={ref} type="file" multiple className="hidden" onChange={(e) => void go(e.target.files)} />
      <button onClick={() => ref.current?.click()} disabled={!!busy} className={btn.secondary}><Icon name="upload" className="h-4 w-4" /> {busy ? `Uploading ${busy}…` : 'Add a file'}</button>
    </>
  );
}

function SpecView({ t }: { t: Row }) {
  const spec = t.spec as Record<string, unknown>;
  const l = spec.landing as { eyebrow?: string; headline?: string; headline_accent?: string; sub?: string; bullets?: string[]; cta?: string; questions?: { q: string; options: { label: string; emoji?: string }[] }[]; reassure?: string } | undefined;
  const [raw, setRaw] = useState(false);
  if (!Object.keys(spec).length) return <p className="text-xs text-stone-400">No recipe stored: Claude works from the source and the Drive folder.</p>;
  if (raw || !l) return (
    <div>
      {l && <button onClick={() => setRaw(false)} className={`${btn.ghost} mb-1`}>Readable</button>}
      <pre className="max-h-64 overflow-auto rounded-lg bg-stone-50 p-3 text-[11px] leading-relaxed text-stone-700">{JSON.stringify(spec, null, 2)}</pre>
    </div>
  );
  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex items-center justify-between"><p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">Page recipe</p><button onClick={() => setRaw(true)} className={btn.ghost}>JSON</button></div>
      {l.eyebrow && <p className="text-xs text-stone-500">{l.eyebrow}</p>}
      <p className="font-semibold text-stone-900">{l.headline}</p>
      {l.sub && <p className="text-stone-600">{l.sub}</p>}
      {!!l.bullets?.length && <ul className="list-disc pl-5 text-stone-700">{l.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>}
      {!!l.questions?.length && <div className="space-y-1">{l.questions.map((qq, i) => <p key={i} className="text-xs text-stone-700"><span className="font-semibold">{qq.q}</span>: {qq.options.map((o) => `${o.emoji ? `${o.emoji} ` : ''}${o.label}`).join(', ')}</p>)}</div>}
      <p className="text-xs text-stone-500">{[l.cta ? `Button: ${l.cta}` : null, (spec.addons as string[] | undefined)?.length ? `Add-ons: ${(spec.addons as string[]).join(' + ')}` : null].filter(Boolean).join(' · ')}</p>
    </div>
  );
}

function TemplateSheet({ t, from, onClose }: { t: Row; from: string | null; onClose: () => void }) {
  const [name, setName] = useState(t.name);
  const [summary, setSummary] = useState(t.summary ?? '');
  const [tags, setTags] = useState(t.tags.join(', '));
  const [notes, setNotes] = useState(t.notes ?? '');
  const [source, setSource] = useState(t.source ?? '');
  const [busy, setBusy] = useState(false);
  const dirty = name !== t.name || summary !== (t.summary ?? '') || tags !== t.tags.join(', ') || notes !== (t.notes ?? '') || source !== (t.source ?? '');
  const save = async () => { setBusy(true); await templateApi({ action: 'template_save', id: t.id, name, summary, tags, notes, source }); setBusy(false); };
  const retire = async () => {
    const why = window.prompt(`Why are we retiring "${t.name}"? Claude reads this so it does not make the same thing again.`, t.verdict ?? '');
    if (why === null) return;
    setBusy(true); await templateApi({ action: 'template_status', id: t.id, status: 'retired', verdict: why }); setBusy(false); onClose();
  };
  const restore = async () => { setBusy(true); await templateApi({ action: 'template_status', id: t.id, status: 'active' }); setBusy(false); };
  const makeFolder = async () => { setBusy(true); await templateApi({ action: 'template_drive', id: t.id }); setBusy(false); };
  const k = TEMPLATE_KIND[t.kind] ?? TEMPLATE_KIND.other;
  return (
    <Sheet title={<span className="flex items-center gap-2"><Pill cls={k.pill}>{k.label}</Pill>{t.status === 'retired' && <Pill cls="bg-red-50 text-red-700 ring-red-200">Retired</Pill>}<span className="truncate">{t.name}</span></span>} onClose={onClose} wide
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          {t.status === 'active' ? <button onClick={() => void retire()} disabled={busy} className={`${btn.secondary} text-red-700`}>We don't like this one any more</button> : <button onClick={() => void restore()} disabled={busy} className={btn.secondary}>Bring it back</button>}
          <div className="flex gap-2"><button onClick={onClose} className={btn.secondary}>Close</button><button onClick={() => void save()} disabled={busy || !dirty || !name.trim()} className={btn.dark}>{busy ? 'Saving…' : 'Save'}</button></div>
        </div>
      }>
      <div className="space-y-4">
        <div className="overflow-hidden rounded-xl ring-1 ring-stone-200"><Preview t={t} big /></div>
        {t.status === 'retired' && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800"><b>Retired{t.retired_at ? ` ${relTime(t.retired_at)}` : ''}{t.retired_by ? ` by ${t.retired_by}` : ''}.</b> {t.verdict || 'No reason given.'}</p>}
        <input className={`${input} text-base font-semibold`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
        <input className={input} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="One line: what it is and when to use it" />
        <div className="flex flex-wrap items-center gap-2">
          {t.drive_url ? (
            <a href={t.drive_url} target="_blank" rel="noreferrer" className={btn.secondary}><Icon name="folder" className="h-4 w-4" /> Open in Drive ↗</a>
          ) : (
            <button onClick={() => void makeFolder()} disabled={busy} className={btn.secondary} title="Needs Drive set up (Settings → Connections)"><Icon name="folder" className="h-4 w-4" /> Make its Drive folder</button>
          )}
          {t.preview_url && <a href={t.preview_url} target="_blank" rel="noreferrer" className={btn.secondary}><Icon name="external" className="h-4 w-4" /> Open example ↗</a>}
          <FileDrop t={t} onDone={() => void reloadTemplates()} />
          <span className="ml-auto text-[11px] text-stone-400">{[from ? `From ${from}` : null, `Added ${relTime(t.created_at)}`, t.used_by ? `used by ${t.used_by}` : null].filter(Boolean).join(' · ')}</span>
        </div>
        <details className="rounded-xl border border-stone-200">
          <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-stone-600">Details for Claude</summary>
          <div className="space-y-3 border-t border-stone-100 p-3">
            <Field label="Source · where the code or file is">
              <div className="flex gap-2"><input className={`${input} font-mono text-xs`} value={source} onChange={(e) => setSource(e.target.value)} placeholder="a path in this folder, or a Drive link" />{source && <button onClick={() => { void navigator.clipboard?.writeText(source); }} className={btn.secondary}>Copy</button>}</div>
            </Field>
            <Field label="Tags"><input className={input} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="gym, pt, scheduling" /></Field>
            <Field label="Notes · what to keep, what to change next time"><textarea className={`${input} min-h-[56px]`} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <SpecView t={t} />
          </div>
        </details>
      </div>
    </Sheet>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-[11px] font-semibold uppercase tracking-wide text-stone-400">{label}<div className="mt-1 normal-case tracking-normal">{children}</div></label>;
}

function AddSheet({ onClose, onAdded }: { onClose: () => void; onAdded: (id: string) => void }) {
  const [kind, setKind] = useState<TemplateKind>('landing');
  const [name, setName] = useState('');
  const [summary, setSummary] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const save = async () => {
    setBusy('Saving…');
    const r = await templateApi<{ template?: Row }>({ action: 'template_save', kind, name, summary, preview_url: previewUrl }, { quiet: true });
    if (!r.ok || !r.template) { setBusy(null); toast(r.error ?? 'Could not save'); return; }
    const t = r.template;
    for (const f of files) {
      setBusy(`Uploading ${f.name}…`);
      try {
        await uploadToTemplate(t, f);
        const preview = !previewUrl ? await thumbOf(f) : null;
        if (preview) await templateApi({ action: 'template_save', id: t.id, preview }, { quiet: true });
      } catch (e) { toast(`${f.name}: ${(e as Error).message}`); }
    }
    await reloadTemplates();
    setBusy(null);
    toast(`${t.name} saved to the Library`);
    onAdded(t.id);
  };
  return (
    <Sheet title="Add a template" onClose={onClose} footer={<div className="flex justify-end gap-2"><button onClick={onClose} className={btn.secondary}>Cancel</button><button onClick={() => void save()} disabled={!!busy || !name.trim()} className={btn.dark}>{busy ?? 'Add'}</button></div>}>
      <div className="space-y-3">
        <p className="text-xs text-stone-500">Usually Claude does this from chat ("store this as a template"). Use this to add something that already exists: name it, drop the file in, done.</p>
        <div className="flex flex-wrap gap-1.5">{TEMPLATE_KINDS.map((k) => <button key={k} onClick={() => setKind(k)} className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${kind === k ? 'bg-stone-900 text-white ring-stone-900' : 'ring-stone-200 text-stone-600 hover:ring-stone-400'}`}>{TEMPLATE_KIND[k].label}</button>)}</div>
        <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (e.g. Gym · 7-day pass · quiz page)" autoFocus />
        <input className={input} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="One line: what it is and when to use it" />
        {kind === 'landing' && <input className={input} value={previewUrl} onChange={(e) => setPreviewUrl(e.target.value)} placeholder="Live example URL (shows as the preview)" />}
        <label className="block">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">Files for its Drive folder (optional)</span>
          <input type="file" multiple className="mt-1 block w-full text-xs text-stone-600 file:mr-3 file:rounded-lg file:border-0 file:bg-stone-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-stone-700" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
          {files.length > 0 && <p className="mt-1 text-[11px] text-stone-500">{files.map((f) => f.name).join(', ')}</p>}
        </label>
      </div>
    </Sheet>
  );
}
