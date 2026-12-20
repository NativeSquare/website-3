import { useState } from 'react';
import { api } from '../lib/source';
import { removeTeamMember, saveTeamMember, toast, useStore } from '../lib/store';
import type { PlatformRole, TeamMember, TeamRole } from '../lib/types';
import { Avatar, Icon, Label, btn, input, select } from './ui';
import { BRAND } from '../lib/brand';

const PLATFORM_ROLES: { key: PlatformRole; label: string }[] = [
  { key: 'owner', label: 'Owner' },
  { key: 'ops', label: 'Ops' },
  { key: 'setter', label: 'Setter' },
];
const CLIENT_ROLES: { key: TeamRole; label: string }[] = [
  { key: 'owner', label: 'Owner' },
  { key: 'manager', label: 'Manager' },
  { key: 'front_desk', label: 'Front desk' },
  { key: 'coach', label: 'Team' },
];

/** People. At platform level: LeadEngine staff. Inside a client: that client's logins (and staff shown read-only). */
export default function PeoplePage({ scope }: { scope: 'platform' | 'client' }) {
  const { team, me, account, isStaff } = useStore();
  const [f, setF] = useState({ email: '', name: '', role: scope === 'platform' ? 'ops' : 'owner' });
  const [busy, setBusy] = useState(false);
  const people = scope === 'platform' ? team.filter((t) => t.platform_role) : team.filter((t) => t.account_id === account?.id);
  const staffHere = scope === 'client' ? team.filter((t) => t.platform_role) : [];
  const canInvite = isStaff;
  const invite = async () => {
    if (!f.email.includes('@')) return toast('Email needed');
    setBusy(true);
    const r = await api('/api/invite', { email: f.email, name: f.name, accountId: scope === 'client' ? account?.id : null, platform_role: scope === 'platform' ? f.role : undefined, role: scope === 'client' ? f.role : undefined });
    toast(r.message ?? null);
    setBusy(false);
    if (r.ok) setF({ ...f, email: '', name: '' });
  };
  const roleLabel = (t: TeamMember) => (t.platform_role ? PLATFORM_ROLES.find((r) => r.key === t.platform_role)?.label : CLIENT_ROLES.find((r) => r.key === t.role)?.label) ?? '';
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <List title={scope === 'platform' ? `${BRAND.name} team` : account?.name ?? 'Client'} people={people} me={me} roleLabel={roleLabel} canEdit={isStaff} />
        {staffHere.length > 0 && <List title={BRAND.name} people={staffHere} me={me} roleLabel={roleLabel} canEdit={false} />}
      </div>
      {canInvite && (
        <aside className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <Label>Invite</Label>
          <div className="mt-2 space-y-2">
            <input className={input} placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <input className={input} placeholder="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
            <select className={`${select} w-full`} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              {(scope === 'platform' ? PLATFORM_ROLES : CLIENT_ROLES).map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                </option>
              ))}
            </select>
            <button onClick={() => void invite()} disabled={busy} className={`${btn.primary} w-full`}>
              {busy ? 'Sending…' : 'Send invite'}
            </button>
            <p className="text-[11px] text-stone-400">They get an email with a sign-in link. {scope === 'client' ? 'They only ever see this client.' : 'Staff see every client.'}</p>
          </div>
        </aside>
      )}
    </div>
  );
}

function List({ title, people, me, roleLabel, canEdit }: { title: string; people: TeamMember[]; me: TeamMember | null; roleLabel: (t: TeamMember) => string; canEdit: boolean }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
      <div className="border-b border-stone-100 px-4 py-2.5">
        <Label>{title}</Label>
      </div>
      {people.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-stone-400">Nobody yet.</p>
      ) : (
        <ul>
          {people.map((t, i) => (
            <li key={t.id} className="rise flex items-center gap-3 border-b border-stone-50 px-4 py-3 last:border-0" style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}>
              <Avatar member={t} size="lg" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-stone-900">
                  {t.name}
                  {me?.id === t.id && <span className="ml-1.5 text-[11px] font-medium text-stone-400">you</span>}
                </p>
                <p className="truncate text-xs text-stone-500">{[roleLabel(t), t.email].filter(Boolean).join(' · ')}</p>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${t.auth_user_id ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-500'}`}>{t.auth_user_id ? 'Active' : 'Invited'}</span>
              {canEdit && me?.id !== t.id && (
                <button
                  onClick={() => {
                    if (confirm(`Remove ${t.name}? They lose access immediately.`)) void removeTeamMember(t.id);
                  }}
                  className="rounded-md p-1.5 text-stone-300 hover:bg-red-50 hover:text-red-600"
                  aria-label="Remove"
                >
                  <Icon name="trash" className="h-4 w-4" />
                </button>
              )}
              {canEdit && me?.id === t.id && t.platform_role && (
                <button onClick={() => void saveTeamMember({ ...t, name: t.name })} className="hidden" aria-hidden="true" />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
