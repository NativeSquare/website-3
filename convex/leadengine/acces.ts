/* Les droits, a la place des regles RLS de Supabase. Toute fonction publique du
   systeme client commence par l'une de ces trois verifications.

   Equipe de l'agence (platform_role rempli) : tous les clients.
   Personne d'un client (account_id rempli) : ce client seulement. */
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Ctx = QueryCtx | MutationCtx;
type RolePlateforme = NonNullable<Doc<"leTeamMembers">["platform_role"]>;

export async function membreConnecte(ctx: Ctx): Promise<Doc<"leTeamMembers"> | null> {
  const userId = await getAuthUserId<"leUsers">(ctx);
  if (!userId) return null;
  const fiches = await ctx.db
    .query("leTeamMembers")
    .withIndex("by_auth_user_id", (q) => q.eq("auth_user_id", userId))
    .take(10);
  const actives = fiches.filter((f) => f.active);
  return actives.find((f) => f.platform_role) ?? actives[0] ?? null;
}

export async function exigerMembre(ctx: Ctx) {
  const fiche = await membreConnecte(ctx);
  if (!fiche) throw new ConvexError("Not signed in.");
  return fiche;
}

export async function exigerEquipe(ctx: Ctx, roles?: RolePlateforme[]) {
  const fiche = await exigerMembre(ctx);
  if (!fiche.platform_role || (roles && !roles.includes(fiche.platform_role))) {
    throw new ConvexError("Staff only.");
  }
  return fiche;
}

export async function exigerAccesClient(ctx: Ctx, accountId: Id<"leAccounts">) {
  const fiche = await exigerMembre(ctx);
  if (!fiche.platform_role && fiche.account_id !== accountId) {
    throw new ConvexError("No access to this client.");
  }
  return fiche;
}
