/* Les setters qui ont un lien personnel vers la page de reservation
   (/interne/booker?setter=<id>). Le lien donne a la page le fuseau de la setter,
   pour qu'elle lise les heures « chez elle » sans calcul.

   La liste vit dans la variable d'environnement SETTERS, un tableau JSON :
     [{"id":"k3x9m2q7w4t8v1b5n6","nom":"Sarah","fuseau":"America/Chicago"}]
   `id` est un texte long et au hasard (16 caracteres au moins) : il ne se devine
   pas. Ajouter ou retirer une setter ne demande aucun changement de code. */

export type Setter = { id: string; nom: string; fuseau: string };

function fuseauValide(fuseau: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: fuseau });
    return true;
  } catch {
    return false;
  }
}

export function lireSetters(): Setter[] {
  const brut = process.env.SETTERS;
  if (!brut) return [];
  try {
    const liste: unknown = JSON.parse(brut);
    if (!Array.isArray(liste)) return [];
    return liste.filter(
      (s): s is Setter =>
        typeof s?.id === "string" &&
        s.id.length >= 16 &&
        typeof s.nom === "string" &&
        typeof s.fuseau === "string" &&
        fuseauValide(s.fuseau),
    );
  } catch {
    console.error("[setters] SETTERS n'est pas un JSON lisible");
    return [];
  }
}

export function trouverSetter(id: string | undefined): Setter | null {
  if (!id) return null;
  return lireSetters().find((s) => s.id === id) ?? null;
}
