import { origine } from '../lib/base';
import { useState } from 'react';
import { api } from '../lib/source';
import { addStep, moveStep, removeStep, setStep, toast, updateStep, useStore } from '../lib/store';
import { BUILT_IN_CLIENT_STEPS, stepSort, type OnboardingStep } from '../lib/types';
import { fmtDate } from '../lib/format';
import { Icon, Label, btn, input } from './ui';

/** A client's onboarding checklist: what they've done through their link, what we still owe them. Staff can edit the steps here. */
export default function OnboardingPage({ onNav }: { onNav?: (to: string) => void }) {
  const { account, steps, isStaff, team } = useStore();
  const [busy, setBusy] = useState(false);
  if (!account) return null;
  const link = `${origine()}/onboard/${account.onboarding_token}`;
  const client = steps.filter((s) => s.side === 'client').sort(stepSort);
  // Built-in team steps (drive, ads_connected, funnel, creative, crm_login, live, ghl) are superseded by the Launch readiness checklist,
  // which is worked out from data. Only steps a person added for this client still show on our side.
  const ours = steps.filter((s) => s.side === 'team' && s.key.startsWith('custom-')).sort(stepSort);
  const done = client.filter((s) => s.status !== 'todo').length;
  const left = client.length - done;
  const pct = client.length ? Math.round((100 * done) / client.length) : 0;
  const copy = async () => {
    await navigator.clipboard?.writeText(link);
    toast('Onboarding link copied');
  };
  const rebuildDrive = async () => {
    setBusy(true);
    const r = await api('/api/accounts', { action: 'drive', accountId: account.id });
    toast(r.message ?? null);
    setBusy(false);
  };
  const who = (id?: string | null) => team.find((t) => t.id === id)?.name ?? (id ? 'Team' : account.contact_name ?? 'Client');
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <Label>Client's screens</Label>
            <span className="text-xs font-semibold tabular-nums text-stone-500">
              {done}/{client.length}
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-stone-100">
            <div className="h-full rounded-full bg-brand transition-all duration-500" style={{ width: `${pct}%` }} />
          </div>
          {isStaff && <p className="mt-2 text-xs text-stone-500">{left ? `${left} screen${left === 1 ? '' : 's'} still to fill in on their link.` : 'Every screen is done.'} What NativeSquare does is on the Launch readiness checklist (Overview).</p>}
        </div>
        <StepList title="Client" side="client" steps={client} editable={isStaff} who={who} />
        {(ours.length > 0 || isStaff) && <StepList title="Extra steps for this client (ours)" side="team" steps={ours} editable={isStaff} who={who} />}
      </div>
      {isStaff && (
        <aside className="space-y-3">
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
            <Label>Client link</Label>
            <p className="mt-1 break-all text-xs text-stone-500">{link}</p>
            <div className="mt-3 flex gap-2">
              <button onClick={() => void copy()} className={`${btn.dark} flex-1`}>
                Copy link
              </button>
              <a href={link} target="_blank" rel="noreferrer" className={`${btn.secondary} flex-1`}>
                Preview
              </a>
            </div>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
            <Label>Drive</Label>
            {account.drive?.url ? (
              <a href={account.drive.url} target="_blank" rel="noreferrer" className={`${btn.secondary} mt-2 w-full`}>
                Open client folder
              </a>
            ) : (
              <button onClick={() => void rebuildDrive()} disabled={busy} className={`${btn.primary} mt-2 w-full`}>
                {busy ? 'Creating…' : 'Create Drive folders'}
              </button>
            )}
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
            <Label>Steps</Label>
            <p className="mt-1 text-xs text-stone-500">Edits here change this client only. Client steps show on their link; built-in ones have their own screen, anything you add shows as a tick box with your note.</p>
            {onNav && (
              <button onClick={() => onNav('/settings')} className={`${btn.secondary} mt-3 w-full`}>
                Edit the template for new clients
              </button>
            )}
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-4 text-xs text-stone-500 shadow-sm">
            <Label>Details</Label>
            <dl className="mt-2 space-y-1">
              <Row k="Contact" v={[account.contact_name, account.contact_phone, account.contact_email].filter(Boolean).join(' · ')} />
              <Row k="Website" v={account.website} />
              <Row k="Ad account" v={account.meta?.ad_account_id} />
              <Row k="Business phone" v={account.whatsapp_number} />
              <Row k="Plan" v={account.plan} />
              <Row k="Added" v={fmtDate(account.created_at)} />
            </dl>
          </div>
        </aside>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v?: string | null }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-stone-400">{k}</dt>
      <dd className="truncate text-right text-stone-800">{v || '—'}</dd>
    </div>
  );
}

