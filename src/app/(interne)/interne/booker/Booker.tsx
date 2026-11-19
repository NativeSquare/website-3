"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  EMAIL_1,
  EMAIL_2,
  EMAIL_3,
  SMS_1,
  SMS_2,
  SMS_3,
  heure,
  type Contact,
  type Message,
} from "../../../../lib/sequence-messages";

/* Qui ouvre la page. `null` : Alexandre, dont les heures sont celles de Paris.
   Sinon une setter, avec le fuseau que son lien personnel lui donne. */
type Setter = { nom: string; fuseau: string };

const FUSEAU_ALEXANDRE = "Europe/Paris";

/* Les fuseaux ou on appelle. Le libelle est celui qu'un patron americain
   emploie ; la valeur est le fuseau IANA que Cal.com attend. */
const FUSEAUX = [
  { valeur: "America/New_York", court: "ET", libelle: "Eastern" },
  { valeur: "America/Chicago", court: "CT", libelle: "Central" },
  { valeur: "America/Denver", court: "MT", libelle: "Mountain" },
  { valeur: "America/Los_Angeles", court: "PT", libelle: "Pacific" },
  { valeur: "Europe/Paris", court: "FR", libelle: "France" },
];

type Creneaux = Record<string, Array<{ start: string }>>;

/* Une carte de l'apercu : les emails portent leur rendu, les textos non. */
type Carte = {
  titre: string;
  objet?: string;
  texte: string;
  html?: string;
  indice?: string;
};

function numeroPropre(saisi: string): string {
  const chiffres = saisi.replace(/[^\d+]/g, "");
  if (chiffres.startsWith("+")) return chiffres;
  if (chiffres.length === 10) return `+1${chiffres}`;
  if (chiffres.length === 11 && chiffres.startsWith("1")) return `+${chiffres}`;
  return chiffres;
}

function jourCourt(iso: string, fuseau: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: fuseau }).format(new Date(iso));
}

/* L'heure chez la personne qui utilise la page. Un creneau de fin de journee
   americaine tombe le lendemain a Paris : quand le jour change, on le nomme,
   pour ne pas lire 3:30 AM comme s'il s'agissait du matin meme. */
function heureChezMoi(iso: string, fuseauLead: string, monFuseau: string): string {
  const h = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: monFuseau,
  }).format(new Date(iso));
  const memeJour = jourCourt(iso, fuseauLead) === jourCourt(iso, monFuseau);
  return `${memeJour ? "" : jourCourt(iso, monFuseau) + " "}${h} your time`;
}

/* « Tuesday, November 24 at 4:00 PM » dans le fuseau de la personne. */
function jourEtHeureChezMoi(iso: string, monFuseau: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: monFuseau,
  }).format(new Date(iso));
}

/* « Central Standard Time » : le nom du fuseau, pour que la personne voie
   a quoi la page se fie. */
function nomDuFuseau(fuseau: string): string {
  const parties = new Intl.DateTimeFormat("en-US", { timeZone: fuseau, timeZoneName: "long" }).formatToParts(
    new Date(),
  );
  return parties.find((p) => p.type === "timeZoneName")?.value ?? fuseau;
}

function carteEmail(titre: string, m: Message, indice?: string): Carte {
  return {
    titre,
    objet: m.objet,
    texte: m.texte,
    indice,
  };
}

/* L'email tel qu'il arrivera, dans son propre document : les styles en ligne
   de l'envoi ne croisent pas ceux du site. */
function RenduEmail({ html }: { html: string }) {
  const [hauteur, setHauteur] = useState(360);
  return (
    <iframe
      className="bk-mail"
      title="Email preview"
      srcDoc={html}
      style={{ height: hauteur }}
      onLoad={(e) => {
        const doc = e.currentTarget.contentDocument;
        if (doc) setHauteur(doc.documentElement.scrollHeight + 4);
      }}
    />
  );
}

