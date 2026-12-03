import { v } from "convex/values";
import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { appeler, identifiants } from "./ghl";
import { leadDeTest, lireJours, telephoneUS } from "../src/lib/relance";
import {
  demandeSmith,
  etatAppel,
  quiEstDastreinte,
  type EtatAppel,
  type MessageGhl,
  type ReglagesAstreinte,
} from "../src/lib/astreinte";

/**
 * Nouveau lead -> la personne d'astreinte est appelee, sinon Smith.ai (03/12/2026).
 *  1. `lancer` : le contact HighLevel est assigne a la personne d'astreinte puis
 *     recoit le tag `astreinte-appel`. Le workflow GHL « Astreinte - New lead »
 *     (declencheur : ce tag, action Call, 60 s) fait sonner son telephone ; une
 *     touche lance l'appel au lead.
 *  2. `verifier`, 2 minutes apres : on relit les appels du contact.
 *  3. `fallback` : personne n'a repondu, le lead part a Smith.ai.
 * Depuis le 03/12/2026 il n'y a plus d'alarme Pushover : sans ASTREINTE_ACTIVE=1,
 * rien ne sonne a l'arrivee d'un lead.
 *
 * Environnement Convex :
 *   ASTREINTE_ACTIVE=1             sans elle, rien ne se passe
 *   ASTREINTE_SETTER_GHL_ID        utilisateur GHL de la setter
 *   ASTREINTE_ALEXANDRE_GHL_ID     utilisateur GHL d'Alexandre
 * Smith.ai, au choix :
 *   SMITH_API_KEY + SMITH_RESUME_EMAIL   leur API publique (cle « Virtual
 *                                  Receptionist », e-mail des comptes rendus)
 *   SMITH_URL (+ SMITH_AUTH)       une adresse a eux ; SMITH_AUTH est la valeur
 *                                  entiere de l'en-tete Authorization, si demandee.
 *                                  La cle publique n'y est jamais envoyee.
 * Facultatif (valeurs par defaut entre parentheses) :
 *   ASTREINTE_SETTER_FUSEAU (America/New_York), ASTREINTE_SETTER_DEBUT (16),
 *   ASTREINTE_SETTER_FIN (24), ASTREINTE_SETTER_JOURS (1-7),
 *   ASTREINTE_ALEXANDRE_DEBUT (7), ASTREINTE_ALEXANDRE_FIN (22, heure de Paris).
 * A la main :  npx convex run astreinte:quiMaintenant
 *              npx convex run astreinte:testerSmith   (la cle, sans appel)
 */

const TAG = "astreinte-appel";
const DELAI_CONTROLE_MS = 2 * 60 * 1000;
/* Tant que GHL ne dit ni reponse ni echec (appel en cours), on relit. */
const DELAI_RELECTURE_MS = 60 * 1000;
const CONTROLES_MAX = 3;
const URL_SMITH = "https://app.smith.ai/api/vr/v1/outbound/";

function entier(texte: string | undefined, defaut: number): number {
  const n = Number(texte?.trim() || NaN);
  return Number.isFinite(n) ? n : defaut;
}

function reglages(): ReglagesAstreinte {
  return {
    setter: {
      fuseau: process.env.ASTREINTE_SETTER_FUSEAU || "America/New_York",
      debut: entier(process.env.ASTREINTE_SETTER_DEBUT, 16),
      fin: entier(process.env.ASTREINTE_SETTER_FIN, 24),
      jours: lireJours(process.env.ASTREINTE_SETTER_JOURS || "1-7"),
    },
    alexandre: {
      debut: entier(process.env.ASTREINTE_ALEXANDRE_DEBUT, 7),
      fin: entier(process.env.ASTREINTE_ALEXANDRE_FIN, 22),
    },
  };
}

/* Ou envoyer la demande a Smith.ai, avec quel en-tete. Rend null tant que rien
   n'est regle. Tout se change par variables, sans redeployer. */
