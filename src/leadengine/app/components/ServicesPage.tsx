import { useState, type FormEvent } from 'react';
import { removeService, saveService, useStore } from '../lib/store';
import type { Plan, PlanKind } from '../lib/brand-types';
import { gbp } from '../lib/format';
import { Card, Icon, Sheet, btn, input } from './ui';

const KINDS: { key: PlanKind; label: string; hint: string }[] = [
  { key: 'membership', label: 'Monthly', hint: 'Recurring monthly membership (counts towards MRR)' },
  { key: 'credits', label: 'Session pack', hint: 'Paid once, e.g. a pack of 1-1 sessions' },
  { key: 'intro', label: 'Fixed course', hint: 'Paid once for a set number of weeks' },
];
const kindLabel = (k: PlanKind) => KINDS.find((x) => x.key === k)?.label ?? k;

/** Services tab: the owner adds what the gym sells and what it costs. These feed the Sign up dropdown on a lead and the plan picker on a member. */
export default function ServicesPage() {
  const { services, members } = useStore();
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  const onPlan = (id: string) => members.filter((m) => m.plan_id === id && m.status === 'active').length;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="display text-2xl">Services</h1>
        <p className="text-xs text-stone-500">What you sell and what it costs. Shows in the sign-up dropdown.</p>
        <button onClick={() => setEditing('new')} className={`${btn.primary} ml-auto h-9`}>
          <Icon name="plus" className="h-4 w-4" /> Add service
        </button>
      </div>
      <Card>
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-400">
            <tr className="h-9">
              <th className="px-3">Service</th>
              <th className="hidden px-3 sm:table-cell">Type</th>
              <th className="px-3 text-right">Price</th>
              <th className="hidden px-3 text-right sm:table-cell">Active members</th>
              <th className="px-3" />
            </tr>
          </thead>
          <tbody>
            {services.map((p) => (
              <tr key={p.id} className="h-12 border-t border-stone-100">
                <td className="px-3 font-medium">{p.name}</td>
                <td className="hidden px-3 text-stone-500 sm:table-cell">
                  {kindLabel(p.kind)}
                  {p.weeks ? ` · ${p.weeks} weeks` : ''}
                </td>
                <td className="px-3 text-right tabular-nums">{p.monthly ? `${gbp(p.monthly)}/mo` : gbp(p.oneOff)}</td>
                <td className="hidden px-3 text-right tabular-nums sm:table-cell">{onPlan(p.id)}</td>
                <td className="px-3 text-right">
                  <button onClick={() => setEditing(p)} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-900" aria-label={`Edit ${p.name}`}>
                    <Icon name="edit" className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
            {services.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-sm text-stone-400">
                  No services yet. Add your memberships and PT packs.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
      <Card className="p-4 text-xs text-stone-600">
        <p className="font-semibold text-stone-900">How this is used</p>
        <p className="mt-1">
          When a lead signs up you pick one of these services, and the member's monthly value and the dashboard's revenue come from the price here. Changing a price only affects people who sign up from now on. A service
          with active members can't be deleted; mark it as retired in the name instead.
        </p>
      </Card>
      {editing && <EditService plan={editing === 'new' ? null : editing} inUse={editing !== 'new' ? onPlan(editing.id) : 0} onClose={() => setEditing(null)} />}
    </div>
  );
}

function EditService({ plan, inUse, onClose }: { plan: Plan | null; inUse: number; onClose: () => void }) {
  const [name, setName] = useState(plan?.name ?? '');
  const [kind, setKind] = useState<PlanKind>(plan?.kind ?? 'membership');
  const [price, setPrice] = useState(String(plan ? (plan.kind === 'membership' ? plan.monthly : plan.oneOff) || '' : ''));
  const [weeks, setWeeks] = useState(String(plan?.weeks ?? ''));
  const n = Number(price.replace(/[^0-9.]/g, '')) || 0;
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || n <= 0) return;
    saveService({ id: plan?.id, name: name.trim(), kind, monthly: kind === 'membership' ? n : 0, oneOff: kind === 'membership' ? 0 : n, weeks: kind === 'intro' && Number(weeks) > 0 ? Number(weeks) : undefined });
    onClose();
  }
  return (
    <Sheet
      title={plan ? `Edit ${plan.name}` : 'Add a service'}
      onClose={onClose}
      footer={
        <div className="flex items-center gap-2">
          {plan && (
            <button
              onClick={() => {
                if (inUse > 0) return alert(`${inUse} active member${inUse === 1 ? ' is' : 's are'} on this service. Move them to another service first.`);
                if (confirm(`Delete ${plan.name}?`)) {
                  void removeService(plan.id);
                  onClose();
                }
              }}
              className={btn.danger}
            >
              Delete
            </button>
          )}
          <span className="flex-1" />
          <button onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button type="submit" form="edit-service" disabled={!name.trim() || n <= 0} className={btn.primary}>
            Save
          </button>
        </div>
      }
    >
      <form id="edit-service" onSubmit={submit} className="space-y-3">
        <input className={input} placeholder="Service name * (e.g. Small Group PT · 2 a week)" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">Type</p>
          <div className="grid grid-cols-3 gap-2">
            {KINDS.map((k) => (
              <button key={k.key} type="button" onClick={() => setKind(k.key)} title={k.hint} className={`rounded-lg border px-2 py-2 text-xs font-semibold ${kind === k.key ? 'border-ink bg-ink text-white' : 'border-stone-300 text-stone-600'}`}>
                {k.label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-stone-500">{KINDS.find((k) => k.key === kind)?.hint}</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-stone-500">
            {kind === 'membership' ? 'Price per month (£)' : 'Price (£, one-off)'}
            <input className={`${input} mt-1`} inputMode="decimal" placeholder="0" value={price} onChange={(e) => setPrice(e.target.value)} required />
          </label>
          {kind === 'intro' && (
            <label className="text-xs text-stone-500">
              Length (weeks)
              <input className={`${input} mt-1`} inputMode="numeric" placeholder="6" value={weeks} onChange={(e) => setWeeks(e.target.value)} />
            </label>
          )}
        </div>
      </form>
    </Sheet>
  );
}
