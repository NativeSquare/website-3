"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { estFuseauUS, fuseauDepuisZone, heureLa, heuresPossibles, libelleFuseau } from "../../../../lib/fuseaux-us";
import { heure } from "../../../../lib/sequence-messages";

/* La page qu'on ouvre pendant l'appel, en deux etapes :
   1. choisir le prospect dans la base (recherche) et lui demander l'heure
      qu'il est chez lui, dont le fuseau se deduit ;
   2. choisir l'heure, affichee dans le fuseau du PROSPECT, puis reserver.
   Le prospect, son e-mail et son numero viennent de la base : rien a retaper. */

type Prospect = {
  id?: string;
  prenom: string;
  nom?: string;
  email?: string;
  telephone?: string;
  zone?: string;
  statut?: string;
  creeLe?: number;
  /* Ouvert depuis la page d'appels ou la campagne : ce que l'adresse apporte. */
  entreprise?: string;
  note?: string;
};

type Creneaux = Record<string, Array<{ start: string }>>;

const nomComplet = (p: Prospect) => [p.prenom, p.nom].filter(Boolean).join(" ");

function numeroPropre(saisi: string): string {
  const chiffres = saisi.replace(/[^\d+]/g, "");
  if (chiffres.startsWith("+")) return chiffres;
  if (chiffres.length === 10) return `+1${chiffres}`;
  if (chiffres.length === 11 && chiffres.startsWith("1")) return `+${chiffres}`;
  return chiffres;
}

/* « Thursday, November 20 at 12:30 PM CST » dans le fuseau du prospect. */
function creneauLisible(iso: string, fuseau: string): string {
  const jour = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: fuseau,
  }).format(new Date(iso));
  return `${jour} at ${heure(iso, fuseau)}`;
}

function ouvertDepuis(): { prospect: Prospect | null; fuseau: string; quoId: string } {
  const p = new URLSearchParams(window.location.search);
  const lire = (cle: string) => p.get(cle) ?? "";
  const fuseau = estFuseauUS(lire("fuseau")) ? lire("fuseau") : "";
  const quoId = lire("quo");
  if (!lire("prenom") && !lire("telephone")) return { prospect: null, fuseau, quoId };
  return {
    prospect: {
      prenom: lire("prenom") || "there",
      nom: lire("nom") || undefined,
      telephone: lire("telephone") || undefined,
      entreprise: lire("entreprise") || undefined,
      note: lire("note") || undefined,
    },
    fuseau,
    quoId,
  };
}

