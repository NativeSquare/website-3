import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { destinataireAlarme, lireJours, type ReglagesAlarme } from "../src/lib/relance";

/**
 * L'alarme des nouveaux leads, sur Pushover. Quand un lead laisse ses
 * coordonnees, un seul telephone sonne, selon l'heure :
 *  - pendant les heures de la setter (SETTER_*), le sien, et pas celui d'Alexandre ;
 *  - en dehors, celui d'Alexandre s'il est de garde (7 h a 21 h a Paris) ;
 *  - sinon personne. La nuit d'Alexandre n'a plus d'alarme : c'est a la setter de
 *    la couvrir, donc ses heures doivent couvrir le reste de la journee.
 * L'objectif : appeler dans les 5 minutes, que le lead ait reserve ou non.
 *
 * Priorite 2 de Pushover (« emergency ») : la notification est renvoyee toutes
 * les `retry` secondes tant qu'elle n'est pas acquittee, jusqu'a `expire`
 * secondes, et Pushover plafonne a 50 renvois. Doc : https://pushover.net/api
 *
 * Sans cles Pushover dans l'environnement Convex, l'action ne fait rien et le
 * dit dans les logs : le formulaire ne depend jamais de l'alarme.
 *
 * Reglages (environnement Convex), tous facultatifs sauf les cles :
 *  - PUSHOVER_TOKEN : la cle de l'application, commune aux deux telephones.
 *  - PUSHOVER_USER : la cle d'Alexandre. ALARME_DEBUT et ALARME_FIN : ses heures
 *    de garde (7 et 21 par defaut, heure de Paris, a part de SOMMEIL_* du mode dodo).
 *  - SETTER_PUSHOVER_USER : la cle de la setter (ou d'un groupe). Sans elle, il
 *    n'y a pas de setter et l'alarme reste celle d'Alexandre seule.
 *  - SETTER_FUSEAU : son fuseau (America/Chicago...), obligatoire avec sa cle.
 *    SETTER_DEBUT et SETTER_FIN : ses heures (9 et 18 par defaut).
 *    SETTER_JOURS : ses jours, 1 = lundi ... 7 = dimanche (« 1-5 » par defaut).
 *  - PUSHOVER_SON et SETTER_PUSHOVER_SON : un son impose. Sans eux, c'est le son
 *    que chacun a choisi dans son appli Pushover.
 */

const URL_PUSHOVER = "https://api.pushover.net/1/messages.json";

type Cible = {
  user: string;
  son?: string;
  /* Secondes entre deux renvois (Pushover accepte 30 au minimum) puis duree
     totale (10 800 au maximum). */
  renvoi: number;
  expire: number;
};

function entier(texte: string | undefined, defaut: number): number {
  if (texte === undefined || texte.trim() === "") return defaut;
  const n = Number(texte);
  return Number.isFinite(n) ? n : defaut;
}

function fuseauValide(fuseau: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: fuseau });
    return true;
  } catch {
    return false;
  }
}

function reglages(): ReglagesAlarme {
  const cle = process.env.SETTER_PUSHOVER_USER;
  const fuseau = process.env.SETTER_FUSEAU;
  let setter: ReglagesAlarme["setter"] = null;
  if (cle) {
    if (!fuseau || !fuseauValide(fuseau)) {
      console.error("[alarme] SETTER_FUSEAU absent ou inconnu : la setter n'est pas alertee", fuseau);
    } else {
      setter = {
        fuseau,
        debut: entier(process.env.SETTER_DEBUT, 9),
        fin: entier(process.env.SETTER_FIN, 18),
        jours: lireJours(process.env.SETTER_JOURS),
      };
    }
  }
  return {
    setter,
    alexandre: {
      debut: entier(process.env.ALARME_DEBUT, 7),
      fin: entier(process.env.ALARME_FIN, 21),
    },
  };
}

/* Un rappel toutes les 30 s pendant 30 minutes pour Alexandre, toutes les minutes
   pendant un quart d'heure pour la setter : passe ce delai, le lead est refroidi. */
