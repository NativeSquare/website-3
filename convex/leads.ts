import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { idEvenementLead } from "../src/lib/lead-meta";
import { ORIGINE_META } from "../src/lib/formulaire-meta";
import { leadDeTest } from "../src/lib/relance";
import { attributionPubValidateur } from "./schema";

/**
 * Le formulaire de la landing des pubs, en deux temps (retour d'Angelo du
 * 09/10/2026). Les deux mutations sont publiques parce qu'elles sont appelees
 * depuis la route Next `/api/lead` avec le client HTTP, qui n'atteint pas les
 * fonctions internes ; le secret partage (le meme que pour les visites) evite
 * qu'un tiers vienne remplir la table.
 *
 * Premier temps : le visiteur a repondu aux deux questions faciles (combien de
 * chantiers, quelle zone) puis laisse prenom, telephone, e-mail. Le lead existe
 * des cet instant, meme s'il ne va pas plus loin : on peut l'appeler. C'est la
 * qu'on dit a Meta « Lead ».
 * Second temps : les questions de qualification (role, chiffre d'affaires...),
 * juste avant le calendrier.
 * Reservation : le webhook Cal.com retrouve le lead par son e-mail.
 */
function verifierSecret(secret: string) {
  const attendu = process.env.MOTEUR_SECRET;
  if (!attendu) {
    throw new Error("MOTEUR_SECRET absent de l'environnement Convex");
  }
  if (secret !== attendu) {
    throw new Error("secret invalide");
  }
}

export const contact = mutation({
  args: {
    secret: v.string(),
    visiteId: v.optional(v.string()),
    prenom: v.string(),
    nom: v.optional(v.string()),
    telephone: v.string(),
    consentSms: v.optional(v.boolean()),
    consentSmsMarketing: v.optional(v.boolean()),
    email: v.string(),
    capacite: v.optional(v.string()),
    zone: v.optional(v.string()),
    /* Formulaire general : sans capacite ni zone, avec la reponse a « comment
       nous avez-vous trouves ». */
    variante: v.optional(v.union(v.literal("hvac"), v.literal("general"))),
    origine: v.optional(v.string()),
    jeton: v.string(),
  },
  returns: v.id("leads"),
  handler: async (ctx, args) => {
    verifierSecret(args.secret);
    const email = args.email.trim().toLowerCase();

    /* Retour en arriere ou rechargement : la meme personne qui renvoie le
       premier temps garde sa ligne, sans nouvelle alerte ni nouveau Lead. */
    const dernier = await ctx.db
      .query("leads")
      .withIndex("by_email", (q) => q.eq("email", email))
      .order("desc")
      .first();
    if (dernier && dernier.statut === "partiel") {
      await ctx.db.patch("leads", dernier._id, {
        prenom: args.prenom,
        nom: args.nom,
        telephone: args.telephone,
        consentSms: args.consentSms === true,
        consentSmsLe: args.consentSms === true ? Date.now() : undefined,
        consentSmsMarketing: args.consentSmsMarketing === true,
        consentSmsMarketingLe: args.consentSmsMarketing === true ? Date.now() : undefined,
        capacite: args.capacite,
        zone: args.zone,
        variante: args.variante,
        origine: args.origine,
        jeton: args.jeton,
        ...(args.visiteId ? { visiteId: args.visiteId } : {}),
      });
      return dernier._id;
    }

    const leadId = await ctx.db.insert("leads", {
      visiteId: args.visiteId,
      prenom: args.prenom,
      nom: args.nom,
      telephone: args.telephone,
      consentSms: args.consentSms === true,
      consentSmsLe: args.consentSms === true ? Date.now() : undefined,
      consentSmsMarketing: args.consentSmsMarketing === true,
      consentSmsMarketingLe: args.consentSmsMarketing === true ? Date.now() : undefined,
      email,
      capacite: args.capacite,
      zone: args.zone,
      variante: args.variante,
      origine: args.origine,
      jeton: args.jeton,
      statut: "partiel",
    });
    await ctx.scheduler.runAfter(0, internal.meta.lead, { leadId });
    await ctx.scheduler.runAfter(0, internal.notifications.lead, {
      leadId,
      moment: "contact",
    });
    /* Depuis le 19/11/2026, plus de relance automatique : le texto instantane part des
       que le contact est dans HighLevel, le reste du suivi se fait a la main (la
       setter, des taches GHL). Le formulaire general n'a pas de fiche HighLevel. */
    if (args.variante !== "general") {
      /* Le lead d'une pub entre aussitot dans HighLevel (convex/ghl.ts). */
      await ctx.scheduler.runAfter(0, internal.ghl.pousserLead, { leadId });
    }
    return leadId;
  },
});

