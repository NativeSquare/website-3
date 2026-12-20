import { useEffect, useState } from 'react';
import { BRAND } from '../lib/brand';
import { VideoSlot } from './OnboardFx';

/**
 * /filming-guide: the public "How to film your ads" page every client's shot list links to. No login, no shell.
 * Opened on a phone right before filming, so it is one scroll, big type, few words. The section order is also the
 * running order of Sam's walkthrough video.
 *
 * TO FINISH (all in this block):
 *  - WALKTHROUGH_URL: paste the Loom / YouTube / Vimeo link once the walkthrough is filmed.
 *  - DONT: the two "don't" stills are Sam himself. Energy and "Each clip stands alone" carry a "do" example only (Sam, 26 Nov 2026).
 * The "do" examples are real Uplift Wandsworth clips from the OS folder/clients/uplift-wandsworth (720p H.264 copies, HDR tone-mapped):
 * clip-5010/5013/5014/5015/5023/5050 = Talking head clips/IMG_<n>.MOV, ad-01 = completed-ads/AD-01 Anti-Gym.mp4.
 * DO NOT DEPLOY until Uplift has agreed to their coach's face being on a public page.
 */
const WALKTHROUGH_URL = 'https://www.loom.com/embed/ca9af376cfa5469982e4770d1bf6882e';
const M = '/app/filming-guide';

type Media = { poster: string; video?: string } | null;
const DO = {
  framing: { poster: `${M}/do-framing.jpg` },
  lens: { poster: `${M}/do-lens.jpg` },
  energy: { poster: `${M}/poster-5050.jpg`, video: `${M}/clip-5050.mp4` },
  body: { poster: `${M}/poster-5023.jpg`, video: `${M}/clip-5023.mp4` },
  stitched: { poster: `${M}/poster-ad-01.jpg`, video: `${M}/ad-01.mp4` },
  hook: { poster: `${M}/poster-5015.jpg`, video: `${M}/clip-5015.mp4` },
  bodyCard: { poster: `${M}/poster-5013.jpg`, video: `${M}/clip-5013.mp4` },
  cta: { poster: `${M}/poster-5014.jpg`, video: `${M}/clip-5014.mp4` },
} satisfies Record<string, Media>;
const DONT = {
  framing: { poster: `${M}/dont-framing.jpg` }, // Sam, 26 Nov 2026: phone low, light behind
  lens: { poster: `${M}/dont-lens.jpg` }, // Sam, 26 Nov 2026: eyes on the screen
} satisfies Record<string, Media>;

const display = { fontFamily: 'var(--font-display)', letterSpacing: '-.02em' } as const;

