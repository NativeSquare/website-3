/**
 * Le rythme de rappel de la setter (guide d'appel, « If he does not pick up ») et
 * ce qu'il devient sur la carte du lead dans GHL : le nom de la carte porte le
 * jour et ce qu'il y a a faire aujourd'hui, la carte passe en « Call back (week 2) »
 * au 8e jour. Pur et sans reseau (convex/cadence.ts le pose).
 *
 *   jour 0      appeler tout de suite, deux fois d'affilee (double appel), puis texto
 *   jours 1 a 7 deux tentatives par jour : matin en double appel, apres-midi un appel
 *   jours 8 a 13 une tentative par jour, en double appel
 *   jour 14     le dernier texto, puis on arrete
 *   apres       cadence finie : a la setter ou a Alexandre de classer (Lost, ou reprise)
 *
 * Le « jour » change a l'heure de debut de la setter (pas a minuit), pour que le
 * nom d'une carte ne change pas au milieu de son service.
 */

/* Le jour civil (aaaa-mm-jj) d'un instant dans un fuseau, apres avoir recule de
   `debut` heures : a 15 h pour une setter qui commence a 15 h, le jour change. */
function jourCivil(ts: number, fuseau: string, debut: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: fuseau,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ts - debut * 3600 * 1000));
}

export function jourDeCadence(creeLe: number, maintenant: number, fuseau: string, debut = 0): number {
  const a = Date.parse(`${jourCivil(creeLe, fuseau, debut)}T00:00:00Z`);
  const b = Date.parse(`${jourCivil(maintenant, fuseau, debut)}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86400000));
}

export function planDuJour(jour: number): string {
  if (jour <= 0) return "CALL NOW x2 + TEXT";
  if (jour <= 7) return "AM x2 (double dial) + PM x1";
  if (jour <= 13) return "x2 (double dial)";
  if (jour === 14) return "LAST TEXT, THEN STOP";
  return "CADENCE OVER";
}

/* Ce que la carte s'appelle pendant la cadence : « Anthony Medina | D3/14 | AM x2
   (double dial) + PM x1 ». */
export function nomCarte(prenom: string, nom: string | undefined, jour: number): string {
  const base = [prenom, nom].filter(Boolean).join(" ").trim();
  const jourTexte = jour <= 0 ? "D0" : jour <= 14 ? `D${jour}/14` : `D${jour}`;
  return `${base} | ${jourTexte} | ${planDuJour(jour)}`;
}

/* Reconnait un nom pose par `nomCarte`, pour le remettre en nom simple quand la
   carte quitte la cadence (reservation, Closed, Lost). */
const SUFFIXE = /\s\|\sD\d+(?:\/14)?\s\|\s.*$/;

export function estNomDeCadence(nom: string): boolean {
  return SUFFIXE.test(nom);
}

export function nomSimple(nom: string): string {
  return nom.replace(SUFFIXE, "").trim();
}
