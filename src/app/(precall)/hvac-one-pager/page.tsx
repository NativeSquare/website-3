import type { Metadata } from "next";
import { Roboto_Condensed } from "next/font/google";
import SansParametres from "../components/SansParametres";
import LecteurDemo from "./LecteurDemo";
import "./hvac-one-pager.css";

/* Le one-pager HVAC (06/12/2026) : la fiche du parcours qu'on montre a chaque
   discovery call, mise en page web et tournee vers ce que le patron y gagne.
   Source : atlas/agence/mentorat-angelo/call-assets/parcours-lead-v3-2026-11-27.html
   (memes etapes, memes phrases d'accroche, meme demo audio).

   Il part par texto aux patrons qui ont deja reserve. Aucun prix, aucun chiffre
   de resultat, aucun cas client. Non indexee et absente du menu : on n'y arrive
   que par un lien. `SansParametres` ne garde que les utm du texto (utm_content =
   un code muet par prospect), pour savoir qui l'ouvre sans mettre de nom dans l'URL. */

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
  cam: (
    <>
      <path d="M3 8h4l2-3h6l2 3h4v11H3z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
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

function Tete({ n, titre, sous }: { n: number; titre: string; sous: string }) {
  return (
    <div className="hop-top">
      <span className="hop-no">{n}</span>
      <div>
        <h2>{titre}</h2>
        <p>{sous}</p>
      </div>
    </div>
  );
}

const SOURCES: { n: keyof typeof ICONES; t: string }[] = [
  { n: "mega", t: "Meta Ads" },
  { n: "search", t: "Google Ads" },
  { n: "pin", t: "Google profile" },
  { n: "globe", t: "Website + SEO" },
  { n: "cam", t: "Content" },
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

        <div className="hop-grid">
          <section className="hop-panel">
            <Tete n={1} titre="Get found" sous="More homeowners asking for you" />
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
            <p className="hop-punch">Homeowners find you.</p>
          </section>

          <section className="hop-panel">
            <Tete n={2} titre="Speed to lead" sous="Every new lead hears back in minutes" />
            <div className="hop-flow">
              <div className="hop-b hop-g0">Lead comes in</div>
              <Fleche />
              <div className="hop-b hop-g1">Called in minutes</div>
              <Fleche />
              <div className="hop-b hop-g2">Qualified</div>
              <Fleche />
              <div className="hop-b hop-g3">Booked on your calendar</div>
            </div>
            <LecteurDemo src="/precall/demo-appel-house-restoration.m4a" />
            <p className="hop-fine">
              After about 30 minutes, a lead is almost dead.<sup>1</sup>
            </p>
            <p className="hop-punch">First to call wins.</p>
          </section>

          <section className="hop-panel">
            <Tete n={3} titre="Nurture" sous="Leads and estimates don't go cold" />
            <div className="hop-nurt">
              <div className="hop-col">
                <div className="hop-b hop-g0">Not ready yet</div>
                <div className="hop-b hop-g0">Estimate still open</div>
              </div>
              <Fleche />
              <div className="hop-b hop-g1">
                Follow-up
                <span className="hop-msgs">
                  <Ic n="chat" />
                  <Ic n="mail" />
                  <Ic n="chat" />
                  <Ic n="mail" />
                </span>
              </div>
              <Fleche />
              <div className="hop-b hop-g3">Back on your calendar</div>
            </div>
            <p className="hop-punch">No lead gets forgotten.</p>
          </section>

          <section className="hop-panel">
            <Tete n={4} titre="Reactivation" sous="Jobs hiding in your old list" />
            <div className="hop-react">
              <div className="hop-dots" aria-hidden="true">
                {Array.from({ length: 20 }, (_, i) => (
                  <i key={i} style={{ ["--d" as string]: `${((i * 7) % 20) * 0.13}s` }} />
                ))}
              </div>
              <div className="hop-b hop-dk">
                <span className="hop-teal">Same system</span>
                <small>Contacts each one with a reason to come back and books those who say yes.</small>
              </div>
            </div>
            <p className="hop-cap">Old leads, unsold estimates, past customers</p>
            <p className="hop-punch">Money you already paid for.</p>
          </section>

          <section className="hop-panel">
            <Tete n={5} titre="Reviews and referrals" sous="After every job" />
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
              <div className="hop-b hop-g3">New lead, new job</div>
            </div>
            <p className="hop-punch">Each job brings the next one.</p>
          </section>

          <section className="hop-who">
            <div className="hop-who-a">
              <h3>We run</h3>
              <ul>
                <li>Bringing in leads</li>
                <li>Fast follow-up</li>
                <li>Qualifying them</li>
                <li>Nurture and reactivation</li>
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
        </div>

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
