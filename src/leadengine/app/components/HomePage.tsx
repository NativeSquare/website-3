import { useMemo } from 'react';
import { useStore } from '../lib/store';
import { countsAsClient, moneyOf, trialInfo, type Account, type Payment } from '../lib/types';
import { STAGE, displayStage, readinessFromStats, stageBadge } from '../lib/readiness';
import { healthFor } from '../lib/health';
import { leadEngineMrr } from '../lib/metrics';
import { firstName, fmtDay, gbp, gbp2, num } from '../lib/format';
import { Icon, btn } from './ui';
import { Mark } from './ClientsPage';
import { TRIAL } from '../lib/offer';

type TodayItem = {
  key: string;
  account: Account;
  what: string;
  why: string;
  to: string;
  buttonLabel: string;
  tone: 'red' | 'amber';
};

export default function HomePage({ onNav }: { onNav: (to: string) => void }) {
  const { accounts, stats, me, payments, allSteps, targetCpl } = useStore();

  const { today, build, clients, money } = useMemo(() => {
    const real = accounts.filter(countsAsClient);
    const statOf = new Map(stats.map((s) => [s.account_id, s]));
    const payOf = new Map<string, Payment[]>();
    for (const p of payments) payOf.set(p.account_id, [...(payOf.get(p.account_id) ?? []), p]);
    const stepsOf = new Map<string, typeof allSteps>();
    for (const s of allSteps) stepsOf.set(s.account_id, [...(stepsOf.get(s.account_id) ?? []), s]);

    const now = Date.now();
    const todayItems: TodayItem[] = [];
    let inBuild = 0, readyToLaunch = 0, waitingOnUs = 0, waitingOnClient = 0;
    let liveCount = 0, atRisk = 0, totalLeads30d = 0, totalAdLeads30d = 0, totalSpend30d = 0;
    let mrr = 0;

    for (const a of real) {
      const s = statOf.get(a.id);
      const r = readinessFromStats(a, stepsOf.get(a.id) ?? [], s, payOf.get(a.id) ?? []);
      const stage = displayStage(a, r);

      // Panel: build
      if (stage === 'onboarding') {
        inBuild++;
        if (r.missing.some((i) => i.waitingOn === 'us')) waitingOnUs++;
        if (r.missing.some((i) => i.waitingOn === 'client')) waitingOnClient++;
      }
      if (stage === 'ready') readyToLaunch++;

      // Panel: clients
      if (stage === 'live' || stage === 'paid') liveCount++;
      if (s) { totalLeads30d += s.leads_30d; totalAdLeads30d += s.ad_leads_30d; totalSpend30d += s.spend_30d; }

      // Panel: money
      mrr += leadEngineMrr(a).mrr;

      // Today: Test Drive ended
      if (stageBadge(a, now)) {
        todayItems.push({ key: `trial-ended-${a.id}`, account: a, what: `${TRIAL.shortLabel} ended, no decision`, why: 'Book the follow-up call: convert, extend or close.', to: `/clients/${a.slug}`, buttonLabel: 'Open record', tone: 'red' });
      } else if (a.status === 'trial') {
        const t = trialInfo(a, now);
        if (t && t.daysLeft <= 2) {
          todayItems.push({ key: `trial-soon-${a.id}`, account: a, what: `${TRIAL.shortLabel} ends ${fmtDay(t.ends)}`, why: 'Line up the follow-up conversation.', to: `/clients/${a.slug}`, buttonLabel: 'Open record', tone: 'amber' });
        }
      }

      // Today: health
      if (stage === 'live' || stage === 'paid') {
        const h = healthFor(a, stage, s, targetCpl);
        if (h.level === 'risk') {
          atRisk++;
          todayItems.push({ key: `risk-${a.id}`, account: a, what: `At risk · ${h.reason}`, why: '', to: `/clients/${a.slug}/campaign`, buttonLabel: 'Open campaign', tone: 'red' });
        } else if (h.level === 'watch') {
          todayItems.push({ key: `watch-${a.id}`, account: a, what: `Watch · ${h.reason}`, why: '', to: `/clients/${a.slug}/campaign`, buttonLabel: 'Open campaign', tone: 'amber' });
        }
      }

      // Today: ready to launch
      if (stage === 'ready') {
        todayItems.push({ key: `ready-${a.id}`, account: a, what: 'Ready to launch', why: 'All 8 readiness items are done.', to: `/clients/${a.slug}/campaign`, buttonLabel: 'Open campaign', tone: 'amber' });
      }

      // Today: in-build items waiting on us
      if (stage === 'onboarding') {
        const usItems = r.missing.filter((i) => i.waitingOn === 'us');
        if (usItems.length > 0) {
          todayItems.push({ key: `build-${a.id}`, account: a, what: `${usItems.length} item${usItems.length === 1 ? '' : 's'} waiting on us`, why: usItems[0].label, to: `/clients/${a.slug}/campaign`, buttonLabel: 'Open campaign', tone: 'amber' });
        }
      }
    }

    // Red before amber
    todayItems.sort((a, b) => (a.tone === 'red' && b.tone !== 'red' ? -1 : b.tone === 'red' && a.tone !== 'red' ? 1 : 0));

    const mon = moneyOf(payments.filter((p) => real.some((a) => a.id === p.account_id)));
    const avgCpl = totalAdLeads30d > 0 ? totalSpend30d / totalAdLeads30d : null;

    return {
      today: todayItems,
      build: { inBuild, readyToLaunch, waitingOnUs, waitingOnClient },
      clients: { live: liveCount, atRisk, leads30d: totalLeads30d, cpl30d: avgCpl },
      money: { mrr, month: mon.month, total: mon.total, paying: real.filter((a) => a.status === 'paid').length },
    };
  }, [accounts, stats, payments, allSteps, targetCpl]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Morning' : hour < 18 ? 'Afternoon' : 'Evening';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="display text-2xl">
          {greeting}, {me ? firstName(me.name) : 'team'}
        </h1>
        <p className="text-xs text-stone-500">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </div>

      <section>
        <h2 className="mb-2 text-sm font-bold text-stone-900">Today</h2>
        {today.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-200 bg-white px-6 py-6 text-center text-sm text-stone-500">Nothing needs you today.</div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
            <ul className="divide-y divide-stone-100">
              {today.map((item) => (
                <li key={item.key} className="flex items-center gap-3 px-4 py-3">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${item.tone === 'red' ? 'bg-red-500' : 'bg-amber-400'}`} />
                  <Mark account={item.account} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-stone-900">{item.account.name}</p>
                    <p className="truncate text-xs text-stone-600">{item.what}{item.why ? ` · ${item.why}` : ''}</p>
                  </div>
                  <button onClick={() => onNav(item.to)} className={`${btn.secondary} shrink-0 h-8 px-2.5 text-xs`}>
                    {item.buttonLabel}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Build" onTitleClick={() => onNav('/clients')}>
          <PanelRow label="In build" value={num(build.inBuild)} to="/clients" onNav={onNav} />
          <PanelRow label="Ready to launch" value={num(build.readyToLaunch)} to="/clients" onNav={onNav} />
          <PanelRow label="Waiting on us" value={num(build.waitingOnUs)} to="/clients" onNav={onNav} />
          <PanelRow label="Waiting on client" value={num(build.waitingOnClient)} to="/clients" onNav={onNav} />
        </Panel>
        <Panel title="Clients" onTitleClick={() => onNav('/clients')}>
          <PanelRow label="Live" value={num(clients.live)} to="/clients" onNav={onNav} />
          <PanelRow label="At risk" value={num(clients.atRisk)} to="/clients" onNav={onNav} />
          <PanelRow label="Leads · last 30 days" value={num(clients.leads30d)} to="/ads" onNav={onNav} />
          <PanelRow label="CPL · last 30 days" value={clients.cpl30d !== null ? gbp2(clients.cpl30d) : '—'} to="/ads" onNav={onNav} />
        </Panel>
        <Panel title="Money" onTitleClick={() => onNav('/payments')}>
          <PanelRow label="MRR" value={gbp(money.mrr)} to="/clients" onNav={onNav} accent={money.mrr > 0} />
          <PanelRow label="Collected · this month" value={gbp(money.month)} to="/payments" onNav={onNav} accent={money.month > 0} />
          <PanelRow label="Collected · all time" value={gbp(money.total)} to="/payments" onNav={onNav} />
          <PanelRow label="Paying clients" value={num(money.paying)} to="/clients" onNav={onNav} />
        </Panel>
      </div>

      <div className="hidden text-[10px] text-stone-400">
        Stage counts: {Object.entries(STAGE).map(([k, v]) => `${v.label}: ${k}`).join(' · ')}
      </div>
    </div>
  );
}

function Panel({ title, onTitleClick, children }: { title: string; onTitleClick: () => void; children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
      <button onClick={onTitleClick} className="flex w-full items-center justify-between border-b border-stone-100 px-4 py-3 text-left hover:bg-stone-50">
        <span className="text-sm font-bold text-stone-900">{title}</span>
        <Icon name="right" className="h-3.5 w-3.5 text-stone-400" />
      </button>
      <div className="divide-y divide-stone-100">{children}</div>
    </div>
  );
}

function PanelRow({ label, value, to, onNav, accent }: { label: string; value: string; to: string; onNav: (to: string) => void; accent?: boolean }) {
  return (
    <button onClick={() => onNav(to)} className="flex w-full items-center justify-between px-4 py-2.5 text-left hover:bg-stone-50">
      <span className="text-xs text-stone-500">{label}</span>
      <span className={`text-sm font-bold tabular-nums ${accent ? 'text-brand' : 'text-stone-900'}`}>{value}</span>
    </button>
  );
}
