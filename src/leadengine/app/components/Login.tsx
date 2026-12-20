import { useState, type FormEvent } from 'react';
import { BRAND } from '../lib/brand';
import { source } from '../lib/source';
import { btn, input } from './ui';

export default function Login({ error, onClear, checking }: { error: string | null; onClear: () => void; checking: boolean }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null); onClear();
    const msg = await source.signInWithLink(email);
    if (msg) setErr(msg); else setSent(true);
    setBusy(false);
  }

  return (
    <div className="flex min-h-full flex-col bg-ink">
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
          <div className="mb-6 flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-ink">
              <img src={BRAND.logoMark} alt="" className="h-8 w-auto" />
            </span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">{BRAND.name}</p>
              <h1 className="display text-lg">Sign in</h1>
            </div>
          </div>
          <label className="block text-xs font-medium text-stone-600">Email</label>
          <input className={`${input} mt-1`} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          {(err || error) && <p className="mt-3 text-sm text-red-600">{err ?? error}</p>}
          <button type="submit" className={`${btn.primary} mt-5 w-full`} disabled={busy || checking || sent}>
            {busy || checking ? 'Sending…' : sent ? 'Link sent. Check your email.' : 'Email me a sign-in link'}
          </button>
          <p className="mt-4 text-center text-xs text-stone-400">The link works once, for 10 minutes, in this browser.</p>
        </form>
      </div>
    </div>
  );
}
