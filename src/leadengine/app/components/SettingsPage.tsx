import { useState } from 'react';
import { saveSettings, useStore } from '../lib/store';
import { BRAND } from '../lib/brand';
import { source } from '../lib/source';
import { enableNotifications, localNotify, promptInstall, usePwa } from '../lib/pwa';
import { Card, Icon, Label, Pill, btn, input } from './ui';

export default function SettingsPage() {
  const { settings, me, ads, lastAdSync } = useStore();
  const pwa = usePwa();
  const [wa, setWa] = useState(settings.whatsapp_number);
  const [testing, setTesting] = useState(false);

  const notifOk = pwa.notifications === 'granted';

  return (
    <div className="space-y-4">
      <h1 className="display text-2xl">Settings</h1>
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Install */}
        <Card className="p-4">
          <div className="flex items-start gap-3">
            <img src="/app/icons/ns-tile.svg" alt="" className="h-12 w-12 rounded-xl" />
            <div className="flex-1">
              <p className="font-bold">{pwa.standalone ? 'Installed on this device' : 'Install on your phone'}</p>
              <p className="mt-0.5 text-xs text-stone-500">Runs full-screen like a native app, works offline for what you've already seen, and can send notifications.</p>
            </div>
            {pwa.standalone && <Pill cls="bg-emerald-50 text-emerald-800 ring-emerald-200">✓ Installed</Pill>}
          </div>
          {!pwa.standalone && (
            <div className="mt-3 space-y-2 text-sm">
              {pwa.installable && (
                <button onClick={() => void promptInstall()} className={btn.primary}>
                  <Icon name="download" className="h-4 w-4" /> Install {BRAND.shortName}
                </button>
              )}
              <ol className="list-decimal space-y-1 rounded-lg bg-stone-50 px-4 py-3 pl-8 text-xs text-stone-700">
                {pwa.ios ? (
                  <>
                    <li>
                      Open this page in <span className="font-semibold">Safari</span>.
                    </li>
                    <li>
                      Tap the <span className="font-semibold">Share</span> button <Icon name="share" className="inline h-3.5 w-3.5" /> at the bottom.
                    </li>
                    <li>
                      Scroll and tap <span className="font-semibold">Add to Home Screen</span>, then <span className="font-semibold">Add</span>.
                    </li>
                    <li>Open it from the home screen. Notifications only work from the installed app on iPhone.</li>
                  </>
                ) : (
                  <>
                    <li>
                      Open this page in <span className="font-semibold">Chrome</span> on your phone.
                    </li>
                    <li>
                      Tap the <span className="font-semibold">⋮</span> menu, then <span className="font-semibold">Add to Home screen</span> (or “Install app”).
                    </li>
                    <li>Open it from the home screen.</li>
                  </>
                )}
              </ol>
            </div>
          )}
        </Card>

        {/* Notifications */}
        <Card className="p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand/10 text-brand">
              <Icon name="bell" className="h-6 w-6" />
            </span>
            <div className="flex-1">
              <p className="font-bold">Notifications</p>
              <p className="mt-0.5 text-xs text-stone-500">New leads the moment they come in, reminders before bookings, and a nudge when someone no-shows.</p>
            </div>
            <Pill cls={notifOk ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : pwa.notifications === 'denied' ? 'bg-red-50 text-red-800 ring-red-200' : 'bg-stone-100 text-stone-600 ring-stone-200'}>
              {pwa.notifications === 'unsupported' ? 'Not supported here' : pwa.notifications === 'denied' ? 'Blocked' : notifOk ? (pwa.pushSubscribed ? '✓ On · push' : '✓ On') : 'Off'}
            </Pill>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {!notifOk && pwa.notifications !== 'unsupported' && (
              <button onClick={() => void enableNotifications(me?.id ?? null)} className={btn.primary} disabled={pwa.notifications === 'denied'}>
                <Icon name="bell" className="h-4 w-4" /> Enable notifications
              </button>
            )}
            {notifOk && (
              <button
                onClick={async () => {
                  setTesting(true);
                  const ok = await localNotify(BRAND.appName, 'Notifications are working 💪', '/');
                  setTesting(false);
                  if (!ok) alert('Could not show a notification. On iPhone, open the app from the home screen first.');
                }}
                className={btn.secondary}
                disabled={testing}
              >
                Send a test
              </button>
            )}
          </div>
          {pwa.notifications === 'denied' && <p className="mt-2 text-xs text-red-600">Notifications are blocked for this site in your phone settings. Allow them there, then come back.</p>}
          {pwa.ios && !pwa.standalone && <p className="mt-2 text-xs text-stone-500">iPhone: add the app to your home screen first, then enable notifications from inside it.</p>}
          <div className="mt-4 space-y-2 border-t border-stone-100 pt-3">
            <Toggle label="New lead comes in" checked={settings.notify_new_lead} onChange={(v) => saveSettings({ notify_new_lead: v })} />
            <Toggle label={`Booking reminder (${settings.reminder_minutes} min before)`} checked={settings.notify_booking_reminder} onChange={(v) => saveSettings({ notify_booking_reminder: v })} />
            <Toggle label="Someone no-shows" checked={settings.notify_no_show} onChange={(v) => saveSettings({ notify_no_show: v })} />
            <div className="flex items-center gap-2 text-sm">
              <span className="flex-1 text-stone-700">Reminder lead time</span>
              <select className={`${input} w-28 py-1`} value={settings.reminder_minutes} onChange={(e) => saveSettings({ reminder_minutes: Number(e.target.value) })}>
                {[15, 30, 60, 120, 1440].map((m) => (
                  <option key={m} value={m}>
                    {m >= 1440 ? '1 day' : m >= 60 ? `${m / 60} hr` : `${m} min`}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </Card>

        {/* WhatsApp */}
        <Card className="p-4">
          <p className="font-bold">WhatsApp Business</p>
          <p className="mt-0.5 text-xs text-stone-500">Every WhatsApp button opens a chat with the lead in the WhatsApp app on this phone (Business or personal, whichever is installed). This is the gym's number, used in the message templates and the “message us” link you put in ads.</p>
          <div className="mt-3 flex gap-2">
            <input className={input} inputMode="tel" value={wa} onChange={(e) => setWa(e.target.value)} placeholder="07…" />
            <button onClick={() => saveSettings({ whatsapp_number: wa.trim() })} className={btn.dark} disabled={wa.trim() === settings.whatsapp_number}>
              Save
            </button>
          </div>
          {settings.whatsapp_number && (
            <a href={`https://wa.me/${settings.whatsapp_number.replace(/\D/g, '').replace(/^0/, BRAND.countryCode)}`} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs text-brand underline">
              Test the “message us” link ↗
            </a>
          )}
        </Card>

        {/* Integrations */}
        <Card className="p-4">
          <p className="font-bold">Connections</p>
          <ul className="mt-3 divide-y divide-stone-100 text-sm">
            <Conn name="Meta ads" state={ads.length ? 'on' : 'setup'} note={lastAdSync ? `Last sync ${new Date(lastAdSync).toLocaleString('en-GB')}` : 'Connect the ad account in Onboarding, then Sync Meta'} />
            <Conn name="Funnel → CRM" state="on" note="The client's funnel posts every lead to /api/lead with this client's secret. Each new lead triggers the push notification." />
            <Conn name="Database + logins" state="on" note="Supabase · realtime on" />
            <Conn name="Calendar" state="on" note="Every booking has “Google Cal” and “.ics” buttons. Two-way sync with Google Calendar is the next step (needs a Google sign-in)." />
            <Conn name="Email" state="on" note="Email buttons open your mail app with a pre-filled message. Sending from inside the CRM would need an email provider (Resend / Gmail API)." />
            <Conn name="SMS" state="soon" note="Not built yet. Twilio or a GHL number would add text reminders and two-way SMS." />
            <Conn name="Social scheduling" state="soon" note="Not built yet. Posting to Instagram and Facebook from here needs a Meta app review, so it is a separate piece of work." />
          </ul>
        </Card>

        {/* Brand */}
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-ink">
              <img src={BRAND.logoMark} alt="" className="h-8 w-auto" />
            </span>
            <div>
              <p className="font-bold">{BRAND.name}</p>
              <p className="text-xs text-stone-500">{BRAND.address}</p>
            </div>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            <dt className="text-stone-400">Phone</dt>
            <dd>{BRAND.phone}</dd>
            <dt className="text-stone-400">Mobile</dt>
            <dd>{BRAND.mobile}</dd>
            <dt className="text-stone-400">Email</dt>
            <dd>{BRAND.email}</dd>
            <dt className="text-stone-400">Website</dt>
            <dd>
              <a href={BRAND.website} target="_blank" rel="noreferrer" className="text-brand underline">
                {BRAND.website.replace('https://', '')}
              </a>
            </dd>
            <dt className="text-stone-400">Colours</dt>
            <dd className="flex gap-1">
              {Object.values(BRAND.colours).map((c) => (
                <span key={c} className="h-4 w-4 rounded ring-1 ring-stone-200" style={{ background: c }} title={c} />
              ))}
            </dd>
          </dl>
          <p className="mt-3 text-[11px] text-stone-400">Branding, plans, classes, demo data and the funnel live in brands/{BRAND.slug}/. Add a folder like it to make this CRM another business's.</p>
        </Card>

        {/* Demo / account */}
        <Card className="p-4">
          <Label>Account</Label>
          <p className="mt-1 text-sm">
            Signed in as <span className="font-semibold">{me?.name}</span>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={() => void source.signOut()} className={btn.secondary}>
              <Icon name="logout" className="h-4 w-4" /> Sign out
            </button>
          </div>
        </Card>
      </div>
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <span className="flex-1 text-stone-700">{label}</span>
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={`relative h-6 w-11 rounded-full transition ${checked ? 'bg-brand' : 'bg-stone-300'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </label>
  );
}

function Conn({ name, state, note }: { name: string; state: 'on' | 'setup' | 'demo' | 'soon'; note: string }) {
  const pill = state === 'on' ? ['Connected', 'bg-emerald-50 text-emerald-800 ring-emerald-200'] : state === 'setup' ? ['Needs setup', 'bg-amber-50 text-amber-800 ring-amber-200'] : state === 'demo' ? ['Demo', 'bg-sky-50 text-sky-800 ring-sky-200'] : ['Not yet', 'bg-stone-100 text-stone-600 ring-stone-200'];
  return (
    <li className="flex items-start gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{name}</p>
        <p className="text-xs text-stone-500">{note}</p>
      </div>
      <Pill cls={pill[1]}>{pill[0]}</Pill>
    </li>
  );
}
