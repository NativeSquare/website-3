import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { ajouterRoutesLeadEngine } from "./leadengine/routes";
import {
  lireInvite,
  signatureCalendlyValide,
  telephoneInternational,
  type EvenementCalendly,
} from "../src/lib/calendly";
import { lireLeadMeta } from "../src/lib/formulaire-meta";

/**
 * Cal.com signe le corps brut en HMAC-SHA256 avec le secret du webhook et pose
 * le condense hexadecimal dans `x-cal-signature-256`.
 * Doc : https://cal.com/docs/developing/guides/automation/webhooks
 */
async function signatureValide(corps: string, entete: string | null) {
  const secret = process.env.CAL_WEBHOOK_SECRET;
  if (!secret) {
    throw new Error("CAL_WEBHOOK_SECRET absent de l'environnement Convex");
  }
  if (!entete) {
    return false;
  }
  const cle = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const brut = await crypto.subtle.sign(
    "HMAC",
    cle,
    new TextEncoder().encode(corps),
  );
  const attendu = Array.from(new Uint8Array(brut))
    .map((o) => o.toString(16).padStart(2, "0"))
    .join("");

  /* Comparaison a temps constant. */
  const recu = entete.trim().toLowerCase();
  if (recu.length !== attendu.length) {
    return false;
  }
  let ecart = 0;
  for (let i = 0; i < attendu.length; i++) {
    ecart |= attendu.charCodeAt(i) ^ recu.charCodeAt(i);
  }
  return ecart === 0;
}

/**
 * Une reponse a une question de reservation arrive tantot comme valeur nue,
 * tantot comme objet `{ label, value }` selon la version de Cal.com.
 */
function valeurReponse(reponse: unknown): string | undefined {
  if (typeof reponse === "string") {
    return reponse || undefined;
  }
  if (reponse && typeof reponse === "object" && "value" in reponse) {
    const valeur = (reponse as { value: unknown }).value;
    return typeof valeur === "string" && valeur ? valeur : undefined;
  }
  return undefined;
}

/* Le lien de visio, quand Cal.com le donne : il est dans les metadonnees, dans
   les donnees de visio, ou dans le lieu de l'evenement. */
function lienVisio(p: {
  metadata?: { videoCallUrl?: string };
  videoCallData?: { url?: string };
  location?: string;
}): string | undefined {
  const candidats = [p.metadata?.videoCallUrl, p.videoCallData?.url, p.location];
  return candidats.find((c) => typeof c === "string" && c.startsWith("http"));
}

const http = httpRouter();

