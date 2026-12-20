import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/source';
import { toast, useStore } from '../lib/store';
import { relTime } from '../lib/format';
import { Icon, btn } from './ui';

type DriveFile = { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; webViewLink?: string; thumbnailLink?: string; iconLink?: string };
const FOLDERS: { key: string; label: string; clientCanUpload?: boolean }[] = [
  { key: 'inbox', label: 'Inbox', clientCanUpload: true },
  { key: 'brand', label: 'Brand', clientCanUpload: true },
  { key: 'approved', label: 'Approved' },
  { key: 'raw', label: 'Raw assets' },
  { key: 'research', label: 'Research' },
  { key: 'scripts', label: 'Scripts & copy' },
  { key: 'output', label: 'Creative output' },
  { key: 'reports', label: 'Reports' },
];

/** The client's Drive folder, in the app. Clients see Inbox, Brand and Approved; staff see everything. */
export default function FilesPage() {
  const { account, isStaff } = useStore();
  const visible = isStaff ? FOLDERS : FOLDERS.filter((f) => ['inbox', 'brand', 'approved'].includes(f.key));
  const [key, setKey] = useState(visible[0].key);
  const [files, setFiles] = useState<DriveFile[] | null>(null);
  const [folderUrl, setFolderUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [uploads, setUploads] = useState<{ name: string; pct: number }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const hasDrive = !!account?.drive?.root;

  const load = async () => {
    if (!account || !hasDrive) return;
    setErr(null);
    const r = await api<{ files?: DriveFile[]; folderUrl?: string }>('/api/drive', { accountId: account.id, action: 'list', key });
    if (!r.ok) return setErr(r.error ?? r.message ?? 'Could not load');
    setFiles(r.files ?? []);
    setFolderUrl(r.folderUrl ?? null);
  };
  useEffect(() => {
    setFiles(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, account?.id]);

  const upload = async (list: FileList | null) => {
    if (!list || !account) return;
    for (const file of Array.from(list)) {
      const r = await api<{ url?: string }>('/api/drive', { accountId: account.id, action: 'upload', key, name: file.name, type: file.type || 'application/octet-stream', size: file.size });
      if (!r.ok || !r.url) {
        toast(r.error ?? 'Upload failed');
        continue;
      }
      setUploads((u) => [...u, { name: file.name, pct: 0 }]);
      await new Promise<void>((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', r.url as string);
        xhr.upload.onprogress = (e) => setUploads((u) => u.map((x) => (x.name === file.name ? { ...x, pct: e.lengthComputable ? Math.round((100 * e.loaded) / e.total) : 50 } : x)));
        xhr.onload = () => resolve();
        xhr.onerror = () => resolve();
        xhr.send(file);
      });
      setUploads((u) => u.filter((x) => x.name !== file.name));
    }
    toast('Uploaded');
    void load();
  };
  const canUpload = isStaff || FOLDERS.find((f) => f.key === key)?.clientCanUpload;

  if (!account) return null;
  if (!hasDrive)
    return (
      <div className="rounded-2xl border border-dashed border-stone-200 bg-white px-6 py-16 text-center text-sm text-stone-500">
        Drive folders not created yet.{isStaff ? ' Create them from the Onboarding tab.' : ''}
      </div>
    );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {visible.map((f) => (
            <button key={f.key} onClick={() => setKey(f.key)} className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset transition ${key === f.key ? 'bg-ink text-white ring-ink' : 'bg-white text-stone-600 ring-stone-200 hover:bg-stone-50'}`}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          {folderUrl && (
            <a href={folderUrl} target="_blank" rel="noreferrer" className={`${btn.secondary} h-9`}>
              Open in Drive
            </a>
          )}
          {canUpload && (
            <>
              <input ref={inputRef} type="file" multiple className="hidden" onChange={(e) => void upload(e.target.files)} />
              <button onClick={() => inputRef.current?.click()} className={`${btn.primary} h-9`}>
                <Icon name="plus" className="h-4 w-4" /> Upload
              </button>
            </>
          )}
        </div>
      </div>
      {uploads.map((u) => (
        <div key={u.name} className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs">
          <div className="flex justify-between">
            <span className="truncate">{u.name}</span>
            <span className="tabular-nums text-stone-500">{u.pct}%</span>
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-stone-100">
            <div className="h-full bg-brand transition-all" style={{ width: `${u.pct}%` }} />
          </div>
        </div>
      ))}
      {err && <p className="text-xs text-red-600">{err}</p>}
      <div
        className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm"
        onDragOver={(e) => canUpload && e.preventDefault()}
        onDrop={(e) => {
          if (!canUpload) return;
          e.preventDefault();
          void upload(e.dataTransfer.files);
        }}
      >
        {files === null ? (
          <p className="px-4 py-12 text-center text-sm text-stone-400">Loading…</p>
        ) : files.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-stone-400">{canUpload ? 'Nothing here yet. Drop files or tap Upload.' : 'Nothing here yet.'}</p>
        ) : (
          <ul>
            {files.map((f, i) => {
              const folder = f.mimeType === 'application/vnd.google-apps.folder';
              const img = /^image\//.test(f.mimeType);
              return (
                <li key={f.id} className="rise border-b border-stone-50 last:border-0" style={{ animationDelay: `${Math.min(i, 15) * 20}ms` }}>
                  <a href={f.webViewLink} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-4 py-2.5 hover:bg-stone-50">
                    {img && f.thumbnailLink ? (
                      <img src={f.thumbnailLink} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-stone-200" referrerPolicy="no-referrer" />
                    ) : (
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${folder ? 'bg-amber-50 text-amber-600' : 'bg-stone-100 text-stone-500'}`}>
                        <Icon name={folder ? 'folder' : 'file'} className="h-5 w-5" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-stone-900">{f.name}</p>
                      <p className="text-[11px] text-stone-400">
                        {folder ? 'Folder' : size(f.size)}
                        {f.modifiedTime ? ` · ${relTime(f.modifiedTime)}` : ''}
                      </p>
                    </div>
                    <Icon name="right" className="h-4 w-4 text-stone-300" />
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
const size = (s?: string) => {
  const n = Number(s ?? 0);
  if (!n) return '';
  return n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
};