function cibleSmith(): { url: string; autorisation?: string; resume: string } | null {
  const resume = process.env.SMITH_RESUME_EMAIL?.trim() ?? "";
  const autorisation = process.env.SMITH_AUTH?.trim() || undefined;
  const adresse = process.env.SMITH_URL?.trim();
  if (adresse) return { url: adresse, autorisation, resume };
  const cle = process.env.SMITH_API_KEY?.trim();
  if (!cle || !resume) return null;
  return { url: URL_SMITH, autorisation: autorisation ?? `token ${cle}`, resume };
}

function utilisateurDe(qui: "setter" | "alexandre"): string | undefined {
  const id =
    qui === "setter" ? process.env.ASTREINTE_SETTER_GHL_ID : process.env.ASTREINTE_ALEXANDRE_GHL_ID;
  return id?.trim() || undefined;
}

async function exiger(reponse: Response, quoi: string): Promise<void> {
  if (!reponse.ok) {
    throw new Error(`HighLevel ${quoi} ${reponse.status} : ${(await reponse.text()).slice(0, 200)}`);
  }
}

/* Les messages de la fiche, appels compris. */
async function messagesDuContact(jeton: string, lieu: string, contactId: string): Promise<MessageGhl[]> {
  const recherche = await appeler(
    jeton,
    "GET",
    `/conversations/search?locationId=${lieu}&contactId=${contactId}`,
    undefined,
    "2021-04-15",
  );
  await exiger(recherche.clone(), "conversations");
  const conversations = ((await recherche.json()) as { conversations?: { id: string }[] }).conversations ?? [];
  const messages: MessageGhl[] = [];
  for (const conversation of conversations) {
    const lecture = await appeler(
      jeton,
      "GET",
      `/conversations/${conversation.id}/messages?limit=30`,
      undefined,
      "2021-04-15",
    );
    await exiger(lecture.clone(), "messages");
    messages.push(...(((await lecture.json()) as { messages?: { messages?: MessageGhl[] } }).messages?.messages ?? []));
  }
  return messages;
}

const PERSONNE = v.union(v.literal("setter"), v.literal("alexandre"));

export const lancer = internalAction({
  /* `essai` : lance a la main par `essai`, sur une fiche de test et meme astreinte eteinte.
     `forcer` : pendant un essai seulement, appeler cette personne quelle que soit l'heure. */
  args: { leadId: v.id("leads"), essai: v.optional(v.boolean()), forcer: v.optional(PERSONNE) },
  returns: v.null(),
  handler: async (ctx, { leadId, essai, forcer }): Promise<null> => {
    if (!essai && process.env.ASTREINTE_ACTIVE !== "1") return null;
    const acces = identifiants();
    const lead = await ctx.runQuery(internal.leads.parId, { leadId });
    if (!acces || !lead || !lead.ghlContactId || lead.variante === "general" || (!essai && leadDeTest(lead))) return null;
    if (!telephoneUS(lead.telephone)) {
      console.log("[astreinte] numero absent ou illisible, aucun appel", leadId);
      return null;
    }

    const qui = (essai && forcer) || quiEstDastreinte(Date.now(), reglages());
    const utilisateur = qui ? utilisateurDe(qui) : undefined;
    if (!utilisateur) {
      await ctx.scheduler.runAfter(0, internal.astreinte.fallback, {
        leadId,
        raison: qui ? `identifiant GHL manquant pour ${qui}` : "personne d'astreinte a cette heure",
      });
      return null;
    }

    try {
      const fiche = `/contacts/${lead.ghlContactId}`;
      await exiger(await appeler(acces.jeton, "PUT", fiche, { assignedTo: utilisateur }), "assignation");
      /* Le tag est retire puis pose : le workflow ne part qu'a l'ajout. */
      await appeler(acces.jeton, "DELETE", `${fiche}/tags`, { tags: [TAG] });
      const depuis = Date.now();
      await exiger(await appeler(acces.jeton, "POST", `${fiche}/tags`, { tags: [TAG] }), "tag");
      console.log("[astreinte] appel lance pour", qui, leadId);
      await ctx.scheduler.runAfter(DELAI_CONTROLE_MS, internal.astreinte.verifier, { leadId, depuis, essai: 1 });
    } catch (erreur) {
      console.error("[astreinte] appel non lance", leadId, erreur);
      await ctx.scheduler.runAfter(0, internal.astreinte.fallback, { leadId, raison: "appel GHL non lance" });
    }
    return null;
  },
});