http.route({
  path: "/cal/booking",
  method: "POST",
  handler: httpAction(async (ctx, requete) => {
    const corps = await requete.text();

    if (!(await signatureValide(corps, requete.headers.get("x-cal-signature-256")))) {
      return new Response("signature invalide", { status: 401 });
    }

    const evenement = JSON.parse(corps) as {
      triggerEvent?: string;
      payload?: {
        uid?: string;
        rescheduleUid?: string;
        title?: string;
        startTime?: string;
        status?: string;
        attendees?: Array<{ name?: string; email?: string; timeZone?: string }>;
        responses?: Record<string, unknown>;
        metadata?: { videoCallUrl?: string };
        videoCallData?: { url?: string };
        location?: string;
      };
    };

    const attendus = ["BOOKING_CREATED", "BOOKING_RESCHEDULED", "BOOKING_CANCELLED"];
    if (!evenement.triggerEvent || !attendus.includes(evenement.triggerEvent)) {
      return new Response("ignore", { status: 200 });
    }

    const p = evenement.payload ?? {};
    if (!p.uid) {
      return new Response("uid absent", { status: 400 });
    }

    const invite = p.attendees?.[0];
    await ctx.runMutation(internal.rendezvous.creer, {
      visiteId: valeurReponse(p.responses?.visite),
      calUid: p.uid,
      titre: p.title,
      nom: invite?.name,
      email: invite?.email,
      debut: p.startTime,
      statut: p.status ?? evenement.triggerEvent,
    });

    const cree = evenement.triggerEvent === "BOOKING_CREATED";
    const reprogramme = evenement.triggerEvent === "BOOKING_RESCHEDULED";

    /* Un rendez-vous annule ou deplace ne doit plus rien envoyer. Cal.com donne
       a un rendez-vous deplace un nouvel identifiant et garde l'ancien dans
       rescheduleUid : c'est l'ancienne sequence qu'il faut arreter. */
    if (!cree) {
      await ctx.runMutation(internal.sequence.annuler, { calUid: p.uid });
      if (p.rescheduleUid) {
        await ctx.runMutation(internal.sequence.annuler, { calUid: p.rescheduleUid });
      }
    }

    /* Un rendez-vous annule renvoie la carte du lead en « Call back » : il y a un
       appel de plus a faire. Un echec ici ne doit pas faire rejouer le webhook. */
    if (evenement.triggerEvent === "BOOKING_CANCELLED") {
      try {
        await ctx.runMutation(internal.leads.pousserEtape, { email: invite?.email, etape: "a_rappeler" });
      } catch (erreur) {
        console.error("[ghl] carte non deplacee a l'annulation", erreur);
      }
    }

    /* Le role et le chiffre d'affaires du lead partent avec le Schedule. */
    let roleLead: string | undefined;
    let chiffreAffairesLead: string | undefined;
    /* Vrai seulement quand la recherche du lead a repondu « aucun » : une panne
       ne doit pas faire croire qu'une reservation vient d'ailleurs. */
    let horsFormulaire = false;

    if (cree || reprogramme) {
      /* Le lead du formulaire passe en « reserve ». Un echec ici ne doit pas
         faire rejouer le webhook : le rendez-vous est deja enregistre. */
      try {
        const lead = await ctx.runMutation(internal.leads.marquerReserve, {
          email: invite?.email,
          calUid: p.uid,
          debut: p.startTime,
        });
        roleLead = lead?.role;
        chiffreAffairesLead = lead?.chiffreAffaires;
        horsFormulaire = lead === null;
        /* Sa carte dans le pipeline HighLevel (convex/ghl.ts) : « Booked » si la
           reservation vient de notre page de booking, sinon « New Lead » avec la
           date, pour qu'on le rappelle. */
        if (lead) {
          await ctx.runMutation(internal.leads.pousserEtape, {
            email: invite?.email,
            etape: "a_confirmer",
            calUid: p.uid,
            debut: p.startTime,
            fuseau: invite?.timeZone,
            deplacement: reprogramme,
          });
        }
        /* Les reservations du tunnel de la landing recoivent la sequence
           (e-mails, depuis Resend) toute seule, y compris apres un
           deplacement. Celles qui ne viennent pas du formulaire (appels a
           froid, page interne) gardent leur depart manuel, avec la phrase
           notee pendant l'appel. */
        if (lead && invite?.email && p.startTime) {
          await ctx.runMutation(internal.sequence.demarrerAuto, {
            calUid: p.uid,
            prenom: lead.prenom,
            nom: invite.name,
            email: invite.email,
            telephone: telephoneInternational(lead.telephone),
            sms: lead.consentSms,
            fuseau: invite.timeZone ?? "America/New_York",
            debut: p.startTime,
            lienVisio: lienVisio(p),
            /* Un deplacement ne rejoue pas ce qui est deja parti. */
            ancienCalUid: reprogramme ? p.rescheduleUid : undefined,
            /* Comme une reservation de la setter : confirme d'emblee, sans « reply YES ». */
            confirme: true,
          });
        }
      } catch (erreur) {
        console.error("[leads] suite de la reservation a echoue", erreur);
      }
    }

    /* Une reservation sans formulaire (lien direct, test) ne declenche aucune
       alerte par le lead : celle-ci evite de la rater. */
    if (cree && horsFormulaire) {
      await ctx.scheduler.runAfter(0, internal.notifications.reservationHorsFormulaire, {
        nom: invite?.name,
        email: invite?.email,
        debut: p.startTime,
        visiteId: valeurReponse(p.responses?.visite),
      });
    }

    if (cree) {
      /* La reservation part a Meta (API Conversions) hors de la reponse au
         webhook : Cal.com n'attend pas Meta, et un echec Meta ne touche pas
         le rendez-vous. Sans identifiant ni token dans l'environnement,
         l'action ne fait rien. Un deplacement ne compte pas une seconde fois. */
      await ctx.scheduler.runAfter(0, internal.meta.schedule, {
        calUid: p.uid,
        visiteId: valeurReponse(p.responses?.visite),
        email: invite?.email,
        nom: invite?.name,
        role: roleLead,
        revenue: chiffreAffairesLead,
      });
    }

    return new Response("ok", { status: 200 });
  }),
});