export default function Booker({ setter }: { setter: Setter | null }) {
  const monFuseau = setter?.fuseau ?? FUSEAU_ALEXANDRE;

  const [prenom, setPrenom] = useState("");
  const [nom, setNom] = useState("");
  const [email, setEmail] = useState("");
  const [telephone, setTelephone] = useState("");
  const [entreprise, setEntreprise] = useState("");
  const [note, setNote] = useState("");
  const [fuseau, setFuseau] = useState(FUSEAUX[0].valeur);

  const [creneaux, setCreneaux] = useState<Creneaux>({});
  const [chargement, setChargement] = useState(false);
  const [creneau, setCreneau] = useState("");
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [fait, setFait] = useState<{ uid: string; etapes: string[] } | null>(null);
  const [quoId, setQuoId] = useState("");

  /* Ouvert depuis la campagne : la fiche arrive preremplie dans l'adresse, et
     l'identifiant Quo permet de marquer le contact « Booké » a la fin. */
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const lire = (cle: string) => p.get(cle) ?? "";
    if (lire("prenom")) setPrenom(lire("prenom"));
    if (lire("nom")) setNom(lire("nom"));
    if (lire("entreprise")) setEntreprise(lire("entreprise"));
    if (lire("telephone")) setTelephone(lire("telephone"));
    if (lire("note")) setNote(lire("note"));
    if (lire("fuseau") && FUSEAUX.some((f) => f.valeur === lire("fuseau"))) setFuseau(lire("fuseau"));
    if (lire("quo")) setQuoId(lire("quo"));
  }, []);

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur("");
    try {
      const reponse = await fetch(`/api/interne/creneaux?fuseau=${encodeURIComponent(fuseau)}`);
      const donnees = await reponse.json();
      if (!reponse.ok) throw new Error(donnees.detail || donnees.erreur || "error");
      setCreneaux(donnees.creneaux as Creneaux);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "error");
      setCreneaux({});
    }
    setChargement(false);
  }, [fuseau]);

  useEffect(() => {
    void charger();
    setCreneau("");
  }, [charger]);

  const contact: Contact | null = useMemo(() => {
    if (!creneau || !prenom) return null;
    return {
      prenom,
      entreprise: entreprise || undefined,
      note: note || undefined,
      debut: creneau,
      fuseau,
    };
  }, [creneau, prenom, entreprise, note, fuseau]);

  const apercu = useMemo<Carte[]>(() => {
    if (!contact) return [];
    return [
      { titre: "Text 1 · right away", ...SMS_1(contact) },
      carteEmail(
        "Email 1 · ten minutes later",
        EMAIL_1(contact),
        "Sent ten minutes later so it does not land in the same minute as the Cal.com confirmation.",
      ),
      carteEmail("Email 2 · halfway", EMAIL_2(contact)),
      { titre: "Text 2 · halfway", ...SMS_2(contact) },
      carteEmail(
        "Email 3 · 30 min before",
        EMAIL_3(contact),
        "In the real send, the first sentence carries the Cal.com video link.",
      ),
      { titre: "Text 3 · 30 min before", ...SMS_3(contact) },
    ];
  }, [contact]);

  const pret = Boolean(prenom && email && creneau);
  const nomComplet = [prenom, nom].filter(Boolean).join(" ");

  async function reserver() {
    setEnvoi(true);
    setErreur("");
    try {
      const reponse = await fetch("/api/interne/reserver", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prenom,
          nom: nom || undefined,
          email,
          telephone: telephone ? numeroPropre(telephone) : undefined,
          entreprise: entreprise || undefined,
          note: note || undefined,
          fuseau,
          debut: creneau,
        }),
      });
      const donnees = await reponse.json();
      if (!reponse.ok) throw new Error(donnees.detail || donnees.erreur || "error");
      setFait({ uid: donnees.uid, etapes: donnees.etapes ?? [] });
      /* Le contact Quo passe en « Booké » : la campagne le sort de la liste. */
      if (quoId) {
        void fetch("/api/interne/campagne/statut", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: quoId, statut: "Booké", note: `booké ${heure(creneau, fuseau)}` }),
        });
      }
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "error");
    }
    setEnvoi(false);
  }

  if (fait) {
    return (
      <div className="bk-wrap bk-fini">
        <div className="pill">Booked</div>
        <h1>It&apos;s booked. Don&apos;t hang up yet.</h1>
        <p className="bk-lock">
          « I just sent you over that email confirmation. Can you make sure you got it on your
          end? »
        </p>
        <p className="bk-lock dim">
          Then: « Got the confirmation on my end. {prenom}, I&apos;ll see you{" "}
          {creneau ? heure(creneau, fuseau) : ""}. »
        </p>
        <ul className="bk-recap">
          <li>
            Cal.com just sent its confirmation to <b>{email}</b>: the date, the video link and the
            calendar file.
          </li>
          <li>
            {fait.etapes.length} messages scheduled: the text right away, an email ten minutes
            later, then an email and a text halfway and 30 minutes before.
          </li>
          {!setter && (
            <li>
              The call is already in <b>Prospect Calls</b> (« Free audit with{" "}
              {nomComplet || prenom} »), with notifications the day before and an hour before.
            </li>
          )}
          <li>
            Appointment, your time: <b>{creneau ? jourEtHeureChezMoi(creneau, monFuseau) : ""}</b>.
          </li>
        </ul>
        <button className="btn btn-primary" onClick={() => location.reload()}>
          Book the next one
        </button>
      </div>
    );
  }

  return (
    <div className="bk-wrap">
      <div className="bk-col">
        <div className="pill">During the call</div>
        <h1>Book a consultation</h1>

        <div className="bk-form">
          <label>
            First name
            <input value={prenom} onChange={(e) => setPrenom(e.target.value)} autoFocus />
          </label>
          <label>
            Last name
            <input value={nom} onChange={(e) => setNom(e.target.value)} />
          </label>
          <label className="bk-large">
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label>
            Mobile
            <input
              value={telephone}
              onChange={(e) => setTelephone(e.target.value)}
              placeholder="407 555 0134"
            />
          </label>
          <label>
            Company
            <input value={entreprise} onChange={(e) => setEntreprise(e.target.value)} />
          </label>
          <label className="bk-large">
            What he told you <span>optional, used in text 2</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="the two trucks you just added"
            />
          </label>
        </div>

        <p className="bk-indice">The lead&apos;s time zone. Slots below are in his time.</p>
        <div className="bk-fuseaux">
          {FUSEAUX.map((f) => (
            <button
              key={f.valeur}
              className={fuseau === f.valeur ? "on" : ""}
              onClick={() => setFuseau(f.valeur)}
            >
              {f.libelle}
            </button>
          ))}
        </div>
        <p className="bk-indice">
          {setter ? `${setter.nom}, ` : ""}your time zone: {nomDuFuseau(monFuseau)}.
        </p>

        <div className="bk-creneaux">
          {chargement && <p className="bk-vide">Loading slots…</p>}
          {!chargement && Object.keys(creneaux).length === 0 && (
            <p className="bk-vide">No open slots in the next ten days.</p>
          )}
          {Object.entries(creneaux).map(([jour, liste]) => (
            <div key={jour} className="bk-jour">
              <h3>
                {new Intl.DateTimeFormat("en-US", {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  timeZone: fuseau,
                }).format(new Date(`${jour}T12:00:00Z`))}
              </h3>
              <div className="bk-heures">
                {liste.map((s) => (
                  <button
                    key={s.start}
                    className={creneau === s.start ? "on" : ""}
                    onClick={() => setCreneau(s.start)}
                  >
                    <b>{heure(s.start, fuseau)}</b>
                    <span>{heureChezMoi(s.start, fuseau, monFuseau)}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bk-col bk-apercu">
        <div className="pill">What will go out</div>
        {!contact && (
          <p className="bk-vide">Enter at least the first name and pick a slot.</p>
        )}

        {contact && (
          <article className="bk-agenda">
            <h4>{setter ? "The consultation" : "Your calendar · as soon as it's booked"}</h4>
            <p className="bk-objet">Consultation with {nomComplet || prenom}</p>
            <pre>
              {(setter
                ? [
                    `${heure(contact.debut, fuseau)} for the lead, ${jourEtHeureChezMoi(contact.debut, monFuseau)} for you.`,
                    "It goes on our founder's calendar. The founder runs the consultation.",
                  ]
                : [
                    `${jourEtHeureChezMoi(contact.debut, monFuseau)} your time, ${heure(contact.debut, fuseau)} for the lead.`,
                    "Prospect Calls calendar, notifications the day before and an hour before.",
                    telephone
                      ? `An hour before, you call him on ${numeroPropre(telephone)}.`
                      : "Without a mobile number, you will not have his number in front of you.",
                  ]
              ).join("\n")}
            </pre>
          </article>
        )}

        {apercu.map((m) => (
          <article key={m.titre} className={m.html ? "bk-courriel" : undefined}>
            <h4>{m.titre}</h4>
            {m.objet && <p className="bk-objet">{m.objet}</p>}
            {m.html ? (
              <>
                <RenduEmail html={m.html} />
                <details className="bk-texte">
                  <summary>Text version</summary>
                  <pre>{m.texte}</pre>
                </details>
              </>
            ) : (
              <pre>{m.texte}</pre>
            )}
            {m.indice && <p className="bk-indice">{m.indice}</p>}
          </article>
        ))}

        {erreur && <p className="bk-erreur">{erreur}</p>}
        <button className="btn btn-primary bk-valider" disabled={!pret || envoi} onClick={reserver}>
          {envoi ? "Booking…" : "Book and start the sequence"}
        </button>
        {!telephone && pret && (
          <p className="bk-avert">Without a mobile number, only the emails will go out.</p>
        )}
      </div>
    </div>
  );
}
