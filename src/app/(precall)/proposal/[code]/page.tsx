import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { proposition } from "../../../../lib/propositions";
import Telecharger from "./Telecharger";
import "./proposal.css";

/* La proposition envoyee apres le call de vente : offre, contenu, prix, reponses
   aux questions posees au call du 17/12/2026, prochaines etapes. Les prix et les
   conditions recopient le contrat (version 6) : changer l'un, c'est changer
   l'autre. Le PDF « summary » est l'impression de cette page. */

export const metadata: Metadata = {
  title: "Your proposal · NativeSquare",
  robots: { index: false, follow: false },
};

const PROBLEMES = [
  "You only reach about half of your leads, even calling within 60 seconds.",
  "Many of them just want a price by email, and never become a meeting.",
  "The ones you do visit often have five quotes already.",
  "You don't own your website.",
  "Your ads aren't paying for themselves.",
];

const INCLUS: [string, string][] = [
  ["Call and qualify", "Every new lead from your ads and forms gets a call within minutes, evenings and weekends included. A voice agent asks your qualifying questions, answers inbound calls when you miss one, and books the appointment on your calendar."],
  ["Customer tracking tool", "One pipeline for every lead, appointment, quote and installation, owned by you. Each job is traced to its source and qualified leads are reported back to Meta, so your ads learn who your customer is. You get a monthly report with the cost per installation."],
  ["Quote when it fits", "For a lead who only wants a price, the AI writes a quote from your price list, as a range or an exact figure. You choose whether to review it first. It is followed up until you get a clear answer."],
  ["Follow-up", "Texts, emails and calls (WhatsApp or Messenger where available) to leads who don't answer, until they say yes or no, plus reminders before each appointment."],
  ["Reviews and referrals", "A review request after each installation, a referral link for your customers, and your Google Business Profile set up or cleaned up."],
  ["Ads", "Meta ads (plus a funnel for Google Ads and your website) with creatives aimed at the homeowner you want and a short form with qualifying questions. You approve the first set before it runs."],
  ["Your website", "A new website with landing pages built to convert, connected to the system. The domain, content and site belong to you."],
];

