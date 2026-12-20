/* Les lectures et ecritures du serveur LeadEngine.

   Le serveur du template (src/leadengine/server) parle a la base comme a
   Supabase ; src/leadengine/server/supabase.ts traduit chaque requete en un
   appel a `lire` ou `ecrire`. Ici vivent les regles que Postgres tenait :
   valeurs par defaut, unicite, cascades, updated_at. */
import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "../_generated/server";
import schema from "../schema";

type Ligne = Record<string, any>;
export type Filtre = { col: string; op: string; val?: any };

const TABLES: Record<string, string> = {
  accounts: "leAccounts",
  account_settings: "leAccountSettings",
  account_secrets: "leAccountSecrets",
  account_notes: "leAccountNotes",
  account_pages: "leAccountPages",
  team_members: "leTeamMembers",
  invites: "leInvites",
  push_subscriptions: "lePushSubscriptions",
  onboarding_template: "leOnboardingTemplate",
  onboarding_steps: "leOnboardingSteps",
  leads: "leLeads",
  notes: "leNotes",
  bookings: "leBookings",
  members: "leMembers",
  services: "leServices",
  meta_campaigns: "leMetaCampaigns",
  meta_adsets: "leMetaAdsets",
  ads: "leAds",
  ad_insights_daily: "leAdInsightsDaily",
  campaigns: "leCampaigns",
  creatives: "leCreatives",
  ad_variations: "leAdVariations",
  templates: "leTemplates",
  stripe_events: "leStripeEvents",
  payments: "lePayments",
  payments_unmatched: "lePaymentsUnmatched",
  prospects: "leProspects",
  prospect_notes: "leProspectNotes",
  platform_settings: "lePlatformSettings",
  sops: "leSops",
  audit_log: "leAuditLog",
  change_log: "leChangeLog",
  snoozes: "leSnoozes",
};

/* Tables dont l'identifiant vient d'ailleurs (Meta, Stripe) : `id` designe ce champ. */
const CLE_EXTERNE: Record<string, string> = {
  ads: "meta_id",
  meta_campaigns: "meta_id",
  meta_adsets: "meta_id",
  services: "slug",
  stripe_events: "event_id",
};

/* Colonnes uniques ; la premiere sert de cible a `upsert` sans onConflict. */
const UNIQUES: Record<string, string[][]> = {
  accounts: [["slug"], ["onboarding_token"], ["webhook_secret"], ["review_token"]],
  account_settings: [["account_id"]],
  account_secrets: [["account_id"]],
  invites: [["token"]],
  push_subscriptions: [["endpoint"]],
  onboarding_template: [["key"]],
  onboarding_steps: [["account_id", "key"]],
  ads: [["meta_id"]],
  meta_campaigns: [["meta_id"]],
  meta_adsets: [["meta_id"]],
  services: [["account_id", "slug"]],
  ad_insights_daily: [["ad_id", "date"]],
  campaigns: [["account_id", "slug"]],
  creatives: [["account_id", "drive_file_id"]],
  stripe_events: [["event_id"]],
  payments: [["stripe_ref"]],
  payments_unmatched: [["stripe_ref"]],
  prospects: [["ghl_opportunity_id"]],
  platform_settings: [["key"]],
  snoozes: [["user_id", "item_key"]],
};

const maintenant = () => new Date().toISOString();
function jeton(octets: number) {
  return Array.from(crypto.getRandomValues(new Uint8Array(octets)), (o) => o.toString(16).padStart(2, "0")).join("");
}

