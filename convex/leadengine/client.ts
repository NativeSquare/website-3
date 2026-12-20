/* Les lectures et ecritures du navigateur. Meme moteur que le serveur (db.ts),
   avec les droits que Supabase tenait en regles RLS :
   - equipe de l'agence : tout, sauf les secrets ;
   - personne d'un client : les donnees de son client, sans pouvoir se donner un
     role d'equipe ;
   - une lecture interdite rend une liste vide, une ecriture interdite echoue. */
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import { mutation, query, type QueryCtx } from "../_generated/server";
import { argsEcrire, argsLire, chercher, ecrireLignes, lireLignes, type Garde } from "./db";

/* Tables d'un client : la personne du client les lit et les modifie. */
const DU_CLIENT = new Set([
  "leads", "notes", "bookings", "members", "ads", "ad_insights_daily", "services", "push_subscriptions",
  "onboarding_steps", "account_settings", "meta_campaigns", "meta_adsets", "audit_log", "team_members",
]);
/* La personne du client les lit seulement. */
const LUES_PAR_LE_CLIENT = new Set(["accounts", "campaigns"]);
/* Personne depuis le navigateur. */
const SERVEUR_SEUL = new Set(["account_secrets", "stripe_events"]);

async function droits(ctx: QueryCtx) {
  const userId = await getAuthUserId<"leUsers">(ctx);
  if (!userId) return null;
  const fiches = (
    await ctx.db
      .query("leTeamMembers")
      .withIndex("by_auth_user_id", (q) => q.eq("auth_user_id", userId))
      .take(20)
  ).filter((f) => f.active);
  if (!fiches.length) return null;
  return {
    equipe: fiches.some((f) => f.platform_role),
    comptes: new Set(fiches.flatMap((f) => (f.account_id ? [f.account_id as string] : []))),
  };
}
type Droits = NonNullable<Awaited<ReturnType<typeof droits>>>;

function peutLire(d: Droits, table: string): Garde | boolean {
  if (SERVEUR_SEUL.has(table)) return false;
  if (d.equipe) return true;
  if (!DU_CLIENT.has(table) && !LUES_PAR_LE_CLIENT.has(table)) return false;
  return (doc) => d.comptes.has(String((table === "accounts" ? doc._id : doc.account_id) ?? ""));
}

const depuis = (jours: number) => new Date(Date.now() - jours * 86_400_000).toISOString();
const RESERVE = new Set(["booked", "rescheduled", "no_show", "attended", "offer_made", "follow_up", "joined", "intro_offer", "credits"]);
const sansQuestion = (url: string) => url.split("?")[0].replace(/\/+$/, "");

/** Les deux vues SQL : chiffres par client et par page. */
async function vue(ctx: QueryCtx, d: Droits, nom: "account_stats" | "account_page_stats", compte: string | null) {
  const comptes = (await ctx.db.query("leAccounts").collect())
    .filter((a) => (d.equipe || d.comptes.has(a._id)) && (!compte || a._id === compte));
  const lignes: Record<string, unknown>[] = [];
  for (const a of comptes) {
    const siennes = (table: string) => chercher(ctx, table, [{ col: "account_id", op: "eq", val: a._id }]);
    const leads = await siennes("leads");
    if (nom === "account_page_stats") {
      if (!d.equipe) continue;
      const pages = await siennes("account_pages");
      for (const p of pages) {
        const siens = leads.filter((l) => sansQuestion(String((l.meta as any)?.page ?? "")) === sansQuestion(p.url ?? ""));
        lignes.push({
          page_id: p._id,
          account_id: a._id,
          leads_total: siens.length,
          leads_7d: siens.filter((l) => (l.created_at ?? "") > depuis(7)).length,
          last_lead_at: siens.map((l) => l.created_at ?? "").sort().at(-1) ?? null,
        });
      }
      continue;
    }
    const insights = await siennes("ad_insights_daily");
    const etapes = await siennes("onboarding_steps");
    const ads = await siennes("ads");
    const creatives = d.equipe ? await siennes("creatives") : [];
    const notes = d.equipe ? await siennes("account_notes") : [];
    const recents = (jours: number) => leads.filter((l) => (l.created_at ?? "") > depuis(jours));
    const depense = (jours: number) =>
      insights.filter((i) => i.date > depuis(jours).slice(0, 10)).reduce((s, i) => s + Number(i.spend ?? 0), 0);
    const dernier = (dates: (string | null | undefined)[]) => dates.map((x) => x ?? "").sort().at(-1) || null;
    lignes.push({
      account_id: a._id,
      leads_30d: recents(30).length,
      booked_30d: recents(30).filter((l) => RESERVE.has(String(l.status))).length,
      spend_30d: depense(30),
      last_lead_at: dernier(leads.map((l) => l.created_at)),
      steps_done: etapes.filter((s) => s.status === "done").length,
      steps_total: etapes.length,
      leads_7d: recents(7).length,
      booked_7d: recents(7).filter((l) => RESERVE.has(String(l.status))).length,
      spend_7d: depense(7),
      live_ads: ads.filter((x) => x.status === "active").length,
      last_note_at: dernier(notes.map((n) => n.created_at)),
      leads_total: leads.length,
      ad_leads_30d: recents(30).filter((l) => l.source === "meta_ad").length,
      approved_creatives: creatives.filter((c) => c.status === "approved" || c.status === "published").length,
      creatives_total: creatives.length,
    });
  }
  return lignes;
}

export const lire = query({
  args: argsLire,
  handler: async (ctx, args) => {
    const vide = { lignes: [] as any[], total: 0 };
    const d = await droits(ctx);
    if (!d) return vide;
    if (args.table === "account_stats" || args.table === "account_page_stats") {
      const compte = args.filtres.find((f: any) => f.col === "account_id" && f.op === "eq")?.val ?? null;
      const lignes = await vue(ctx, d, args.table, compte);
      return { lignes, total: lignes.length };
    }
    const garde = peutLire(d, args.table);
    if (!garde) return vide;
    return await lireLignes(ctx, { ...args, avecClient: d.equipe && args.avecClient }, garde === true ? undefined : garde);
  },
});

export const ecrire = mutation({
  args: argsEcrire,
  handler: async (ctx, args) => {
    const d = await droits(ctx);
    if (!d || SERVEUR_SEUL.has(args.table) || (!d.equipe && !DU_CLIENT.has(args.table))) {
      throw new ConvexError(`permission denied for table ${args.table}`);
    }
    if (d.equipe) return await ecrireLignes(ctx, args);
    return await ecrireLignes(ctx, args, (doc) => {
      const sien = d.comptes.has(String(doc.account_id ?? ""));
      if (!sien || (args.table === "team_members" && doc.platform_role)) {
        throw new ConvexError(`new row violates row-level security policy for table "${args.table}"`);
      }
    });
  },
});

/** Les compteurs de changements visibles par la personne : l'ecran s'y abonne. */
export const changements = query({
  args: {},
  handler: async (ctx) => {
    const d = await droits(ctx);
    if (!d) return [];
    const lignes = d.equipe
      ? await ctx.db.query("leVersions").collect()
      : (
          await Promise.all(
            [...d.comptes].map((c) => ctx.db.query("leVersions").withIndex("by_compte_table", (q) => q.eq("compte", c)).collect()),
          )
        ).flat();
    return lignes.map((l) => ({ compte: l.compte, table: l.table, n: l.n }));
  },
});
