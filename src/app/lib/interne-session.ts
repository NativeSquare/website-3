/* La session des pages /interne. A part de `interne.ts` pour que le proxy puisse
   la prolonger sans importer next/headers. */

export const NOM_COOKIE = "ns_interne";

/* 30 jours a compter de la derniere visite : le proxy repose le cookie a chaque
   page /interne ouverte, donc on ne retape le mot de passe qu'apres un mois sans
   venir, ou quand il change. */
export const OPTIONS_SESSION = {
  httpOnly: true,
  sameSite: "lax",
  secure: true,
  path: "/",
  maxAge: 60 * 60 * 24 * 30,
} as const;
