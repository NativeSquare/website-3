import { useEffect, useRef, useState } from 'react';
import { Icon, btn } from './ui';

export type PickableColumn = { key: string; label: string; group: string; hint?: string };
export type PickableGroup = { key: string; label: string };

/** "Columns" button → a tick list in groups. The order you tick is the order shown. Remembered per table in this browser (lib/ad-columns.ts). */
export default function ColumnPicker({ value, onChange, defaults, columns, groups }: { value: string[]; onChange: (keys: string[]) => void; defaults: string[]; columns: PickableColumn[]; groups: PickableGroup[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const toggle = (k: string) => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k]);
  const cols = groups.length > 1 ? 'sm:grid-cols-3' : 'sm:grid-cols-2';
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((v) => !v)} className={`${btn.secondary} h-8 px-2.5 text-xs`} title="Choose which columns show">
        <Icon name="layers" className="h-3.5 w-3.5" /> Columns <span className="text-stone-400">· {value.length}</span>
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-[560px] max-w-[92vw] rounded-xl border border-stone-200 bg-white p-3 shadow-xl">
          <div className={`grid gap-x-4 gap-y-3 ${cols}`}>
            {groups.map((g) => (
              <div key={g.key}>
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-stone-400">{g.label}</p>
                {columns.filter((c) => c.group === g.key).map((c) => (
                  <label key={c.key} className="flex cursor-pointer items-center gap-2 py-0.5 text-xs text-stone-700" title={c.hint}>
                    <input type="checkbox" className="accent-brand" checked={value.includes(c.key)} onChange={() => toggle(c.key)} />
                    <span className="truncate">{c.label}</span>
                  </label>
                ))}
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-stone-100 pt-2 text-[11px] text-stone-500">
            <span>Shown in the order you tick them. Remembered in this browser.</span>
            <button onClick={() => onChange(defaults)} className="font-semibold text-stone-700 underline underline-offset-2">Reset</button>
          </div>
        </div>
      )}
    </div>
  );
}
