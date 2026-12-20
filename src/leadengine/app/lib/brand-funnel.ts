// The agency's own /book funnel inside the app: a short intro-call booker for prospects. Edit the words for your agency
// (skill: customise). The booking lands in your own account's leads.
import type { FunnelConfig, WeekTemplate } from './brand-types';
import { BRAND } from './brand-agency';

export const FUNNEL: FunnelConfig = {
  landing: {
    eyebrow: 'For HVAC owners doing $1M+ a year',
    headline: 'Book a 15-minute intro call',
    headlineAccent: 'intro call',
    heroImage: '/app/funnel/hero.jpg',
    heroAlt: 'An HVAC crew on the job',
    heroBadge: { icon: 'spark', text: 'Pay per appointment' },
    quizNote: 'takes 30 seconds',
    reassure: 'A short call on your market, your install calendar and what each booked appointment would cost you.',
    trust: 'You pay for appointments, not for promises.',
  },
  questions: [
    {
      id: 'type',
      title: 'What do you want more of?',
      short: 'Focus',
      columns: 2,
      options: [
        { label: 'System replacements', icon: 'home' },
        { label: 'New installs', icon: 'spark' },
        { label: 'Service and repair', icon: 'users' },
        { label: 'Maintenance plans', icon: 'heart' },
      ],
    },
    {
      id: 'ads',
      title: 'Running Meta ads right now?',
      short: 'Ads',
      columns: 2,
      options: [
        { label: 'Yes, with an agency', icon: 'users' },
        { label: 'Yes, in house', icon: 'spark' },
        { label: 'Not right now', icon: 'clock' },
        { label: 'Never have', icon: 'help' },
      ],
    },
    {
      id: 'when',
      title: 'When is a good time to talk?',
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
    hint: 'We confirm by text.',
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
    body: 'Your intro call is confirmed. We will text you before it.',
    prefill: "Hi, it's {first}. I've just booked an intro call for {when}.",
    buttonLabel: 'Text us',
    whenLine: 'Intro call with {coach} · free',
    reminder: 'Need to move it? Message us and we will find another time.',
    whatHappensTitle: 'What happens next',
    whatHappens: [
      { title: 'We study your market', text: 'Your service area, your competitors and the ads they run.' },
      { title: 'The call', text: 'Fifteen minutes on what the system would look like for you.' },
      { title: 'You decide', text: 'If it is a fit, we build your ads and follow-up.' },
    ],
    bringTitle: 'Have to hand',
    bring: ['What you spend on marketing each month.', 'Your service area.', 'Your average install ticket and close rate.'],
    faqTitle: 'Questions people ask',
    faqs: [
      { q: 'What do I pay for?', a: 'Booked appointments. You also cover your own ad spend.' },
      { q: 'Who answers the leads?', a: 'We follow up with every lead and put the qualified ones on your calendar.' },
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