const QUESTIONS: [string, string][] = [
  ["What counts as a qualified appointment, and what about no-shows?", "Defined below and written into the agreement. Tell us within 48 hours that nobody came, or that it didn't qualify, and if we agree it is replaced or credited."],
  ["What do you get besides the appointments?", "The seven pieces listed above, including the website and the tracking tool."],
  ["Who owns the website, the ad account and the customer data?", "You do."],
  ["Who follows up with the people who don't answer?", "We do, automatically and by phone."],
  ["Is there a monthly minimum or a minimum term?", "Yes. A 2 month minimum term, and from month 3 a minimum of $1,000 a month."],
  ["When do you pay the setup fee?", "$300 at signature. The other $3,700 only after your first installed job from our system."],
];

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ preview?: string }>;
}) {
  const { code } = await params;
  const p = proposition(code);
  if (!p) notFound();

  return (
    <div className="prop">
      <article>
        <p className="kick">Proposal prepared for {p.prenom} Isaacson · December 18, 2026</p>
        <h1>{p.prenom}, here is everything we talked about</h1>
        <p>
          What we would build for your HVAC business, what it costs, your questions from our call,
          and what happens next.
        </p>
        <Telecharger code={code} apercu={(await searchParams).preview !== undefined} />

        <h2>What you told us</h2>
        <ul>{PROBLEMES.map((t) => <li key={t}>{t}</li>)}</ul>

        <h2>What we build for you</h2>
        {INCLUS.map(([titre, texte]) => (
          <div className="bloc" key={titre}>
            <h3>{titre}</h3>
            <p>{texte}</p>
          </div>
        ))}
        <p>
          After launch we keep running it: updates, monitoring of calls and tracking, new ads in
          place of the weak ones, and a review of your numbers with you each month.
        </p>

        <h2>Your SEO and GEO strategy</h2>
        <p>
          We build a search strategy for your business. We create the pages that matter and optimize
          them for what homeowners in your area search, both on classic Google search and in AI tools
          such as ChatGPT (GEO).
        </p>
        <p>
          It works with your reviews and your Google Business Profile to bring you traffic you don&rsquo;t
          pay for on each click. Those visitors go through the same form, follow-up and tracking as your
          ad leads, and their qualified appointments count like the others.
        </p>
        <p>
          This builds over months, and we can&rsquo;t promise a ranking or a mention by an AI tool. Link
          building and further content production are not part of this agreement.
        </p>

        <h2>What it costs</h2>
        <table>
          <tbody>
            <tr><th>At signature</th><td><b>$300</b>, part of the setup fee.</td></tr>
            <tr><th>After your first win</th><td><b>$3,700</b>, the rest of the $4,000 setup fee (website included), due within 7 days. No first win, no balance.</td></tr>
            <tr><th>Then</th><td><b>$200</b> per qualified appointment scheduled after your first win. We never charge per lead.</td></tr>
            <tr><th>From month 3</th><td>A minimum of <b>$1,000</b> a month. In months 1 and 2 you only pay appointments that are due.</td></tr>
            <tr><th>Ads, paid to Meta</th><td>At least <b>$2,500</b> a month ($5,000 recommended), paid by you directly to Meta from the day the ads run.</td></tr>
          </tbody>
        </table>
        <p>
          Your &ldquo;first win&rdquo; is the first installation from a homeowner who reached you
          through our ads, forms, calls or messages.
        </p>
        <ul>
          <li>The $300 is refunded if you stop after the system is ready and before your first win. It is not refunded if you stop before the system is ready.</li>
          <li>If you stop before your first win and then install, within 90 days, for a homeowner who came through our system, the setup fee is still due.</li>
          <li>The minimum term is 2 months from the day the ads go live. After that, either side can stop with 30 days&rsquo; notice.</li>
          <li>AI usage (voice agent, AI messages and quotes) is included up to $300 a month. Above that, we may charge the difference after showing you the figures.</li>
        </ul>

        <h2>What a qualified appointment is</h2>
        <p>The homeowner owns the home, lives in the zones we agree on, has a real HVAC need and asks for a quote. The time is confirmed with them and sits on your shared calendar.</p>
        <p>It counts as held unless you tell us within 48 hours that nobody was there or that it did not qualify, with the reason.</p>

        <h2>Comparing your options</h2>
        <p>You mentioned offers from $70 per qualified appointment with no other fees, and others with higher ongoing fees. These are worth asking each company. Here are our answers.</p>
        {QUESTIONS.map(([q, r]) => (
          <div className="bloc" key={q}>
            <h3>{q}</h3>
            <p>{r}</p>
          </div>
        ))}

        <h2>Why we think we can do better than your current Facebook ads</h2>
        <p>When half of the leads never answer, we look at who the ads attract and at what happens after the form. We work on both: the ad content and form questions, the signal sent back to Meta, then the call and the follow-up.</p>
        <p>We can&rsquo;t promise a number of appointments or sales. Our appointment fees only start after you have installed your first job from our system, so we need this to work for you.</p>

        <h2>Next steps</h2>
        <ol>
          <li>Read the service agreement and send us your questions.</li>
          <li>When you are ready, tell us. We send it for signature with the $300 payment link.</li>
          <li>You send us your business details, service zones, prices and brands, and access to your calendar, Meta page and ad account, and Google Business Profile. The full list is in Article 4.1 of the agreement.</li>
          <li>We build. Plan on 3 to 4 weeks once we have the signature, the deposit and all your items. We are aiming to have you set up in January.</li>
          <li>You approve the first ads, and they go live.</li>
        </ol>

        <h2>Who you would be working with</h2>
        <p>
          NativeSquare SAS, 60 rue François 1er, 75008 Paris, France (company registration SIRET
          995 089 851 00019). Alexandre Pelloux, founder. The agreement is under French law, with
          disputes heard in Paris.
        </p>
        <p>
          Text Alex at <a href="sms:+12187724594">(218) 772-4594</a>, reply to our email, or{" "}
          <a href="https://cal.com/nativesquare-office-orlgbk/discovery-call">pick a time to talk</a>.
        </p>
        <p className="note">This summary is for reading. The service agreement is what binds both sides.</p>
      </article>
    </div>
  );
}
