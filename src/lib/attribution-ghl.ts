/**
 * De quelle pub vient un lead du formulaire instantane de Meta (06/12/2026).
 *
 * Le pont GHL vers Convex n'envoie que « form: via GHL » : le nom de la pub se
 * perd en route. HighLevel, lui, le garde sur la fiche du contact, dans
 * `lastAttributionSource` et `attributionSource`. Releve sur un vrai lead du
 * 06/12/2026, controle ensuite contre Meta avec l'identifiant de la pub :
 *   utmContent  = nom de la pub          (« S13-stop-paying-noir »)
 *   campaign    = nom de la campagne     (« HVAC statiques 15-11-2026 »)
 *   utmMedium   = nom de l'ensemble de pubs (« US large 25-65, FB+IG »)
 *   formName    = nom du formulaire
 *   adId, campaignId, adSetId = les identifiants Meta correspondants
 *
 * Logique pure, sans reseau (la lecture de la fiche est dans convex/ghl.ts).
 */

export type AttributionPub = {
  pub?: string;
  campagne?: string;
  ensemble?: string;
  formulaire?: string;
  pubId?: string;
  campagneId?: string;
  ensembleId?: string;
};

const LONGUEUR_MAX = 200;

/* Une valeur utilisable : un texte non vide, ou un nombre (les identifiants Meta
   sont tres longs, GHL les envoie en texte mais on ne parie pas dessus). Tout le
   reste (null, objet, tableau, vide) est ignore. */
function texte(valeur: unknown): string | undefined {
  if (typeof valeur === "number" && Number.isFinite(valeur)) valeur = String(valeur);
  if (typeof valeur !== "string") return undefined;
  const propre = valeur.trim().slice(0, LONGUEUR_MAX);
  return propre === "" ? undefined : propre;
}

function objet(valeur: unknown): Record<string, unknown> | undefined {
  return valeur && typeof valeur === "object" && !Array.isArray(valeur)
    ? (valeur as Record<string, unknown>)
    : undefined;
}

function lire(source: Record<string, unknown>): AttributionPub {
  const lue: AttributionPub = {
    pub: texte(source.utmContent),
    campagne: texte(source.campaign) ?? texte(source.utmCampaign),
    ensemble: texte(source.utmMedium),
    formulaire: texte(source.formName),
    pubId: texte(source.adId),
    campagneId: texte(source.campaignId),
    ensembleId: texte(source.adSetId),
  };
  /* Sans cle a valeur indefinie : l'objet part tel quel vers Convex. */
  const nette: AttributionPub = {};
  for (const [cle, valeur] of Object.entries(lue)) {
    if (valeur !== undefined) nette[cle as keyof AttributionPub] = valeur;
  }
  return nette;
}

/* Une source dit quelle pub a amene le lead si elle porte au moins la pub ou la
   campagne (nom ou identifiant). Un simple « formName » ne suffit pas. */
function aUnePub(a: AttributionPub): boolean {
  return !!(a.pub || a.pubId || a.campagne || a.campagneId);
}

/**
 * L'attribution du contact HighLevel (`contact` de GET /contacts/{id}), ou `null`
 * si la fiche ne dit rien d'une pub. La derniere attribution passe avant la
 * premiere : un contact qui remplit un second formulaire, par une autre pub,
 * doit rendre la pub de CE lead. Jamais d'exception : une fiche inattendue donne
 * `null`.
 */
export function attributionDeContact(contact: unknown): AttributionPub | null {
  const fiche = objet(contact);
  if (!fiche) return null;
  for (const cle of ["lastAttributionSource", "attributionSource"]) {
    const source = objet(fiche[cle]);
    if (!source) continue;
    const lue = lire(source);
    if (aUnePub(lue)) return lue;
  }
  return null;
}

/* Les lignes de l'alerte Slack qui suit celle du lead. Le nom de la personne y
   est repete : deux leads qui arrivent a la suite ne se melangent pas. Les
   caracteres que Slack lit comme du balisage sont echappes par l'appelant. */
export function lignesAttribution(nomDuLead: string, a: AttributionPub): string[] {
  const detail = [
    a.campagne ? `Campaign: ${a.campagne}` : undefined,
    a.ensemble ? `Ad set: ${a.ensemble}` : undefined,
  ].filter(Boolean);
  return [
    `Ad behind this lead (${nomDuLead}): ${a.pub ?? (a.pubId ? `id ${a.pubId}` : "unknown")}`,
    ...(detail.length > 0 ? [detail.join(" | ")] : []),
  ];
}