/* Les `default` du SQL d'origine. Une fonction est appelee a chaque insertion. */
const DEFAUTS: Record<string, Record<string, unknown>> = {
  accounts: {
    status: "onboarding", brand: {}, profile: {}, meta: {}, drive: {}, billing: {}, launch: {}, ghl: {},
    onboarding_token: () => jeton(12), webhook_secret: () => jeton(16), review_token: () => jeton(16),
    mrr_gbp: 0, is_demo: false, is_test: false, created_at: maintenant, updated_at: maintenant,
  },
  account_settings: { whatsapp_number: "", notify_new_lead: true, notify_booking_reminder: true, notify_no_show: true, reminder_minutes: 60 },
  account_secrets: { updated_at: maintenant },
  account_notes: { kind: "note", pinned: false, created_at: maintenant },
  account_pages: { kind: "test-drive", status: "draft", created_at: maintenant, updated_at: maintenant },
  team_members: { role: "coach", colour: "#0ea5e9", active: true, created_at: maintenant },
  invites: { role: "owner", token: () => jeton(12), created_at: maintenant },
  push_subscriptions: { created_at: maintenant },
  onboarding_template: { side: "team", sort: 0, active: true, updated_at: maintenant },
  onboarding_steps: { side: "client", sort: 0, status: "todo", data: {} },
  leads: { source: "other", status: "new", value_gbp: 142, created_at: maintenant, updated_at: maintenant },
  notes: { kind: "note", created_at: maintenant },
  bookings: { type: "free_class", duration_min: 60, status: "scheduled", created_at: maintenant },
  members: { plan_id: "full", mrr_gbp: 0, one_off_gbp: 0, status: "active", source: "walk_in", visits_30d: 0, started_at: maintenant, created_at: maintenant },
  services: { kind: "membership", monthly: 0, one_off: 0, sort: 0, created_at: maintenant },
  meta_campaigns: { status: "paused", updated_at: maintenant },
  meta_adsets: { status: "paused", updated_at: maintenant },
  ads: { campaign: "", adset: "", status: "active", objective: "leads", swatch: "#0540f2", hook: "", started_at: maintenant, updated_at: maintenant },
  ad_insights_daily: { spend: 0, impressions: 0, clicks: 0, leads: 0, extra: {} },
  campaigns: { is_primary: false, status: "in_build", addons: [], launch: {}, created_at: maintenant, updated_at: maintenant },
  creatives: { drive_folder: "output", status: "draft", meta: {}, created_at: maintenant, updated_at: maintenant },
  ad_variations: { status: "draft", created_at: maintenant, updated_at: maintenant },
  templates: { tags: [], status: "active", spec: {}, created_at: maintenant, updated_at: maintenant },
  stripe_events: { received_at: maintenant },
  payments: { kind: "subscription", status: "paid", currency: "usd", method: "stripe", paid_at: maintenant, created_at: maintenant },
  payments_unmatched: { currency: "usd", refunded: false, created_at: maintenant },
  prospects: { source: "manual", status: "new", value_gbp: 0, created_at: maintenant, updated_at: maintenant },
  prospect_notes: { kind: "note", created_at: maintenant },
  platform_settings: { updated_at: maintenant },
  sops: { category: "General", created_at: maintenant, updated_at: maintenant },
  audit_log: { at: maintenant },
  change_log: { created_at: maintenant },
};

/* `on delete cascade` puis `on delete set null`, par table supprimee. */
const DU_CLIENT = [
  "account_settings", "account_secrets", "account_notes", "account_pages", "team_members", "invites",
  "push_subscriptions", "onboarding_steps", "leads", "notes", "bookings", "members", "services",
  "meta_campaigns", "meta_adsets", "ads", "ad_insights_daily", "campaigns", "creatives",
  "ad_variations", "payments", "audit_log", "change_log",
];
const CASCADES: Record<string, Array<[table: string, colonne: string, action: "supprimer" | "vider"]>> = {
  accounts: [
    ...DU_CLIENT.map((t) => [t, "account_id", "supprimer"] as [string, string, "supprimer"]),
    ["stripe_events", "account_id", "vider"],
    ["prospects", "account_id", "vider"],
    ["templates", "from_account_id", "vider"],
  ],
  leads: [["notes", "lead_id", "supprimer"], ["bookings", "lead_id", "supprimer"], ["members", "lead_id", "vider"]],
  campaigns: [["creatives", "campaign_id", "vider"], ["leads", "campaign_id", "vider"], ["ad_variations", "campaign_id", "vider"], ["templates", "from_campaign_id", "vider"]],
  creatives: [["ad_variations", "parent_creative_id", "vider"], ["templates", "from_creative_id", "vider"]],
  templates: [["campaigns", "template_id", "vider"], ["creatives", "template_id", "vider"]],
  prospects: [["prospect_notes", "prospect_id", "supprimer"]],
  team_members: [["push_subscriptions", "team_member_id", "supprimer"]],
};

function nomConvex(table: string): any {
  const nom = TABLES[table];
  if (!nom) throw new ConvexError(`relation "${table}" does not exist`);
  return nom;
}

const colonne = (table: string, col: string) => (col === "id" ? (CLE_EXTERNE[table] ?? "_id") : col);

/** La ligne telle que le serveur l'attend : `id`, sans les champs Convex. */
function versLigne(table: string, doc: Ligne): Ligne {
  const { _id, _creationTime, ...reste } = doc;
  const cle = CLE_EXTERNE[table];
  if (!cle) return { id: _id, ...reste };
  return { id: reste[cle], ...reste };
}