/**
 * Un lead du formulaire instantane de Meta (parcours du 22/10/2026). Meta le
 * garde chez lui : un pont (Zapier ou Make) l'envoie a la route `/meta/lead`, qui
 * appelle cette mutation. La fiche va dans la meme table que les leads du site :
 * la reservation Cal.com la retrouve par son e-mail, et c'est elle qui donne le
 * telephone et l'accord aux SMS a la sequence. Pas de `meta.lead` ici : Meta
 * compte deja le Lead de son propre formulaire.
 */
const UNE_HEURE = 60 * 60 * 1000;

export const depuisMeta = internalMutation({
  args: {
    prenom: v.string(),
    nom: v.optional(v.string()),
    email: v.string(),
    telephone: v.string(),
    consentSms: v.boolean(),
    capacite: v.optional(v.string()),
    zone: v.optional(v.string()),
    role: v.optional(v.string()),
    chiffreAffaires: v.optional(v.string()),
    installations: v.optional(v.string()),
    camions: v.optional(v.string()),
    origine: v.string(),
    jeton: v.string(),
  },
  returns: v.object({ leadId: v.id("leads"), nouveau: v.boolean() }),
  handler: async (ctx, args) => {
    const email = args.email.trim().toLowerCase();

    /* Un pont qui rejoue le meme lead (nouvel essai apres une erreur) ne cree ni
       seconde fiche ni seconde alerte. */
    const dernier = await ctx.db
      .query("leads")
      .withIndex("by_email", (q) => q.eq("email", email))
      .order("desc")
      .first();
    if (
      dernier?.origine?.startsWith(ORIGINE_META) &&
      Date.now() - dernier._creationTime < UNE_HEURE
    ) {
      return { leadId: dernier._id, nouveau: false };
    }

    const leadId = await ctx.db.insert("leads", {
      prenom: args.prenom,
      nom: args.nom,
      telephone: args.telephone,
      consentSms: args.consentSms,
      consentSmsLe: args.consentSms ? Date.now() : undefined,
      email,
      capacite: args.capacite,
      zone: args.zone,
      role: args.role,
      chiffreAffaires: args.chiffreAffaires,
      installations: args.installations,
      camions: args.camions,
      variante: "hvac",
      origine: args.origine,
      jeton: args.jeton,
      statut: "complet",
    });
    await ctx.scheduler.runAfter(0, internal.notifications.lead, {
      leadId,
      moment: "contact",
    });
    /* Le lead du formulaire Meta entre aussitot dans HighLevel (convex/ghl.ts), et
       reçoit le texto instantane. Pas de relance automatique (depuis le 19/11/2026). */
    await ctx.scheduler.runAfter(0, internal.ghl.pousserLead, { leadId });
    return { leadId, nouveau: true };
  },
});

/**
 * Les questions de qualification. Renvoie l'identifiant d'evenement du Lead
 * (deja envoye au contact), ou null si le lead est inconnu ou si le jeton ne
 * correspond pas. Plus de Meta ici : le role et le chiffre d'affaires partent
 * avec le Schedule, a la reservation.
 */
