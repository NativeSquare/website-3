import { ConvexError, v } from "convex/values";
import { components } from "../_generated/api";
import { internalMutation, query } from "../_generated/server";
import { membreConnecte } from "./acces";

const methode = v.object({ name: v.literal("emailMagicLink"), profile: v.object({}) });

export const creer = internalMutation({
  args: { method: methode },
  returns: v.id("leUsers"),
  handler: async (ctx) => await ctx.db.insert("leUsers", {}),
});

/* Appelee a chaque connexion, dans la meme transaction : lever une erreur ici
   annule la connexion et la creation de l'utilisateur. */
export const aLaConnexion = internalMutation({
  args: { method: methode, userId: v.id("leUsers") },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    const brut: string | null = await ctx.runQuery(components.authEmail.verifiedEmails.getPrimaryEmail, {
      userId,
    });
    const email = brut?.trim().toLowerCase();
    if (!email) throw new ConvexError("Sign-in refused.");

    const fiches = await ctx.db
      .query("leTeamMembers")
      .withIndex("by_email", (q) => q.eq("email", email))
      .take(10);
    const actives = fiches.filter((f) => f.active);
    if (actives.length > 0) {
      for (const fiche of actives) {
        if (fiche.auth_user_id !== userId) await ctx.db.patch(fiche._id, { auth_user_id: userId });
      }
      return null;
    }
    /* Une fiche desactivee ferme la porte, meme avec une invitation. */
    if (fiches.length > 0) throw new ConvexError("This account has been disabled.");

    const invitations = await ctx.db
      .query("leInvites")
      .withIndex("by_email", (q) => q.eq("email", email))
      .take(10);
    const invitation = invitations.find((i) => !i.accepted_at);
    if (!invitation) throw new ConvexError("This email has no access.");

    const maintenant = new Date().toISOString();
    await ctx.db.insert("leTeamMembers", {
      name: invitation.name ?? email,
      role: invitation.role,
      colour: "#0083F5",
      email,
      auth_user_id: userId,
      active: true,
      account_id: invitation.account_id ?? null,
      platform_role: invitation.platform_role ?? null,
      created_at: maintenant,
    });
    await ctx.db.patch(invitation._id, { accepted_at: maintenant });
    return null;
  },
});

/** La fiche de la personne connectee, ou null. */
export const moi = query({
  args: {},
  handler: async (ctx) => {
    const fiche = await membreConnecte(ctx);
    if (!fiche) return null;
    return {
      name: fiche.name,
      email: fiche.email ?? null,
      platform_role: fiche.platform_role ?? null,
      account_id: fiche.account_id ?? null,
    };
  },
});

/** Premier proprietaire : npx convex run leadengine/users:ajouterProprietaire '{"email":"...","name":"..."}' */
export const ajouterProprietaire = internalMutation({
  args: { email: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const email = args.email.trim().toLowerCase();
    const existante = await ctx.db
      .query("leTeamMembers")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first();
    if (existante) return "deja present";
    await ctx.db.insert("leTeamMembers", {
      name: args.name,
      role: "owner",
      colour: "#0083F5",
      email,
      active: true,
      platform_role: "owner",
      created_at: new Date().toISOString(),
    });
    return "ajoute";
  },
});