export default function Booker() {
  const [etape, setEtape] = useState<1 | 2>(1);

  /* Etape 1 */
  const [recherche, setRecherche] = useState("");
  const [resultats, setResultats] = useState<Prospect[]>([]);
  const [rechercheEnCours, setRechercheEnCours] = useState(true);
  const [prospect, setProspect] = useState<Prospect | null>(null);
  const [email, setEmail] = useState("");
  const [fuseau, setFuseau] = useState("");
  const [devine, setDevine] = useState(false);
  const [estime, setEstime] = useState("");
  /* Les heures proposees avancent avec l'horloge. */
  const [maintenant, setMaintenant] = useState(() => Date.now());
  useEffect(() => {
    const horloge = window.setInterval(() => setMaintenant(Date.now()), 5000);
    return () => window.clearInterval(horloge);
  }, []);
  const [quoId, setQuoId] = useState("");

  /* Etape 2 */
  const [creneaux, setCreneaux] = useState<Creneaux>({});
  const [chargement, setChargement] = useState(false);
  const [creneau, setCreneau] = useState("");
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [fait, setFait] = useState(false);

  /* Ouvert depuis la page d'appels ou la campagne : le prospect arrive dans l'adresse. */
  useEffect(() => {
    const d = ouvertDepuis();
    if (d.prospect) setProspect(d.prospect);
    if (d.fuseau) {
      setFuseau(d.fuseau);
      setEstime(d.fuseau);
      setDevine(true);
    }
    if (d.quoId) setQuoId(d.quoId);
  }, []);

  /* La recherche : tout de suite les plus recents, puis ce qu'on tape (apres une
     courte pause). Une reponse en retard n'ecrase pas une plus recente. */
  const derniere = useRef(0);
  useEffect(() => {
    if (prospect) return;
    const numero = ++derniere.current;
    const minuteur = window.setTimeout(async () => {
      setRechercheEnCours(true);
      try {
        const r = await fetch(`/api/interne/prospects?q=${encodeURIComponent(recherche)}`);
        const d = await r.json();
        if (numero !== derniere.current) return;
        if (!r.ok) throw new Error(d.erreur || "error");
        setResultats(d.prospects as Prospect[]);
        setErreur("");
      } catch (e) {
        if (numero === derniere.current) setErreur(e instanceof Error ? e.message : "error");
      }
      if (numero === derniere.current) setRechercheEnCours(false);
    }, recherche ? 250 : 0);
    return () => window.clearTimeout(minuteur);
  }, [recherche, prospect]);

  function choisir(p: Prospect) {
    setProspect(p);
    const trouve = fuseauDepuisZone(p.zone) ?? "";
    setFuseau(trouve);
    setEstime(trouve);
    setDevine(!!trouve);
    setErreur("");
  }

  function changerDeProspect() {
    setProspect(null);
    setFuseau("");
    setEstime("");
    setDevine(false);
    setEmail("");
    setCreneau("");
    setEtape(1);
  }

  const emailFinal = prospect?.email ?? email.trim();
  const heures = heuresPossibles(maintenant, estime);
  const heureChoisie = heures.find((h) => h.fuseaux.includes(fuseau))?.valeur ?? "";
  const etape1Prete = Boolean(prospect && fuseau && /\S+@\S+\.\S+/.test(emailFinal));

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur("");
    try {
      const r = await fetch(`/api/interne/creneaux?fuseau=${encodeURIComponent(fuseau)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || d.erreur || "error");
      setCreneaux(d.creneaux as Creneaux);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "error");
      setCreneaux({});
    }
    setChargement(false);
  }, [fuseau]);

  useEffect(() => {
    if (etape !== 2 || !fuseau) return;
    setCreneau("");
    void charger();
  }, [etape, fuseau, charger]);

  async function reserver() {
    if (!prospect || !creneau) return;
    setEnvoi(true);
    setErreur("");
    try {
      const r = await fetch("/api/interne/reserver", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prenom: prospect.prenom,
          nom: prospect.nom,
          email: emailFinal,
          telephone: prospect.telephone ? numeroPropre(prospect.telephone) : undefined,
          entreprise: prospect.entreprise,
          note: prospect.note,
          fuseau,
          debut: creneau,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || d.erreur || "error");
      setFait(true);
      /* Le contact Quo passe en « Booke » : la campagne le sort de la liste. */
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

  if (fait && prospect) {
    return (
      <div className="bk2 bk2-fini">
        <div className="pill">Booked</div>
        <h1>It&apos;s booked. Don&apos;t hang up yet.</h1>
        <p className="bk-lock">
          « I just sent you over that email confirmation. Can you make sure you got it on your end? »
        </p>
        <p className="bk-lock dim">
          Then: « Got the confirmation on my end. {prospect.prenom}, I&apos;ll see you{" "}
          {creneauLisible(creneau, fuseau)}. »
        </p>
        <p className="bk2-aide">
          The invitation went to <b>{emailFinal}</b>. The confirmation texts and emails are scheduled.
        </p>
        <button className="btn btn-primary" onClick={() => location.reload()}>
          Book the next one
        </button>
      </div>
    );
  }

  /* ————— Etape 2 : l'heure, dans le fuseau du prospect ————— */
  if (etape === 2 && prospect) {
    const jours = Object.entries(creneaux);
    return (
      <div className="bk2">
        <div className="bk2-etape">
          <span className="pill">Step 2 of 2</span>
          <button className="bk2-lien" onClick={() => setEtape(1)}>
            ← Change prospect or time
          </button>
        </div>
        <h1>Pick a time for {prospect.prenom}</h1>
        <p className="bk2-aide">
          {nomComplet(prospect)} · {emailFinal}
          {prospect.telephone ? ` · ${prospect.telephone}` : ""}
        </p>

        <div className="bk2-bandeau" role="note">
          <b>
            All times below are in {prospect.prenom}&apos;s time zone: {libelleFuseau(fuseau)}.
          </b>
          <span>
            It is {heureLa(fuseau)} for him right now. These are not your times: read them to him as they
            are.
          </span>
        </div>

        <div className="bk-creneaux bk2-creneaux">
          {chargement && <p className="bk-vide">Loading times…</p>}
          {!chargement && !erreur && jours.length === 0 && (
            <p className="bk-vide">No open times in the next ten days.</p>
          )}
          {jours.map(([jour, liste]) => (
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
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        {erreur && <p className="bk-erreur">{erreur}</p>}

        <div className="bk2-barre">
          <span>
            {creneau ? (
              <>
                <b>{creneauLisible(creneau, fuseau)}</b> · {prospect.prenom}&apos;s time
              </>
            ) : (
              "Pick a time above."
            )}
          </span>
          <button className="btn btn-primary" disabled={!creneau || envoi} onClick={reserver}>
            {envoi ? "Booking…" : "Book it"}
          </button>
        </div>
      </div>
    );
  }

  /* ————— Etape 1 : le prospect et son fuseau ————— */
  return (
    <div className="bk2">
      <div className="bk2-etape">
        <span className="pill">Step 1 of 2</span>
      </div>
      <h1>Book a consultation</h1>

      {!prospect && (
        <>
          <label>
            Prospect
            <input
              type="search"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Search by name, email or phone"
              autoFocus
              autoComplete="off"
            />
          </label>
          <div className="bk2-liste">
            {rechercheEnCours && resultats.length === 0 && <p className="bk-vide">Searching…</p>}
            {!rechercheEnCours && resultats.length === 0 && !erreur && (
              <p className="bk-vide">No prospect found{recherche ? ` for “${recherche}”` : ""}.</p>
            )}
            {resultats.map((p) => (
              <button key={p.id} className="bk2-ligne" onClick={() => choisir(p)}>
                <span>
                  <b>{nomComplet(p)}</b>
                  <small>
                    {p.telephone}
                    {p.zone ? ` · ${p.zone}` : ""}
                  </small>
                </span>
                <small>
                  {p.statut === "reserve" ? "Already booked · " : ""}
                  {p.creeLe
                    ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(p.creeLe))
                    : ""}
                </small>
              </button>
            ))}
          </div>
        </>
      )}

      {prospect && (
        <>
          <div className="bk2-choisi">
            <span>
              <b>{nomComplet(prospect)}</b>
              <small>
                {[prospect.email, prospect.telephone, prospect.zone].filter(Boolean).join(" · ")}
              </small>
            </span>
            <button className="bk2-lien" onClick={changerDeProspect}>
              Change
            </button>
          </div>

          {!prospect.email && (
            <label>
              His email (the invitation goes there)
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
          )}

          <label>
            Ask him: « What time is it for you right now? »
            <select value={heureChoisie} onChange={(e) => { setFuseau(e.target.value); setDevine(false); }}>
              <option value="" disabled>
                Select his current time…
              </option>
              {heures.map((h) => (
                <option key={h.valeur} value={h.valeur}>
                  {h.heure}
                </option>
              ))}
            </select>
          </label>
          {devine && (
            <p className="bk2-aide">
              Pre-selected from his area{prospect.zone ? ` (${prospect.zone})` : ""}. Ask him anyway.
            </p>
          )}

          <button className="btn btn-primary bk-valider" disabled={!etape1Prete} onClick={() => setEtape(2)}>
            Next: pick a time
          </button>
        </>
      )}
      {erreur && <p className="bk-erreur">{erreur}</p>}
    </div>
  );
}