export const reponses = mutation({
  args: {
    secret: v.string(),
    leadId: v.id("leads"),
    jeton: v.string(),
    sourcesChantiers: v.array(v.string()),
    chiffreAffaires: v.string(),
    delai: v.string(),
    role: v.string(),
    siteWeb: v.optional(v.string()),
  },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, args) => {
    verifierSecret(args.secret);
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead || lead.jeton !== args.jeton) return null;

    /* Un second envoi des reponses ne repart ni vers Meta ni vers Slack. */
    if (lead.statut !== "partiel") return idEvenementLead(lead._id);

    await ctx.db.patch("leads", lead._id, {
      sourcesChantiers: args.sourcesChantiers,
      chiffreAffaires: args.chiffreAffaires,
      delai: args.delai,
      role: args.role,
      siteWeb: args.siteWeb,
      statut: "complet",
    });
    await ctx.scheduler.runAfter(0, internal.notifications.lead, {
      leadId: lead._id,
      moment: "complet",
    });
    return idEvenementLead(lead._id);
  },
});

/**
 * Les questions du formulaire general (`/book`), apres le contact : ce qui lui
 * donne envie de parler, son role, ce que fait son entreprise. Meme logique que
 * `reponses` : renvoie l'identifiant d'evenement du Lead, ou null si le lead est
 * inconnu ou si le jeton ne correspond pas.
 */
export const reponsesGenerales = mutation({
  args: {
    secret: v.string(),
    leadId: v.id("leads"),
    jeton: v.string(),
    motifs: v.array(v.string()),
    motifNote: v.optional(v.string()),
    role: v.string(),
    activite: v.string(),
    siteWeb: v.optional(v.string()),
  },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, args) => {
    verifierSecret(args.secret);
    const lead = await ctx.db.get("leads", args.leadId);
    if (!lead || lead.jeton !== args.jeton) return null;

    /* Un second envoi des reponses ne repart pas vers Slack. */
    if (lead.statut !== "partiel") return idEvenementLead(lead._id);

    await ctx.db.patch("leads", lead._id, {
      motifs: args.motifs,
      motifNote: args.motifNote,
      role: args.role,
      activite: args.activite,
      siteWeb: args.siteWeb,
      statut: "complet",
    });
    await ctx.scheduler.runAfter(0, internal.notifications.lead, {
      leadId: lead._id,
      moment: "complet",
    });
    return idEvenementLead(lead._id);
  },
});

/**
 * Appelee par le webhook Cal.com quand un rendez-vous est cree : le lead le
 * plus recent avec cet e-mail passe en « reserve ». Sans lead (reservation
 * faite sans passer par le formulaire), ne fait rien.
 */