function StepList({ title, side, steps, editable, who }: { title: string; side: OnboardingStep['side']; steps: OnboardingStep[]; editable: boolean; who: (id?: string | null) => string }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  if (!steps.length && !editable) return null;
  return (
    <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-stone-100 px-4 py-2">
        <Label>{title}</Label>
        {editable && !adding && (
          <button onClick={() => setAdding(true)} className={btn.ghost}>
            <Icon name="plus" className="h-3.5 w-3.5" /> Add step
          </button>
        )}
      </div>
      <ul>
        {steps.map((s, i) =>
          editing === s.key ? (
            <li key={s.key} className="border-b border-stone-50 px-4 py-3 last:border-0">
              <StepEditor
                initial={{ title: s.title, hint: s.hint ?? '' }}
                onSave={(p) => {
                  void updateStep(s.key, { title: p.title, hint: p.hint || null });
                  setEditing(null);
                }}
                onCancel={() => setEditing(null)}
              />
            </li>
          ) : (
            <StepRow key={s.key} s={s} first={i === 0} last={i === steps.length - 1} editable={editable} who={who} onEdit={() => setEditing(s.key)} />
          ),
        )}
        {adding && (
          <li className="border-t border-stone-50 px-4 py-3">
            <StepEditor
              initial={{ title: '', hint: '' }}
              placeholder={side === 'client' ? 'What the client needs to do' : 'What we need to do'}
              onSave={(p) => {
                void addStep(p.title, side, p.hint || undefined);
                setAdding(false);
              }}
              onCancel={() => setAdding(false)}
            />
          </li>
        )}
        {!steps.length && !adding && <li className="px-4 py-6 text-center text-xs text-stone-400">No steps on this side.</li>}
      </ul>
    </div>
  );
}

function StepRow({ s, first, last, editable, who, onEdit }: { s: OnboardingStep; first: boolean; last: boolean; editable: boolean; who: (id?: string | null) => string; onEdit: () => void }) {
  const done = s.status === 'done';
  const skipped = s.status === 'skipped';
  const builtIn = s.side === 'client' && BUILT_IN_CLIENT_STEPS.includes(s.key);
  const remove = () => {
    if (window.confirm(`Remove “${s.title}” from this client's checklist?${builtIn ? ' Their link will skip this screen.' : ''}`)) void removeStep(s.key);
  };
  return (
    <li className="group flex items-center gap-3 border-b border-stone-50 px-4 py-3 last:border-0">
      <button
        disabled={!editable}
        onClick={() => void setStep(s.key, done ? 'todo' : 'done')}
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-1 ring-inset transition ${done ? 'bg-emerald-500 text-white ring-emerald-500' : 'bg-white text-transparent ring-stone-300 hover:ring-stone-500'} ${!editable ? 'cursor-default' : ''}`}
        aria-label={done ? 'Mark not done' : 'Mark done'}
      >
        <Icon name="check" className="h-3.5 w-3.5" />
      </button>
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-medium ${done ? 'text-stone-400 line-through' : skipped ? 'text-stone-400' : 'text-stone-900'}`}>
          {s.title}
          {skipped && <span className="ml-2 rounded-full bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-stone-500 no-underline">skipped</span>}
          {builtIn && editable && <span className="ml-2 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-700 ring-1 ring-inset ring-sky-100">own screen</span>}
        </p>
        {s.hint && !done && <p className="text-xs text-stone-500">{s.hint}</p>}
        {done && s.completed_at && (
          <p className="text-[11px] text-stone-400">
            {who(s.completed_by)} · {fmtDate(s.completed_at)}
          </p>
        )}
      </div>
      {editable && (
        <div className="flex shrink-0 items-center gap-0.5 text-stone-300">
          {!done && (
            <button onClick={() => void setStep(s.key, skipped ? 'todo' : 'skipped')} className="rounded-md px-1.5 py-1 text-[11px] font-semibold hover:bg-stone-100 hover:text-stone-700" title={skipped ? 'Put it back' : 'Not needed for this client'}>
              {skipped ? 'Unskip' : 'Skip'}
            </button>
          )}
          <button onClick={() => void moveStep(s.key, -1)} disabled={first} className="rounded-md p-1 hover:bg-stone-100 hover:text-stone-700 disabled:opacity-30" title="Move up">
            <Icon name="chevron" className="h-4 w-4 rotate-180" />
          </button>
          <button onClick={() => void moveStep(s.key, 1)} disabled={last} className="rounded-md p-1 hover:bg-stone-100 hover:text-stone-700 disabled:opacity-30" title="Move down">
            <Icon name="chevron" className="h-4 w-4" />
          </button>
          <button onClick={onEdit} className="rounded-md p-1 hover:bg-stone-100 hover:text-stone-700" title="Edit">
            <Icon name="edit" className="h-4 w-4" />
          </button>
          <button onClick={remove} className="rounded-md p-1 hover:bg-red-50 hover:text-red-600" title="Remove">
            <Icon name="trash" className="h-4 w-4" />
          </button>
        </div>
      )}
    </li>
  );
}

/** Title + optional note. Enter saves, Escape cancels. Shared by the client checklist and the template. */
export function StepEditor({ initial, placeholder = 'Step', onSave, onCancel }: { initial: { title: string; hint: string }; placeholder?: string; onSave: (p: { title: string; hint: string }) => void; onCancel: () => void }) {
  const [f, setF] = useState(initial);
  const save = () => {
    if (f.title.trim()) onSave({ title: f.title.trim(), hint: f.hint.trim() });
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      save();
    }
    if (e.key === 'Escape') onCancel();
  };
  return (
    <div className="space-y-2">
      <input className={`${input} h-9`} placeholder={placeholder} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} onKeyDown={keys} autoFocus />
      <input className={`${input} h-9 text-xs`} placeholder="Note under the step (optional). Clients see this on their link." value={f.hint} onChange={(e) => setF({ ...f, hint: e.target.value })} onKeyDown={keys} />
      <div className="flex gap-2">
        <button onClick={save} disabled={!f.title.trim()} className={`${btn.primary} h-8 px-3 text-xs`}>
          Save
        </button>
        <button onClick={onCancel} className={`${btn.secondary} h-8 px-3 text-xs`}>
          Cancel
        </button>
      </div>
    </div>
  );
}