/** `launch->campaign->>campaign_id` */
function valeur(doc: Ligne, col: string): any {
  if (!col.includes("->")) return doc[col];
  return col.split(/->>?/).reduce((o: any, k) => (o == null ? o : o[k]), doc);
}

function contient(cible: any, partie: any): boolean {
  if (Array.isArray(partie)) return Array.isArray(cible) && partie.every((p) => cible.some((c) => contient(c, p)));
  if (partie && typeof partie === "object") return !!cible && typeof cible === "object" && Object.entries(partie).every(([k, p]) => contient(cible[k], p));
  return cible === partie;
}

function motif(modele: string, insensible: boolean) {
  const source = modele.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".");
  return new RegExp(`^${source}$`, insensible ? "i" : "");
}

function passe(table: string, doc: Ligne, f: Filtre): boolean {
  if (f.op === "or") return String(f.val).split(",").some((c) => passeTexte(table, doc, c));
  const x = valeur(doc, colonne(table, f.col));
  const absent = x === undefined || x === null;
  switch (f.op) {
    case "eq": return !absent && x === f.val;
    case "neq": return !absent && x !== f.val;
    case "is": return f.val === null ? absent : x === f.val;
    case "notnull": return !absent;
    case "in": return !absent && (f.val as any[]).includes(x);
    case "gt": return !absent && x > f.val;
    case "gte": return !absent && x >= f.val;
    case "lt": return !absent && x < f.val;
    case "lte": return !absent && x <= f.val;
    case "like": return !absent && motif(f.val, false).test(String(x));
    case "ilike": return !absent && motif(f.val, true).test(String(x));
    case "contains": return !absent && contient(x, f.val);
    default: throw new ConvexError(`Operateur inconnu : ${f.op}`);
  }
}

/** Une clause de `.or()` : `colonne.operateur.valeur`. */
function passeTexte(table: string, doc: Ligne, clause: string) {
  const [col, op, ...reste] = clause.split(".");
  if (op === "not" && reste.join(".") === "is.null") return passe(table, doc, { col, op: "notnull" });
  const val = reste.join(".");
  return passe(table, doc, { col, op, val: op === "is" && val === "null" ? null : val });
}

/** Les documents qui passent les filtres, en s'appuyant sur un index quand il y en a un. */
export async function chercher(ctx: QueryCtx, table: string, filtres: Filtre[]): Promise<Ligne[]> {
  const nom = nomConvex(table);
  const egal = new Map(filtres.filter((f) => f.op === "eq").map((f) => [colonne(table, f.col), f.val]));

  let docs: Ligne[];
  const parId = egal.has("_id") ? [egal.get("_id")] : filtres.find((f) => f.op === "in" && colonne(table, f.col) === "_id")?.val;
  if (parId) {
    docs = [];
    for (const brut of parId as unknown[]) {
      const id = typeof brut === "string" ? ctx.db.normalizeId(nom, brut) : null;
      const doc = id ? await ctx.db.get(id) : null;
      if (doc) docs.push(doc);
    }
  } else {
    const index: Array<{ indexDescriptor: string; fields: string[] }> = (schema.tables as any)[nom][" indexes"]();
    let meilleur: { nom: string; champs: string[] } | null = null;
    for (const i of index) {
      const champs: string[] = [];
      for (const champ of i.fields) {
        const val = egal.get(champ);
        if (val === undefined || val === null) break;
        champs.push(champ);
      }
      if (champs.length > (meilleur?.champs.length ?? 0)) meilleur = { nom: i.indexDescriptor, champs };
    }
    docs = meilleur
      ? await (ctx.db.query(nom) as any)
          .withIndex(meilleur.nom, (q: any) => meilleur.champs.reduce((r, c) => r.eq(c, egal.get(c)), q))
          .collect()
      : await ctx.db.query(nom).collect();
  }
  return docs.filter((d) => filtres.every((f) => passe(table, d, f)));
}

type Tri = { col: string; asc: boolean; nullsFirst?: boolean };

function trier(table: string, docs: Ligne[], tris: Tri[]) {
  return docs.sort((a, b) => {
    for (const t of tris) {
      const col = colonne(table, t.col);
      const x = valeur(a, col), y = valeur(b, col);
      if (x === y) continue;
      const nulsDevant = t.nullsFirst ?? !t.asc;
      if (x === undefined || x === null) return nulsDevant ? -1 : 1;
      if (y === undefined || y === null) return nulsDevant ? 1 : -1;
      return (x < y ? -1 : 1) * (t.asc ? 1 : -1);
    }
    return 0;
  });
}

export type Garde = (doc: Ligne) => boolean;

