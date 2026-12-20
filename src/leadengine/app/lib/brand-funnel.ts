// The agency's own /book funnel inside the app: a short intro-call booker for prospects. Edit the words for your agency
// (skill: customise). The booking lands in your own account's leads.
import type { FunnelConfig, WeekTemplate } from './brand-types';
import { BRAND } from './brand-agency';
import { TRIAL } from '../../server/_offer';

export const FUNNEL: FunnelConfig = {
  landing: {
    eyebrow: 'For UK local service businesses',
    headline: 'Book a 15-minute intro call',
    headlineAccent: 'intro call',
    heroImage: '/app/funnel/hero.jpg',
    heroAlt: 'One of our clients at work',
    heroBadge: { icon: 'spark', text: `Live in 24 hours · ${TRIAL.label}` },
    quizNote: 'takes 30 seconds',
    reassure: 'A short call to check your area is open and what the system would look like for you.',
    trust: 'One business per type per area.',
  },
  questions: [
    {
      id: 'type',
      title: 'What kind of business is it?',
      short: 'Type',
      columns: 2,
      options: [
        { label: 'Home improvement', icon: 'home' },
        { label: 'Fitness or wellbeing', icon: 'dumbbell' },
        { label: 'Medical or dental', icon: 'heart' },
        { label: 'Something else local', icon: 'spark' },
      ],
    },
    {
      id: 'ads',
      title: 'Running Meta ads at the moment?',
      short: 'Ads',
      columns: 2,
      options: [
        { label: 'Yes, with an agency', icon: 'users' },
        { label: 'Yes, myself', icon: 'spark' },
        { label: 'Not right now', icon: 'clock' },
        { label: 'Never have', icon: 'help' },
      ],
    },
    {
      id: 'when',
      title: 'When suits a call?',
      short: 'When',
      columns: 2,
      options: [
        { label: 'Mornings', icon: 'sunrise', hours: [9, 12] },
        { label: 'Afternoons', icon: 'sun', hours: [12, 18] },
      ],
    },
  ],
  form: {
    title: 'Where should we send the call details?',
    hint: 'We confirm on WhatsApp.',
    fineprint: 'We never share your details.',
    briefLabel: 'Your answers',
    button: 'Pick a time →',
  },
  processing: { title: 'Finding call times', lines: ['Saving your answers', 'Checking your area', "Checking this week's times"], ms: 1500 },
  calendar: {
    title: 'Pick a time',
    titleWithName: '{first}, pick a time',
    hint: 'A 15-minute call with us.',
    daysAhead: 10,
    button: 'Confirm my call →',
    bonus: null,
    pickedLabel: 'Picked for you',
    allLabel: 'All times',
    unit: ['time', 'times'],
    meetLine: "I'll call you on the number you gave, {first}.",
    slotMeta: 'with {coach} · {min} min · phone',
    summaryMeta: 'with {coach} · {min} min · free',
    showSpaces: false,
  },
  booking: { type: 'phone_call', durationMin: 15, label: 'Intro call', formName: 'Website funnel', icsName: 'intro-call.ics' },
  confirmation: {
    title: "You're booked in",
    body: 'Your intro call is confirmed. We will message you on WhatsApp before it.',
    prefill: "Hi, it's {first}. I've just booked an intro call for {when}.",
    buttonLabel: 'Message us on WhatsApp',
    whenLine: 'Intro call with {coach} · free',
    reminder: 'Need to move it? Message us and we will find another time.',
    whatHappensTitle: 'What happens next',
    whatHappens: [
      { title: 'We check your area', text: 'One business per type per area.' },
      { title: 'The call', text: 'Fifteen minutes on what the system would look like for you.' },
      { title: 'You decide', text: `If it is a fit, the ${TRIAL.label} goes live within 24 hours.` },
    ],
    bringTitle: 'Have to hand',
    bring: ['Roughly what you spend on marketing now.', 'The areas you cover.', 'Questions. Bring all of them.'],
    faqTitle: 'Questions people ask',
    faqs: [
      { q: `What does the ${TRIAL.label} cover?`, a: 'The full system installed for the trial: ads, funnel, follow-up and your own portal.' },
      { q: 'Is there a contract?', a: 'No. Monthly, cancel in two clicks.' },
    ],
  },
  ui: { tapDelay: 200, haptics: true, confetti: true },
  footer: `© ${BRAND.name}`,
};

export const WEEK: WeekTemplate = {
  1: [{ time: '09:30', cls: 'Intro call', coach: 'Owner' }, { time: '11:00', cls: 'Intro call', coach: 'Owner' }, { time: '14:00', cls: 'Intro call', coach: 'Owner' }, { time: '16:00', cls: 'Intro call', coach: 'Owner' }],
  2: [{ time: '09:30', cls: 'Intro call', coach: 'Owner' }, { time: '11:00', cls: 'Intro call', coach: 'Owner' }, { time: '14:00', cls: 'Intro call', coach: 'Owner' }, { time: '16:00', cls: 'Intro call', coach: 'Owner' }],
  3: [{ time: '09:30', cls: 'Intro call', coach: 'Owner' }, { time: '11:00', cls: 'Intro call', coach: 'Owner' }, { time: '14:00', cls: 'Intro call', coach: 'Owner' }, { time: '16:00', cls: 'Intro call', coach: 'Owner' }],
  4: [{ time: '09:30', cls: 'Intro call', coach: 'Owner' }, { time: '11:00', cls: 'Intro call', coach: 'Owner' }, { time: '14:00', cls: 'Intro call', coach: 'Owner' }, { time: '16:00', cls: 'Intro call', coach: 'Owner' }],
  5: [{ time: '09:30', cls: 'Intro call', coach: 'Owner' }, { time: '11:00', cls: 'Intro call', coach: 'Owner' }, { time: '14:00', cls: 'Intro call', coach: 'Owner' }],
  6: [],
  0: [],
};
