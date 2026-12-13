/**
 * Le rythme de rappel de la setter (guide d'appel, « If he does not pick up ») et
 * ce qu'il devient dans GHL : chaque matin, une tache par appel a passer, sur la
 * fiche du lead (page Tasks de GHL). Pur et sans reseau (convex/cadence.ts les
 * cree).
 *
 *   jour 0       l'appel d'astreinte part tout de suite : pas de tache
 *   jours 1 a 7  deux tentatives par jour, soit trois appels : le matin un appel et
 *                un second tout de suite apres (double appel), l'apres-midi un appel
 *   jours 8 a 13 une tentative par jour, en double appel : deux appels
 *   jour 14      le dernier texto, puis on arrete
 *   apres        la cadence est finie, plus de tache
 *
 * Le jour est compte en jours civils a Paris (les taches sont creees a 7 h, heure
 * de Paris). Jamais plus de trois appels au meme lead en 24 heures.
 */

/* Le jour civil (aaaa-mm-jj) d'un instant dans un fuseau. */
export function jourCivil(ts: number, fuseau: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: fuseau,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ts));
}

/* L'heure (0 a 23) d'un instant dans un fuseau. */
export function heureDans(ts: number, fuseau: string): number {
  const h = new Intl.DateTimeFormat("en-US", {
    timeZone: fuseau,
    hour: "numeric",
    hourCycle: "h23",
  }).format(new Date(ts));
  return Number(h);
}

/* Combien de jours civils entre l'arrivee du lead et maintenant. */
export function jourDeCadence(creeLe: number, maintenant: number, fuseau: string): number {
  const a = Date.parse(`${jourCivil(creeLe, fuseau)}T00:00:00Z`);
  const b = Date.parse(`${jourCivil(maintenant, fuseau)}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86400000));
}

export type TacheGhl = { titre: string; corps: string };

type Lead = {
  prenom: string;
  telephone: string;
  zone?: string;
  capacite?: string;
  installations?: string;
  camions?: string;
};

/* Les taches du jour : une par appel, pour qu'on puisse les cocher une a une. */
export function tachesDuJour(jour: number, lead: Lead): TacheGhl[] {
  if (jour < 1 || jour > 14) return [];
  const fiche = [
    `${lead.prenom} | ${lead.telephone}`,
    /* Le formulaire Meta du 13/12/2026 ne donne ni zone ni capacite : installations
       et camions a la place. */
    lead.installations || lead.camions
      ? `Installs/month: ${lead.installations ?? "?"} | Trucks: ${lead.camions ?? "?"}`
      : `Area: ${lead.zone ?? "?"} | Jobs/month: ${lead.capacite ?? "?"}`,
    "Call between 9:00 am and 7 pm his time. Never more than 3 calls to him in 24 hours.",
  ].join("\n");
  const jourTexte = `D${jour}/14`;

  if (jour === 14) {
    return [
      {
        titre: `${jourTexte} · Send the last text, then stop calling`,
        corps: `${fiche}\n\nHey ${lead.prenom}, this is the last time I'm going to reach out. I'm assuming you've given up on [his goal, in his words]. If that's not the case and you've just been busy, let me know.`,
      },
    ];
  }
  if (jour <= 7) {
    return [
      { titre: `${jourTexte} · Call (1st time)`, corps: `${fiche}\n\nMorning, his time.` },
      {
        titre: `${jourTexte} · Call (2nd time, right away)`,
        corps: `${fiche}\n\nNo answer? Hang up and call again straight away (double dial).`,
      },
      { titre: `${jourTexte} · Call (3rd time, this afternoon)`, corps: `${fiche}\n\nAfternoon, his time. One call.` },
    ];
  }
  return [
    { titre: `${jourTexte} · Call (1st time)`, corps: fiche },
    {
      titre: `${jourTexte} · Call (2nd time, right away)`,
      corps: `${fiche}\n\nNo answer? Hang up and call again straight away (double dial).`,
    },
  ];
}

/* Reconnait un nom de carte pose par la premiere version (« Anthony Medina | D3/14 |
   AM x2... »), abandonnee le 19/11/2026 : le rythme est dans les taches, pas dans
   le nom. Sert a remettre le nom simple. */
const SUFFIXE = /\s\|\sD\d+(?:\/14)?\s\|\s.*$/;

export function estNomDeCadence(nom: string): boolean {
  return SUFFIXE.test(nom);
}

export function nomSimple(nom: string): string {
  return nom.replace(SUFFIXE, "").trim();
}
