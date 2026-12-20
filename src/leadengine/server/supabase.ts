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

const contexte = new AsyncLocalStorage<ActionCtx>();
export const avecContexte = <T>(ctx: ActionCtx, f: () => Promise<T>) => contexte.run(ctx, f);
function ctx() {
  const c = contexte.getStore();
  if (!c) throw new Error("Appel a la base hors d'une requete");
  return c;
}

type Erreur = { message: string; code?: string };
type Resultat<D = any> = { data: D | null; error: Erreur | null; count: number | null };

function erreur(e: unknown): Erreur {
  const data = (e as { data?: unknown }).data;
  if (data && typeof data === "object") return data as Erreur;
  return { message: typeof data === "string" ? data : (e as Error).message };
}

/* Comme le client Supabase sans types : une liste par defaut, un objet apres
   single() ou maybeSingle(). */
class Requete<D = any[]> implements PromiseLike<Resultat<D>> {
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private valeurs: unknown = null;
  private filtres: { col: string; op: string; val?: unknown }[] = [];
  private tris: { col: string; asc: boolean; nullsFirst?: boolean }[] = [];
  private debut = 0;
  private limite: number | null = null;
  private conflit: string | null = null;
  private ignorer = false;
  private retour = false;
  private une: "single" | "maybeSingle" | null = null;
  private avecClient = false;
  private compter = false;
  private sansLignes = false;

  constructor(private table: string) {}

  select(colonnes = "*", options?: { count?: "exact"; head?: boolean }) {
    this.retour = true;
    this.avecClient = colonnes.includes("accounts!inner");
    this.compter = !!options?.count;
    this.sansLignes = !!options?.head;
    return this;
  }
  insert(valeurs: unknown) { this.op = "insert"; this.valeurs = valeurs; return this; }
  update(valeurs: unknown) { this.op = "update"; this.valeurs = valeurs; return this; }
  upsert(valeurs: unknown, options?: { onConflict?: string; ignoreDuplicates?: boolean }) {
    this.op = "upsert";
    this.valeurs = valeurs;
    this.conflit = options?.onConflict ?? null;
    this.ignorer = !!options?.ignoreDuplicates;
    return this;
  }
  delete() { this.op = "delete"; return this; }

  private filtre(col: string, op: string, val?: unknown) { this.filtres.push({ col, op, val }); return this; }
  eq(col: string, val: unknown) { return this.filtre(col, "eq", val); }
  neq(col: string, val: unknown) { return this.filtre(col, "neq", val); }
  is(col: string, val: unknown) { return this.filtre(col, "is", val); }
  in(col: string, val: unknown[]) { return this.filtre(col, "in", val); }
  gt(col: string, val: unknown) { return this.filtre(col, "gt", val); }
  gte(col: string, val: unknown) { return this.filtre(col, "gte", val); }
  lt(col: string, val: unknown) { return this.filtre(col, "lt", val); }
  lte(col: string, val: unknown) { return this.filtre(col, "lte", val); }
  like(col: string, val: string) { return this.filtre(col, "like", val); }
  ilike(col: string, val: string) { return this.filtre(col, "ilike", val); }
  contains(col: string, val: unknown) { return this.filtre(col, "contains", val); }
  or(clauses: string) { return this.filtre("", "or", clauses); }
  not(col: string, op: string, val: unknown) {
    if (op !== "is" || val !== null) throw new Error(`.not(${col}, ${op}) non pris en charge`);
    return this.filtre(col, "notnull");
  }
  order(col: string, options?: { ascending?: boolean; nullsFirst?: boolean }) {
    this.tris.push({ col, asc: options?.ascending ?? true, ...(options?.nullsFirst === undefined ? {} : { nullsFirst: options.nullsFirst }) });
    return this;
  }
  limit(n: number) { this.limite = n; return this; }
  range(de: number, a: number) { this.debut = de; this.limite = a - de + 1; return this; }
  single() { this.une = "single"; return this as unknown as Requete<any>; }
  maybeSingle() { this.une = "maybeSingle"; return this as unknown as Requete<any>; }

  private async executer(): Promise<Resultat<any>> {
    try {
      let lignes: any[];
      let total: number | null = null;
      if (this.op === "select") {
        const r = await ctx().runQuery(internal.leadengine.db.lire, {
          table: this.table,
          filtres: JSON.parse(JSON.stringify(this.filtres)),
          tris: this.tris,
          debut: this.debut,
          limite: this.limite,
          avecClient: this.avecClient,
        });
        lignes = r.lignes;
        total = this.compter ? r.total : null;
        if (this.sansLignes) return { data: null, error: null, count: total };
      } else {
        lignes = await ctx().runMutation(internal.leadengine.db.ecrire, {
          table: this.table,
          op: this.op,
          valeurs: this.valeurs === null ? null : JSON.parse(JSON.stringify(this.valeurs)),
          filtres: JSON.parse(JSON.stringify(this.filtres)),
          conflit: this.conflit,
          ignorerDoublons: this.ignorer,
        });
        if (!this.retour) return { data: null, error: null, count: null };
      }
      if (this.une) {
        if (lignes.length > 1 || (this.une === "single" && lignes.length === 0)) {
          return { data: null, error: { code: "PGRST116", message: `${this.table}: ${lignes.length} lignes au lieu d'une` }, count: total };
        }
        return { data: lignes[0] ?? null, error: null, count: total };
      }
      return { data: lignes, error: null, count: total };
    } catch (e) {
      return { data: null, error: erreur(e), count: null };
    }
  }

  then<A = Resultat<D>, B = never>(ok?: ((r: Resultat<D>) => A | PromiseLike<A>) | null, ko?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return (this.executer() as Promise<Resultat<D>>).then(ok, ko);
  }
}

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
      const { data } = await new Requete("team_members").select("*").not("auth_user_id", "is", null);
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
    from: (table: string) => new Requete(table),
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