export const verifier = internalAction({
  args: { leadId: v.id("leads"), depuis: v.number(), essai: v.number() },
  returns: v.null(),
  handler: async (ctx, { leadId, depuis, essai }): Promise<null> => {
    const acces = identifiants();
    const lead = await ctx.runQuery(internal.leads.parId, { leadId });
    if (!acces || !lead?.ghlContactId) return null;

    const relire = () =>
      ctx.scheduler.runAfter(DELAI_RELECTURE_MS, internal.astreinte.verifier, { leadId, depuis, essai: essai + 1 });

    let etat: EtatAppel;
    try {
      etat = etatAppel(await messagesDuContact(acces.jeton, acces.lieu, lead.ghlContactId), depuis);
    } catch (erreur) {
      console.error("[astreinte] lecture GHL impossible", leadId, essai, erreur);
      if (essai < CONTROLES_MAX) await relire();
      else await ctx.scheduler.runAfter(0, internal.astreinte.fallback, { leadId, raison: "GHL illisible" });
      return null;
    }
    console.log("[astreinte] controle", essai, etat, leadId);

    if (etat === "pas_joint") {
      await ctx.scheduler.runAfter(0, internal.astreinte.fallback, { leadId, raison: "pas de reponse a l'appel" });
    } else if (etat === "absent") {
      /* L'appel apparait dans GHL en quelques secondes : s'il n'y est pas, le workflow n'a pas tourne. */
      await ctx.scheduler.runAfter(0, internal.astreinte.fallback, { leadId, raison: "aucun appel parti de GHL" });
    } else if (etat === "en_cours") {
      /* Toujours ni reponse ni echec apres les relectures : la personne est en ligne. */
      if (essai < CONTROLES_MAX) await relire();
    }
    return null;
  },
});

export const fallback = internalAction({
  args: { leadId: v.id("leads"), raison: v.string(), essai: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { leadId, raison, essai }): Promise<null> => {
    const lead = await ctx.runQuery(internal.leads.parId, { leadId });
    if (!lead) return null;
    const cible = cibleSmith();
    const numeroEssai = essai ?? 1;

    let resultat: string;
    if (!cible) {
      console.error("[astreinte] Smith.ai pas regle : lead pas envoye", leadId, raison);
      resultat = "NOT sent to Smith.ai (not configured)";
    } else {
      let statut = "";
      try {
        const reponse = await fetch(cible.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(cible.autorisation ? { Authorization: cible.autorisation } : {}),
          },
          body: JSON.stringify([demandeSmith(lead, cible.resume)]),
        });
        statut = reponse.ok ? "" : `${reponse.status} : ${(await reponse.text()).slice(0, 200)}`;
      } catch (erreur) {
        statut = erreur instanceof Error ? erreur.message : String(erreur);
      }
      if (statut) {
        console.error("[astreinte] Smith.ai refuse ou injoignable", leadId, numeroEssai, statut);
        if (numeroEssai < 2) {
          await ctx.scheduler.runAfter(30 * 1000, internal.astreinte.fallback, { leadId, raison, essai: 2 });
          return null;
        }
        resultat = "Smith.ai request FAILED";
      } else {
        console.log("[astreinte] lead envoye a Smith.ai", leadId, raison);
        resultat = "sent to Smith.ai";
      }
    }

    /* La trace sur la fiche, pour savoir ce qui est arrive a ce lead. */
    const acces = identifiants();
    if (acces && lead.ghlContactId) {
      try {
        await appeler(acces.jeton, "POST", `/contacts/${lead.ghlContactId}/notes`, {
          body: `On-call: ${resultat}. Reason: ${raison}.`,
        });
      } catch (erreur) {
        console.error("[astreinte] note non ajoutee", leadId, erreur);
      }
    }
    return null;
  },
});

