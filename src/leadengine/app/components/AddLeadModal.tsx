import { useState, type FormEvent } from 'react';
import { createLead, useStore } from '../lib/store';
import { CLASSES } from '../lib/brand';
import { SOURCES, STATUSES } from '../lib/types';
import type { LeadSource, LeadStatus } from '../lib/types';
import { Sheet, btn, input } from './ui';

export default function AddLeadModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { team, me, ads } = useStore();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [owner, setOwner] = useState<string>(me?.id ?? '');
  const [status, setStatus] = useState<LeadStatus>('new');
  const [source, setSource] = useState<LeadSource>('instagram');
  const [adId, setAdId] = useState('');
  const [interest, setInterest] = useState('');

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const ad = ads.find((a) => a.id === adId) ?? null;
    const lead = createLead({
      name,
      email,
      phone,
      owner_id: owner || null,
      status,
      source: ad ? 'meta_ad' : source,
      ad_id: ad?.id ?? null,
      interest,
      meta: ad ? { campaign: ad.campaign, adset: ad.adset } : null,
    });
    onCreated(lead.id);
  }

  return (
    <Sheet
      title="Add lead"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button type="submit" form="add-lead" disabled={!name.trim()} className={btn.primary}>
            Add lead
          </button>
        </div>
      }
    >
      <form id="add-lead" onSubmit={submit} className="space-y-3">
        <input className={input} placeholder="Name *" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        <div className="grid grid-cols-2 gap-2">
          <input className={input} inputMode="tel" placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <input className={input} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select className={input} value={source} onChange={(e) => setSource(e.target.value as LeadSource)} disabled={!!adId}>
            {SOURCES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <select className={input} value={adId} onChange={(e) => setAdId(e.target.value)} title="Which ad did they come from?">
            <option value="">Not from an ad</option>
            {ads.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select className={input} value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">Unassigned</option>
            {team.filter((t) => t.active).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <select className={input} value={status} onChange={(e) => setStatus(e.target.value as LeadStatus)}>
            {STATUSES.filter((s) => s.group === 'open').map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <input className={input} list="classes" placeholder="Interested in (class or goal)" value={interest} onChange={(e) => setInterest(e.target.value)} />
        <datalist id="classes">
          {CLASSES.map((c) => (
            <option key={c.name} value={c.name} />
          ))}
        </datalist>
      </form>
    </Sheet>
  );
}