/**
 * Les reservations Calendly, celles du parcours « formulaire Meta » : la
 * personne remplit le formulaire chez Meta, puis reserve dans le calendrier de
 * l'ecran de fin. Calendly appelle cette adresse a chaque reservation et chaque
 * annulation (abonnement cree par `calendly:creerAbonnement`).
 *
 * Meme effet que le webhook Cal.com : le rendez-vous est enregistre, la sequence
 * d'e-mails (confirmation, mi-chemin, 30 minutes avant) est posee, une annulation
 * ou un report retire ce qui n'est pas parti, une alerte Slack tombe. Differences :
 * il n'y a pas de fiche dans `leads` (le lead est chez Meta), donc le prenom,
 * l'e-mail et le telephone viennent de Calendly ; et les textos partent quand un
 * numero est donne et que la case d'accord aux SMS de l'evenement est cochee.
 * L'evenement Schedule pour Meta n'est pas envoye.
 */
http.route({
  path: "/calendly/booking",
  method: "POST",
  handler: httpAction(async (ctx, requete) => {
    const cle = process.env.CALENDLY_SIGNING_KEY;
    if (!cle) {
      throw new Error("CALENDLY_SIGNING_KEY absent de l'environnement Convex");
    }
    const corps = await requete.text();
    if (
      !(await signatureCalendlyValide(corps, requete.headers.get("calendly-webhook-signature"), cle))
    ) {
      return new Response("signature invalide", { status: 401 });
    }

    const invite = lireInvite(JSON.parse(corps) as EvenementCalendly);
    if (!invite) {
      return new Response("ignore", { status: 200 });
    }

    await ctx.runMutation(internal.rendezvous.creer, {
      calUid: invite.uid,
      titre: invite.titre,
      nom: invite.nomComplet,
      email: invite.email,
      debut: invite.debut,
      statut: invite.annule ? "cancelled" : "created",
    });

    if (invite.annule) {
      await ctx.runMutation(internal.sequence.annuler, { calUid: invite.uid });
      /* Une annulation qui fait partie d'un report : l'alerte vient avec la
         nouvelle reservation. */
      if (!invite.reprogrammation) {
        /* La carte du lead repasse en « Call back » dans HighLevel. */
        try {
          await ctx.runMutation(internal.leads.pousserEtape, { email: invite.email, etape: "a_rappeler" });
        } catch (erreur) {
          console.error("[ghl] carte non deplacee a l'annulation", erreur);
        }
        await ctx.scheduler.runAfter(0, internal.notifications.reservationCalendly, {
          moment: "annule",
          nom: invite.nomComplet,
          email: invite.email,
          telephone: invite.telephone,
          debut: invite.debut,
          fuseau: invite.fuseau,
          pub: invite.pub,
        });
      }
      return new Response("ok", { status: 200 });
    }

    /* Calendly rejoue un message qui n'a pas recu de reponse : une reservation
       dont la sequence existe deja ne renvoie ni e-mail ni alerte. */
    const existante = await ctx.runQuery(internal.sequence.parCalUid, { calUid: invite.uid });
    if (existante && !existante.annulee) {
      return new Response("deja traite", { status: 200 });
    }

    /* Un echec ici ne doit pas faire rejouer le message : le rendez-vous est
       deja enregistre. */
    if (invite.debut) {
      try {
        if (invite.ancienUid) {
          await ctx.runMutation(internal.sequence.annuler, { calUid: invite.ancienUid });
        }
        await ctx.runMutation(internal.sequence.demarrerAuto, {
          calUid: invite.uid,
          prenom: invite.prenom,
          nom: invite.nom,
          email: invite.email,
          telephone: invite.telephone,
          /* Les textos partent quand un numero est donne ET que la case d'accord
             aux SMS de l'evenement Calendly est cochee : elle est obligatoire dans
             l'evenement, donc elle couvre tous les chemins de reservation
             (decision d'Alexandre, 22/10/2026). */
          sms: !!invite.telephone && invite.accordSms,
          fuseau: invite.fuseau,
          debut: invite.debut,
          lienVisio: invite.lienVisio,
          ancienCalUid: invite.ancienUid,
          confirme: true,
        });
      } catch (erreur) {
        console.error("[calendly] sequence non posee", erreur);
      }
    }

    /* Calendly, c'est toujours le lead qui reserve : sa carte reste dans « New
       Lead » avec la date (convex/ghl.ts). */
    try {
      await ctx.runMutation(internal.leads.pousserEtape, {
        email: invite.email,
        etape: "a_confirmer",
        calUid: invite.uid,
        debut: invite.debut,
        fuseau: invite.fuseau,
        deplacement: !!invite.ancienUid,
      });
    } catch (erreur) {
      console.error("[ghl] carte non deplacee a la reservation", erreur);
    }

    await ctx.scheduler.runAfter(0, internal.notifications.reservationCalendly, {
      moment: invite.ancienUid ? "reprogramme" : "reserve",
      nom: invite.nomComplet,
      email: invite.email,
      telephone: invite.telephone,
      debut: invite.debut,
      fuseau: invite.fuseau,
      lienVisio: invite.lienVisio,
      sms: !!invite.telephone && invite.accordSms,
      pub: invite.pub,
    });

    return new Response("ok", { status: 200 });
  }),
});