/* Fiche de test : l'adresse @example.com l'ecarte des relances, de la cadence et
   des listes d'appel. */
const EMAIL_ESSAI = "essai-astreinte@example.com";

export const creerFicheEssai = internalMutation({
  args: { prenom: v.string(), telephone: v.string() },
  returns: v.id("leads"),
  handler: async (ctx, { prenom, telephone }) =>
    await ctx.db.insert("leads", {
      prenom,
      telephone,
      email: EMAIL_ESSAI,
      origine: "TEST astreinte",
      variante: "hvac",
      statut: "complet",
      jeton: "essai-astreinte",
    }),
});

/* Essai de bout en bout avec un numero choisi : l'appel d'astreinte, puis Smith.ai.
   Ni texto, ni Slack, ni Meta, ni carte. ASTREINTE_ACTIVE n'est pas requis, les
   vrais leads restent hors jeu. La fiche HighLevel est creee sans les tags
   « meta-ads », qui declencheraient les workflows des vrais leads.
   A la main :  npx convex run astreinte:essai '{"telephone":"+1...","prenom":"...","forcer":"setter"}' */
export const essai = internalAction({
  args: { telephone: v.string(), prenom: v.string(), forcer: v.optional(PERSONNE) },
  returns: v.string(),
  handler: async (ctx, { telephone, prenom, forcer }): Promise<string> => {
    const acces = identifiants();
    const numero = telephoneUS(telephone);
    if (!acces || !numero) return "HighLevel pas regle ou numero illisible";
    const leadId: Id<"leads"> = await ctx.runMutation(internal.astreinte.creerFicheEssai, { prenom, telephone: numero });
    const reponse = await appeler(acces.jeton, "POST", "/contacts/upsert", {
      locationId: acces.lieu,
      firstName: prenom,
      email: EMAIL_ESSAI,
      phone: numero,
    });
    await exiger(reponse.clone(), "contact");
    const ghlContactId = ((await reponse.json()) as { contact?: { id?: string } }).contact?.id;
    if (!ghlContactId) return "HighLevel : contact sans identifiant";
    await ctx.runMutation(internal.leads.lierGhl, { leadId, ghlContactId });
    await ctx.scheduler.runAfter(0, internal.astreinte.lancer, { leadId, essai: true, forcer });
    return `essai lance (fiche ${leadId}, contact ${ghlContactId}), suivre avec : npx convex logs`;
  },
});

/* La cle est-elle acceptee par Smith.ai ? OPTIONS ne cree aucune demande d'appel.
   Sans cle leur adresse repond 403 (verifie le 03/12/2026).
   A la main :  npx convex run astreinte:testerSmith */
export const testerSmith = internalAction({
  args: {},
  returns: v.string(),
  handler: async (): Promise<string> => {
    const cle = process.env.SMITH_API_KEY?.trim();
    if (!cle) return "SMITH_API_KEY absente";
    const reponse = await fetch(URL_SMITH, { method: "OPTIONS", headers: { Authorization: `token ${cle}` } });
    return `${reponse.status} : ${(await reponse.text()).slice(0, 800)}`;
  },
});

/* Qui serait appele si un lead arrivait maintenant. N'appelle personne. */
export const quiMaintenant = internalAction({
  args: {},
  returns: v.string(),
  handler: async (): Promise<string> => {
    const qui = quiEstDastreinte(Date.now(), reglages());
    const actif = process.env.ASTREINTE_ACTIVE === "1" ? "active" : "eteinte (ASTREINTE_ACTIVE)";
    return `astreinte ${actif} | maintenant : ${qui ?? "personne, directement Smith.ai"} | identifiant GHL : ${qui && utilisateurDe(qui) ? "pose" : "absent"} | Smith.ai : ${cibleSmith() ? (process.env.SMITH_URL ? "adresse a eux" : "API publique") : "pas regle"}`;
  },
});
