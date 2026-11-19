/**
 * Le pipeline HighLevel que suit la setter : une carte par lead, une colonne par
 * etat. Pur et sans reseau (convex/ghl.ts n'a plus qu'a l'envoyer).
 *
 * Les colonnes sont retrouvees par leur NOM, pas par un identifiant : si Alexandre
 * renomme ou reordonne une colonne dans HighLevel, rien a reconfigurer. Chaque
 * etape accepte plusieurs noms, du plus precis au plus large ; si aucun n'existe,
 * l'erreur dit quelles colonnes il y a.
 *
 *   nouveau     : le lead vient d'arriver, personne ne l'a encore appele
 *   a_rappeler  : a rappeler (pas joint, rendez-vous annule)
 *   a_rappeler_2: la deuxieme semaine du rythme de rappel (convex/cadence.ts)
 *   reserve     : un appel de consultation est pris
 *   absent      : il n'etait pas la a son rendez-vous. Pas de colonne « No show »
 *                 depuis le 19/11/2026 : la carte retourne dans « Call back
 *                 (week 1) », puisqu'il faut le rappeler pour reprendre rendez-vous
 *
 * Les colonnes « Closed » et « Lost » sont posees a la main (la setter ou
 * Alexandre) : une carte qui s'y trouve n'est plus jamais deplacee par le systeme.
 */
export type EtapePipeline = "nouveau" | "a_rappeler" | "a_rappeler_2" | "reserve" | "absent";

/* Les noms acceptes pour chaque etape (sans casse ni espaces en double). */
export const NOMS_COLONNE: Record<EtapePipeline, string[]> = {
  nouveau: ["New Lead"],
  a_rappeler: ["Call back (week 1)", "Call back"],
  a_rappeler_2: ["Call back (week 2)"],
  reserve: ["Booked - To nurture", "Booked"],
  absent: ["No show", "No-show", "Call back (week 1)", "Call back"],
};

/* Pour les journaux : le nom que l'etape vise d'abord. */
export const NOM_ETAPE: Record<EtapePipeline, string> = {
  nouveau: NOMS_COLONNE.nouveau[0],
  a_rappeler: NOMS_COLONNE.a_rappeler[0],
  a_rappeler_2: NOMS_COLONNE.a_rappeler_2[0],
  reserve: NOMS_COLONNE.reserve[0],
  absent: NOMS_COLONNE.absent[0],
};

export const PIPELINE_PAR_DEFAUT = "HVAC BOOKING PIPELINE";

export type PipelineGhl = {
  id: string;
  name: string;
  stages: Array<{ id: string; name: string }>;
};

const simple = (texte: string) => texte.trim().toLowerCase().replace(/\s+/g, " ");

/* Les colonnes ou la carte est terminee : on n'y touche plus. */
const COLONNE_FINALE = /^(closed|lost|won)\b/;

export type ColonneTrouvee = {
  pipelineId: string;
  colonneId: string;
  colonneNom: string;
  /* Les identifiants des colonnes finales du pipeline. */
  colonnesFinales: string[];
};

/* La colonne cherchee, ou une phrase qui dit ce qu'il y a a la place. */
export function trouverColonne(
  pipelines: PipelineGhl[],
  nomPipeline: string,
  etape: EtapePipeline,
): ColonneTrouvee | { erreur: string } {
  const pipeline = pipelines.find((p) => simple(p.name) === simple(nomPipeline));
  if (!pipeline) {
    return {
      erreur: `pipeline « ${nomPipeline} » introuvable dans HighLevel (existants : ${pipelines.map((p) => p.name).join(", ") || "aucun"})`,
    };
  }
  const candidats = NOMS_COLONNE[etape].map(simple);
  /* D'abord le nom exact, puis un nom qui commence ainsi (« Booked - To nurture »
     pour « Booked »), dans l'ordre des candidats. */
  const colonne =
    candidats.map((c) => pipeline.stages.find((s) => simple(s.name) === c)).find(Boolean) ??
    candidats.map((c) => pipeline.stages.find((s) => simple(s.name).startsWith(c))).find(Boolean);
  if (!colonne) {
    return {
      erreur: `aucune colonne « ${NOMS_COLONNE[etape].join(" » ou « ")} » dans « ${pipeline.name} » (colonnes : ${pipeline.stages.map((s) => s.name).join(", ")})`,
    };
  }
  return {
    pipelineId: pipeline.id,
    colonneId: colonne.id,
    colonneNom: colonne.name,
    colonnesFinales: pipeline.stages.filter((s) => COLONNE_FINALE.test(simple(s.name))).map((s) => s.id),
  };
}

/* La colonne d'un lead repris au demarrage, d'apres ce que Convex sait de lui :
   un ancien lead non reserve n'est pas « nouveau » (personne n'attend un appel
   dans les cinq minutes), il est a rappeler. */
export function etapeDeReprise(lead: { statut: string; absent: boolean }): EtapePipeline {
  if (lead.absent) return "absent";
  if (lead.statut === "reserve") return "reserve";
  return "a_rappeler";
}
