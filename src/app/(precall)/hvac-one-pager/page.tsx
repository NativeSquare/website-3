import type { Metadata } from "next";
import SansParametres from "../components/SansParametres";
import "../cases/cas.css";
import "./hvac-one-pager.css";

/* Le one-pager HVAC (06/12/2026) : une page, pour les patrons HVAC qui ont
   deja un rendez-vous et qui veulent comprendre, sans video, ce que NativeSquare
   fait pour eux. Il part par texto, apres l'appel de confirmation.

   Il ne montre aucun cas client : on n'a pas encore de resultat HVAC a citer.
   Les reponses viennent de ce que les deux premiers prospects ont demande au
   telephone (mer. 02/12 et jeu. 03/12). Rien sur le prix ni sur les resultats.

   Non indexee et absente du menu : on n'y arrive que par le lien d'un texto.
   `SansParametres` ne garde que les utm que pose le texto (utm_content = un code
   opaque par prospect), pour savoir qui l'ouvre sans mettre de nom dans l'URL. */

export const metadata: Metadata = {
  title: "What we do for an HVAC company · NativeSquare",
  robots: { index: false, follow: false },
};

const ETAPES = [
  {
    titre: "We find the homeowners",
    texte:
      "We run ads for your company in your area. The people who respond are asking for HVAC work right now.",
  },
  {
    titre: "We talk to them first",
    texte:
      "Every homeowner who responds hears from us within minutes. We find out what's going on and whether it's a real job, and if you want, we send the estimate.",
  },
  {
    titre: "You show up",
    texte:
      "The good ones land on your calendar with what they need. You spend your time with homeowners who are ready to pay and fit your criteria.",
  },
];

const REPONSES = [
  {
    q: "Do you already have leads to give me?",
    r: "No. There's no list. We run the ads for your company, and the homeowners who respond come to you.",
  },
  {
    q: "Do I have to answer the phone?",
    r: "Not for new homeowners, they talk to us first. If we need something only you can answer, we transfer the call to you.",
  },
  {
    q: "Does anyone have to film me or visit my job site?",
    r: "No. Nobody comes to your site.",
  },
  {
    q: "Why all the questions about my business?",
    r: "What we build depends on your area and on how many jobs you want to take on. We can't say what would work without knowing that.",
  },
];

const SUR_LAPPEL = [
  "Thirty minutes on video. The link is in your confirmation text and email.",
  "You tell me where your leads come from today and what happens to them, which area you work, and how many jobs you'd take on.",
  "I show you how it would run for your company, and you decide if it's a fit.",
];

function Croisillons() {
  return (
    <>
      <i className="x tl" />
      <i className="x tr" />
      <i className="x bl" />
      <i className="x br" />
    </>
  );
}

export default function HvacOnePagerPage() {
  return (
    <>
      <SansParametres />

      <section className="cas-section">
        <article className="cas-page">
          <p className="cas-pill">For HVAC owners</p>
          <h1>What we do for an HVAC company</h1>
          <p className="cas-sub">
            We run ads for your company, talk to every homeowner who responds, and put
            the good ones on your calendar.
          </p>

          <ol className="hop-steps">
            {ETAPES.map((e, i) => (
              <li key={e.titre} className="hop-step corners">
                <Croisillons />
                <span className="hop-num">{i + 1}</span>
                <h2>{e.titre}</h2>
                <p>{e.texte}</p>
              </li>
            ))}
          </ol>

          <div className="cas-cols">
            <div className="cas-box cas-built corners">
              <Croisillons />
              <h2>
                <span className="cas-dot" />
                Straight answers
              </h2>
              <ul>
                {REPONSES.map((x) => (
                  <li key={x.q}>
                    <div>
                      <b>{x.q}</b>
                      <span>{x.r}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="cas-box corners">
              <Croisillons />
              <h2>
                <span className="cas-dot" />
                On our call
              </h2>
              <ul>
                {SUR_LAPPEL.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
              <p className="hop-prevoir">
                Have a rough idea of these numbers: the average ticket on a small job and on
                a big one, calls a day, and calls you miss.
              </p>
            </div>
          </div>

          <div className="hop-vite corners">
            <Croisillons />
            <h2>
              <span className="cas-dot" />
              How fast you call back matters
            </h2>
            <p>
              Harvard Business Review looked at how fast companies answer online leads, and
              most are too slow. The researcher behind it says to call within 5 minutes.
              After about 30 minutes, the lead is almost dead.<sup>1</sup>
            </p>
          </div>

          <footer className="cas-sign">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/precall/alexandre.png" alt="" width={46} height={46} />
            <div>
              <b>Alex</b> · Growth manager at NativeSquare
              <br />
              A question before our call? Just text me back.
            </div>
          </footer>

          <p className="hop-note">
            <sup>1</sup> J. Oldroyd, K. McElheran, D. Elkington,{" "}
            <a
              href="https://scholarsarchive.byu.edu/facpub/9711"
              target="_blank"
              rel="noreferrer"
            >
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
        </article>
      </section>
    </>
  );
}