export default function FilmingGuide() {
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => {
    document.title = `How to film your ads · ${BRAND.name}`;
  }, []);

  return (
    <div className="min-h-full bg-stone-50 pb-6">
      <div className="mx-auto max-w-lg px-4 pt-5">
        <header className="mb-5 flex items-center justify-between">
          <img src="/app/icons/ns-tile.svg" alt={BRAND.name} className="h-6 w-auto" />
          <span className="font-mono text-[10px] uppercase tracking-widest text-stone-400">Filming guide</span>
        </header>

        {/* 1 · Hero */}
        <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
          <VideoSlot url={WALKTHROUGH_URL || undefined} title="Watch this first" caption="A quick walkthrough from Alex" />
          <h1 className="text-[2.4rem] font-extrabold leading-[1.02] text-ink" style={display}>
            How to film <span className="text-accent">your ads</span>
          </h1>
          <p className="mt-3 text-[19px] font-medium leading-snug text-stone-800">Real clips from you beat stock footage. These become your ads.</p>
          <p className="mt-3 inline-flex rounded-full bg-stone-100 px-3.5 py-2 text-[15px] font-semibold text-stone-700">About 20 minutes. Fine to do over 2 sessions.</p>
        </section>

        <Section n={1} title="Framing">
          <Points
            items={[
              'Phone upright (portrait)',
              'Eye level, about arm’s length',
              'Head and shoulders, a little space above your head',
              'Face a window or a light. Never have it behind you',
            ]}
          />
          <DoDont
            good={DO.framing}
            goodCap="Upright, eye level, light on her face"
            bad={DONT.framing}
            badCap="Light behind you, phone too low"
            onPlay={setPlaying}
          />
        </Section>

        <Section n={2} title="Look at the lens">
          <Big>Look at the little camera dot. Not at yourself on screen.</Big>
          <DoDont good={DO.lens} goodCap="Eyes on the lens" bad={DONT.lens} badCap="Eyes on the screen" onPlay={setPlaying} />
        </Section>

        <Section n={3} title="Energy">
          <Points items={['About 20% more than normal. The camera flattens you', 'Smile', 'Talk like you’re texting a friend']} />
          <div className="mx-auto mt-5 w-1/2">
            <Tile media={DO.energy} kind="do" onPlay={setPlaying} />
            <p className="mt-2 text-center text-[15px] font-semibold leading-snug text-stone-700">Big smile, bit louder than normal</p>
          </div>
        </Section>

        {/* 4 · the big one */}
        <section className="mt-4 rounded-3xl bg-ink p-5 text-white shadow-lg">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-sm font-extrabold">4</span>
            <span className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider">Most important</span>
          </div>
          <h2 className="mt-3 text-[2rem] font-extrabold leading-[1.05]" style={display}>
            Each clip stands alone
          </h2>
          <ul className="mt-4 space-y-3 text-[19px] font-semibold leading-snug">
            <Rule ok>One line per clip</Rule>
            <Rule>
              No intros on bodies <span className="font-normal text-white/60">(“Hey, it’s Mike here…”)</span>
            </Rule>
            <Rule>
              No linking words <span className="font-normal text-white/60">(“so”, “and also”, “like I said”)</span>
            </Rule>
          </ul>
          <div className="mt-5 rounded-2xl bg-white/10 p-4">
            <p className="text-[13px] font-bold uppercase tracking-wider text-accent">Why</p>
            <p className="mt-1 text-[17px] leading-snug">We mix and match your clips in any order. So every clip has to make sense on its own.</p>
          </div>

          <div className="mt-5 grid grid-cols-2 items-center gap-3">
            <Tile media={DO.body} kind="do" dark onPlay={setPlaying} />
            <div className="space-y-4">
              <div>
                <p className="text-[12px] font-extrabold uppercase tracking-wider text-emerald-400">Right</p>
                <p className="mt-1 text-[15px] leading-snug text-white/90">“We built Uplift as an alternative to either expensive one-to-one PT or huge group classes…”</p>
              </div>
              <div>
                <p className="text-[12px] font-extrabold uppercase tracking-wider text-red-400">Wrong</p>
                <p className="mt-1 text-[15px] leading-snug text-white/90">
                  “<b className="text-accent">Hey, it’s Mike here.</b> <b className="text-accent">So, like I said,</b> we <b className="text-accent">also</b> install heat pumps as an alternative…”
                </p>
              </div>
            </div>
          </div>

          <button type="button" onClick={() => setPlaying(DO.stitched.video)} className="mt-5 flex w-full items-center gap-3 rounded-2xl bg-white p-2.5 text-left text-ink active:scale-[.99]">
            <span className="relative h-20 w-14 flex-none overflow-hidden rounded-xl bg-stone-200">
              <img src={DO.stitched.poster} alt="" loading="lazy" className="h-full w-full object-cover" />
              <PlayBadge small />
            </span>
            <span>
              <span className="block text-[17px] font-extrabold leading-tight">4 separate clips, 1 finished ad</span>
              <span className="mt-0.5 block text-sm text-stone-500">Tap to watch what yours become</span>
            </span>
          </button>
        </section>

        <Section n={5} title="Clean cuts">
          <Points items={['Pause 1 second before and after each line', 'Trip up? Pause, then restart the line. Keep recording', '2 to 3 takes of each']} />
        </Section>

        <Section n={6} title="Sound">
          <Points items={['Quiet room', 'No music, air con or wind', 'Don’t cover the mic with your hand']} />
        </Section>

        <Section n={7} title="Mix it up">
          <Points items={['3 to 4 different spots', 'Change your top if you can']} />
        </Section>

        <Section n={8} title="What you’ll film">
          <div className="space-y-2.5">
            <Card name="Hooks" len="3 to 5 sec" note="The opening line that stops the scroll." media={DO.hook} onPlay={setPlaying} />
            <Card name="Bodies" len="10 to 20 sec" note="One point about what you do." media={DO.bodyCard} onPlay={setPlaying} />
            <Card name="CTAs" len="5 sec" note="Tell them what to do next." media={DO.cta} onPlay={setPlaying} />
            <Card name="Full selfie ads" count="x 2 to 3" len="30 sec" note="No script needed. Follow 3 steps:">
              <ol className="mt-2 space-y-1 text-[16px] font-semibold text-stone-800">
                <li>1. The problem</li>
                <li>2. What we do</li>
                <li>3. The offer</li>
              </ol>
            </Card>
            <Card name="Confirmation video" len="20 to 30 sec" note="“Thanks for booking. Here’s what happens next.”" />
          </div>
          <p className="mt-4 rounded-2xl bg-accent/10 px-4 py-3 text-[16px] font-semibold text-ink">Your exact lines are in your personal shot list.</p>
        </Section>

        <Section n={9} title="Sending">
          <Points
            items={[
              { no: true, text: 'No editing, filters, captions or beauty mode' },
              'Upload straight from your camera roll, using the link in your shot list',
              'No need to rename anything',
            ]}
          />
        </Section>

        <Section n={10} title="Quick FAQ">
          <div className="divide-y divide-stone-200">
            <Faq q="Do I need a mic?" a="No. Your phone is fine in a quiet room." />
            <Faq q="Can staff film instead?" a="Yes. Anyone your customers meet is perfect. Same rules." />
            <Faq q="What if I hate being on camera?" a="Most people do. We only use your best takes, and it gets easier after the first few clips." />
            <Faq q="How many takes?" a="2 to 3 of each line. No more." />
          </div>
        </Section>

        <p className="px-2 py-12 text-center text-[2rem] font-extrabold leading-[1.08] text-ink" style={display}>
          Don’t overthink it. <span className="text-accent">Real beats perfect.</span>
        </p>
      </div>

      {playing && <Player src={playing} onClose={() => setPlaying(null)} />}
    </div>
  );
}