export const argsLire = {
  table: v.string(),
  filtres: v.array(v.any()),
  tris: v.array(v.any()),
  debut: v.number(),
  limite: v.union(v.number(), v.null()),
  avecClient: v.boolean(),
};
type ArgsLire = { table: string; filtres: Filtre[]; tris: Tri[]; debut: number; limite: number | null; avecClient: boolean };

export async function lireLignes(ctx: QueryCtx, { table, filtres, tris, debut, limite, avecClient }: ArgsLire, garde?: Garde) {
  let docs = await chercher(ctx, table, filtres);
  if (garde) docs = docs.filter(garde);
  trier(table, docs, tris);
  const lignes = docs.slice(debut, limite === null ? undefined : debut + limite).map((d) => versLigne(table, d));
  /* `select('*, accounts!inner(...)')` */
  if (avecClient) {
    for (const l of lignes) {
      const id = l.account_id ?? l.from_account_id;
      const compte = id ? await ctx.db.get(id as any) : null;
      l.accounts = compte ? versLigne("accounts", compte) : null;
    }
  }
  return { lignes, total: docs.length };
}

export const lire = internalQuery({ args: argsLire, handler: async (ctx, args) => await lireLignes(ctx, args) });

/* Un compteur par table et par client : les ecrans s'y abonnent pour se
   rafraichir sans relire les tables. */
export async function signaler(ctx: MutationCtx, table: string, doc: Ligne) {
  const compte: string = String((table === "accounts" ? doc._id : doc.account_id) ?? "");
  const ligne = await ctx.db
    .query("leVersions")
    .withIndex("by_compte_table", (q) => q.eq("compte", compte).eq("table", table))
    .first();
  if (ligne) await ctx.db.patch(ligne._id, { n: ligne.n + 1 });
  else await ctx.db.insert("leVersions", { compte, table, n: 1 });
}

/** Colonnes du serveur vers champs Convex, sans les `undefined`. */
function champs(table: string, valeurs: Ligne): Ligne {
  const propre: Ligne = JSON.parse(JSON.stringify(valeurs));
  delete propre._id;
  delete propre._creationTime;
  if ("id" in propre) {
    const cle = CLE_EXTERNE[table];
    if (cle) propre[cle] = propre.id;
    delete propre.id;
  }
  if (table === "team_members" || table === "invites") {
    if (typeof propre.email === "string") propre.email = propre.email.trim().toLowerCase();
  }
  return propre;
}

async function doublon(ctx: MutationCtx, table: string, doc: Ligne, colonnes: string[]) {
  if (colonnes.some((c) => doc[c] === undefined || doc[c] === null)) return null;
  const trouves = await chercher(ctx, table, colonnes.map((c) => ({ col: c, op: "eq", val: doc[c] })));
  return trouves[0] ?? null;
}

async function verifierUnicite(ctx: MutationCtx, table: string, doc: Ligne, sauf?: string) {
  for (const colonnes of UNIQUES[table] ?? []) {
    const autre = await doublon(ctx, table, doc, colonnes);
    if (autre && autre._id !== sauf) {
      throw new ConvexError({ code: "23505", message: `duplicate key value violates unique constraint "${table}_${colonnes.join("_")}"` });
    }
  }
}

async function inserer(ctx: MutationCtx, table: string, valeurs: Ligne) {
  const doc = champs(table, valeurs);
  for (const [col, defaut] of Object.entries(DEFAUTS[table] ?? {})) {
    if (doc[col] === undefined || doc[col] === null) doc[col] = typeof defaut === "function" ? defaut() : defaut;
  }
  await verifierUnicite(ctx, table, doc);
  const id = await ctx.db.insert(nomConvex(table), doc as any);
  const cree = (await ctx.db.get(id)) as Ligne;
  await signaler(ctx, table, cree);
  return cree;
}

async function modifier(ctx: MutationCtx, table: string, ancien: Ligne, valeurs: Ligne) {
  const patch = champs(table, valeurs);
  if (DEFAUTS[table]?.updated_at && patch.updated_at === undefined) patch.updated_at = maintenant();
  await verifierUnicite(ctx, table, { ...ancien, ...patch }, ancien._id);
  await ctx.db.patch(ancien._id as any, patch as any);
  const neuf = (await ctx.db.get(ancien._id as any)) as Ligne;
  await signaler(ctx, table, neuf);
  return neuf;
}

