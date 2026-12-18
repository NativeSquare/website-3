/* Les propositions envoyees a un prospect : une page /proposal/<code> (ses
   pages en images dans public/proposal/<code>) et son PDF, avec le suivi des
   ouvertures et des telechargements. Le code de l'adresse ne se devine pas.

   Le suivi ecrit dans la table `visites` existante, sous les chemins
   /proposal-track/<cle>/<evenement>, lus par /interne/proposals. */

export const PROPOSITIONS = {
  "ja-7k3mq9xd": { cle: "jason", prenom: "Jason", pages: 4 },
  "de-80397bac": { cle: "devin", prenom: "Devin", pages: 4 },
} as const;

export type Code = keyof typeof PROPOSITIONS;

export function proposition(code: string) {
  return Object.hasOwn(PROPOSITIONS, code) ? PROPOSITIONS[code as Code] : null;
}