// ───────────────────────── pieces ─────────────────────────
function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
      <div className="mb-4 flex items-center gap-2.5">
        <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-ink text-sm font-extrabold text-white">{n}</span>
        <h2 className="text-[1.6rem] font-extrabold leading-tight text-ink" style={display}>
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}

const Tick = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4.5 10.5l3.5 3.5 7.5-8" />
  </svg>
);
const Cross = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden>
    <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />
  </svg>
);

function Points({ items }: { items: (string | { no: true; text: string })[] }) {
  return (
    <ul className="space-y-2.5">
      {items.map((it) => {
        const no = typeof it !== 'string';
        const text = typeof it === 'string' ? it : it.text;
        return (
          <li key={text} className="flex gap-3 text-[18px] font-medium leading-snug text-stone-800">
            <span className={`mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full ${no ? 'bg-red-100 text-red-600' : 'bg-emerald-100 text-emerald-700'}`}>
              {no ? <Cross className="h-3.5 w-3.5" /> : <Tick className="h-3.5 w-3.5" />}
            </span>
            {text}
          </li>
        );
      })}
    </ul>
  );
}

const Big = ({ children }: { children: React.ReactNode }) => <p className="text-[20px] font-semibold leading-snug text-stone-800">{children}</p>;

function Rule({ ok, children }: { ok?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className={`mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full ${ok ? 'bg-emerald-500' : 'bg-red-500'}`}>{ok ? <Tick className="h-3.5 w-3.5" /> : <Cross className="h-3.5 w-3.5" />}</span>
      <span>{children}</span>
    </li>
  );
}

function PlayBadge({ small }: { small?: boolean }) {
  return (
    <span className="absolute inset-0 flex items-center justify-center">
      <span className={`flex items-center justify-center rounded-full bg-white/95 shadow-lg ${small ? 'h-7 w-7' : 'h-12 w-12'}`}>
        <svg viewBox="0 0 24 24" className={small ? 'ml-0.5 h-3.5 w-3.5' : 'ml-0.5 h-5 w-5'} fill="#0083F5" aria-hidden>
          <path d="M7 4v16l14-8z" />
        </svg>
      </span>
    </span>
  );
}

