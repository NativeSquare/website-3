import { useState } from 'react';
import { applyTemplate, deleteTemplateStep, moveTemplateStep, saveTemplateStep, useStore } from '../lib/store';
import { BUILT_IN_CLIENT_STEPS, isClientAccount, stepSort, type TemplateStep } from '../lib/types';
import { Card, Icon, Label, btn } from './ui';
import { StepEditor } from './OnboardingPage';
import { BRAND } from '../lib/brand';

/** The onboarding template every new client starts from. Its own page since 9 Dec 2026 (it used to sit under Settings). */
export default function TemplatePage() {
  const { template, accounts } = useStore();
  const onboarding = accounts.filter((a) => isClientAccount(a) && a.status === 'onboarding').length;
  const [busy, setBusy] = useState(false);
  const client = template.filter((t) => t.side === 'client').sort(stepSort);
  const ours = template.filter((t) => t.side === 'team').sort(stepSort);
  const push = async () => {
    setBusy(true);
    await applyTemplate();
    setBusy(false);
  };
  return (
    <div className="space-y-4">
      <div>
        <h1 className="display text-2xl">Onboarding template</h1>
        <p className="text-xs text-stone-500">The checklist every new client starts with: what the client does on their onboarding link, what you do. Edit it once here; each client's copy lives on their Onboarding tab.</p>
      </div>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-2.5">
          <Label>Onboarding template</Label>
          <button onClick={() => void push()} disabled={busy || !onboarding} className={`${btn.secondary} h-8 px-3 text-xs`} title="Adds any step they don't have yet. Never removes or unticks anything.">
            {busy ? 'Pushing…' : onboarding ? `Push new steps to ${onboarding} onboarding client${onboarding === 1 ? '' : 's'}` : 'No clients onboarding'}
          </button>
        </div>
        <p className="px-4 pt-3 text-xs text-stone-500">Every new client starts with these steps. Client steps show on their onboarding link: the ones marked “own screen” have a built-in form, anything you add shows as a tick box with your note. Changes here only affect new clients unless you push them. You can also edit the steps on any one client from their Onboarding tab.</p>
        <div className="grid gap-4 p-4 lg:grid-cols-2">
          <TemplateList title="Client does" side="client" rows={client} />
          <TemplateList title={`${BRAND.name} does`} side="team" rows={ours} />
        </div>
      </Card>
    </div>
  );
}

function TemplateList({ title, side, rows }: { title: string; side: TemplateStep['side']; rows: TemplateStep[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  return (
    <div className="overflow-hidden rounded-xl border border-stone-200">
      <div className="flex items-center justify-between border-b border-stone-100 bg-stone-50 px-3 py-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">{title}</span>
        {!adding && (
          <button onClick={() => setAdding(true)} className={btn.ghost}>
            <Icon name="plus" className="h-3.5 w-3.5" /> Add step
          </button>
        )}
      </div>
      <ul>
        {rows.map((t, i) =>
          editing === t.key ? (
            <li key={t.key} className="border-b border-stone-50 px-3 py-3">
              <StepEditor
                initial={{ title: t.title, hint: t.hint ?? '' }}
                onSave={(p) => {
                  void saveTemplateStep({ key: t.key, title: p.title, side: t.side, hint: p.hint || null });
                  setEditing(null);
                }}
                onCancel={() => setEditing(null)}
              />
            </li>
          ) : (
            <TemplateRow key={t.key} t={t} first={i === 0} last={i === rows.length - 1} onEdit={() => setEditing(t.key)} />
          ),
        )}
        {adding && (
          <li className="border-t border-stone-50 px-3 py-3">
            <StepEditor
              initial={{ title: '', hint: '' }}
              placeholder={side === 'client' ? 'What the client needs to do' : 'What we need to do'}
              onSave={(p) => {
                void saveTemplateStep({ title: p.title, side, hint: p.hint || null });
                setAdding(false);
              }}
              onCancel={() => setAdding(false)}
            />
          </li>
        )}
        {!rows.length && !adding && <li className="px-3 py-6 text-center text-xs text-stone-400">No steps.</li>}
      </ul>
    </div>
  );
}

function TemplateRow({ t, first, last, onEdit }: { t: TemplateStep; first: boolean; last: boolean; onEdit: () => void }) {
  const builtIn = t.side === 'client' && BUILT_IN_CLIENT_STEPS.includes(t.key);
  const remove = () => {
    if (window.confirm(`Remove “${t.title}” from the template? Clients who already have it keep it.${builtIn ? ' New clients will not get this screen on their link.' : ''}`)) void deleteTemplateStep(t.key);
  };
  return (
    <li className={`flex items-center gap-2.5 border-b border-stone-50 px-3 py-2.5 last:border-0 ${t.active ? '' : 'opacity-50'}`}>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-stone-900">
          {t.title}
          {builtIn && <span className="ml-2 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-700 ring-1 ring-inset ring-sky-100">own screen</span>}
          {!t.active && <span className="ml-2 rounded-full bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-stone-500">off</span>}
        </p>
        {t.hint && <p className="truncate text-xs text-stone-500">{t.hint}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-0.5 text-stone-300">
        <button onClick={() => void saveTemplateStep({ key: t.key, title: t.title, side: t.side, active: !t.active })} className="rounded-md px-1.5 py-1 text-[11px] font-semibold hover:bg-stone-100 hover:text-stone-700" title={t.active ? 'Keep in the template but stop giving it to new clients' : 'Give this to new clients again'}>
          {t.active ? 'Turn off' : 'Turn on'}
        </button>
        <button onClick={() => void moveTemplateStep(t.key, -1)} disabled={first} className="rounded-md p-1 hover:bg-stone-100 hover:text-stone-700 disabled:opacity-30" title="Move up">
          <Icon name="chevron" className="h-4 w-4 rotate-180" />
        </button>
        <button onClick={() => void moveTemplateStep(t.key, 1)} disabled={last} className="rounded-md p-1 hover:bg-stone-100 hover:text-stone-700 disabled:opacity-30" title="Move down">
          <Icon name="chevron" className="h-4 w-4" />
        </button>
        <button onClick={onEdit} className="rounded-md p-1 hover:bg-stone-100 hover:text-stone-700" title="Edit">
          <Icon name="edit" className="h-4 w-4" />
        </button>
        <button onClick={remove} className="rounded-md p-1 hover:bg-red-50 hover:text-red-600" title="Remove">
          <Icon name="trash" className="h-4 w-4" />
        </button>
      </div>
    </li>
  );
}
