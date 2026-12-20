/* Connexion par lien envoye par e-mail, sans mot de passe.

   Seules les adresses presentes dans leTeamMembers ou invitees (leInvites)
   peuvent entrer : voir onSignIn dans convex/leadengine/users.ts. */
import { setupConvexAuth } from "@convex-dev/auth/server";
import { setupEmailMagicLink } from "@convex-dev/auth/methods/email-magic-link/server";
import { components, internal } from "./_generated/api";

const SITE_URL = process.env.SITE_URL ?? "http://localhost:3000";

/* Sur un deploiement de developpement sans cle Resend, le lien s'ecrit dans les
   logs Convex au lieu de partir par e-mail. Ne jamais poser cette variable sur
   le deploiement en ligne : qui lit les logs pourrait se connecter. */
const lienDansLesLogs =
  process.env.AUTH_LIEN_DANS_LES_LOGS === "1" && !process.env.RESEND_API_KEY;

/* Le type est ecrit en toutes lettres pour couper une reference circulaire. */
const envoi: typeof components.resend.lib.sendEmail = lienDansLesLogs
  ? (internal.leadengine.courrielJournal.ecrire as unknown as typeof components.resend.lib.sendEmail)
  : components.resend.lib.sendEmail;

const auth = setupConvexAuth({ component: components.auth, usersTable: "leUsers" });

export const { signOut, refreshSession, isAuthenticated } = auth;

export const { sendEmailMagicLink, signInWithEmailMagicLink } = setupEmailMagicLink(auth, {
  component: components.authEmail,
  emailSender: {
    kind: "resend",
    sendEmail: envoi,
    apiKey: process.env.RESEND_API_KEY ?? "absente",
    from: process.env.EXPEDITEUR_EMAIL ?? "NativeSquare <office@nativesquare.fr>",
  },
  url: `${SITE_URL}/connexion`,
}).attachUserCallbacks({
  createUser: internal.leadengine.users.creer,
  onSignIn: internal.leadengine.users.aLaConnexion,
});
