/**
 * Le texto qui part dans la seconde ou un lead envoie ses coordonnees (formulaire
 * de Meta ou formulaire de la landing), quoi qu'il arrive ensuite : il previent le
 * lead qu'on l'appelle dans quelques secondes. Le 29/11/2026, « with this number »
 * a ete retire : l'appel peut partir d'un autre numero (Smith.ai).
 * Texte d'Alexandre du 19/11/2026, sans mention « reply STOP » : HighLevel ajoute
 * lui-meme ce qu'il faut. Pur et sans reseau (convex/ghl.ts l'envoie).
 */

/* Les prenoms arrivent tels que saisis, parfois en minuscules ; sans prenom
   connu (le champ a parfois recu un nom d'entreprise), « there ». */
export function premierTexto(prenom: string): string {
  const p = prenom.trim();
  const nom = p === "" || /^there$/i.test(p) ? "there" : p.charAt(0).toUpperCase() + p.slice(1);
  return `Hey ${nom}, congratulations on taking the first step to grow your business. I'll call you in the coming seconds and see how we could make your business go to the next step.`;
}
