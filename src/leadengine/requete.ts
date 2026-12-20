/* Les requetes a la Supabase (`from('x').select().eq()`), executees par la
   fonction fournie : le serveur passe par les fonctions internes de Convex, le
   navigateur par les fonctions publiques qui verifient les droits. */

export type Executeur = {
  lire(args: { table: string; filtres: any[]; tris: any[]; debut: number; limite: number | null; avecClient: boolean }): Promise<{ lignes: any[]; total: number }>;
  ecrire(args: { table: string; op: "insert" | "update" | "upsert" | "delete"; valeurs: any; filtres: any[]; conflit: string | null; ignorerDoublons: boolean }): Promise<any[]>;
};

export type Erreur = { message: string; code?: string };
type Resultat<D = any> = { data: D | null; error: Erreur | null; count: number | null };

export function erreur(e: unknown): Erreur {
  const data = (e as { data?: unknown }).data;
  if (data && typeof data === "object") return data as Erreur;
  return { message: typeof data === "string" ? data : (e as Error).message };
}

/* Comme le client Supabase sans types : une liste par defaut, un objet apres
   single() ou maybeSingle(). */
export class Requete<D = any[]> implements PromiseLike<Resultat<D>> {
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

  constructor(private table: string, private executeur: Executeur) {}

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
        const r = await this.executeur.lire({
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
        lignes = await this.executeur.ecrire({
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
