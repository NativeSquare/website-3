// Reports (Sam, 9 Dec 2026: "exported reports, so you can prompt Claude and Claude can save them there"). Two things:
//  1. every client's Reports folder in Drive (07 Reports & learnings): what Claude wrote for them, opened in one click;
//  2. a CSV of the client table (stage, health, dates, leads, cost per lead, money) for a spreadsheet.
// The numbers themselves live on the Dashboard; this page is for the documents.
import { useEffect, useMemo, useState } from 'react';
import { driveFiles, useStore } from '../lib/store';
import { HEALTH, countsAsClient, isClientAccount, type Payment } from '../lib/types';
import { STAGE, clientDates, displayStage, nextPayment, readinessFromStats } from '../lib/readiness';
import { healthFor } from '../lib/health';
import { costPerLead, leadEngineMrr } from '../lib/metrics';
import { fmtDate, gbp, num, relTime } from '../lib/format';
import { Card, Icon, btn, select } from './ui';
import { Mark } from './ClientsPage';

type DriveFile = { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; webViewLink?: string; thumbnailLink?: string; iconLink?: string };

export default function ReportsPage({ onNav }: { onNav: (to: string) => void }) {
  const { accounts, stats, payments, allSteps, targetCpl } = useStore();
  const clients = useMemo(() => accounts.filter((a) => isClientAccount(a) && !a.is_test).sort((a, b) => a.name.localeCompare(b.name)), [accounts]);
  const [sel, setSel] = useState<string>('');
  const [files, setFiles] = useState<DriveFile[] | null>(null);
  const [folderUrl, setFolderUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!sel && clients.length) setSel(clients.find((a) => ['trial', 'trial_ended', 'paid'].includes(a.status))?.id ?? clients[0].id);
  }, [clients, sel]);
  useEffect(() => {
    if (!sel) return;
    let dead = false;
    setLoading(true); setErr(null); setFiles(null); setFolderUrl(null);
    void driveFiles(sel, 'reports').then((r) => {
      if (dead) return;
      if (r.ok) { setFiles((r.files ?? []) as DriveFile[]); setFolderUrl(r.folderUrl ?? null); }
      else setErr(r.error ?? 'Could not read the folder');
      setLoading(false);
    });
    return () => { dead = true; };
  }, [sel]);

  const client = clients.find((a) => a.id === sel) ?? null;

  const rows = useMemo(() => {
    const statOf = new Map(stats.map((s) => [s.account_id, s]));
    const payOf = new Map<string, Payment[]>();
    for (const p of payments) payOf.set(p.account_id, [...(payOf.get(p.account_id) ?? []), p]);
    const stepsOf = new Map<string, typeof allSteps>();
    for (const s of allSteps) stepsOf.set(s.account_id, [...(stepsOf.get(s.account_id) ?? []), s]);
    return clients.filter(countsAsClient).map((a) => {
      const s = statOf.get(a.id);
      const pays = payOf.get(a.id) ?? [];
      const r = readinessFromStats(a, stepsOf.get(a.id) ?? [], s, pays);
      const stage = displayStage(a, r);
      const h = healthFor(a, stage, s, targetCpl);
      const d = clientDates(a, pays);
      const next = nextPayment(a, pays);
      const cpl = costPerLead(s?.spend_30d ?? 0, s?.ad_leads_30d ?? 0);
      return {
        Client: a.name, Trade: a.trade ?? '', Area: a.area ?? '', Contact: a.contact_name ?? '', Email: a.contact_email ?? '', Phone: a.contact_phone ?? '',
        Stage: STAGE[stage].label, Health: h.level ? HEALTH[h.level].label : '', 'Client since': d.clientSince.slice(0, 10), 'Paying since': d.payingSince ? d.payingSince.slice(0, 10) : '', 'Months active': d.monthsActive,
        'Leads 30d': s?.leads_30d ?? 0, 'Ad leads 30d': s?.ad_leads_30d ?? 0, 'Booked 30d': s?.booked_30d ?? 0, 'Spend 30d': Math.round((s?.spend_30d ?? 0) * 100) / 100, 'CPL 30d': cpl === null ? '' : Math.round(cpl * 100) / 100,
        'Live ads': s?.live_ads ?? 0, 'Last lead': s?.last_lead_at ? s.last_lead_at.slice(0, 10) : '', MRR: leadEngineMrr(a).mrr, 'Next payment': next ? next.date.slice(0, 10) : '', Plan: a.plan ?? '',
      };
    });
  }, [clients, stats, payments, allSteps, targetCpl]);

  const downloadCsv = () => {
    if (!rows.length) return;
    const head = Object.keys(rows[0]);
    const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const csv = [head.join(','), ...rows.map((r) => head.map((k) => esc((r as Record<string, unknown>)[k])).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `clients-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-2">
          <h1 className="display text-2xl">Reports</h1>
          <p className="text-xs text-stone-500">What Claude wrote for each client, filed in their Drive folder. In chat: "write a monthly report for {client?.name ?? 'a client'}".</p>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <button onClick={downloadCsv} disabled={!rows.length} className={`${btn.secondary} h-9`} title="Every client with stage, health, dates, leads, cost per lead and money">
            <Icon name="download" className="h-4 w-4" /> <span className="hidden sm:inline">Clients as CSV</span><span className="sm:hidden">CSV</span>
          </button>
          <button onClick={() => onNav('/b2b')} className={`${btn.secondary} h-9`}><Icon name="chart" className="h-4 w-4" /> <span className="hidden sm:inline">Numbers: Dashboard</span></button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select className={`${select} w-full sm:w-72`} value={sel} onChange={(e) => setSel(e.target.value)}>
          {clients.map((a) => <option key={a.id} value={a.id}>{a.name}{a.is_demo ? ' (demo)' : ''}</option>)}
        </select>
        {folderUrl && <a href={folderUrl} target="_blank" rel="noreferrer" className={`${btn.secondary} h-9`}><Icon name="folder" className="h-4 w-4" /> Open folder ↗</a>}
        {client && <button onClick={() => onNav(`/clients/${client.slug}`)} className={`${btn.ghost} h-9`}><Mark account={client} size="sm" /> <span className="ml-1">Open client</span></button>}
      </div>

      <Card>
        {!client ? (
          <p className="px-4 py-10 text-center text-sm text-stone-400">No clients yet.</p>
        ) : loading ? (
          <p className="px-4 py-10 text-center text-sm text-stone-400">Reading {client.name}'s Reports folder…</p>
        ) : err ? (
          <div className="px-4 py-8 text-center text-sm">
            <p className="text-stone-700">{err}</p>
            <p className="mt-1 text-xs text-stone-400">{/not created/i.test(err) ? 'Press Create on the client page (Settings → Drive) to build their folders.' : 'Drive needs to be set up (Settings → Connections).'}</p>
          </div>
        ) : !files?.length ? (
          <div className="px-4 py-10 text-center text-sm text-stone-500">
            Nothing filed for {client.name} yet.
            <p className="mt-1 text-xs text-stone-400">Reports Claude writes land here (07 Reports &amp; learnings). You can also drop files into the folder yourself.</p>
          </div>
        ) : (
          <ul className="divide-y divide-stone-100">
            {files.map((f) => (
              <li key={f.id}>
                <a href={f.webViewLink ?? `https://drive.google.com/file/d/${f.id}/view`} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-4 py-3 hover:bg-stone-50">
                  {f.iconLink ? <img src={f.iconLink} alt="" className="h-5 w-5 shrink-0" /> : <Icon name="file" className="h-5 w-5 shrink-0 text-stone-400" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-stone-900">{f.name}</span>
                    <span className="block text-[11px] text-stone-400">{f.modifiedTime ? `Updated ${relTime(f.modifiedTime)} · ${fmtDate(f.modifiedTime)}` : ''}{f.size ? ` · ${Math.round(Number(f.size) / 1024)} KB` : ''}</span>
                  </span>
                  <Icon name="external" className="h-4 w-4 shrink-0 text-stone-300" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <p className="text-[11px] text-stone-400">{num(rows.length)} clients in the CSV · MRR {gbp(rows.reduce((s, r) => s + r.MRR, 0))} · demo and test clients left out.</p>
    </div>
  );
}
