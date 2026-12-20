import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { toast, useStore } from '../lib/store';
import { Card, Empty, Icon, Label, Pill, Sheet, btn, input } from './ui';

export type Sop = { id: string; title: string; category: string; summary: string | null; url: string | null; updated_at: string };

const SUGGESTED = ['Creative', 'Onboarding', 'Ads', 'Sales', 'CRM', 'General'];
const blank = { title: '', category: 'General', summary: '', url: '' };

/** SOPs: how we do things, one row per doc. Staff only (table `sops`, migration 0009). The doc itself lives where it was written
 *  (Google Doc, Loom…); this page is the one place to find it. */
export default function SopsPage() {
  const { me } = useStore();
  const [rows, setRows] = useState<Sop[] | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [editing, setEditing] = useState<(typeof blank & { id?: string }) | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const { data, error } = await supabase().from('sops').select('id,title,category,summary,url,updated_at').order('category').order('title');
    if (error) toast(error.message);
    setRows((data as Sop[] | null) ?? []);
  };
  useEffect(() => { void load(); }, []);

  const cats = useMemo(() => Array.from(new Set((rows ?? []).map((r) => r.category))).sort(), [rows]);
  const shown = (rows ?? []).filter((r) => (!cat || r.category === cat) && (!q.trim() || `${r.title} ${r.summary ?? ''} ${r.category}`.toLowerCase().includes(q.trim().toLowerCase())));

  const save = async () => {
    if (!editing || !editing.title.trim()) return;
    setBusy(true);
    const url = editing.url.trim();
    const row = { title: editing.title.trim(), category: editing.category.trim() || 'General', summary: editing.summary.trim() || null, url: url ? (/^https?:\/\//i.test(url) ? url : `https://${url}`) : null };
    const { error } = editing.id ? await supabase().from('sops').update(row).eq('id', editing.id) : await supabase().from('sops').insert({ ...row, created_by: me?.id ?? null });
    setBusy(false);
    if (error) return toast(error.message);
    setEditing(null);
    toast(editing.id ? 'SOP saved' : 'SOP added');
    void load();
  };
  const remove = async () => {
    if (!editing?.id || !window.confirm(`Remove "${editing.title}" from the list? The doc itself is not deleted.`)) return;
    setBusy(true);
    const { error } = await supabase().from('sops').delete().eq('id', editing.id);
    setBusy(false);
    if (error) return toast(error.message);
    setEditing(null);
    void load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="display text-2xl">SOPs</h1>
        <button onClick={() => setEditing({ ...blank, category: cat ?? 'General' })} className={btn.dark}>
          <Icon name="plus" className="h-4 w-4" /> Add SOP
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input className={`${input} max-w-xs`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" />
        {cats.length > 1 && (
          <div className="flex flex-wrap gap-1">
            {[null, ...cats].map((c) => (
              <button key={c ?? 'all'} onClick={() => setCat(c)} className={`rounded-full px-3 py-1 text-xs font-semibold ${cat === c ? 'bg-ink text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'}`}>
                {c ?? 'All'}
              </button>
            ))}
          </div>
        )}
      </div>
      <Card>
        {rows === null ? (
          <p className="px-4 py-10 text-center text-sm text-stone-400">Loading…</p>
        ) : !shown.length ? (
          <Empty>{rows.length ? 'Nothing matches.' : 'No SOPs yet. Add the first one.'}</Empty>
        ) : (
          <ul className="divide-y divide-stone-100">
            {shown.map((r) => (
              <li key={r.id} className="rise flex items-center gap-3 px-4 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <Icon name="file" className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-semibold text-stone-900">{r.title}</p>
                    <Pill>{r.category}</Pill>
                  </div>
                  {r.summary && <p className="mt-0.5 text-xs text-stone-500">{r.summary}</p>}
                </div>
                <button onClick={() => setEditing({ id: r.id, title: r.title, category: r.category, summary: r.summary ?? '', url: r.url ?? '' })} className={btn.ghost} aria-label={`Edit ${r.title}`}>
                  <Icon name="edit" className="h-3.5 w-3.5" />
                </button>
                {r.url && (
                  <a href={r.url} target="_blank" rel="noreferrer" className={`${btn.secondary} h-8 px-3 py-0 text-xs`}>
                    Open <Icon name="external" className="h-3.5 w-3.5" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {editing && (
        <Sheet
          title={editing.id ? 'Edit SOP' : 'Add SOP'}
          onClose={() => setEditing(null)}
          footer={
            <div className="flex items-center gap-2">
              {editing.id && (
                <button onClick={() => void remove()} disabled={busy} className={btn.danger}>
                  <Icon name="trash" className="h-3.5 w-3.5" /> Remove
                </button>
              )}
              <span className="flex-1" />
              <button onClick={() => setEditing(null)} className={btn.secondary}>Cancel</button>
              <button onClick={() => void save()} disabled={busy || !editing.title.trim()} className={btn.dark}>{busy ? 'Saving…' : 'Save'}</button>
            </div>
          }
        >
          <div className="space-y-3">
            <div>
              <Label>Title</Label>
              <input autoFocus className={`${input} mt-1`} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} placeholder="Client filming brief" />
            </div>
            <div>
              <Label>Category</Label>
              <input className={`${input} mt-1`} list="sop-cats" value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })} />
              <datalist id="sop-cats">
                {Array.from(new Set([...cats, ...SUGGESTED])).map((c) => <option key={c} value={c} />)}
              </datalist>
            </div>
            <div>
              <Label>Link</Label>
              <input className={`${input} mt-1`} value={editing.url} onChange={(e) => setEditing({ ...editing, url: e.target.value })} placeholder="https://docs.google.com/…" />
            </div>
            <div>
              <Label>One line on what it is</Label>
              <textarea className={`${input} mt-1`} rows={2} value={editing.summary} onChange={(e) => setEditing({ ...editing, summary: e.target.value })} />
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
}
