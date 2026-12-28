/**
 * Les fuseaux horaires americains que la page de reservation propose, et une
 * estimation du fuseau d'un prospect d'apres son code postal (ou son Etat).
 * L'estimation sert a pre-selectionner l'heure qu'il est chez lui : la personne qui
 * appelle la confirme ou la corrige. Elle suit le fuseau dominant de chaque Etat,
 * avec les exceptions qui coupent un Etat en deux (Floride de l'ouest, Indiana,
 * Kentucky, Tennessee, Michigan, Texas d'El Paso, Idaho du nord...). Les petites
 * enclaves ne sont pas traitees : c'est une estimation, pas une certitude.
 */

export const FUSEAUX_US = [
  { valeur: "America/New_York", libelle: "Eastern Time", villes: "New York, Miami, Atlanta" },
  { valeur: "America/Chicago", libelle: "Central Time", villes: "Chicago, Dallas, Nashville" },
  { valeur: "America/Denver", libelle: "Mountain Time", villes: "Denver, Salt Lake City" },
  { valeur: "America/Phoenix", libelle: "Arizona (no daylight saving)", villes: "Phoenix" },
  { valeur: "America/Los_Angeles", libelle: "Pacific Time", villes: "Los Angeles, Seattle" },
  { valeur: "America/Anchorage", libelle: "Alaska Time", villes: "Anchorage" },
  { valeur: "Pacific/Honolulu", libelle: "Hawaii Time", villes: "Honolulu" },
] as const;

const ET = "America/New_York";
const CT = "America/Chicago";
const MT = "America/Denver";
const AZ = "America/Phoenix";
const PT = "America/Los_Angeles";

export function estFuseauUS(valeur: string | undefined): valeur is string {
  return !!valeur && FUSEAUX_US.some((f) => f.valeur === valeur);
}

export function libelleFuseau(valeur: string): string {
  return FUSEAUX_US.find((f) => f.valeur === valeur)?.libelle ?? valeur;
}

/* L'heure qu'il est la-bas, « 12:41 PM ». */
export function heureLa(fuseau: string, ts: number = Date.now()): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: fuseau }).format(
    new Date(ts),
  );
}

/* Les heures qu'il peut etre chez un prospect en ce moment : une ligne par heure
   differente, d'est en ouest. Celui qui appelle demande « What time is it for you
   right now? » et le fuseau s'en deduit. L'Arizona, qui ne change pas d'heure,
   partage la sienne avec Denver (hiver) ou Los Angeles (ete) : on retient alors
   le fuseau estime (`prefere`) s'il est dans la ligne, sinon l'autre. */
export function heuresPossibles(
  ts: number,
  prefere?: string,
): Array<{ heure: string; valeur: string; fuseaux: string[] }> {
  const lignes: Array<{ heure: string; fuseaux: string[] }> = [];
  for (const { valeur } of FUSEAUX_US) {
    const heure = heureLa(valeur, ts);
    const ligne = lignes.find((l) => l.heure === heure);
    if (ligne) ligne.fuseaux.push(valeur);
    else lignes.push({ heure, fuseaux: [valeur] });
  }
  return lignes.map((l) => ({
    ...l,
    valeur: l.fuseaux.find((f) => f === prefere) ?? l.fuseaux.find((f) => f !== AZ) ?? l.fuseaux[0],
  }));
}

/* Le fuseau dominant de chaque Etat. */
const FUSEAU_ETAT: Record<string, string> = {
  ME: ET, NH: ET, VT: ET, MA: ET, RI: ET, CT: ET, NY: ET, NJ: ET, PA: ET, DE: ET, DC: ET, MD: ET,
  VA: ET, WV: ET, NC: ET, SC: ET, GA: ET, FL: ET, OH: ET, MI: ET, IN: ET, KY: ET,
  AL: CT, MS: CT, LA: CT, AR: CT, OK: CT, TX: CT, MO: CT, IA: CT, MN: CT, WI: CT, IL: CT, KS: CT,
  NE: CT, SD: CT, ND: CT, TN: CT,
  MT: MT, WY: MT, CO: MT, NM: MT, UT: MT, ID: MT,
  AZ: AZ,
  CA: PT, WA: PT, OR: PT, NV: PT,
  AK: "America/Anchorage",
  HI: "Pacific/Honolulu",
};

