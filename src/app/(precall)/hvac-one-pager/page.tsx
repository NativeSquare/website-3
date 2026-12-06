import type { Metadata } from "next";
import { Roboto_Condensed } from "next/font/google";
import SansParametres from "../components/SansParametres";
import LecteurDemo from "./LecteurDemo";
import "./hvac-one-pager.css";

/* Le one-pager HVAC (06/12/2026) : un document qui se lit seul, sans personne
   pour le commenter. Il reprend la proposition de valeur et les illustrations
   de la fiche du parcours (atlas/agence/mentorat-angelo/call-assets/parcours-lead-v3-2026-11-27.html)
   et explique chaque point en mots simples : ce que le patron vit, ce qu'on met
   en place, ce qu'il y gagne. Les explications viennent de
   atlas/agence/acquisition/setter/setter-1-services-2026-11-17-v1.md.

   Il part par texto aux patrons qui ont deja reserve. Aucun prix, aucun chiffre
   de resultat, aucune garantie, aucun cas client. Non indexee et absente du menu :
   on n'y arrive que par un lien. `SansParametres` ne garde que les utm du texto
   (utm_content = un code muet par prospect), pour savoir qui l'ouvre sans mettre
   de nom dans l'URL. */

export const metadata: Metadata = {
  title: "Your growth plan · NativeSquare",
  robots: { index: false, follow: false },
};

const condense = Roboto_Condensed({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--hop-fc",
});

const ICONES = {
  pin: (
    <>
      <path d="M12 21s7-6.2 7-11.2a7 7 0 1 0-14 0C5 14.8 12 21 12 21z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  mega: (
    <>
      <path d="M3 10v4h4l8 5V5l-8 5H3z" />
      <path d="M18.5 9a4.5 4.5 0 0 1 0 6" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.5-4.5" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3.2 3 3.2 15 0 18M12 3c-3.2 3-3.2 15 0 18" />
    </>
  ),
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />,
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.6-4 3.2-6 6.5-6s5.9 2 6.5 6" />
      <path d="M16 4.7a3.5 3.5 0 0 1 0 6.6M17.5 14.3c2.3.6 3.7 2.6 4 5.7" />
    </>
  ),
  chat: <path d="M4 5h16v11H10l-6 4z" />,
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 7 9-7" />
    </>
  ),
} as const;

function Ic({ n }: { n: keyof typeof ICONES }) {
  return (
    <svg className="hop-ic" viewBox="0 0 24 24" aria-hidden="true">
      {ICONES[n]}
    </svg>
  );
}

function Fleche() {
  return (
    <svg className="hop-arrow" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12h15M13 6l6 6-6 6" />
    </svg>
  );
}

/* Un point du document : le titre, l'illustration a gauche, le texte a droite. */
function Point({
  n,
  titre,
  visuel,
  dit,
  children,
  gain,
}: {
  n: number;
  titre: string;
  visuel: React.ReactNode;
  dit: string;
  children: React.ReactNode;
  gain: React.ReactNode;
}) {
  return (
    <section className="hop-sec">
      <div className="hop-top">
        <span className="hop-no">{n}</span>
        <h2>{titre}</h2>
      </div>
      <div className="hop-body">
        <div className="hop-vis">{visuel}</div>
        <div className="hop-txt">
          <p className="hop-said">{dit}</p>
          <p>{children}</p>
          <p className="hop-gain">
            <b>What you get</b>
            {gain}
          </p>
        </div>
      </div>
    </section>
  );
}

const SOURCES: { n: keyof typeof ICONES; t: string }[] = [
  { n: "mega", t: "Facebook ads" },
  { n: "search", t: "Google ads" },
  { n: "pin", t: "Google Maps profile" },
  { n: "globe", t: "Local search" },
  { n: "star", t: "Reviews" },
  { n: "users", t: "Referrals" },
];

/* Les cases du calendrier : celles qui s'allument, comme dans le parcours. */
const JOURS = [0, 2, 3, 6, 8, 9, 10, 12, 14, 15, 17, 18, 21, 23];