async function supprimer(ctx: MutationCtx, table: string, doc: Ligne) {
  if (!(await ctx.db.get(doc._id as any))) return;
  const id = CLE_EXTERNE[table] ? doc[CLE_EXTERNE[table]] : doc._id;
  for (const [fille, col, action] of CASCADES[table] ?? []) {
    for (const d of await chercher(ctx, fille, [{ col, op: "eq", val: id }])) {
      if (action === "supprimer") await supprimer(ctx, fille, d);
      else await ctx.db.patch(d._id as any, { [col]: null } as any);
    }
  }
  await ctx.db.delete(doc._id as any);
  await signaler(ctx, table, doc);
}

export const argsEcrire = {
  table: v.string(),
  op: v.union(v.literal("insert"), v.literal("update"), v.literal("upsert"), v.literal("delete")),
  valeurs: v.any(),
  filtres: v.array(v.any()),
  conflit: v.union(v.string(), v.null()),
  ignorerDoublons: v.boolean(),
};
type ArgsEcrire = { table: string; op: "insert" | "update" | "upsert" | "delete"; valeurs: any; filtres: Filtre[]; conflit: string | null; ignorerDoublons: boolean };

/** `verifier` leve une erreur si la personne n'a pas le droit de toucher cette
 *  ligne ; la transaction entiere est alors annulee. */
export async function ecrireLignes(ctx: MutationCtx, { table, op, valeurs, filtres, conflit, ignorerDoublons }: ArgsEcrire, verifier?: (doc: Ligne) => void) {
  const sortie: Ligne[] = [];
  const liste: Ligne[] = Array.isArray(valeurs) ? valeurs : [valeurs ?? {}];
  const creer = async (val: Ligne) => {
    const doc = await inserer(ctx, table, val);
    verifier?.(doc);
    return doc;
  };
  const changer = async (ancien: Ligne, val: Ligne) => {
    verifier?.(ancien);
    const doc = await modifier(ctx, table, ancien, val);
    verifier?.(doc);
    return doc;
  };
  if (op === "insert") {
    for (const val of liste) sortie.push(await creer(val));
  } else if (op === "upsert") {
    const colonnes = conflit ? conflit.split(",").map((c) => colonne(table, c.trim())) : (UNIQUES[table]?.[0] ?? ["_id"]);
    for (const val of liste) {
      /* `upsert` d'une ligne existante : son `id` la designe. */
      const parId = !conflit && !CLE_EXTERNE[table] && typeof val.id === "string" ? ctx.db.normalizeId(nomConvex(table), val.id) : null;
      const ancien = (parId ? ((await ctx.db.get(parId)) as Ligne | null) : null) ?? (await doublon(ctx, table, champs(table, val), colonnes));
      if (!ancien) sortie.push(await creer(val));
      else if (!ignorerDoublons) sortie.push(await changer(ancien, val));
    }
  } else {
    for (const ancien of await chercher(ctx, table, filtres)) {
      if (op === "update") sortie.push(await changer(ancien, liste[0]));
      else {
        verifier?.(ancien);
        await supprimer(ctx, table, ancien);
        sortie.push(ancien);
      }
    }
  }
  return sortie.map((d) => versLigne(table, d));
}

export const ecrire = internalMutation({ args: argsEcrire, handler: async (ctx, args) => await ecrireLignes(ctx, args) });

/** Les deux fonctions SQL : fusion superficielle du `launch` d'un client ou d'une campagne. */
export const fusionnerLaunch = internalMutation({
  args: { fonction: v.union(v.literal("launch_merge"), v.literal("campaign_launch_merge")), id: v.string(), patch: v.any() },
  handler: async (ctx, { fonction, id, patch }) => {
    if (fonction === "launch_merge") {
      const cle = ctx.db.normalizeId("leAccounts", id);
      const compte = cle ? await ctx.db.get(cle) : null;
      if (!compte) return null;
      const launch = { ...(compte.launch ?? {}), ...patch };
      await ctx.db.patch(compte._id, { launch, updated_at: maintenant() });
      await signaler(ctx, "accounts", compte);
      return launch;
    }
    const cle = ctx.db.normalizeId("leCampaigns", id);
    const campagne = cle ? await ctx.db.get(cle) : null;
    if (!campagne) throw new ConvexError(`campaign not found: ${id}`);
    const launch = { ...(campagne.launch ?? {}), ...patch };
    await ctx.db.patch(campagne._id, { launch, updated_at: maintenant() });
    await signaler(ctx, "campaigns", campagne);
    if (campagne.is_primary) {
      const compte = await ctx.db.get(campagne.account_id);
      if (compte) await ctx.db.patch(compte._id, { launch: { ...(compte.launch ?? {}), ...patch }, updated_at: maintenant() });
    }
    return launch;
  },
});