export const marquerReserve = internalMutation({
  args: {
    email: v.optional(v.string()),
    calUid: v.string(),
    debut: v.optional(v.string()),
  },
  /* Le lead retrouve (prenom et telephone), pour demarrer la sequence de
     messages, et son role et son chiffre d'affaires, pour le Schedule envoye
     a Meta ; null si la reservation ne vient pas du formulaire. */
  returns: v.union(
    v.object({
      prenom: v.string(),
      telephone: v.string(),
      consentSms: v.boolean(),
      role: v.optional(v.string()),
      chiffreAffaires: v.optional(v.string()),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const email = args.email?.trim().toLowerCase();
    if (!email) return null;
    let lead = await ctx.db
      .query("leads")
      .withIndex("by_email", (q) => q.eq("email", email))
      .order("desc")
      .first();
    /* Une reservation faite avec un alias (« jean+rdv@gmail.com ») est la meme
       personne que « jean@gmail.com » : sans cela, elle ne recevrait pas la sequence. */
    const sansAlias = email.replace(/\+[^@]*@/, "@");
    if (!lead && sansAlias !== email) {
      lead = await ctx.db
        .query("leads")
        .withIndex("by_email", (q) => q.eq("email", sansAlias))
        .order("desc")
        .first();
    }
    if (!lead) return null;
    const retour = {
      prenom: lead.prenom,
      telephone: lead.telephone,
      consentSms: lead.consentSms === true,
      role: lead.role,
      chiffreAffaires: lead.chiffreAffaires,
    };
    /* Webhook rejoue : le lead est deja marque, on rend les memes donnees sans
       renvoyer l'alerte. */
    if (lead.calUid === args.calUid) return retour;

    await ctx.db.patch("leads", lead._id, { statut: "reserve", calUid: args.calUid });
    /* Il a reserve : la relance qui n'est pas partie est retiree. */
    await ctx.scheduler.runAfter(0, internal.relance.arreter, { leadId: lead._id, motif: "reserve" });
    await ctx.scheduler.runAfter(0, internal.notifications.lead, {
      leadId: lead._id,
      moment: "reserve",
      debut: args.debut,
    });
    return retour;
  },
});

/* Le contact HighLevel du lead, une fois cree (convex/ghl.ts). */
export const lierGhl = internalMutation({
  args: { leadId: v.id("leads"), ghlContactId: v.string() },
  returns: v.null(),
  handler: async (ctx, { leadId, ghlContactId }) => {
    await ctx.db.patch("leads", leadId, { ghlContactId });
    return null;
  },
});

/* La pub d'ou vient le lead, lue sur sa fiche HighLevel (convex/ghl.ts,
   `lireAttribution`). Ecrite une seule fois : une attribution deja notee n'est
   jamais remplacee. Rend `true` seulement quand elle vient d'etre ecrite, c'est ce
   qui permet a l'appelant de n'envoyer l'alerte Slack qu'une fois. */
export const noterAttribution = internalMutation({
  args: { leadId: v.id("leads"), attribution: attributionPubValidateur },
  returns: v.boolean(),
  handler: async (ctx, { leadId, attribution }) => {
    const lead = await ctx.db.get("leads", leadId);
    if (!lead || lead.attribution) return false;
    await ctx.db.patch("leads", leadId, { attribution });
    return true;
  },
});

/* Les taches d'appel du jour sont creees, ou retirees (convex/cadence.ts). */
export const noterTaches = internalMutation({
  args: { leadId: v.id("leads"), ids: v.array(v.string()), jour: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { leadId, ids, jour }) => {
    await ctx.db.patch("leads", leadId, {
      ghlTachesIds: ids,
      ...(jour ? { tachesJour: jour } : {}),
    });
    return null;
  },
});

/**
 * La recherche de la page de reservation (/interne/booker) : les leads du formulaire
 * dont le nom, l'e-mail ou le telephone contient ce qu'on tape, les plus recents
 * d'abord, un seul par e-mail. Sans texte, les plus recents. Ni le formulaire
 * general ni les fiches de test. Publique parce que la route Next l'appelle avec le
 * client HTTP : le secret partage la protege, comme les autres.
 */
export const chercher = query({
  args: { secret: v.string(), q: v.string() },
  returns: v.array(
    v.object({
      id: v.id("leads"),
      prenom: v.string(),
      nom: v.optional(v.string()),
      email: v.string(),
      telephone: v.string(),
      zone: v.optional(v.string()),
      statut: v.union(v.literal("partiel"), v.literal("complet"), v.literal("reserve")),
      creeLe: v.number(),
    }),
  ),
  handler: async (ctx, { secret, q }) => {
    verifierSecret(secret);
    const aiguille = q.trim().toLowerCase();
    const chiffres = aiguille.replace(/\D/g, "");
    const tous = await ctx.db.query("leads").order("desc").take(600);
    const vus = new Set<string>();
    const trouves: Array<{
      id: Id<"leads">;
      prenom: string;
      nom?: string;
      email: string;
      telephone: string;
      zone?: string;
      statut: "partiel" | "complet" | "reserve";
      creeLe: number;
    }> = [];
    for (const lead of tous) {
      if (lead.variante === "general" || leadDeTest(lead) || vus.has(lead.email)) continue;
      if (aiguille) {
        const nomComplet = `${lead.prenom} ${lead.nom ?? ""}`.toLowerCase();
        const dansLeNom = nomComplet.includes(aiguille);
        const dansLEmail = lead.email.toLowerCase().includes(aiguille);
        const dansLeTel = chiffres.length >= 3 && lead.telephone.replace(/\D/g, "").includes(chiffres);
        if (!dansLeNom && !dansLEmail && !dansLeTel) continue;
      }
      vus.add(lead.email);
      trouves.push({
        id: lead._id,
        prenom: lead.prenom,
        ...(lead.nom ? { nom: lead.nom } : {}),
        email: lead.email,
        telephone: lead.telephone,
        ...(lead.zone ? { zone: lead.zone } : {}),
        statut: lead.statut,
        creeLe: lead._creationTime,
      });
      if (trouves.length >= 12) break;
    }
    return trouves;
  },
});

/* Le premier texto est parti (convex/ghl.ts) : on garde l'heure, pour ne jamais
   l'envoyer deux fois au meme lead. */
export const noterPremierTexto = internalMutation({
  args: { leadId: v.id("leads") },
  returns: v.null(),
  handler: async (ctx, { leadId }) => {
    await ctx.db.patch("leads", leadId, { premierSmsLe: Date.now() });
    return null;
  },
});

/* La carte du lead dans le pipeline HighLevel, une fois creee (convex/ghl.ts). */
export const lierOpportunite = internalMutation({
  args: { leadId: v.id("leads"), ghlOpportunityId: v.string() },
  returns: v.null(),
  handler: async (ctx, { leadId, ghlOpportunityId }) => {
    await ctx.db.patch("leads", leadId, { ghlOpportunityId });
    return null;
  },
});

/* Une carte qui existe deja pour la meme personne (autre ligne de lead, meme
   e-mail) : un second formulaire ne doit pas la ramener en « New Lead ». */
export const autreOpportunite = internalQuery({
  args: { leadId: v.id("leads") },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { leadId }) => {
    const lead = await ctx.db.get("leads", leadId);
    if (!lead) return null;
    const memes = await ctx.db
      .query("leads")
      .withIndex("by_email", (q) => q.eq("email", lead.email))
      .take(20);
    const autre = memes.find((l) => l._id !== leadId && l.ghlOpportunityId);
    return autre?.ghlOpportunityId ?? null;
  },
});

/* Le lead le plus recent d'un e-mail, avec le meme repli sur l'adresse sans
   alias (« jean+rdv@gmail.com » est « jean@gmail.com ») que la reservation. */
async function leadParEmail(ctx: QueryCtx, courriel: string | undefined) {
  const email = courriel?.trim().toLowerCase();
  if (!email) return null;
  const trouve = await ctx.db
    .query("leads")
    .withIndex("by_email", (q) => q.eq("email", email))
    .order("desc")
    .first();
  if (trouve) return trouve;
  const sansAlias = email.replace(/\+[^@]*@/, "@");
  if (sansAlias === email) return null;
  return await ctx.db
    .query("leads")
    .withIndex("by_email", (q) => q.eq("email", sansAlias))
    .order("desc")
    .first();
}

/* Un evenement deplace la carte du lead dans le pipeline HighLevel : reservation,
   annulation, absence. Ne fait rien pour un e-mail sans lead (appel a froid,
   reservation directe) ni pour le formulaire general. Planifie l'envoi a
   HighLevel pour ne jamais retarder ni faire echouer l'appelant. */
export const pousserEtape = internalMutation({
  args: {
    email: v.optional(v.string()),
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
  },
  returns: v.null(),
  handler: async (ctx, { email, ...suite }) => {
    const lead = await leadParEmail(ctx, email);
    if (!lead || lead.variante === "general") return null;
    /* « a_confirmer » attend une minute : le temps que notre page de booking signe
       la reservation quand elle vient d'elle (sequence.demarrer). */
    const attente = suite.etape === "a_confirmer" ? 60 * 1000 : 0;
    await ctx.scheduler.runAfter(attente, internal.ghl.synchroniser, { leadId: lead._id, ...suite });
    return null;
  },
});

/* Les leads a reprendre dans le pipeline (convex/ghl.ts, `reprendre`) : ceux qui
   ont une fiche HighLevel et pas encore de carte, une seule ligne par contact
   (la plus recente), sans les fiches de test ni le formulaire general. */
export const pourReprise = internalQuery({
  args: {},
  returns: v.array(
    v.object({
      leadId: v.id("leads"),
      prenom: v.string(),
      nom: v.optional(v.string()),
      email: v.string(),
      statut: v.union(v.literal("partiel"), v.literal("complet"), v.literal("reserve")),
      absent: v.boolean(),
      ghlContactId: v.string(),
      creeLe: v.number(),
    }),
  ),
  handler: async (ctx) => {
    const tous = await ctx.db.query("leads").order("desc").take(1000);
    const vus = new Set<string>();
    const retenus: Array<{
      leadId: Id<"leads">;
      prenom: string;
      nom?: string;
      email: string;
      statut: "partiel" | "complet" | "reserve";
      absent: boolean;
      ghlContactId: string;
      creeLe: number;
    }> = [];
    for (const lead of tous) {
      if (!lead.ghlContactId || vus.has(lead.ghlContactId)) continue;
      vus.add(lead.ghlContactId);
      if (lead.ghlOpportunityId || lead.variante === "general" || leadDeTest(lead)) continue;
      let absent = false;
      if (lead.calUid) {
        const rdv = await ctx.db
          .query("rendezvous")
          .withIndex("by_calUid", (q) => q.eq("calUid", lead.calUid!))
          .unique();
        absent = rdv?.issue === "absent";
      }
      retenus.push({
        leadId: lead._id,
        prenom: lead.prenom,
        ...(lead.nom ? { nom: lead.nom } : {}),
        email: lead.email,
        statut: lead.statut,
        absent,
        ghlContactId: lead.ghlContactId,
        creeLe: lead._creationTime,
      });
    }
    return retenus;
  },
});

/* Pour les actions (Meta, Slack), qui n'ont pas acces a la base. */
export const parId = internalQuery({
  args: { leadId: v.id("leads") },
  handler: async (ctx, { leadId }) => {
    return await ctx.db.get("leads", leadId);
  },
});

/* Nettoyage d'une fiche creee pour un test de bout en bout : ne supprime que le
   lead dont le prenom commence par « Zz- » et l'e-mail finit par @nativesquare.ai,
   avec sa relance. A la main : npx convex run leads:supprimerFicheDeTest '{"email":"..."}' */
export const supprimerFicheDeTest = internalMutation({
  args: { email: v.string() },
  returns: v.string(),
  handler: async (ctx, { email }) => {
    const adresse = email.trim().toLowerCase();
    if (!adresse.endsWith("@nativesquare.ai")) return "refuse : seule une adresse @nativesquare.ai peut etre supprimee ici";
    const fiches = await ctx.db
      .query("leads")
      .withIndex("by_email", (q) => q.eq("email", adresse))
      .take(20);
    let supprimes = 0;
    for (const lead of fiches) {
      if (!lead.prenom.startsWith("Zz-")) continue;
      const relances = await ctx.db
        .query("relances")
        .withIndex("by_leadId", (q) => q.eq("leadId", lead._id))
        .take(5);
      for (const r of relances) await ctx.db.delete(r._id);
      await ctx.db.delete(lead._id);
      supprimes++;
    }
    return `${supprimes} fiche(s) supprimee(s)`;
  },
});
