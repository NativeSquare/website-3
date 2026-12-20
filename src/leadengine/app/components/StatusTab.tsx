import { origine } from '../lib/base';
import { useMemo, useState } from 'react';
import { launchApi, useStore } from '../lib/store';
import type { Account, Campaign, GoLiveItem } from '../lib/types';
import { goLiveChecks, goLiveSummary } from '../lib/checks';
import { relTime } from '../lib/format';
import { Card, Icon, btn } from './ui';

/** The Status tab (Sam, 2 Dec 2026): one go-live checklist, nothing else. Rows tick themselves from what the app can see; "Check now"
 *  asks Meta and the live page (api/launch `check`) and ticks the rows that need that; anything the system cannot see is ticked by hand
 *  here or from chat (`launch.py <slug> done <key>`). The last row is "Ads live". */
export default function StatusTab({ a, params, onNav }: { a: Account; params: URLSearchParams; onNav: (to: string) => void }) {
  const { creatives, ads, campaigns } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  const base = `/clients/${a.slug}`;
  const selectedSlug = params.get('campaign');
  const primary = campaigns.find((c) => c.is_primary);
  const campaign: Campaign | undefined = selectedSlug ? (campaigns.find((c) => c.slug === selectedSlug) ?? primary) : primary;
  const origin = origine();
  const items = useMemo(() => goLiveChecks({ account: a, campaign, creatives, ads, origin }), [a, campaign, creatives, ads, origin]);
  const sum = goLiveSummary(items);
  const checkedAt = (campaign?.launch ?? a.launch)?.checks?.at ?? a.launch?.checks?.at ?? null;
  const campaignArg = campaign ? { campaignId: campaign.id } : {};
  const check = async () => {
    setBusy('check');
    await launchApi({ action: 'check', accountId: a.id, ...campaignArg });
    setBusy(null);
  };
  const tick = async (x: GoLiveItem) => {
    if (x.auto === true) return; // the system ticked it; nothing to do by hand
    setBusy(x.key);
    if (x.manual) await launchApi({ action: 'check_mark', accountId: a.id, ...campaignArg, key: x.key, done: false });
    else {
      const note = window.prompt(`Tick "${x.label}" as done. Anything to note? (optional)`, '');
      if (note === null) { setBusy(null); return; }
      await launchApi({ action: 'check_mark', accountId: a.id, ...campaignArg, key: x.key, done: true, note });
    }
    setBusy(null);
  };
  const allDone = sum.done === sum.total;
  return (
    <div className="space-y-3">
      {campaigns.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {campaigns.map((c) => (
            <button key={c.id} onClick={() => onNav(`${base}/status?campaign=${c.slug}`)}
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset transition ${campaign?.id === c.id ? 'bg-stone-900 text-white ring-stone-900' : 'ring-stone-200 text-stone-500 hover:ring-stone-400 hover:text-stone-800'}`}>
              <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${c.status === 'live' ? 'bg-emerald-400' : c.status === 'paused' ? 'bg-stone-400' : 'bg-amber-400'}`} />
              {c.name}
            </button>
          ))}
        </div>
      )}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-3">
          <div>
            <p className="text-sm font-bold text-stone-900">{allDone ? 'Live. Everything is ticked.' : `${sum.done} of ${sum.total} done`}</p>
            <p className="text-[11px] text-stone-500">
              {allDone ? 'Nothing left on the list.' : sum.next ? <>Next: <span className="font-semibold text-stone-700">{sum.next.label}</span></> : null}
              {sum.unchecked ? <span className="text-stone-400"> · {sum.unchecked} need a check</span> : null}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {checkedAt && <span className="text-[11px] text-stone-400">Checked {relTime(checkedAt)}</span>}
            <button onClick={() => void check()} disabled={busy === 'check'} className={`${btn.dark} h-8 px-3 text-xs`} title="Ask Meta and the live page, then tick what passes">
              <Icon name="refresh" className={`h-3.5 w-3.5 ${busy === 'check' ? 'animate-spin' : ''}`} /> {busy === 'check' ? 'Checking…' : 'Check now'}
            </button>
          </div>
        </div>
        <ol className="divide-y divide-stone-50">
          {items.map((x, n) => <Row key={x.key} n={n + 1} x={x} last={n === items.length - 1} busy={busy === x.key} onTick={() => void tick(x)} onNav={onNav} />)}
        </ol>
        <p className="border-t border-stone-100 px-4 py-2 text-[11px] text-stone-400">
          Ticks come from the app and from Check now. Tick a box yourself when it has been done outside the app; in chat, "tick off {sum.next ? sum.next.label.toLowerCase() : 'ads live'} for {a.name}" does the same.
        </p>
      </Card>
    </div>
  );
}

function Row({ n, x, last, busy, onTick, onNav }: { n: number; x: GoLiveItem; last: boolean; busy: boolean; onTick: () => void; onNav: (to: string) => void }) {
  const verified = x.auto === true;
  const byHand = !verified && !!x.manual;
  const external = x.link && /^https?:\/\//.test(x.link);
  const box = x.done
    ? (verified ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-stone-800 bg-stone-800 text-white')
    : x.auto === false ? 'border-red-300 bg-white hover:border-red-500' : 'border-stone-300 bg-white hover:border-stone-500';
  return (
    <li className={`flex items-start gap-3 px-4 py-2.5 ${last ? 'bg-stone-50/60' : ''}`}>
      <button onClick={onTick} disabled={busy || verified} title={verified ? 'Verified by the app' : byHand ? `Ticked by hand${x.manual?.by ? ` · ${x.manual.by}` : ''} · click to untick` : 'Tick as done'}
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition ${box} ${verified ? 'cursor-default' : ''} ${busy ? 'opacity-50' : ''}`}>
        {x.done ? <Icon name="check" className="h-3.5 w-3.5" /> : null}
      </button>
      <div className="min-w-0 flex-1">
        <p className={`text-sm ${x.done ? 'font-medium text-stone-500 line-through decoration-stone-300' : last ? 'font-bold text-stone-900' : 'font-semibold text-stone-900'}`}>
          <span className="mr-1.5 text-[11px] font-semibold tabular-nums text-stone-300">{n}</span>{x.label}
        </p>
        <p className="truncate text-[11px] text-stone-500" title={x.detail}>
          {byHand ? <span className="text-stone-400">Ticked by hand{x.manual?.by ? ` · ${x.manual.by.split('@')[0]}` : ''} · {relTime(x.manual!.at)}{x.manual?.note ? ` · ${x.manual.note}` : ''}{x.auto === false ? ` · app still sees: ${x.detail}` : ''}</span>
            : <>{x.detail}{x.at ? <span className="text-stone-300"> · checked {relTime(x.at)}</span> : null}</>}
        </p>
      </div>
      {x.link ? (external ? <a href={x.link} target="_blank" rel="noreferrer" className={`${btn.ghost} shrink-0`} title="Open"><Icon name="external" className="h-3 w-3" /></a> : <button onClick={() => onNav(x.link!)} className={`${btn.ghost} shrink-0`} title="Go there"><Icon name="right" className="h-3 w-3" /></button>) : null}
    </li>
  );
}