export default function HvacOnePagerPage() {
  return (
    <div className={`hop ${condense.variable}`}>
      <SansParametres />

      <div className="hop-in">
        <section className="hop-dream">
          <div>
            <p className="hop-kick">Your growth plan</p>
            <h1>
              A calendar full of <em>qualified customers.</em>
            </h1>
            <div className="hop-legend">
              <span className="hop-leg-a">We bring you qualified customers</span>
              <span className="hop-leg-b">You close and do the job</span>
            </div>
          </div>
          <div className="hop-cal" aria-hidden="true">
            <div className="hop-days">
              {["MON", "TUE", "WED", "THU", "FRI"].map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>
            <div className="hop-slots">
              {Array.from({ length: 25 }, (_, i) =>
                JOURS.includes(i) ? (
                  <i
                    key={i}
                    className="j"
                    style={{ ["--d" as string]: `${JOURS.indexOf(i) * 0.12}s` }}
                  />
                ) : (
                  <i key={i} />
                ),
              )}
            </div>
          </div>
        </section>

        <p className="hop-intro">
          Most HVAC owners lose jobs in the gaps between a lead and a paid job. Here are the five
          things we set up for you. They run all day while you are on the job, and you can check
          everything in one place.
        </p>

        <Point
          n={1}
          titre="More homeowners asking for you"
          dit="“I only get work from referrals.”"
          visuel={
            <>
              <div className="hop-src-grid">
                {SOURCES.map((s) => (
                  <div key={s.t} className="hop-src">
                    <Ic n={s.n} />
                    {s.t}
                  </div>
                ))}
              </div>
              <div className="hop-lead-row">
                <Fleche />
                <span className="hop-lead">Lead</span>
              </div>
            </>
          }
          gain="A steady flow of homeowners asking for estimates, without you running the ads."
        >
          We run the ads that bring new homeowners to you. We also set up your Google Maps profile
          and your local search, so people find you there too. Every one of them goes straight into
          the steps below.
        </Point>

        <Point
          n={2}
          titre="Every new lead hears back in minutes"
          dit="“I call people back when I get a minute.”"
          visuel={
            <>
              <div className="hop-flow">
                <div className="hop-b hop-g0">New lead</div>
                <Fleche />
                <div className="hop-b hop-g1">Called in minutes</div>
                <Fleche />
                <div className="hop-b hop-g2">Questions answered</div>
                <Fleche />
                <div className="hop-b hop-g3">Booked on your calendar</div>
              </div>
              <LecteurDemo src="/precall/demo-appel-house-restoration.m4a" />
            </>
          }
          gain="The homeowner talks to someone while they are still looking at their phone, before they call the next company. More of the leads you already pay for turn into booked estimates."
        >
          The moment someone fills in a form or asks for an estimate, we reach out within minutes,
          answer their questions and book the visit in your calendar. Press play to hear an example
          call. After about 30 minutes, a lead is almost dead.<sup>1</sup>
        </Point>

        <Point
          n={3}
          titre="No estimate goes quiet"
          dit="“I send the estimate and never hear back.”"
          visuel={
            <div className="hop-nurt">
              <div className="hop-col">
                <div className="hop-b hop-g0">Estimate sent, no answer</div>
                <div className="hop-b hop-g0">Not ready yet</div>
              </div>
              <Fleche />
              <div className="hop-b hop-g1">
                Text and email follow-up
                <span className="hop-msgs">
                  <Ic n="chat" />
                  <Ic n="mail" />
                  <Ic n="chat" />
                  <Ic n="mail" />
                </span>
              </div>
              <Fleche />
              <div className="hop-b hop-g3">A clear yes or no</div>
            </div>
          }
          gain="Estimates that went quiet get an answer, and you stop carrying the chasing in your head."
        >
          After an estimate goes out, we follow up by text and email until the customer says yes or
          no. We do the same with people who were not ready the first time.
        </Point>

        <Point
          n={4}
          titre="Jobs hiding in your old list"
          dit="“I have old leads and past customers I never got back to.”"
          visuel={
            <>
              <div className="hop-react">
                <div className="hop-dots" aria-hidden="true">
                  {Array.from({ length: 20 }, (_, i) => (
                    <i key={i} style={{ ["--d" as string]: `${((i * 7) % 20) * 0.13}s` }} />
                  ))}
                </div>
                <div className="hop-b hop-dk">
                  <span className="hop-teal">We reach out</span>
                  <small>Each one gets a reason to come back. Those who say yes get booked.</small>
                </div>
              </div>
              <p className="hop-cap">Old leads, unsold estimates, past customers</p>
            </>
          }
          gain="Jobs from people you already paid to reach or already know, with no new ad spend."
        >
          We go through your old leads and past customers, wherever they sit: your phone, a
          spreadsheet or your CRM. We contact each one with a reason to come back and book the ones
          who say yes.
        </Point>

        <Point
          n={5}
          titre="Every job brings the next one"
          dit="“We only have a few reviews.”"
          visuel={
            <div className="hop-flow">
              <div className="hop-b hop-g0">Job done</div>
              <Fleche />
              <div className="hop-b hop-g1">
                One-tap review
                <span className="hop-stars" aria-hidden="true">
                  ★★★★★
                </span>
              </div>
              <Fleche />
              <div className="hop-b hop-g2">
                Referral link<small>shared with a friend</small>
              </div>
              <Fleche />
              <div className="hop-b hop-g3">A new customer</div>
            </div>
          }
          gain="Reviews help homeowners choose you, and the referral link makes it easy for a customer to pass your name on."
        >
          After each finished job, the customer gets a text with a one-tap link to leave a Google
          review, and a link they can share with a friend.
        </Point>

        <section className="hop-who">
          <div className="hop-who-a">
            <h3>We run</h3>
            <ul>
              <li>Bringing in new homeowners</li>
              <li>Calling every lead fast</li>
              <li>Following up on estimates</li>
              <li>Waking up your old list</li>
              <li>Reviews and referrals</li>
            </ul>
          </div>
          <div className="hop-who-b">
            <h3>Your part</h3>
            <ul>
              <li>Close the deal</li>
              <li>Do great work</li>
            </ul>
          </div>
        </section>

        <p className="hop-next">
          When we talk, we will go through these five steps for your company and see where jobs
          slip away today.
        </p>

        <p className="hop-note">
          <sup>1</sup> J. Oldroyd, K. McElheran, D. Elkington,{" "}
          <a href="https://scholarsarchive.byu.edu/facpub/9711" target="_blank" rel="noreferrer">
            The Short Life of Online Sales Leads
          </a>
          , Harvard Business Review, 2011. Summary in{" "}
          <a
            href="https://www.cbsnews.com/news/online-sales-leads-how-long-are-they-hot/"
            target="_blank"
            rel="noreferrer"
          >
            CBS MoneyWatch
          </a>
          , 2010.
        </p>
      </div>
    </div>
  );
}
