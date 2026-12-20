"use node";

/* Execute une fonction du serveur LeadEngine (src/leadengine/server) pour une
   requete HTTP ou pour la tache planifiee. Runtime Node : les signatures Google
   et Stripe et les notifications push en ont besoin. */
import { v } from "convex/values";
import accounts from "../../src/leadengine/server/accounts";
import drive from "../../src/leadengine/server/drive";
import invite from "../../src/leadengine/server/invite";
import launch from "../../src/leadengine/server/launch";
import lead from "../../src/leadengine/server/lead";
import meta from "../../src/leadengine/server/meta";
import onboarding from "../../src/leadengine/server/onboarding";
import payments from "../../src/leadengine/server/payments";
import push from "../../src/leadengine/server/push";
import review from "../../src/leadengine/server/review";
import stripeWebhook from "../../src/leadengine/server/stripe-webhook";
import stripe from "../../src/leadengine/server/stripe";
import { avecContexte } from "../../src/leadengine/server/supabase";
import { reponse, type VercelRequest, type VercelResponse } from "../../src/leadengine/server/vercel";
import { internalAction, type ActionCtx } from "../_generated/server";
import { NOMS } from "./noms";

type Fonction = (req: VercelRequest, res: VercelResponse) => unknown;
const FONCTIONS: Record<(typeof NOMS)[number], Fonction> = {
  accounts, drive, invite, launch, lead, meta, onboarding, payments, push, review, stripe, "stripe-webhook": stripeWebhook,
};

async function executer(ctx: ActionCtx, nom: string, req: VercelRequest) {
  const fonction = FONCTIONS[nom as keyof typeof FONCTIONS];
  const { res, sortie } = reponse();
  /* Les liens fabriques par le serveur doivent pointer vers l'application, pas
     vers l'adresse Convex. */
  if (process.env.APP_URL) {
    const app = new URL(process.env.APP_URL);
    /* Avec le chemin : `${origine}/go/...` reste sous /app. */
    const hote = app.host + app.pathname.replace(/\/+$/, "");
    req.headers.host = hote;
    req.headers["x-forwarded-host"] = hote;
    req.headers["x-forwarded-proto"] = app.protocol.replace(":", "");
  }
  try {
    await avecContexte(ctx, async () => {
      await fonction(req, res);
    });
  } catch (e) {
    console.error(`${nom}:`, e);
    res.status(500).json({ ok: false, error: (e as Error).message });
  }
  const corps = sortie.corps.buffer.slice(sortie.corps.byteOffset, sortie.corps.byteOffset + sortie.corps.byteLength) as ArrayBuffer;
  return { status: sortie.status, headers: sortie.headers, corps };
}

export const appeler = internalAction({
  args: {
    nom: v.string(),
    method: v.string(),
    headers: v.record(v.string(), v.string()),
    query: v.record(v.string(), v.string()),
    body: v.string(),
  },
  handler: async (ctx, { nom, ...req }): Promise<{ status: number; headers: Record<string, string>; corps: ArrayBuffer }> =>
    await executer(ctx, nom, req),
});

/* La synchro Meta quotidienne (vercel.json du template). Elle ne fait rien tant
   que les deux variables ne sont pas posees. */
export const synchroMeta = internalAction({
  args: {},
  handler: async (ctx): Promise<null> => {
    if (!process.env.META_ACCESS_TOKEN || !process.env.CRON_SECRET) return null;
    const r = await executer(ctx, "meta", { method: "GET", headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, query: {} });
    if (r.status >= 400) console.error("synchro Meta", r.status, new TextDecoder().decode(r.corps));
    return null;
  },
});