/** One 9:16 example. `media` null = a clearly labelled placeholder until the real example is filmed. */
function Tile({ media, kind, dark, onPlay }: { media: Media; kind: 'do' | 'dont'; dark?: boolean; onPlay: (src: string) => void }) {
  const good = kind === 'do';
  const badge = (
    <span className={`absolute left-2 top-2 z-10 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-extrabold text-white shadow ${good ? 'bg-emerald-600' : 'bg-red-600'}`}>
      {good ? <Tick className="h-3 w-3" /> : <Cross className="h-3 w-3" />}
      {good ? 'Do' : 'Don’t'}
    </span>
  );
  if (!media) {
    return (
      <div className={`relative flex aspect-[9/16] flex-col items-center justify-center rounded-2xl border-2 border-dashed px-3 text-center ${dark ? 'border-white/30 bg-white/5 text-white/60' : 'border-stone-300 bg-stone-100 text-stone-500'}`} data-placeholder={kind}>
        {badge}
        <Cross className="h-9 w-9 text-red-500/70" />
        <span className="mt-2 text-[13px] font-semibold">Example coming soon</span>
      </div>
    );
  }
  const frame = `relative block aspect-[9/16] w-full overflow-hidden rounded-2xl bg-stone-200 ring-2 ${good ? 'ring-emerald-500' : 'ring-red-500'}`;
  const img = <img src={media.poster} alt="" loading="lazy" className="h-full w-full object-cover" />;
  if (!media.video) return <div className={frame}>{badge}{img}</div>;
  const v = media.video;
  return (
    <button type="button" className={frame} onClick={() => onPlay(v)} aria-label="Play example">
      {badge}
      {img}
      <PlayBadge />
    </button>
  );
}

function DoDont({ good, goodCap, bad, badCap, onPlay }: { good: Media; goodCap: string; bad: Media; badCap: string; onPlay: (src: string) => void }) {
  return (
    <div className="mt-5 grid grid-cols-2 gap-3">
      <div>
        <Tile media={good} kind="do" onPlay={onPlay} />
        <p className="mt-2 text-[15px] font-semibold leading-snug text-stone-700">{goodCap}</p>
      </div>
      <div>
        <Tile media={bad} kind="dont" onPlay={onPlay} />
        <p className="mt-2 text-[15px] font-semibold leading-snug text-stone-700">{badCap}</p>
      </div>
    </div>
  );
}

function Card({ name, count, len, note, media, onPlay, children }: { name: string; count?: string; len: string; note: string; media?: { poster: string; video: string }; onPlay?: (src: string) => void; children?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-stone-50 p-3 ring-1 ring-stone-200">
      {media && (
        <button type="button" onClick={() => onPlay?.(media.video)} className="relative h-24 w-[54px] flex-none overflow-hidden rounded-xl bg-stone-200" aria-label={`Play a ${name} example`}>
          <img src={media.poster} alt="" loading="lazy" className="h-full w-full object-cover" />
          <PlayBadge small />
        </button>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[19px] font-extrabold text-ink" style={display}>
            {name}
          </span>
          {count && <span className="text-[15px] font-bold text-stone-500">{count}</span>}
          <span className="ml-auto rounded-full bg-ink px-2.5 py-1 text-[12px] font-bold text-white">{len}</span>
        </div>
        <p className="mt-1 text-[16px] leading-snug text-stone-700">{note}</p>
        {children}
        {media && <p className="mt-1 text-[13px] font-semibold text-accent">Tap the clip for an example</p>}
      </div>
    </div>
  );
}

function Faq({ q, a }: { q: string; a: string }) {
  return (
    <div className="py-3 first:pt-0 last:pb-0">
      <p className="text-[18px] font-extrabold text-ink">{q}</p>
      <p className="mt-0.5 text-[17px] leading-snug text-stone-700">{a}</p>
    </div>
  );
}

/** Tap-to-play, full screen. Videos only load when someone asks for one, so the page stays light on mobile data. */
function Player({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4" onClick={onClose} role="dialog" aria-modal="true">
      <video src={src} autoPlay controls playsInline className="max-h-full max-w-full rounded-2xl" onClick={(e) => e.stopPropagation()} />
      <button type="button" onClick={onClose} className="safe-t absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white" aria-label="Close">
        <Cross className="h-5 w-5" />
      </button>
    </div>
  );
}
