/* Le client Supabase du template, rejoue sur Convex.

   Le serveur garde ses requetes (`sb.from('accounts').select('*').eq(...)`) ;
   chacune devient un appel a convex/leadengine/db.ts. Seules les formes que ce
   serveur utilise existent ici. Une mise a jour du template qui en ajoute une
   casse le typage ou leve une erreur claire. */
import { AsyncLocalStorage } from "node:async_hooks";
import { Resend } from "@convex-dev/resend";
import { getAuthUserId } from "@convex-dev/auth/server";
import { components, internal } from "../../../convex/_generated/api";
import type { ActionCtx } from "../../../convex/_generated/server";
import { erreur, Requete, type Erreur, type Executeur } from "../requete";

const contexte = new AsyncLocalStorage<ActionCtx>();
export const avecContexte = <T>(ctx: ActionCtx, f: () => Promise<T>) => contexte.run(ctx, f);
function ctx() {
  const c = contexte.getStore();
  if (!c) throw new Error("Appel a la base hors d'une requete");
  return c;
}

const executeur: Executeur = {
  lire: (args) => ctx().runQuery(internal.leadengine.db.lire, args),
  ecrire: (args) => ctx().runMutation(internal.leadengine.db.ecrire, args),
};
const requete = (table: string) => new Requete(table, executeur);

/* ---------- Connexion (sb.auth) ---------- */

const pageDeConnexion = (retour?: string) => new URL("/connexion", retour ?? process.env.APP_URL ?? "http://localhost:3000").toString();

const auth = {
  /* Le jeton est deja verifie par Convex : on lit l'identite de la requete. */
  async getUser(_jeton: string) {
    try {
      const userId = await getAuthUserId<"leUsers">(ctx() as unknown as Parameters<typeof getAuthUserId>[0]);
      const email: string | null = userId ? await ctx().runQuery(components.authEmail.verifiedEmails.getPrimaryEmail, { userId }) : null;
      if (!userId) return { data: { user: null }, error: { message: "Bad token" } };
      return { data: { user: { id: userId as string, email: email ?? undefined } }, error: null };
    } catch (e) {
      return { data: { user: null }, error: erreur(e) };
    }
  },
  admin: {
    /* Un lien Convex ne vaut que dans le navigateur qui l'a demande : on renvoie
       vers la page de connexion, ou la personne demande le sien. */
    async generateLink({ options }: { type: string; email: string; options?: { redirectTo?: string; data?: unknown } }) {
      return { data: { properties: { action_link: pageDeConnexion(options?.redirectTo) } }, error: null as Erreur | null };
    },
    async inviteUserByEmail(email: string, options?: { redirectTo?: string; data?: unknown }) {
      try {
        const resend = new Resend(components.resend, { testMode: false });
        await resend.sendEmail(ctx(), {
          from: process.env.EXPEDITEUR_EMAIL ?? "NativeSquare <office@nativesquare.fr>",
          to: email,
          subject: "You have access to your account",
          text: `You can sign in here with this email address:\n\n${pageDeConnexion(options?.redirectTo)}`,
        });
        return { error: null as Erreur | null };
      } catch (e) {
        return { error: erreur(e) };
      }
    },
    async listUsers(_options?: unknown) {
      const { data } = await requete("team_members").select("*").not("auth_user_id", "is", null);
      const users = ((data ?? []) as { auth_user_id: string; email?: string }[]).map((m) => ({ id: m.auth_user_id, email: m.email }));
      return { data: { users }, error: null as Erreur | null };
    },
    async deleteUser(userId: string) {
      try {
        await ctx().runMutation(components.authEmail.verifiedEmails.deleteUser, { userId });
        return { error: null as Erreur | null };
      } catch (e) {
        return { error: erreur(e) };
      }
    },
  },
};

export function createClient() {
  return {
    from: requete,
    async rpc(fonction: "launch_merge" | "campaign_launch_merge", args: { p_account?: string; p_campaign?: string; p_patch: unknown }) {
      try {
        const data = await ctx().runMutation(internal.leadengine.db.fusionnerLaunch, {
          fonction,
          id: (args.p_account ?? args.p_campaign) as string,
          patch: args.p_patch,
        });
        return { data: data as any, error: null as Erreur | null };
      } catch (e) {
        return { data: null, error: erreur(e) };
      }
    },
    auth,
  };
}
