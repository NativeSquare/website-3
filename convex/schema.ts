import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { leadengineTables } from "./leadengine/tables";

/* Meme forme que `AttributionPub` (src/lib/attribution-ghl.ts), partagee entre le
   schema et la mutation qui l'ecrit. */
export const attributionPubValidateur = v.object({
  pub: v.optional(v.string()),
  campagne: v.optional(v.string()),
  ensemble: v.optional(v.string()),
  formulaire: v.optional(v.string()),
  pubId: v.optional(v.string()),
  campagneId: v.optional(v.string()),
  ensembleId: v.optional(v.string()),
});

/**
 * Le moteur de mesure. Une visite par arrivee sur le site depuis une pub, un
 * rendez-vous par reservation Cal.com, rattache a sa visite.
 *
 * Doctrine : atlas/agence/acquisition/moteur-de-mesure.md
 */
export default defineSchema({
  /* Le systeme client : convex/leadengine/tables.ts */
  ...leadengineTables,

  /**
   * Une ligne par arrivee. `visiteId` est frappe par le site et voyage ensuite
   * jusqu'a Cal.com, c'est lui qui relie la pub au client.
   */
  visites: defineTable({
    visiteId: v.string(),
    /* Identifiant durable du navigateur : plusieurs visites, une personne. */
    visiteurId: v.string(),

    /* Ce que LinkedIn passe dans l'URL de destination. Les campagnes portent le
       nom de leur audience, donc `campagneNom` contient le metier et la
       tranche d'age. */
    compteNom: v.optional(v.string()),
    campagneId: v.optional(v.string()),
    campagneNom: v.optional(v.string()),
    groupeId: v.optional(v.string()),
    groupeNom: v.optional(v.string()),
    creaId: v.optional(v.string()),

    /* UTM, pour les sources qui ne sont pas LinkedIn. */
    utmSource: v.optional(v.string()),
    utmMedium: v.optional(v.string()),
    utmCampaign: v.optional(v.string()),
    utmContent: v.optional(v.string()),
    utmTerm: v.optional(v.string()),

    /* Tout le reste de la chaine de requete, au cas ou. */
    parametres: v.optional(v.record(v.string(), v.string())),

    chemin: v.string(),
    referent: v.optional(v.string()),
    pays: v.optional(v.string()),

    /* Ce que le pixel Meta laisse dans le navigateur (_fbp toujours, _fbc si
       la visite vient d'une pub) et le navigateur lui-meme : les indices que
       l'API Conversions renvoie a Meta avec la reservation. */
    fbp: v.optional(v.string()),
    fbc: v.optional(v.string()),
    agent: v.optional(v.string()),
  })
    .index("by_visiteId", ["visiteId"])
    .index("by_visiteurId", ["visiteurId"])
    .index("by_campagneNom", ["campagneNom"]),

  /**
   * Une ligne par reservation Cal.com. Les champs d'issue sont vides a la
   * creation : ils se remplissent a la main dans le tableau de bord Convex
   * apres l'appel. C'est cette saisie qui rend les campagnes lisibles.
   */
  rendezvous: defineTable({
    /* Absent si la personne a reserve sans etre passee par une pub. */
    visiteId: v.optional(v.string()),
    calUid: v.string(),
    titre: v.optional(v.string()),
    nom: v.optional(v.string()),
    email: v.optional(v.string()),
    debut: v.optional(v.string()),
    statut: v.optional(v.string()),

    /* Saisi apres l'appel, dans le tableau de bord. */
    issue: v.optional(
      v.union(
        v.literal("qualifie"),
        v.literal("non_qualifie"),
        v.literal("absent"),
        v.literal("signe"),
        v.literal("perdu"),
      ),
    ),
    montant: v.optional(v.number()),
    note: v.optional(v.string()),
  })
    .index("by_calUid", ["calUid"])
    .index("by_visiteId", ["visiteId"]),

  /**
   * Une ligne par personne qui remplit le formulaire de la landing. Le premier
   * temps (prenom, telephone, e-mail) cree la ligne en « partiel » : un lead
   * qu'on peut appeler meme s'il ne reserve jamais. Le second temps (les
   * questions) la passe en « complet », la reservation Cal.com en « reserve ».
   * Rattachee a sa visite, donc a la pub et au hook qui l'ont amenee.
   */
  leads: defineTable({
    visiteId: v.optional(v.string()),
    prenom: v.string(),
    /* Absent des leads d'avant le 09/10/2026, ou le formulaire n'avait qu'un champ. */
    nom: v.optional(v.string()),
    /* Au format international (« +13055550147 ») depuis le 09/10/2026 ; les
       leads d'avant peuvent avoir un numero saisi a la main. */
    telephone: v.string(),
    /* Accord aux SMS donne en cochant la case du formulaire, avec l'heure : c'est
       la preuve a garder si un operateur la demande. Depuis le 31/10/2026 (A2P),
       c'est la case « non-marketing » : confirmation, rappels et preparation de
       l'appel. Les leads d'avant n'avaient qu'une case, cochee d'emblee. */
    consentSms: v.optional(v.boolean()),
    consentSmsLe: v.optional(v.number()),
    /* La seconde case, « marketing » : les relances de celui qui n'a pas reserve.
       Absente des leads d'avant et de ceux du formulaire Meta : la relance retombe
       alors sur `consentSms`, comme avant. */
    consentSmsMarketing: v.optional(v.boolean()),
    consentSmsMarketingLe: v.optional(v.number()),
    /* En minuscules : la reservation Cal.com retrouve le lead par son e-mail. */
    email: v.string(),
    /* Preuve que l'appel des questions de qualification vient du meme navigateur. */
    jeton: v.string(),
    /* Les deux premieres questions du tunnel (retour d'Angelo du 09/10/2026) :
       combien de chantiers il peut prendre, et sa zone (ville ou code postal,
       texte libre). Absents des leads d'avant. */
    capacite: v.optional(v.string()),
    zone: v.optional(v.string()),
    sourcesChantiers: v.optional(v.array(v.string())),
    chiffreAffaires: v.optional(v.string()),
    /* Les deux questions du formulaire Meta du 13/12/2026, qui remplacent la
       capacite et le chiffre d'affaires declare : combien d'installations ou de
       remplacements par mois en moyenne, et combien de camions. Texte tel que la
       personne l'a choisi (« 5 to 9 installs », « 3 to 4 trucks »). Absents des
       leads d'avant. */
    installations: v.optional(v.string()),
    camions: v.optional(v.string()),
    delai: v.optional(v.string()),
    role: v.optional(v.string()),
    siteWeb: v.optional(v.string()),
    /* Le formulaire general (`/book`), pour les visiteurs qui ne viennent pas
       d'une campagne : absent des leads HVAC, qui valent « hvac » par defaut.
       Il remplace capacite et zone par : comment la personne nous a trouves,
       ce qui lui donne envie de parler (plusieurs reponses possibles, plus une
       note libre) et ce que fait son entreprise. */
    variante: v.optional(v.union(v.literal("hvac"), v.literal("general"))),
    origine: v.optional(v.string()),
    motifs: v.optional(v.array(v.string())),
    motifNote: v.optional(v.string()),
    activite: v.optional(v.string()),
    statut: v.union(
      v.literal("partiel"),
      v.literal("complet"),
      v.literal("reserve"),
    ),
    calUid: v.optional(v.string()),
    /* Le contact HighLevel cree a l'arrivee du lead (convex/ghl.ts). Absent des
       leads d'avant le 06/11/2026 et du formulaire general. */
    ghlContactId: v.optional(v.string()),
    /* La carte du lead dans le pipeline HighLevel que suit la setter (depuis le
       19/11/2026, convex/ghl.ts). Sert a ne pas ramener en « New Lead » une carte
       deja avancee quand le meme prospect remplit un second formulaire. */
    ghlOpportunityId: v.optional(v.string()),
    /* Le texto « la setter t'appelle dans quelques secondes » est parti a cette
       heure (convex/ghl.ts) : un second passage ne le renvoie pas. */
    premierSmsLe: v.optional(v.number()),
    /* Les taches d'appel de la setter dans GHL (convex/cadence.ts) : le jour (a
       Paris) pour lequel elles ont ete creees et leurs identifiants, pour les
       remplacer chaque matin et les retirer a la reservation. */
    tachesJour: v.optional(v.string()),
    ghlTachesIds: v.optional(v.array(v.string())),
    /* La pub, la campagne et l'ensemble de pubs d'ou vient un lead du formulaire
       Meta, lus sur sa fiche HighLevel quelques secondes apres son arrivee
       (convex/ghl.ts, `lireAttribution`). Le pont GHL vers Convex ne les envoie pas.
       Absent des leads d'avant le 06/12/2026 et de ceux dont la fiche ne dit rien.
       A part de `origine` expres : `leadDeTest` y cherche le mot « TEST ». */
    attribution: v.optional(attributionPubValidateur),
  })
    .index("by_email", ["email"])
    .index("by_visiteId", ["visiteId"]),

  /**
   * Une ligne par sequence post-booking en cours. Contient ce que Cal.com ne
   * sait pas : le portable, le fuseau du prospect et la phrase notee pendant
   * l'appel. Le champ taches garde les identifiants planifies, pour pouvoir
   * tout annuler si le rendez-vous saute.
   */
  sequences: defineTable({
    calUid: v.string(),
    prenom: v.string(),
    nom: v.optional(v.string()),
    email: v.string(),
    telephone: v.optional(v.string()),
    entreprise: v.optional(v.string()),
    note: v.optional(v.string()),
    fuseau: v.string(),
    debut: v.string(),
    lienVisio: v.optional(v.string()),
    taches: v.array(v.id("_scheduled_functions")),
    annulee: v.optional(v.boolean()),
    /* Ou en est la confirmation du rendez-vous (depuis le 30/10/2026) :
       « a_confirmer » a la reservation, « no_show_risk » quand ni YES ni signal
       d'Alexandre ne sont venus, « confirme » ensuite. Absent des sequences
       d'avant : elles comptent comme confirmees. */
    confirmation: v.optional(
      v.union(v.literal("a_confirmer"), v.literal("no_show_risk"), v.literal("confirme")),
    ),
    /* Les textos sont permis (accord du formulaire et numero valide) : retenu
       pour les etapes posees plus tard, a la confirmation ou au no show risk. */
    avecSms: v.optional(v.boolean()),
    /* Le rendez-vous que celui-ci remplace, quand il a ete deplace. */
    ancienCalUid: v.optional(v.string()),
    /* Pris avec notre page de booking (sequence.demarrer), pas par le lead tout
       seul : sa carte GHL va dans « Booked » (convex/ghl.ts). */
    parNous: v.optional(v.boolean()),
  })
    .index("by_calUid", ["calUid"])
    .index("by_email", ["email"]),

  /** Ce qui est parti, ce qui a echoue. Un envoi par ligne. */
  envois: defineTable({
    calUid: v.string(),
    etape: v.string(),
    canal: v.union(v.literal("email"), v.literal("sms"), v.literal("agenda")),
    destinataire: v.string(),
    etat: v.union(v.literal("envoye"), v.literal("echec"), v.literal("ignore")),
    erreur: v.optional(v.string()),
  }).index("by_calUid", ["calUid"]),

  /**
   * La relance d'un lead qui a envoye un formulaire sans prendre rendez-vous
   * (convex/relance.ts). Une ligne par lead. « en_attente » : Alexandre est
   * disponible, il a une heure pour l'appeler. « en_cours » : les six envois
   * sont poses. « stoppee » : il a reserve ou Alexandre a dit stop.
   */
  relances: defineTable({
    leadId: v.id("leads"),
    etat: v.union(
      v.literal("en_attente"),
      v.literal("en_cours"),
      v.literal("stoppee"),
    ),
    mode: v.optional(v.union(v.literal("auto"), v.literal("manuel"))),
    /* Le prenom a mettre dans les messages quand celui de la fiche est faux. */
    prenomMessage: v.optional(v.string()),
    lancee: v.optional(v.number()),
    motif: v.optional(v.string()),
    taches: v.array(v.id("_scheduled_functions")),
  }).index("by_leadId", ["leadId"]),

  /**
   * Une page ouverte depuis un lien de relance (`?r=<identifiant du lead>`) :
   * le guide, la page de reservation, la page pre-appel (video) ou l'un des deux
   * one-pagers. Une ligne par ouverture ; l'alerte Slack ne part qu'a la
   * premiere ouverture de chaque page par lead.
   */
  vues: defineTable({
    leadId: v.id("leads"),
    page: v.union(
      v.literal("guide"),
      v.literal("reservation"),
      v.literal("video"),
      v.literal("cas_roofing"),
      v.literal("cas_septic"),
    ),
    /* Le canal du lien (« email » ou « sms ») et le message qui le portait
       (« guide-r2 », « absent-guide »...), retrouves dans la visite notee a
       l'arrivee. Absents des ouvertures d'avant le 30/10/2026. */
    canal: v.optional(v.string()),
    message: v.optional(v.string()),
  }).index("by_lead_page", ["leadId", "page"]),

  /**
   * Les listes de la page d'appels (`/interne/appels`) : une liste = une session
   * de cold calling, un seul fait de la fiche et un seul comment pour tous ses
   * prospects (méthode de la vidéo « How to Cold Call », 30/10/2026). La liste
   * « rappels » est virtuelle : elle se calcule depuis les leads qui ont laissé
   * leurs coordonnées sans réserver, plus les prospects marqués « à rappeler ».
   */
  listesAppel: defineTable({
    cle: v.string(),
    nom: v.string(),
    genre: v.union(v.literal("froid"), v.literal("rappels")),
    jour: v.optional(v.string()),
    /* « your Google listing says you close at 5 » : la fin de « I noticed … ». */
    fait: v.optional(v.string()),
    /* « making sure no call goes unanswered » : la fin de « mostly by … ». */
    comment: v.optional(v.string()),
    creeLe: v.number(),
  }).index("by_cle", ["cle"]),

  /**
   * Un prospect d'une liste. Le prénom est absent quand le patron n'a pas pu
   * être nommé ; `sourceNom` dit alors d'où il vient quand il l'est.
   */
  prospectsAppel: defineTable({
    liste: v.string(),
    rang: v.number(),
    prenom: v.optional(v.string()),
    nom: v.optional(v.string()),
    entreprise: v.string(),
    /* Dix chiffres pour les prospects froids, format international pour les leads. */
    telephone: v.string(),
    email: v.optional(v.string()),
    ville: v.optional(v.string()),
    etat: v.optional(v.string()),
    comte: v.optional(v.string()),
    adresse: v.optional(v.string()),
    site: v.optional(v.string()),
    avis: v.optional(v.number()),
    note: v.optional(v.number()),
    fermeture: v.optional(v.string()),
    sourceNom: v.optional(v.string()),
    noteNom: v.optional(v.string()),
    categorie: v.optional(v.string()),
    /* Pour les leads : ce qu'ils ont répondu au formulaire. */
    contexte: v.optional(v.string()),
    leadId: v.optional(v.id("leads")),
    creeLe: v.optional(v.number()),
    statut: v.union(
      v.literal("a_appeler"),
      v.literal("pas_de_reponse"),
      v.literal("repondeur"),
      v.literal("pas_patron"),
      v.literal("rappeler"),
      v.literal("refus"),
      v.literal("booke"),
    ),
    notes: v.optional(v.string()),
    appels: v.number(),
    dernierAppel: v.optional(v.number()),
    /* AAAA-MM-JJ : le jour où il revient dans « rappels ». */
    rappelLe: v.optional(v.string()),
  })
    .index("by_liste", ["liste", "rang"])
    .index("by_leadId", ["leadId"])
    .index("by_statut", ["statut"]),
});
