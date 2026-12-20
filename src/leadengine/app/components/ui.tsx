import { BRAND } from '../lib/brand';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DISPLAY_GROUPS, STATUSES, displayGroup, statusMeta } from '../lib/types';
import type { LeadStatus, TeamMember } from '../lib/types';
import { initials } from '../lib/format';

export function Avatar({ member, size = 'sm' }: { member: TeamMember | null | undefined; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const cls = size === 'xl' ? 'h-14 w-14 text-lg' : size === 'lg' ? 'h-9 w-9 text-sm' : size === 'md' ? 'h-7 w-7 text-xs' : 'h-6 w-6 text-[10px]';
  if (!member) {
    return (
      <span className={`${cls} inline-flex shrink-0 items-center justify-center rounded-full border border-dashed border-stone-300 text-stone-400`} title="Unassigned">
        ?
      </span>
    );
  }
  if (member.avatar_url) return <img src={member.avatar_url} alt={member.name} title={member.name} className={`${cls} shrink-0 rounded-full object-cover`} />;
  return (
    <span className={`${cls} inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white`} style={{ background: member.colour }} title={member.name}>
      {initials(member.name)}
    </span>
  );
}

export function StatusPill({ status, short }: { status: LeadStatus; short?: boolean }) {
  const m = statusMeta(status);
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${m.pill}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
      {short ? m.short : m.label}
    </span>
  );
}

