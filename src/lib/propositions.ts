/* Les propositions envoyees a un prospect : une page /proposal/<code> et ses
   fichiers, avec le suivi des ouvertures et des telechargements. Le code de
   l'adresse ne se devine pas et ne porte pas le nom complet.

   Le suivi ecrit dans la table `visites` existante, sous les chemins
   /proposal-track/<cle>/<evenement>, lus par /interne/proposals. */

export const PROPOSITIONS = {
  "ja-7k3mq9xd": {
    cle: "jason",
    prenom: "Jason",
    fichiers: {
      summary: "NativeSquare-proposal-summary-Jason.pdf",
      agreement: "NativeSquare-service-agreement-Jason.pdf",
    },
  },
} as const;

export type Code = keyof typeof PROPOSITIONS;
export type Fichier = "summary" | "agreement";

export function proposition(code: string) {
  return Object.hasOwn(PROPOSITIONS, code) ? PROPOSITIONS[code as Code] : null;
}
