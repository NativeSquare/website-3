import { v } from "convex/values";
import { internalAction, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { leadDeTest } from "../src/lib/relance";
import {
  estNomDeCadence,
  heureDans,
  jourCivil,
  jourDeCadence,
  nomSimple,
  tachesDuJour,
} from "../src/lib/cadence-setter";
import {
  NOM_ETAPE,
  PIPELINE_PAR_DEFAUT,
  trouverColonne,
  type EtapePipeline,
  type PipelineGhl,
} from "../src/lib/ghl-pipeline";
import { appeler, creerTache, identifiants, supprimerTaches } from "./ghl";

/**
 * Les appels du jour de la setter, dans la page Tasks de GHL. Chaque matin a 7 h
 * (heure de Paris), pour chaque lead qui a une carte dans « New Lead », « Call back
 * (week 1) » ou « Call back (week 2) » et qui est entre le jour 1 et le jour 14 de
 * son rythme de rappel (src/lib/cadence-setter.ts), le travail est pose sous forme
 * de taches sur sa fiche, une par appel : « D3/14 · Call (1st time) », « Call (2nd
 * time, right away) », « Call (3rd time, this afternoon) ». Elles sont assignees a
 * la setter (SETTER_GHL_USER_ID) quand elle existe, a personne sinon, et chacune se
 * coche quand l'appel est passe. Les taches de la veille sont remplacees ; elles
 * sont retirees quand le lead reserve, quitte ces colonnes (Booked, Closed, Lost) ou
 * depasse le jour 14. Au 8e jour la carte passe de la semaine 1 a la semaine 2.
 * Rien ne part chez le lead.
 *
 * Convex compte en UTC : la tache est lancee a 5 h et a 6 h UTC et ne travaille que
 * celle des deux qui tombe a 7 h a Paris (heure d'ete ou d'hiver).
 *
 * A la main :
 *   npx convex run cadence:preparerJournee '{"apercu":true}'   dit ce qui serait fait
 *   npx convex run cadence:preparerJournee '{"forcer":true}'   le fait maintenant, a
 *                                                              n'importe quelle heure
 */

const FUSEAU = "Europe/Paris";

/* Les leads des 20 derniers jours qui ont une carte (14 jours de rythme, plus de
   la marge pour voir passer le jour 15). */
export const recents = internalQuery({
  args: {},
  returns: v.array(
    v.object({
      leadId: v.id("leads"),
      prenom: v.string(),
      nom: v.optional(v.string()),
      telephone: v.string(),
      zone: v.optional(v.string()),
      capacite: v.optional(v.string()),
      installations: v.optional(v.string()),
      camions: v.optional(v.string()),
      creeLe: v.number(),
      ghlContactId: v.string(),
      ghlOpportunityId: v.string(),
      tachesJour: v.optional(v.string()),
      ghlTachesIds: v.array(v.string()),
      reserve: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    const limite = Date.now() - 20 * 24 * 3600 * 1000;
    const tous = await ctx.db.query("leads").order("desc").take(300);
    const retenus: Array<{
      leadId: Id<"leads">;
      prenom: string;
      nom?: string;
      telephone: string;
      zone?: string;
      capacite?: string;
      installations?: string;
      camions?: string;
      creeLe: number;
      ghlContactId: string;
      ghlOpportunityId: string;
      tachesJour?: string;
      ghlTachesIds: string[];
      reserve: boolean;
    }> = [];
    for (const lead of tous) {
      if (lead._creationTime < limite) break;
      if (!lead.ghlContactId || !lead.ghlOpportunityId) continue;
      if (lead.variante === "general" || leadDeTest(lead)) continue;
      retenus.push({
        leadId: lead._id,
        prenom: lead.prenom,
        ...(lead.nom ? { nom: lead.nom } : {}),
        telephone: lead.telephone,
        ...(lead.zone ? { zone: lead.zone } : {}),
        ...(lead.capacite ? { capacite: lead.capacite } : {}),
        ...(lead.installations ? { installations: lead.installations } : {}),
        ...(lead.camions ? { camions: lead.camions } : {}),
        creeLe: lead._creationTime,
        ghlContactId: lead.ghlContactId,
        ghlOpportunityId: lead.ghlOpportunityId,
        ...(lead.tachesJour ? { tachesJour: lead.tachesJour } : {}),
        ghlTachesIds: lead.ghlTachesIds ?? [],
        reserve: lead.statut === "reserve",
      });
    }
    return retenus;
  },
});

type CarteGhl = { name?: string; status?: string; pipelineStageId?: string };

export const preparerJournee = internalAction({
  args: { apercu: v.optional(v.boolean()), forcer: v.optional(v.boolean()) },
  returns: v.string(),
  handler: async (ctx, { apercu, forcer }): Promise<string> => {
    const maintenant = Date.now();
    if (!apercu && !forcer && heureDans(maintenant, FUSEAU) !== 7) {
      return "pas 7 h a Paris : rien fait";
    }
    const acces = identifiants();
    if (!acces) return "GHL_TOKEN ou GHL_LOCATION_ID absent : rien fait";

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
    const enRythme = new Set(Object.values(colonnes));

    const aujourdhui = jourCivil(maintenant, FUSEAU);
    /* Echeance : le lendemain matin, pour que les taches restent « du jour » pendant
       que la setter travaille (son service tombe la nuit a Paris). */
    const echeance = maintenant + 23 * 3600 * 1000 + 59 * 60 * 1000;

    const leads = await ctx.runQuery(internal.cadence.recents, {});
    const lignes: string[] = [];
    let creees = 0;
    let retirees = 0;

    for (const lead of leads) {
      const qui = [lead.prenom, lead.nom].filter(Boolean).join(" ");
      try {
        const reponse = await appeler(acces.jeton, "GET", `/opportunities/${lead.ghlOpportunityId}`);
        if (!reponse.ok) {
          lignes.push(`${qui} : carte illisible (${reponse.status})`);
          continue;
        }
        const corps = (await reponse.json()) as { opportunity?: CarteGhl } & CarteGhl;
        const carte = corps.opportunity ?? corps;
        const colonne = carte.pipelineStageId ?? "";
        const jour = jourDeCadence(lead.creeLe, maintenant, FUSEAU);
        /* Reserve tout seul et encore dans « New Lead » : il attend un appel de
           confirmation, pas la relance d'un lead sans rendez-vous. Une annulation
           l'envoie en « Call back », ou la relance reprend. */
        const aConfirmer = lead.reserve && colonne === colonnes.nouveau;
        const dansLeRythme =
          !aConfirmer && carte.status === "open" && enRythme.has(colonne) && jour >= 1 && jour <= 14;

        /* Un nom de carte de la premiere version (rythme dans le nom) : nom simple. */
        const modif: { name?: string; pipelineStageId?: string } = {};
        const nomActuel = carte.name ?? "";
        if (estNomDeCadence(nomActuel)) modif.name = nomSimple(nomActuel);
        if (dansLeRythme && jour >= 8 && colonne === colonnes.a_rappeler) {
          modif.pipelineStageId = colonnes.a_rappeler_2;
        }
        if (modif.name !== undefined || modif.pipelineStageId !== undefined) {
          lignes.push(
            `${qui} : carte${modif.name ? ` renommee « ${modif.name} »` : ""}${modif.pipelineStageId ? ` -> ${NOM_ETAPE.a_rappeler_2}` : ""}`,
          );
          if (!apercu) {
            const maj = await appeler(acces.jeton, "PUT", `/opportunities/${lead.ghlOpportunityId}`, modif);
            if (!maj.ok) lignes.push(`  ECHEC ${maj.status} : ${(await maj.text()).slice(0, 160)}`);
          }
        }

        if (!dansLeRythme) {
          if (lead.ghlTachesIds.length > 0) {
            lignes.push(`${qui} : ${lead.ghlTachesIds.length} tache(s) retiree(s) (hors rythme)`);
            if (!apercu) {
              retirees += await supprimerTaches(acces.jeton, lead.ghlContactId, lead.ghlTachesIds);
              await ctx.runMutation(internal.leads.noterTaches, { leadId: lead.leadId, ids: [] });
            }
          }
          continue;
        }

        if (lead.tachesJour === aujourdhui && !forcer) continue;
        const taches = tachesDuJour(jour, lead);
        lignes.push(`${qui} : jour ${jour}/14, ${taches.length} tache(s) : ${taches.map((t) => t.titre.split(" · ")[1]).join(" ; ")}`);
        if (apercu) continue;

        /* Celles d'hier, faites ou non, sont remplacees. */
        if (lead.ghlTachesIds.length > 0) {
          retirees += await supprimerTaches(acces.jeton, lead.ghlContactId, lead.ghlTachesIds);
        }
        const ids: string[] = [];
        for (const [i, tache] of taches.entries()) {
          /* Une minute d'ecart, pour que la page Tasks les range dans l'ordre. */
          ids.push(await creerTache(acces.jeton, lead.ghlContactId, tache, new Date(echeance + i * 60 * 1000).toISOString()));
          creees++;
        }
        await ctx.runMutation(internal.leads.noterTaches, { leadId: lead.leadId, ids, jour: aujourdhui });
      } catch (erreur) {
        lignes.push(`${qui} : ${erreur instanceof Error ? erreur.message : String(erreur)}`);
      }
    }
    const entete = apercu
      ? `Apercu, rien applique : ${leads.length} lead(s) lu(s).`
      : `${creees} tache(s) creee(s), ${retirees} retiree(s), sur ${leads.length} lead(s).`;
    return [entete, ...lignes].join("\n");
  },
});