export function StatusSelect({ value, onChange, big }: { value: LeadStatus; onChange: (s: LeadStatus) => void; big?: boolean }) {
  const m = statusMeta(value);
  return (
    <select
      className={`pill-select cursor-pointer rounded-full font-medium ring-1 ring-inset transition focus:outline-none focus:ring-2 focus:ring-brand ${big ? 'w-full max-w-sm py-2.5 pl-4 pr-10 text-[15px] font-semibold' : 'max-w-[150px] py-1 pl-2.5 text-xs'} ${m.pill}`}
      value={value}
      onChange={(e) => onChange(e.target.value as LeadStatus)}
      onClick={(e) => e.stopPropagation()}
    >
      {DISPLAY_GROUPS.map((g) => (
        <optgroup key={g.key} label={g.label}>
          {STATUSES.filter((s) => displayGroup(s.group) === g.key).map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

export function OwnerSelect({ value, team, onChange }: { value: string | null; team: TeamMember[]; onChange: (id: string | null) => void }) {
  const m = team.find((t) => t.id === value) ?? null;
  return (
    <span className="inline-flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      <Avatar member={m} />
      <select
        className="pill-select max-w-[120px] cursor-pointer rounded-md border border-transparent bg-transparent py-1 pl-1 text-xs text-stone-700 hover:border-stone-200 focus:border-stone-300 focus:outline-none"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">Unassigned</option>
        {team.filter((t) => t.active).map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </span>
  );
}

/** Counts a formatted number up to its value ("$1,240", "87%", "12"). Anything that isn't a number renders as is. */
export function AnimatedValue({ value }: { value: ReactNode }) {
  const str = typeof value === 'string' || typeof value === 'number' ? String(value) : null;
  const m = str ? /^([^\d-]*)(-?[\d,]+(?:\.\d+)?)(.*)$/.exec(str) : null;
  const target = m ? parseFloat(m[2].replace(/,/g, '')) : NaN;
  const decimals = m ? (m[2].split('.')[1] ?? '').length : 0;
  const [n, setN] = useState(0);
  const prev = useRef(0);
  useEffect(() => {
    if (Number.isNaN(target)) return;
    const from = prev.current;
    prev.current = target;
    if (from === target) return;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 650);
      const e = 1 - Math.pow(1 - k, 3);
      setN(from + (target - from) * e);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  if (!m) return <>{value}</>;
  return (
    <>
      {m[1]}
      {n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
      {m[3]}
    </>
  );
}

export function Stat({ label, value, sub, accent, onClick }: { label: string; value: ReactNode; sub?: ReactNode; accent?: boolean; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={`bg-white px-4 py-3.5 text-left transition ${onClick ? 'hover:bg-stone-50' : ''}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums tracking-tight ${accent ? 'text-emerald-700' : 'text-stone-900'}`}>
        <AnimatedValue value={value} />
      </p>
      {sub ? <p className="mt-0.5 truncate text-xs text-stone-500">{sub}</p> : null}
    </Tag>
  );
}

export const btn = {
  primary: 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white hover:bg-brand/90 disabled:opacity-40',
  dark: 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-ink px-3 py-2 text-sm font-semibold text-white hover:bg-ink/85 disabled:opacity-40',
  secondary: 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40',
  ghost: 'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-stone-500 hover:bg-stone-100 hover:text-stone-900',
  danger: 'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-red-600 hover:bg-red-50',
  wa: 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#25D366] px-3 py-2 text-sm font-semibold text-white hover:brightness-95',
};
export const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20';
export const select = 'h-9 rounded-lg border border-stone-300 bg-white pl-3 pr-8 text-sm text-stone-700 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20';

export function Label({ children }: { children: ReactNode }) {
  return <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">{children}</p>;
}
export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <Label>{title}</Label>
        {right}
      </div>
      {children}
    </section>
  );
}
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm ${className}`}>{children}</div>;
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-10 text-center text-sm text-stone-400">{children}</p>;
}
export function Pill({ children, cls = 'bg-stone-100 text-stone-700 ring-stone-200' }: { children: ReactNode; cls?: string }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${cls}`}>{children}</span>;
}
/** On/off switch. Green when on. `label` is read by screen readers and shown as a title. */
export function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} title={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:opacity-40 ${on ? 'bg-emerald-500' : 'bg-stone-300 hover:bg-stone-400'}`}>
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
    </button>
  );
}

// ---------- icons (stroke, 24 grid) ----------
const PATHS: Record<string, string> = {
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.5 1.5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12 19',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  home: 'M3 11.5 12 4l9 7.5M5 10v10h5v-6h4v6h5V10',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  calendar: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
  megaphone: 'M3 11v2a1 1 0 0 0 1 1h2l4 5V5L6 10H4a1 1 0 0 0-1 1ZM14 8.5a4 4 0 0 1 0 7M17 5a8 8 0 0 1 0 14',
  members: 'M6.5 6.5h11M6.5 17.5h11M4 4h2v16H4zM18 4h2v16h-2zM8 10h8v4H8z',
  team: 'M17 20h5v-2a3 3 0 0 0-5.4-1.8M17 20H7m10 0v-2c0-.7-.1-1.3-.4-1.8M7 20H2v-2a3 3 0 0 1 5.4-1.8M7 20v-2c0-.7.1-1.3.4-1.8m0 0a5 5 0 0 1 9.2 0M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM7 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z',
  phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z',
  mail: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM22 7l-10 6L2 7',
  plus: 'M12 5v14M5 12h14',
  x: 'M18 6 6 18M6 6l12 12',
  left: 'm15 18-6-6 6-6',
  right: 'm9 18 6-6-6-6',
  external: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3',
  bell: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  check: 'M20 6 9 17l-5-5',
  search: 'M21 21l-4.3-4.3M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  more: 'M4 6h16M4 12h16M4 18h16',
  refresh: 'M23 4v6h-6M1 20v-6h6M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z',
  share: 'M12 3v12M8 7l4-4 4 4M20 13v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM12 6v6l4 2',
  spark: 'M12 2l1.8 5.5L19 9l-5.2 1.5L12 16l-1.8-5.5L5 9l5.2-1.5Z',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  pound: 'M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  arrow: 'M5 12h14M12 5l7 7-7 7',
  dumbbell: 'M6.5 6.5h11M6.5 17.5h11M4 4h2v16H4zM18 4h2v16h-2zM3 9h1M20 9h1M3 15h1M20 15h1M8 10h8v4H8z',
  flame: 'M8.5 14.5A2.5 2.5 0 0 0 11 17c1.4 0 2.5-1 2.5-2.5 0-1.4-1-2-1.5-3.5-1 1-1.5 2-1.5 3.5ZM12 2c0 4 5 5.5 5 11a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 1.5.5 2.5 1.5 3.5C11 9 10 6 12 2Z',
  leaf: 'M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 21 2c-1 2-1 4.5-2 8-1.5 5-3.5 7.5-7 9.5-.5.3-1 .5-1 .5M2 21c0-3 1.9-5.5 5-7',
  layers: 'm12 2 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 17l9 5 9-5',
  help: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01',
  sunrise: 'M12 2v6M4.2 10.2l1.4 1.4M1 18h2M21 18h2M18.4 11.6l1.4-1.4M22 22H2M16 18a4 4 0 0 0-8 0M8 6l4-4 4 4',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z',
  heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21.2l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8Z',
  trend: 'M23 6 13.5 15.5 8.5 10.5 1 18M17 6h6v6',
  smile: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01',
  lock: 'M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM7 11V7a5 5 0 0 1 10 0v4',
  gift: 'M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7ZM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7Z',
  chevron: 'm6 9 6 6 6-6',
  alert: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0ZM12 9v4M12 17h.01',
  pin: 'M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0ZM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  chart: 'M18 20V10M12 20V4M6 20v-6',
  trending: 'M23 6 13.5 15.5 8.5 10.5 1 18M17 6h6v6',
  funnel: 'M22 3H2l8 9.5V19l4 2v-8.5Z',
};
export function Icon({ name, className = 'h-5 w-5' }: { name: keyof typeof PATHS | string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={PATHS[name] ?? ''} />
    </svg>
  );
}
export function WaIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.8-1.4.1-.2 0-.3 0-.5l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.8 11.8 0 0 0 4.5 4 5.2 5.2 0 0 0 3.2.7 2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3Z" />
    </svg>
  );
}

/** Bottom sheet on phones, centred dialog on desktop. */
export function Sheet({ title, onClose, children, wide, footer }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className={`flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'}`}>
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
          <h2 className="text-base font-bold tracking-tight">{title}</h2>
          <button onClick={onClose} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-900" aria-label="Close">
            <Icon name="x" className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="safe-b border-t border-stone-200 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/** Single-series sparkline with a crosshair tooltip (one hue, thin line, no axes). */
export function Sparkline({ points, colour = BRAND.colours.brand, height = 56, format }: { points: Array<{ label: string; value: number; sub?: string }>; colour?: string; height?: number; format?: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 300;
  const H = height;
  const path = useMemo(() => {
    if (points.length < 2) return { line: '', area: '', xs: [] as number[], ys: [] as number[] };
    const max = Math.max(1, ...points.map((p) => p.value));
    const xs = points.map((_, i) => (i / (points.length - 1)) * W);
    const ys = points.map((p) => H - 4 - (p.value / max) * (H - 8));
    const line = xs.map((x, i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ');
    return { line, area: `${line} L${W},${H} L0,${H} Z`, xs, ys };
  }, [points, H]);
  if (points.length < 2) return <p className="text-xs text-stone-400">Not enough days yet.</p>;
  const i = hover;
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-14 w-full"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(Math.round(((e.clientX - r.left) / r.width) * (points.length - 1)));
        }}
        onMouseLeave={() => setHover(null)}
        onTouchStart={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(Math.round(((e.touches[0].clientX - r.left) / r.width) * (points.length - 1)));
        }}
      >
        <path d={path.area} fill={colour} fillOpacity="0.08" />
        <path d={path.line} fill="none" stroke={colour} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {i !== null && (
          <>
            <line x1={path.xs[i]} x2={path.xs[i]} y1={0} y2={H} stroke="#a8a29e" strokeWidth="1" vectorEffect="non-scaling-stroke" strokeDasharray="3 3" />
            <circle cx={path.xs[i]} cy={path.ys[i]} r="4" fill={colour} stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </>
        )}
      </svg>
      {i !== null && points[i] && (
        <div className="pointer-events-none absolute -top-1 rounded-md bg-stone-900 px-2 py-1 text-[11px] text-white shadow" style={{ left: `${Math.min(80, (i / (points.length - 1)) * 100)}%` }}>
          <span className="font-semibold">{format ? format(points[i].value) : points[i].value}</span> · {points[i].label}
          {points[i].sub ? <span className="text-stone-300"> · {points[i].sub}</span> : null}
        </div>
      )}
    </div>
  );
}

/** Horizontal bars for a funnel: one hue, darkest at the top of the funnel. */
export function Funnel({ steps, colour = BRAND.colours.brand }: { steps: Array<{ label: string; value: number; onClick?: () => void }>; colour?: string }) {
  const max = Math.max(1, ...steps.map((s) => s.value));
  const alphas = [1, 0.8, 0.6, 0.45, 0.35];
  return (
    <div className="space-y-2">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1].value : null;
        const conv = prev ? Math.round((s.value / prev) * 100) : null;
        return (
          <div key={s.label} className={`grid grid-cols-[88px_1fr_auto] items-center gap-3 text-sm ${s.onClick ? 'cursor-pointer' : ''}`} onClick={s.onClick}>
            <span className="truncate text-xs font-medium text-stone-600">{s.label}</span>
            <div className="h-5 overflow-hidden rounded-md bg-stone-100">
              <div className="h-full rounded-md" style={{ width: `${Math.max(2, (s.value / max) * 100)}%`, background: colour, opacity: alphas[i] ?? 0.3 }} />
            </div>
            <span className="w-24 text-right text-xs tabular-nums text-stone-700">
              <span className="font-semibold text-stone-900">{s.value.toLocaleString('en-US')}</span>
              {conv !== null && <span className="ml-1 text-stone-400">{conv}%</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}