function cible(qui: "setter" | "alexandre"): Cible | null {
  if (qui === "setter") {
    const user = process.env.SETTER_PUSHOVER_USER;
    return user ? { user, son: process.env.SETTER_PUSHOVER_SON || undefined, renvoi: 60, expire: 15 * 60 } : null;
  }
  const user = process.env.PUSHOVER_USER;
  return user ? { user, son: process.env.PUSHOVER_SON || undefined, renvoi: 30, expire: 30 * 60 } : null;
}

async function sonner(
  destinataire: Cible | null,
  titre: string,
  message: string,
): Promise<{ ok: boolean; detail: string }> {
  const token = process.env.PUSHOVER_TOKEN;
  if (!destinataire || !token) {
    console.log("[alarme] cle Pushover absente (PUSHOVER_TOKEN ou cle du destinataire) : alarme non envoyee");
    return { ok: false, detail: "cles Pushover absentes de l'environnement Convex" };
  }
  const corps = new URLSearchParams({
    token,
    user: destinataire.user,
    title: titre,
    message,
    priority: "2",
    retry: String(destinataire.renvoi),
    expire: String(destinataire.expire),
  });
  /* Sans `sound`, Pushover joue le son que la personne a choisi dans son appli. */
  if (destinataire.son) corps.set("sound", destinataire.son);
  const reponse = await fetch(URL_PUSHOVER, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: corps.toString(),
  });
  const texte = (await reponse.text()).slice(0, 300);
  if (!reponse.ok) {
    console.error("[alarme] Pushover refuse", reponse.status, texte);
    return { ok: false, detail: `Pushover ${reponse.status} : ${texte}` };
  }
  return { ok: true, detail: texte };
}

/* Un lead vient d'arriver (formulaire de la landing ou formulaire Meta). Pas
   d'alarme pour le formulaire general. */
export const reveiller = internalAction({
  args: { leadId: v.id("leads") },
  returns: v.null(),
  handler: async (ctx, { leadId }) => {
    const qui = destinataireAlarme(Date.now(), reglages());
    if (!qui) return null;

    const lead = await ctx.runQuery(internal.leads.parId, { leadId });
    if (!lead || lead.variante === "general") return null;

    const nom = [lead.prenom, lead.nom].filter(Boolean).join(" ");
    const lignes = [
      `${nom} | ${lead.telephone}`,
      `Jobs/month: ${lead.capacite ?? "?"} | Area: ${lead.zone ?? "?"}`,
      "Call within 5 minutes.",
    ];
    const resultat = await sonner(cible(qui), `New lead: ${lead.prenom}`, lignes.join("\n"));
    console.log("[alarme] lead", leadId, qui, resultat.ok ? "alarme envoyee" : "echec", resultat.detail);
    return null;
  },
});

/* Pour voir et entendre l'alarme sans creer de lead, a toute heure :
     npx convex run alarme:tester                      (le telephone d'Alexandre)
     npx convex run alarme:tester '{"pour":"setter"}'  (celui de la setter) */
export const tester = internalAction({
  args: { pour: v.optional(v.union(v.literal("setter"), v.literal("alexandre"))) },
  returns: v.string(),
  handler: async (_ctx, { pour }) => {
    const qui = pour ?? "alexandre";
    const resultat = await sonner(
      cible(qui),
      "TEST : New lead: Jean",
      "Jean Test | +15555550100\nJobs/month: 11_to_25_jobs_a_month | Area: 33309\nCall within 5 minutes.",
    );
    return resultat.ok
      ? `alarme de test envoyee a ${qui} : ${resultat.detail}`
      : `echec pour ${qui} : ${resultat.detail}`;
  },
});

/* Qui sonnerait si un lead arrivait maintenant, et avec quels reglages.
     npx convex run alarme:quiMaintenant */
export const quiMaintenant = internalAction({
  args: {},
  returns: v.string(),
  handler: async () => {
    const r = reglages();
    const qui = destinataireAlarme(Date.now(), r);
    const setter = r.setter
      ? `setter ${r.setter.debut} h a ${r.setter.fin} h (${r.setter.fuseau}), jours ${r.setter.jours.join(",")}`
      : "pas de setter configuree";
    return `maintenant : ${qui ?? "personne"} | ${setter} | Alexandre de garde ${r.alexandre.debut} h a ${r.alexandre.fin} h (Paris)`;
  },
});
