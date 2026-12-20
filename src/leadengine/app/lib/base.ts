/* L'application vit sous /app du site : les chemins qu'elle lit et fabrique
   passent par ici. */
export const BASE = '/app';
/** Le chemin courant, sans le prefixe. */
export const ici = () => window.location.pathname.replace(/^\/app(?=\/|$)/, '') || '/';
/** Le debut des liens a envoyer (onboarding, validation, page client). */
export const origine = () => window.location.origin + BASE;