/* Les trois premiers chiffres d'un code postal vers l'Etat (bornes incluses). */
const ZIP3: Array<[number, number, string]> = [
  [10, 27, "MA"], [28, 29, "RI"], [30, 38, "NH"], [39, 49, "ME"], [50, 59, "VT"], [60, 69, "CT"],
  [70, 89, "NJ"], [100, 149, "NY"], [150, 196, "PA"], [197, 199, "DE"], [200, 205, "DC"],
  [206, 219, "MD"], [220, 246, "VA"], [247, 268, "WV"], [270, 289, "NC"], [290, 299, "SC"],
  [300, 319, "GA"], [320, 349, "FL"], [350, 369, "AL"], [370, 385, "TN"], [386, 397, "MS"],
  [398, 399, "GA"], [400, 427, "KY"], [430, 459, "OH"], [460, 479, "IN"], [480, 499, "MI"],
  [500, 528, "IA"], [530, 549, "WI"], [550, 567, "MN"], [570, 577, "SD"], [580, 588, "ND"],
  [590, 599, "MT"], [600, 629, "IL"], [630, 658, "MO"], [660, 679, "KS"], [680, 693, "NE"],
  [700, 714, "LA"], [716, 729, "AR"], [730, 749, "OK"], [750, 799, "TX"], [800, 816, "CO"],
  [820, 831, "WY"], [832, 838, "ID"], [840, 847, "UT"], [850, 865, "AZ"], [870, 884, "NM"],
  [885, 885, "TX"], [889, 898, "NV"], [900, 961, "CA"], [967, 968, "HI"], [970, 979, "OR"],
  [980, 994, "WA"], [995, 999, "AK"],
];

/* Les exceptions : des codes postaux qui ne suivent pas le fuseau de leur Etat. */
const EXCEPTIONS_ZIP3: Record<number, string> = {
  // Floride de l'ouest (Panama City, Pensacola)
  324: CT, 325: CT,
  // Indiana : nord-ouest (Gary) et sud-ouest (Evansville)
  463: CT, 464: CT, 475: CT, 476: CT, 477: CT,
  // Kentucky de l'ouest
  420: CT, 421: CT, 422: CT, 423: CT, 424: CT,
  // Tennessee de l'est
  373: ET, 374: ET, 376: ET, 377: ET, 378: ET, 379: ET,
  // Michigan, peninsule du nord-ouest
  498: CT, 499: CT,
  // El Paso (Texas)
  798: MT, 799: MT, 885: MT,
  // Nebraska de l'ouest, Dakota du Sud de l'ouest
  693: MT, 575: MT, 576: MT, 577: MT,
  // Idaho du nord
  835: PT, 838: PT,
};

function etatDuZip3(zip3: number): string | undefined {
  return ZIP3.find(([debut, fin]) => zip3 >= debut && zip3 <= fin)?.[2];
}

const ETATS = new Set(Object.keys(FUSEAU_ETAT));

/* Le fuseau d'un prospect d'apres le texte de sa « zone » (un code postal, ou une
   ville avec son Etat : « Miami, FL »). Rend undefined quand rien n'est lisible. */
export function fuseauDepuisZone(zone: string | undefined): string | undefined {
  if (!zone) return undefined;
  const zip = zone.match(/\b(\d{5})(?:-\d{4})?\b/);
  if (zip) {
    const zip3 = Number(zip[1].slice(0, 3));
    const exception = EXCEPTIONS_ZIP3[zip3];
    if (exception) return exception;
    const etat = etatDuZip3(zip3);
    if (etat) return FUSEAU_ETAT[etat];
  }
  const sigles = zone.match(/\b[A-Z]{2}\b/g) ?? [];
  const etat = sigles.reverse().find((s) => ETATS.has(s));
  return etat ? FUSEAU_ETAT[etat] : undefined;
}
