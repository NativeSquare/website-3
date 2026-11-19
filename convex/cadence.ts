import { v } from "convex/values";
import { internalAction, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { leadDeTest } from "../src/lib/relance";
import {
  estNomDeCadence,
  jourDeCadence,
  nomCarte,
  nomSimple,
} from "../src/lib/cadence-setter";
import {
  NOM_ETAPE,
  PIPELINE_PAR_DEFAUT,
  trouverColonne,
  type EtapePipeline,
  type PipelineGhl,
} from "../src/lib/ghl-pipeline";
import { appeler, identifiants } from "./ghl";

/**
 * Le rythme de rappel de la setter, affiche sur ses cartes dans GHL (page
 * Opportunities). Toutes les heures, pour chaque lead qui a une carte :
 *   - dans « New Lead », « Call back (week 1) » ou « Call back (week 2) » : le nom de
 *     la carte dit le jour et ce qu'il y a a faire aujourd'hui
 *     (« Anthony Medina | D3/14 | AM x2 (double dial) + PM x1 ») ; au 8e jour, la
 *     carte passe de la semaine 1 a la semaine 2 ;
 *   - ailleurs (Booked, Closed, Lost) : un nom de cadence est remis en nom simple.
 * Rien ne part chez le lead, rien n'est cree : seul le nom (et la colonne, de la
 * semaine 1 a la 2) change. Les regles sont dans src/lib/cadence-setter.ts.
 * Le jour change a l'heure de debut de la setter (SETTER_FUSEAU, SETTER_DEBUT ;
 * Paris et 7 h sans setter).
 *
 * A la main :
 *   npx convex run cadence:majCartes '{"apercu":true}'   dit ce qui changerait
 *   npx convex run cadence:majCartes                     l'applique
 */

/* Les leads des 20 derniers jours qui ont une carte (14 jours de cadence, plus de
   la marge pour voir passer le jour 15). */
export const recents = internalQuery({
  args: {},
  returns: v.array(
    v.object({
      leadId: v.id("leads"),
      prenom: v.string(),
      nom: v.optional(v.string()),
      creeLe: v.number(),
      ghlOpportunityId: v.string(),
    }),
  ),
  handler: async (ctx) => {
    const limite = Date.now() - 20 * 24 * 3600 * 1000;
    const tous = await ctx.db.query("leads").order("desc").take(300);
    const retenus: Array<{
      leadId: (typeof tous)[number]["_id"];
      prenom: string;
      nom?: string;
      creeLe: number;
      ghlOpportunityId: string;
    }> = [];
    for (const lead of tous) {
      if (lead._creationTime < limite) break;
      if (!lead.ghlOpportunityId || lead.variante === "general" || leadDeTest(lead)) continue;
      retenus.push({
        leadId: lead._id,
        prenom: lead.prenom,
        ...(lead.nom ? { nom: lead.nom } : {}),
        creeLe: lead._creationTime,
        ghlOpportunityId: lead.ghlOpportunityId,
      });
    }
    return retenus;
  },
});

function fuseauValide(fuseau: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: fuseau });
    return true;
  } catch {
    return false;
  }
}

export const majCartes = internalAction({
  args: { apercu: v.optional(v.boolean()) },
  returns: v.string(),
  handler: async (ctx, { apercu }): Promise<string> => {
    const acces = identifiants();
    if (!acces) return "GHL_TOKEN ou GHL_LOCATION_ID absent : rien fait";

    const fuseauSetter = process.env.SETTER_FUSEAU;
    const setter = !!process.env.SETTER_PUSHOVER_USER && !!fuseauSetter && fuseauValide(fuseauSetter);
    const fuseau = setter ? (fuseauSetter as string) : "Europe/Paris";
    const debut = setter ? Number(process.env.SETTER_DEBUT ?? 9) || 9 : 7;

    const lecture = await appeler(acces.jeton, "GET", `/opportunities/pipelines?locationId=${acces.lieu}`);
    if (!lecture.ok) return `pipelines illisibles (${lecture.status})`;
    const pipelines = ((await lecture.json()) as { pipelines?: PipelineGhl[] }).pipelines ?? [];
    const nomPipeline = process.env.GHL_PIPELINE_NOM?.trim() || PIPELINE_PAR_DEFAUT;
    const colonnes: Partial<Record<EtapePipeline, string>> = {};
    for (const etape of ["nouveau", "a_rappeler", "a_rappeler_2"] as const) {
      const c = trouverColonne(pipelines, nomPipeline, etape);
      if ("erreur" in c) return `colonne introuvable : ${c.erreur}`;
      colonnes[etape] = c.colonneId;
    }
    const enCadence = new Set(Object.values(colonnes));

    const leads = await ctx.runQuery(internal.cadence.recents, {});
    const maintenant = Date.now();
    const lignes: string[] = [];
    let changees = 0;

    for (const lead of leads) {
      try {
        const reponse = await appeler(acces.jeton, "GET", `/opportunities/${lead.ghlOpportunityId}`);
        if (!reponse.ok) {
          lignes.push(`${lead.prenom} : carte illisible (${reponse.status})`);
          continue;
        }
        const corps = (await reponse.json()) as {
          opportunity?: { name?: string; status?: string; pipelineStageId?: string };
          name?: string;
          status?: string;
          pipelineStageId?: string;
        };
        const carte = corps.opportunity ?? corps;
        const nomActuel = carte.name ?? "";
        const colonne = carte.pipelineStageId ?? "";

        let modif: { name?: string; pipelineStageId?: string } | null = null;
        let dit = "";
        if (carte.status === "open" && enCadence.has(colonne)) {
          const jour = jourDeCadence(lead.creeLe, maintenant, fuseau, debut);
          const nom = nomCarte(lead.prenom, lead.nom, jour);
          const passeEnSemaine2 = jour >= 8 && colonne === colonnes.a_rappeler;
          if (nom !== nomActuel || passeEnSemaine2) {
            modif = {
              ...(nom !== nomActuel ? { name: nom } : {}),
              ...(passeEnSemaine2 ? { pipelineStageId: colonnes.a_rappeler_2 } : {}),
            };
            dit = `${nom}${passeEnSemaine2 ? ` -> ${NOM_ETAPE.a_rappeler_2}` : ""}`;
          }
        } else if (estNomDeCadence(nomActuel)) {
          modif = { name: nomSimple(nomActuel) };
          dit = `${nomSimple(nomActuel)} (hors cadence)`;
        }
        if (!modif) continue;
        lignes.push(dit);
        if (apercu) continue;
        const maj = await appeler(acces.jeton, "PUT", `/opportunities/${lead.ghlOpportunityId}`, modif);
        if (maj.ok) changees++;
        else lignes.push(`  ECHEC ${maj.status} : ${(await maj.text()).slice(0, 160)}`);
      } catch (erreur) {
        lignes.push(`${lead.prenom} : ${erreur instanceof Error ? erreur.message : String(erreur)}`);
      }
    }
    const entete = apercu
      ? `Apercu : ${lignes.length} changement(s), rien applique.`
      : `${changees} carte(s) mise(s) a jour sur ${leads.length} lead(s).`;
    return [entete, ...lignes].join("\n");
  },
});
