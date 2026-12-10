import { v } from "convex/values";
import { internalAction, type ActionCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { ORIGINE_META } from "../src/lib/formulaire-meta";
import { leadDeTest, telephoneUS } from "../src/lib/relance";
import { premierTexto } from "../src/lib/premier-texto";
import { envoyerSmsGhl } from "./envoi";
import { contactGhl, noteGhl, type ContactGhl, type LeadPourGhl } from "../src/lib/ghl-contact";
import { attributionDeContact } from "../src/lib/attribution-ghl";
import {
  avecMentionReserve,
  etapeDeReprise,
  NOM_ETAPE,
  PIPELINE_PAR_DEFAUT,
  sansMentionReserve,
  trouverColonne,
  type ColonneTrouvee,
  type EtapePipeline,
  type PipelineGhl,
} from "../src/lib/ghl-pipeline";

/**
 * Chaque lead de Meta Ads (formulaire instantane ou landing /hvac) devient un
 * contact HighLevel des qu'il arrive : fiche (nom, e-mail, telephone), tags
 * `meta-ads` + le chemin d'arrivee, et une note avec ses reponses. Le contact est
 * retrouve par son e-mail ou son telephone, donc le texto qui part plus tard
 * (convex/envoi.ts) tombe sur la meme fiche et non sur un doublon.
 *
 * Docs : https://marketplace.gohighlevel.com/docs/ghl/contacts/upsert-contact
 *        https://marketplace.gohighlevel.com/docs/ghl/contacts/create-note
 *
 * Sans GHL_TOKEN et GHL_LOCATION_ID dans l'environnement Convex, l'action ne fait
 * rien et le dit dans les logs : le formulaire ne depend jamais de HighLevel. Un
 * echec est retente deux fois (1 min puis 5 min), puis laisse dans les logs.
 *
 * Le contact a aussi une CARTE dans le pipeline « HVAC BOOKING PIPELINE » que suit
 * la setter (depuis le 19/11/2026) : creee dans « New Lead » a l'arrivee, deplacee
 * vers « Booked - To nurture » a la reservation faite avec notre page de booking,
 * « Call back (week 1) » a l'annulation et quand Alexandre marque l'absence (pas de
 * colonne « No show »). Un lead qui reserve tout seul reste dans « New Lead », avec
 * « BOOKED <jour> » dans le nom, pour qu'on le rappelle (depuis le 10/12/2026).
 * « Call back (week 2) », « Closed » et « Lost » se posent a la main : une carte
 * qui est dans Closed ou Lost, ou dont le statut est clos, n'est plus deplacee.
 * Les colonnes sont retrouvees par leur nom (src/lib/ghl-pipeline.ts). Reglages
 * facultatifs de l'environnement Convex :
 *   GHL_PIPELINE_NOM        autre nom de pipeline que « HVAC BOOKING PIPELINE »
 *   SETTER_GHL_USER_ID      identifiant HighLevel de la setter : ses nouveaux
 *                           contacts et cartes lui sont assignes (son acces est
 *                           limite aux donnees qui lui sont assignees)
 * A la main :
 *   npx convex run ghl:testerPipeline                  verifie le montage sur une fiche jetable
 *   npx convex run ghl:reprendre                       apercu des leads a mettre dans le pipeline
 *   npx convex run ghl:reprendre '{"executer":true}'   les y met
 */

const BASE = "https://services.leadconnectorhq.com";
const VERSION = "2021-07-28";
const ESSAIS_MAX = 3;
/* Attente avant le 2e puis le 3e essai. */
const ATTENTES_MS = [60 * 1000, 5 * 60 * 1000];
/* Le premier texto presse : on le retente vite (15 s, puis 1 min). */
const ATTENTES_SMS_MS = [15 * 1000, 60 * 1000];
/* La pub du lead (`lireAttribution`) : premiere lecture 2 s apres, puis 15 s et 90 s. */
const ATTENTE_PREMIERE_ATTRIBUTION_MS = 2 * 1000;
const ATTENTES_ATTRIBUTION_MS = [15 * 1000, 90 * 1000];

export function identifiants(): { jeton: string; lieu: string } | null {
  const jeton = process.env.GHL_TOKEN;
  const lieu = process.env.GHL_LOCATION_ID;
  return jeton && lieu ? { jeton, lieu } : null;
}

/* L'utilisateur HighLevel de la setter, quand elle existe : ses contacts et ses
   cartes lui sont alors assignes (son acces est limite a ce qui lui est assigne). */
export function idSetter(): string | undefined {
  const id = process.env.SETTER_GHL_USER_ID?.trim();
  return id ? id : undefined;
}

/* Un appel a HighLevel ; une limite de debit (429) est reessayee trois fois. */
export async function appeler(
  jeton: string,
  methode: "GET" | "POST" | "PUT" | "DELETE",
  chemin: string,
  corps?: unknown,
  version: string = VERSION,
): Promise<Response> {
  for (let essai = 0; ; essai++) {
    const reponse = await fetch(BASE + chemin, {
      method: methode,
      headers: {
        Authorization: `Bearer ${jeton}`,
        Version: version,
        Accept: "application/json",
        ...(corps === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: corps === undefined ? undefined : JSON.stringify(corps),
    });
    if (reponse.status === 429 && essai < 3) {
      await new Promise((ok) => setTimeout(ok, 1500 * (essai + 1)));
      continue;
    }
    return reponse;
  }
}

/* Cree la fiche ou retrouve celle qui existe, et rend son identifiant. Si
   HighLevel refuse le telephone, la fiche est creee sans lui plutot que perdue. */
async function creerOuRetrouverContact(
  jeton: string,
  lieu: string,
  contact: ContactGhl,
): Promise<string> {
  const assignation = idSetter() ? { assignedTo: idSetter() } : {};
  let reponse = await appeler(jeton, "POST", "/contacts/upsert", {
    locationId: lieu,
    ...contact,
    ...assignation,
  });
  let texte = await reponse.text();
  if ((reponse.status === 400 || reponse.status === 422) && contact.phone && /phone/i.test(texte)) {
    console.log("[ghl] telephone refuse, la fiche est creee sans lui", texte.slice(0, 200));
    const { phone: _phone, ...sansTelephone } = contact;
    void _phone;
    reponse = await appeler(jeton, "POST", "/contacts/upsert", {
      locationId: lieu,
      ...sansTelephone,
      ...assignation,
    });
    texte = await reponse.text();
  }
  if (!reponse.ok) throw new Error(`HighLevel contact ${reponse.status} : ${texte.slice(0, 300)}`);
  const id = (JSON.parse(texte) as { contact?: { id?: string } }).contact?.id;
  if (!id) throw new Error("HighLevel : contact sans identifiant");
  return id;
}

async function ajouterNote(jeton: string, contactId: string, texte: string): Promise<void> {
  const reponse = await appeler(jeton, "POST", `/contacts/${contactId}/notes`, { body: texte });
  if (!reponse.ok) {
    throw new Error(`HighLevel note ${reponse.status} : ${(await reponse.text()).slice(0, 300)}`);
  }
}

/* Une tache d'appel sur la fiche du lead (page Tasks de GHL), assignee a la setter
   quand elle existe. Rend l'identifiant de la tache. */
export async function creerTache(
  jeton: string,
  contactId: string,
  tache: { titre: string; corps: string },
  echeance: string,
): Promise<string> {
  const reponse = await appeler(jeton, "POST", `/contacts/${contactId}/tasks`, {
    title: tache.titre,
    body: tache.corps,
    dueDate: echeance,
    completed: false,
    ...(idSetter() ? { assignedTo: idSetter() } : {}),
  });
  const texte = await reponse.text();
  if (!reponse.ok) throw new Error(`HighLevel tache ${reponse.status} : ${texte.slice(0, 300)}`);
  const id = (JSON.parse(texte) as { task?: { id?: string } }).task?.id;
  if (!id) throw new Error("HighLevel : tache sans identifiant");
  return id;
}

/* Retire des taches (deja faites ou non). Une tache absente (deja supprimee a la
   main) n'est pas une erreur. Rend combien ont ete retirees. */
export async function supprimerTaches(jeton: string, contactId: string, ids: string[]): Promise<number> {
  let retirees = 0;
  for (const id of ids) {
    const reponse = await appeler(jeton, "DELETE", `/contacts/${contactId}/tasks/${id}`);
    if (reponse.ok) retirees++;
    else if (reponse.status !== 404) {
      throw new Error(`HighLevel tache ${reponse.status} a la suppression de ${id}`);
    }
  }
  return retirees;
}

/* La colonne d'une etape, lue dans HighLevel. */
async function lireColonne(jeton: string, lieu: string, etape: EtapePipeline): Promise<ColonneTrouvee> {
  const lecture = await appeler(jeton, "GET", `/opportunities/pipelines?locationId=${lieu}`);
  const texteLecture = await lecture.text();
  if (!lecture.ok) {
    throw new Error(`HighLevel pipelines ${lecture.status} : ${texteLecture.slice(0, 300)}`);
  }
  const pipelines = (JSON.parse(texteLecture) as { pipelines?: PipelineGhl[] }).pipelines ?? [];
  const cible = trouverColonne(
    pipelines,
    process.env.GHL_PIPELINE_NOM?.trim() || PIPELINE_PAR_DEFAUT,
    etape,
  );
  if ("erreur" in cible) throw new Error(cible.erreur);
  return cible;
}

type CarteLue = { name?: string; pipelineStageId?: string; status?: string };

async function lireCarte(jeton: string, carteId: string): Promise<CarteLue | null> {
  const reponse = await appeler(jeton, "GET", `/opportunities/${carteId}`);
  if (!reponse.ok) return null;
  const corps = JSON.parse((await reponse.text()) || "{}") as { opportunity?: CarteLue } & CarteLue;
  return corps.opportunity ?? corps;
}

/* Pose la mention « BOOKED <jour> » dans le nom de la carte (`mention`), ou la
   retire (`null`). */
async function ajusterNom(
  jeton: string,
  carteId: string,
  mention: { debut: string; fuseau?: string } | null,
): Promise<void> {
  const nom = (await lireCarte(jeton, carteId))?.name;
  if (!nom) return;
  const voulu = mention ? avecMentionReserve(nom, mention.debut, mention.fuseau) : sansMentionReserve(nom);
  if (voulu === nom) return;
  const reponse = await appeler(jeton, "PUT", `/opportunities/${carteId}`, { name: voulu });
  if (!reponse.ok) {
    throw new Error(`HighLevel carte ${reponse.status} au renommage : ${(await reponse.text()).slice(0, 200)}`);
  }
}

/* Met la carte du contact dans la colonne voulue du pipeline : la cree si elle
   n'existe pas, la deplace sinon. HighLevel retrouve la carte par contact +
   pipeline (« upsert »), et ne touche ni au statut ni au nom. Rend l'identifiant
   de la carte, et si elle a ete posee dans la colonne. L'assignation a la setter
   ne se fait qu'a la creation (`assigner`) : un deplacement ulterieur ne reprend
   pas une carte qu'Alexandre aurait gardee pour lui. Si l'identifiant de la carte
   est connu (`carteId`) et qu'elle est deja dans une colonne finale (Closed, Lost)
   ou close (won, lost), on n'y touche pas : un client signe qui annule un appel ne
   repart pas en « Call back ». */
async function deplacerCarte(
  jeton: string,
  lieu: string,
  contactId: string,
  etape: EtapePipeline,
  assigner: boolean,
  carteId?: string,
): Promise<{ id: string; deplacee: boolean }> {
  const cible = await lireColonne(jeton, lieu, etape);

  if (carteId) {
    const carte = await lireCarte(jeton, carteId);
    if (carte) {
      const close = carte.status === "won" || carte.status === "lost" || carte.status === "abandoned";
      const finale = !!carte.pipelineStageId && cible.colonnesFinales.includes(carte.pipelineStageId);
      if (close || finale) {
        console.log(`[ghl] carte ${carteId} deja terminee (${carte.status}) : pas deplacee vers ${cible.colonneNom}`);
        return { id: carteId, deplacee: false };
      }
    }
  }

  const reponse = await appeler(jeton, "POST", "/opportunities/upsert", {
    pipelineId: cible.pipelineId,
    locationId: lieu,
    contactId,
    pipelineStageId: cible.colonneId,
    ...(assigner && idSetter() ? { assignedTo: idSetter() } : {}),
  });
  const texte = await reponse.text();
  if (!reponse.ok) {
    throw new Error(`HighLevel carte ${reponse.status} : ${texte.slice(0, 300)}`);
  }
  const id = (JSON.parse(texte) as { opportunity?: { id?: string } }).opportunity?.id;
  if (!id) throw new Error("HighLevel : carte sans identifiant");
  return { id, deplacee: true };
}

/* Le texto « la setter t'appelle dans quelques secondes » (src/lib/premier-texto.ts),
   envoye du numero de texto de HighLevel au contact deja cree. Rend ce qu'il a fait,
   pour les journaux. Il part quoi qu'il arrive ensuite (reservation ou non, heure
   du jour), a deux conditions : l'accord aux SMS donne dans le formulaire
   (`consentSms`, la case « confirmation, rappels et preparation de l'appel ») et un
   numero americain lisible. Jamais deux fois pour le meme lead. */
async function envoyerPremierTexto(
  ctx: ActionCtx,
  jeton: string,
  lead: Doc<"leads">,
  contactId: string,
): Promise<string> {
  if (lead.premierSmsLe) return "deja envoye";
  if (lead.consentSms !== true) return "pas envoye : pas d'accord aux SMS dans le formulaire";
  const numero = telephoneUS(lead.telephone);
  if (!numero) return "pas envoye : numero absent ou pas americain";
  const depuis = process.env.GHL_NUMERO_SMS;
  if (!depuis) return "pas envoye : GHL_NUMERO_SMS absent";

  const reponse = await appeler(
    jeton,
    "POST",
    "/conversations/messages",
    { type: "SMS", contactId, message: premierTexto(lead.prenom), fromNumber: depuis },
    "2021-04-15",
  );
  if (!reponse.ok) {
    throw new Error(`HighLevel texto ${reponse.status} : ${(await reponse.text()).slice(0, 300)}`);
  }
  await ctx.runMutation(internal.leads.noterPremierTexto, { leadId: lead._id });
  return "envoye";
}

/* Un lead vient d'arriver : il part dans HighLevel. Pas pour le formulaire
   general (visiteurs qui ne viennent pas d'une pub), ni pour les fiches de test. */
export const pousserLead = internalAction({
  args: { leadId: v.id("leads"), essai: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { leadId, essai }) => {
    const acces = identifiants();
    if (!acces) {
      console.log("[ghl] GHL_TOKEN ou GHL_LOCATION_ID absent : lead non pousse", leadId);
      return null;
    }
    const lead = await ctx.runQuery(internal.leads.parId, { leadId });
    if (!lead || lead.variante === "general" || leadDeTest(lead)) return null;
    /* Deja pousse (un second appel, un rattrapage) : rien a refaire. */
    if (lead.ghlContactId) return null;

    const numeroEssai = essai ?? 1;
    try {
      const contactId = await creerOuRetrouverContact(acces.jeton, acces.lieu, contactGhl(lead));
      await ctx.runMutation(internal.leads.lierGhl, { leadId, ghlContactId: contactId });
      console.log("[ghl] lead pousse", leadId, contactId);
      /* L'appel d'astreinte (convex/astreinte.ts) part tout de suite, a cote. Sans
         ASTREINTE_ACTIVE=1, il ne fait rien. */
      await ctx.scheduler.runAfter(0, internal.astreinte.lancer, { leadId });
      /* Le texto d'abord, avant la note et la carte : c'est lui qui est presse.
         S'il echoue, il est retente a part (1 min et 5 min plus tard), sans
         repousser le contact. */
      try {
        const resultat = await envoyerPremierTexto(ctx, acces.jeton, lead, contactId);
        console.log("[ghl] premier texto", leadId, resultat);
      } catch (erreur) {
        console.error("[ghl] premier texto echoue, nouvel essai prevu", leadId, erreur);
        await ctx.scheduler.runAfter(ATTENTES_SMS_MS[0], internal.ghl.reprendrePremierTexto, { leadId, essai: 2 });
      }
      /* La note est un plus : si elle echoue, le contact est deja la et ne doit
         pas etre repousse. */
      try {
        await ajouterNote(acces.jeton, contactId, noteGhl(lead));
      } catch (erreur) {
        console.error("[ghl] note non ajoutee", leadId, erreur);
      }
      /* La carte dans le pipeline : un plus aussi, planifie a part pour que son
         echec ne fasse pas repousser un contact deja la. */
      try {
        await ctx.scheduler.runAfter(0, internal.ghl.synchroniser, { leadId, etape: "nouveau" });
      } catch (erreur) {
        console.error("[ghl] carte non planifiee", leadId, erreur);
      }
      /* Quelle pub l'a amene : un plus, tout a la fin et dans son propre try, pour
         que rien ici ne puisse toucher au texto, a l'astreinte ni a la carte. */
      if (lead.origine?.startsWith(ORIGINE_META)) {
        try {
          await ctx.scheduler.runAfter(ATTENTE_PREMIERE_ATTRIBUTION_MS, internal.ghl.lireAttribution, { leadId });
        } catch (erreur) {
          console.error("[ghl] attribution non planifiee", leadId, erreur);
        }
      }
    } catch (erreur) {
      console.error(`[ghl] essai ${numeroEssai}/${ESSAIS_MAX} echoue`, leadId, erreur);
      if (numeroEssai < ESSAIS_MAX) {
        await ctx.scheduler.runAfter(ATTENTES_MS[numeroEssai - 1], internal.ghl.pousserLead, {
          leadId,
          essai: numeroEssai + 1,
        });
      }
    }
    return null;
  },
});

/* Nouvel essai du premier texto quand le premier envoi a echoue (HighLevel qui
   repond mal, contact pas encore la). Trois essais en tout, puis les journaux. */
export const reprendrePremierTexto = internalAction({
  args: { leadId: v.id("leads"), essai: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { leadId, essai }): Promise<null> => {
    const acces = identifiants();
    if (!acces) return null;
    const lead = await ctx.runQuery(internal.leads.parId, { leadId });
    if (!lead || lead.variante === "general" || leadDeTest(lead) || lead.premierSmsLe) return null;
    const numeroEssai = essai ?? 2;
    try {
      if (!lead.ghlContactId) throw new Error("contact pas encore dans HighLevel");
      const resultat = await envoyerPremierTexto(ctx, acces.jeton, lead, lead.ghlContactId);
      console.log(`[ghl] premier texto (essai ${numeroEssai})`, leadId, resultat);
    } catch (erreur) {
      console.error(`[ghl] premier texto : essai ${numeroEssai}/3 echoue`, leadId, erreur);
      if (numeroEssai < 3) {
        await ctx.scheduler.runAfter(ATTENTES_SMS_MS[1], internal.ghl.reprendrePremierTexto, {
          leadId,
          essai: numeroEssai + 1,
        });
      }
    }
    return null;
  },
});

/* Quelle pub a amene ce lead du formulaire Meta ? Le pont GHL vers Convex ne le dit
   pas (« form: via GHL »), la fiche HighLevel si. Lue juste apres l'arrivee du lead,
   rangee dans `leads.attribution`, puis dite dans Slack (convex/notifications.ts,
   `attributionDuLead`). Un plus : lancee a part, a la toute fin de `pousserLead`,
   elle ne retarde ni le texto, ni l'appel d'astreinte, ni la carte, et son echec ne
   fait rien repousser. Trois essais (2 s, puis 15 s, puis 90 s plus tard) : HighLevel
   peut remplir l'attribution un peu apres avoir cree la fiche.
   A la main, sur un lead :  npx convex run ghl:lireAttribution '{"leadId":"..."}' */
export const lireAttribution = internalAction({
  args: { leadId: v.id("leads"), essai: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { leadId, essai }): Promise<null> => {
    const acces = identifiants();
    if (!acces) return null;
    const lead = await ctx.runQuery(internal.leads.parId, { leadId });
    /* Les leads du formulaire Meta seulement, pas les fiches de test, et rien a
       refaire si l'attribution est deja notee. */
    if (!lead?.ghlContactId || lead.attribution || leadDeTest(lead)) return null;
    if (!lead.origine?.startsWith(ORIGINE_META)) return null;

    const numeroEssai = essai ?? 1;
    try {
      const reponse = await appeler(acces.jeton, "GET", `/contacts/${lead.ghlContactId}`);
      const texte = await reponse.text();
      if (!reponse.ok) {
        throw new Error(`HighLevel contact ${reponse.status} : ${texte.slice(0, 300)}`);
      }
      const attribution = attributionDeContact((JSON.parse(texte) as { contact?: unknown }).contact);
      if (attribution) {
        const ecrite = await ctx.runMutation(internal.leads.noterAttribution, { leadId, attribution });
        /* Slack seulement si c'est cet appel qui a ecrit : jamais deux fois. */
        if (ecrite) await ctx.scheduler.runAfter(0, internal.notifications.attributionDuLead, { leadId });
        console.log("[ghl] attribution notee", leadId, attribution.pub ?? attribution.pubId);
        return null;
      }
      console.log(`[ghl] attribution : rien sur la fiche (essai ${numeroEssai}/3)`, leadId);
    } catch (erreur) {
      console.error(`[ghl] attribution : essai ${numeroEssai}/3 echoue`, leadId, erreur);
    }
    if (numeroEssai < 3) {
      await ctx.scheduler.runAfter(ATTENTES_ATTRIBUTION_MS[numeroEssai - 1], internal.ghl.lireAttribution, {
        leadId,
        essai: numeroEssai + 1,
      });
    }
    return null;
  },
});

/* Pour voir le texto sur un vrai telephone, sans lead :
     npx convex run ghl:testerPremierTexto '{"telephone":"+1XXXXXXXXXX","prenom":"Alex"}'
   Envoye du numero de texto de HighLevel, comme le vrai. Cree la fiche du numero
   dans HighLevel si elle n'existe pas. */
export const testerPremierTexto = internalAction({
  args: { telephone: v.string(), prenom: v.optional(v.string()) },
  returns: v.string(),
  handler: async (_ctx, { telephone, prenom }): Promise<string> => {
    const numero = telephoneUS(telephone);
    if (!numero) return "numero americain illisible";
    const texte = premierTexto(prenom ?? "there");
    await envoyerSmsGhl(numero, texte);
    return `envoye a ${numero} : ${texte}`;
  },
});

/* La carte du lead va dans la colonne `etape` du pipeline (voir l'en-tete). Appelee
   a l'arrivee du lead (« nouveau »), a sa reservation, son annulation, son absence.
   Un contact pas encore dans HighLevel ou une erreur : meme reprise que le contact
   (1 min puis 5 min). */
export const synchroniser = internalAction({
  args: {
    leadId: v.id("leads"),
    etape: v.union(
      v.literal("nouveau"),
      v.literal("a_rappeler"),
      v.literal("reserve"),
      v.literal("a_confirmer"),
      v.literal("absent"),
    ),
    /* Pour « a_confirmer » : le rendez-vous que le lead vient de prendre. */
    calUid: v.optional(v.string()),
    debut: v.optional(v.string()),
    fuseau: v.optional(v.string()),
    deplacement: v.optional(v.boolean()),
    essai: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { leadId, etape, essai } = args;
    const acces = identifiants();
    if (!acces) {
      console.log("[ghl] GHL_TOKEN ou GHL_LOCATION_ID absent : carte non deplacee", leadId, etape);
      return null;
    }
    const lead = await ctx.runQuery(internal.leads.parId, { leadId });
    if (!lead || lead.variante === "general" || leadDeTest(lead)) return null;

    const numeroEssai = essai ?? 1;
    const reessayer = async (raison: unknown) => {
      console.error(`[ghl] carte « ${NOM_ETAPE[etape]} » : essai ${numeroEssai}/${ESSAIS_MAX} echoue`, leadId, raison);
      if (numeroEssai < ESSAIS_MAX) {
        await ctx.scheduler.runAfter(ATTENTES_MS[numeroEssai - 1], internal.ghl.synchroniser, {
          ...args,
          essai: numeroEssai + 1,
        });
      }
    };

    /* Une reservation tombee quelques secondes apres le formulaire peut devancer
       le contact : on reessaie. */
    if (!lead.ghlContactId) {
      await reessayer("contact pas encore dans HighLevel");
      return null;
    }

    try {
      if (etape === "nouveau") {
        if (lead.ghlOpportunityId) return null;
        /* Le meme prospect a deja une carte (second formulaire) : on la garde ou
           elle est, sans la ramener en « New Lead ». */
        const existante = await ctx.runQuery(internal.leads.autreOpportunite, { leadId });
        if (existante) {
          await ctx.runMutation(internal.leads.lierOpportunite, { leadId, ghlOpportunityId: existante });
          return null;
        }
      }
      let cible: EtapePipeline = etape;
      if (etape === "a_confirmer") {
        const rdv: Doc<"sequences"> | null = args.calUid
          ? await ctx.runQuery(internal.sequence.parCalUid, { calUid: args.calUid })
          : null;
        /* Annule entre-temps : l'annulation a deja deplace la carte. */
        if (rdv?.annulee) return null;
        if (rdv?.parNous) {
          /* Pris avec notre page de booking : on lui a deja parle. */
          cible = "reserve";
        } else if (args.deplacement && lead.ghlOpportunityId) {
          /* Un deplacement ne ramene pas en « New Lead » une carte deja traitee. */
          const reserve = await lireColonne(acces.jeton, acces.lieu, "reserve");
          const carte = await lireCarte(acces.jeton, lead.ghlOpportunityId);
          if (carte?.pipelineStageId === reserve.colonneId) cible = "reserve";
        }
      }
      const { id: carteId, deplacee } = await deplacerCarte(
        acces.jeton,
        acces.lieu,
        lead.ghlContactId,
        cible,
        cible === "nouveau" || (cible === "a_confirmer" && !lead.ghlOpportunityId),
        lead.ghlOpportunityId,
      );
      if (carteId !== lead.ghlOpportunityId) {
        await ctx.runMutation(internal.leads.lierOpportunite, { leadId, ghlOpportunityId: carteId });
      }
      if (deplacee && cible !== "nouveau") {
        const mention = cible === "a_confirmer" && args.debut ? { debut: args.debut, fuseau: args.fuseau } : null;
        await ajusterNom(acces.jeton, carteId, mention);
      }
      /* Il a reserve : plus de relance, ses taches d'appel sont retirees. */
      if ((cible === "reserve" || cible === "a_confirmer") && lead.ghlTachesIds?.length) {
        await supprimerTaches(acces.jeton, lead.ghlContactId, lead.ghlTachesIds);
        await ctx.runMutation(internal.leads.noterTaches, { leadId, ids: [] });
      }
      console.log(`[ghl] carte ${carteId} -> ${NOM_ETAPE[cible]} (${cible})`, leadId);
    } catch (erreur) {
      await reessayer(erreur);
    }
    return null;
  },
});

/* Au demarrage : met dans le pipeline les leads qui ont deja une fiche HighLevel
   mais pas de carte. Sans `executer`, ne fait que dire ce qu'elle ferait. Un lead
   reserve va dans « Booked », un absent dans « No show », les autres dans
   « Call back » (pas « New Lead » : personne n'attend un appel dans les 5 minutes).
   `exclure` : e-mails ou identifiants de contact HighLevel a laisser de cote. */
export const reprendre = internalAction({
  args: { executer: v.optional(v.boolean()), exclure: v.optional(v.array(v.string())) },
  returns: v.string(),
  handler: async (ctx, { executer, exclure }): Promise<string> => {
    const acces = identifiants();
    if (!acces) return "echec : GHL_TOKEN ou GHL_LOCATION_ID absent de l'environnement Convex";
    const leads = await ctx.runQuery(internal.leads.pourReprise, {});
    const ecartes = new Set((exclure ?? []).map((x) => x.trim().toLowerCase()));

    const lignes: string[] = [];
    let faits = 0;
    let echecs = 0;
    for (const lead of leads) {
      const nom = `${lead.prenom} ${lead.nom ?? ""}`.trim();
      const jour = new Date(lead.creeLe).toISOString().slice(0, 10);
      if (ecartes.has(lead.email) || ecartes.has(lead.ghlContactId.toLowerCase())) {
        lignes.push(`${nom} <${lead.email}> (${jour}) : laisse de cote`);
        continue;
      }
      const etape = etapeDeReprise(lead);
      if (!executer) {
        lignes.push(`${nom} <${lead.email}> (${jour}, ${lead.statut}${lead.absent ? ", absent" : ""}) -> ${NOM_ETAPE[etape]}`);
        continue;
      }
      try {
        const { id: carteId } = await deplacerCarte(acces.jeton, acces.lieu, lead.ghlContactId, etape, true);
        await ctx.runMutation(internal.leads.lierOpportunite, { leadId: lead.leadId, ghlOpportunityId: carteId });
        lignes.push(`${nom} <${lead.email}> -> ${NOM_ETAPE[etape]} (carte ${carteId})`);
        faits++;
      } catch (erreur) {
        echecs++;
        lignes.push(`${nom} <${lead.email}> : ECHEC ${erreur instanceof Error ? erreur.message : String(erreur)}`);
      }
    }
    const entete: string = executer
      ? `${faits} cartes creees, ${echecs} echecs, sur ${leads.length} leads.`
      : `Apercu : ${leads.length} leads sans carte. Rien n'a ete fait (ajouter {"executer":true}).`;
    return [entete, ...lignes].join("\n");
  },
});

/* Pour verifier le montage de bout en bout, sans lead : cree une fiche de test
   dans HighLevel, la relit, la supprime (sauf avec `garder`) et dit ce que
   HighLevel a garde.   npx convex run ghl:tester
                        npx convex run ghl:tester '{"garder":true}' */
const EMAIL_TEST = "ghl-push-test@nativesquare.ai";

export const tester = internalAction({
  args: { garder: v.optional(v.boolean()) },
  returns: v.string(),
  handler: async (_ctx, { garder }) => {
    const acces = identifiants();
    if (!acces) return "echec : GHL_TOKEN ou GHL_LOCATION_ID absent de l'environnement Convex";

    const faux: LeadPourGhl = {
      prenom: "Zz-Test",
      nom: "GhlPush",
      email: EMAIL_TEST,
      telephone: "+13055550147",
      capacite: "11_to_25_jobs_a_month",
      zone: "33309",
      origine: `${ORIGINE_META} | ad: TEST | form: TEST`,
    };
    const contactId = await creerOuRetrouverContact(acces.jeton, acces.lieu, contactGhl(faux));
    await ajouterNote(acces.jeton, contactId, noteGhl(faux));

    const relu = await appeler(acces.jeton, "GET", `/contacts/${contactId}`);
    const texte = await relu.text();
    if (!relu.ok) return `contact ${contactId} cree, relecture ${relu.status} : ${texte.slice(0, 200)}`;
    const c = (JSON.parse(texte) as {
      contact?: { email?: string; firstName?: string; lastName?: string; phone?: string; tags?: string[]; source?: string };
    }).contact;
    const resume = `contact ${contactId} : ${c?.firstName} ${c?.lastName}, ${c?.email}, ${c?.phone ?? "sans telephone"}, source « ${c?.source} », tags [${(c?.tags ?? []).join(", ")}]`;

    if (garder) return `${resume}. Conserve dans HighLevel.`;
    /* On ne supprime que la fiche de test, reconnue a son e-mail. */
    if (c?.email?.toLowerCase() !== EMAIL_TEST) {
      return `${resume}. Pas supprime : l'e-mail ne correspond pas a la fiche de test.`;
    }
    const suppression = await appeler(acces.jeton, "DELETE", `/contacts/${contactId}`);
    return `${resume}. ${suppression.ok ? "Fiche de test supprimee." : `Suppression refusee (${suppression.status}).`}`;
  },
});

/* Verifie le montage du pipeline de bout en bout, sans lead : cree une fiche
   jetable (sans telephone ni tag, donc aucun workflow ne part), fait passer sa
   carte par les quatre colonnes en relisant HighLevel a chaque pas, puis supprime
   la carte et la fiche.   npx convex run ghl:testerPipeline */
export const testerPipeline = internalAction({
  args: {},
  returns: v.string(),
  handler: async () => {
    const acces = identifiants();
    if (!acces) return "echec : GHL_TOKEN ou GHL_LOCATION_ID absent de l'environnement Convex";
    const lignes: string[] = [];

    const creation = await appeler(acces.jeton, "POST", "/contacts/upsert", {
      locationId: acces.lieu,
      firstName: "Zz-Test",
      lastName: "PipelineTest",
      email: EMAIL_TEST,
      source: "test",
    });
    const texteCreation = await creation.text();
    const contactId = (JSON.parse(texteCreation || "{}") as { contact?: { id?: string } }).contact?.id;
    if (!creation.ok || !contactId) return `echec : fiche de test refusee (${creation.status}) ${texteCreation.slice(0, 200)}`;
    lignes.push(`fiche de test ${contactId}`);

    let carteId: string | undefined;
    try {
      const lecture = await appeler(acces.jeton, "GET", `/opportunities/pipelines?locationId=${acces.lieu}`);
      const pipelines = (JSON.parse(await lecture.text()) as { pipelines?: PipelineGhl[] }).pipelines ?? [];
      for (const etape of ["nouveau", "reserve", "a_confirmer", "a_rappeler", "absent"] as const) {
        const cible = trouverColonne(pipelines, process.env.GHL_PIPELINE_NOM?.trim() || PIPELINE_PAR_DEFAUT, etape);
        if ("erreur" in cible) {
          lignes.push(`ECHEC ${etape} : ${cible.erreur}`);
          break;
        }
        const { id } = await deplacerCarte(acces.jeton, acces.lieu, contactId, etape, false, carteId);
        if (carteId && id !== carteId) lignes.push(`ECHEC ${etape} : une seconde carte a ete creee (${id}) au lieu de deplacer ${carteId}`);
        carteId = id;
        const relue = await appeler(acces.jeton, "GET", `/opportunities/${id}`);
        const corps = JSON.parse((await relue.text()) || "{}") as { opportunity?: { pipelineStageId?: string }; pipelineStageId?: string };
        const colonne = (corps.opportunity ?? corps).pipelineStageId;
        lignes.push(
          colonne === cible.colonneId
            ? `OK ${etape} : la carte est dans « ${cible.colonneNom} »`
            : `ECHEC ${etape} : colonne relue ${colonne} au lieu de ${cible.colonneId}`,
        );
      }
      /* La mention « BOOKED » : posee quand le lead reserve seul, retiree ensuite. */
      if (carteId) {
        const demain = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
        await ajusterNom(acces.jeton, carteId, { debut: demain, fuseau: "America/Chicago" });
        lignes.push(`nom avec la mention : « ${(await lireCarte(acces.jeton, carteId))?.name} »`);
        await ajusterNom(acces.jeton, carteId, null);
        lignes.push(`nom sans la mention : « ${(await lireCarte(acces.jeton, carteId))?.name} »`);
      }
      /* Le garde-fou : une carte posee a la main dans une colonne finale ne bouge plus. */
      const cibleReserve = trouverColonne(pipelines, process.env.GHL_PIPELINE_NOM?.trim() || PIPELINE_PAR_DEFAUT, "reserve");
      if (carteId && !("erreur" in cibleReserve) && cibleReserve.colonnesFinales[0]) {
        const finale = cibleReserve.colonnesFinales[0];
        const pose = await appeler(acces.jeton, "PUT", `/opportunities/${carteId}`, { pipelineStageId: finale });
        await deplacerCarte(acces.jeton, acces.lieu, contactId, "reserve", false, carteId);
        const relue = await appeler(acces.jeton, "GET", `/opportunities/${carteId}`);
        const corps = JSON.parse((await relue.text()) || "{}") as { opportunity?: { pipelineStageId?: string }; pipelineStageId?: string };
        lignes.push(
          pose.ok && (corps.opportunity ?? corps).pipelineStageId === finale
            ? "OK garde-fou : une carte dans une colonne finale n'a pas bouge"
            : `ECHEC garde-fou : colonne relue ${(corps.opportunity ?? corps).pipelineStageId}, attendue ${finale}`,
        );
      } else {
        lignes.push("garde-fou non teste : pas de colonne finale (Closed, Lost) dans le pipeline");
      }
    } catch (erreur) {
      lignes.push(`ECHEC ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    } finally {
      if (carteId) {
        const suppressionCarte = await appeler(acces.jeton, "DELETE", `/opportunities/${carteId}`);
        lignes.push(`carte de test ${suppressionCarte.ok ? "supprimee" : `NON supprimee (${suppressionCarte.status})`}`);
      }
      const suppression = await appeler(acces.jeton, "DELETE", `/contacts/${contactId}`);
      lignes.push(`fiche de test ${suppression.ok ? "supprimee" : `NON supprimee (${suppression.status})`}`);
    }
    return lignes.join("\n");
  },
});