/* Comparaison a temps constant de deux textes (le secret du pont). */
function memeTexte(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let ecart = 0;
  for (let i = 0; i < a.length; i++) {
    ecart |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return ecart === 0;
}

/**
 * Les leads du formulaire instantane de Meta. Meta ne pousse rien chez nous tout
 * seul : un pont (Zapier ou Make) declenche a chaque lead et envoie ici un JSON
 * ou un formulaire (`full_name`, `email`, `phone`, `jobs_per_month`, `area`,
 * `owner`, `monthly_revenue`, et depuis le formulaire du 13/12/2026
 * `installs_per_month` et `trucks`, `ad_name`, `form_name`). La fiche rejoint la table `leads` et l'alerte Slack
 * part : on appelle sans attendre une reservation. Quand la personne reserve sur
 * Cal.com avec le meme e-mail, la route `/cal/booking` retrouve la fiche et
 * demarre la sequence, textos compris si l'accord a ete donne dans le formulaire.
 *
 * Le secret du pont est dans l'en-tete `x-lead-secret` (META_LEAD_SECRET).
 */
http.route({
  path: "/meta/lead",
  method: "POST",
  handler: httpAction(async (ctx, requete) => {
    const secret = process.env.META_LEAD_SECRET;
    if (!secret) {
      return new Response("META_LEAD_SECRET absent de l'environnement Convex", { status: 503 });
    }
    if (!memeTexte(requete.headers.get("x-lead-secret") ?? "", secret)) {
      return new Response("secret invalide", { status: 401 });
    }

    /* JSON, ou un formulaire (cle=valeur) : dans Make, un nom qui contient un
       guillemet casse un JSON compose a la main et le lead serait perdu, alors
       que les champs d'un formulaire sont encodes pour nous. */
    let brut: unknown;
    try {
      const type = requete.headers.get("content-type") ?? "";
      brut = type.includes("application/x-www-form-urlencoded")
        ? Object.fromEntries(new URLSearchParams(await requete.text()))
        : await requete.json();
    } catch {
      return new Response("corps illisible (json ou formulaire attendu)", { status: 400 });
    }
    const lead = lireLeadMeta(brut);
    if (!lead) {
      return new Response("e-mail ou prenom absent", { status: 400 });
    }

    const { leadId, nouveau } = await ctx.runMutation(internal.leads.depuisMeta, {
      ...lead,
      jeton: crypto.randomUUID(),
    });
    return Response.json({ ok: true, leadId, nouveau });
  }),
});

ajouterRoutesLeadEngine(http);

export default http;
