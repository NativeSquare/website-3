/* Le client Supabase du template, cote navigateur, sur Convex. Les ecrans
   gardent leurs requetes ; les droits sont verifies dans convex/leadengine/client.ts.
   Racine.tsx fournit le client Convex et la session. */
import type { ConvexReactClient } from 'convex/react';
import { api } from '../../../../convex/_generated/api';
import { erreur, Requete, type Executeur } from '../../requete';

type Session = { access_token: string; user: { id: string; email?: string } } | null;
type Pont = { convex: ConvexReactClient; session: Session; envoyerLien(email: string): Promise<boolean>; deconnecter(): Promise<void> };

let pont: Pont;
const ecouteurs = new Set<() => void>();
export const brancher = (p: Pont) => { pont = p; };
export const sessionChangee = () => ecouteurs.forEach((f) => f());

/* Les ecrans creent leurs lignes avec un identifiant provisoire (uuid) ; la
   base en donne un autre. On retient la correspondance pour les ecritures qui
   suivent et pour l'adresse ?lead=. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const attendus = new Map<string, Promise<string>>();
const reels = new Map<string, string>();
export const idReel = (id: string | null) => (id ? reels.get(id) ?? id : id);

async function traduire(v: any): Promise<any> {
  if (typeof v === 'string') return attendus.get(v) ?? v;
  if (Array.isArray(v)) return Promise.all(v.map(traduire));
  if (v && typeof v === 'object') return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await traduire(x)])));
  return v;
}

const executeur: Executeur = {
  lire: async (args) => pont.convex.query(api.leadengine.client.lire, await traduire(args)),
  ecrire: async (args) => {
    const lignes: any[] = args.op === 'insert' || args.op === 'upsert' ? [args.valeurs].flat() : [];
    const nouveaux = lignes.flatMap((l, i) => (UUID.test(l?.id ?? '') && !attendus.has(l.id) ? [{ i, id: l.id as string }] : []));
    /* Les identifiants provisoires des nouvelles lignes partent tels quels (la base les ignore). */
    const envoi = await traduire(args);
    const suite = pont.convex.mutation(api.leadengine.client.ecrire, envoi);
    for (const n of nouveaux) {
      attendus.set(n.id, suite.then((r: any[]) => {
        const reel = r.length === lignes.length ? (r[n.i].id as string) : n.id;
        reels.set(n.id, reel);
        return reel;
      }, () => { attendus.delete(n.id); return n.id; }));
    }
    return suite;
  },
};

type Abonnement = { table: string; compte: string | null; cb: () => void };
function canal() {
  const abonnes: Abonnement[] = [];
  let arret: (() => void) | null = null;
  const ch = {
    on(_type: string, o: { event?: string; schema?: string; table: string; filter?: string }, cb: () => void) {
      abonnes.push({ table: o.table, compte: o.filter?.split('=eq.')[1] ?? null, cb });
      return ch;
    },
    subscribe() {
      const veille = pont.convex.watchQuery(api.leadengine.client.changements, {});
      const photo = () => {
        const r = veille.localQueryResult();
        return r && new Map(r.map((l) => [`${l.compte}|${l.table}`, l]));
      };
      let avant = photo();
      arret = veille.onUpdate(() => {
        const apres = photo();
        if (!apres) return;
        if (avant) {
          const appels = new Set<() => void>();
          for (const [cle, l] of apres) {
            if (avant.get(cle)?.n === l.n) continue;
            const memeTable = abonnes.filter((a) => a.table === l.table);
            const filtres = memeTable.filter((a) => a.compte);
            for (const a of filtres.length ? filtres.filter((x) => x.compte === l.compte) : memeTable) appels.add(a.cb);
          }
          appels.forEach((f) => f());
        }
        avant = apres;
      });
      return ch;
    },
    async unsubscribe() { arret?.(); arret = null; },
  };
  return ch;
}

export function supabase() {
  return {
    from: (table: string) => new Requete(table, executeur),
    channel: (_nom: string) => canal(),
    auth: {
      getSession: async () => ({ data: { session: pont.session } }),
      async signInWithOtp({ email }: { email: string; options?: unknown }) {
        try {
          const ok = await pont.envoyerLien(email);
          return { error: ok ? null : { message: 'That did not work. Try again in a few minutes.' } };
        } catch (e) {
          return { error: erreur(e) };
        }
      },
      signOut: () => pont.deconnecter(),
      onAuthStateChange(cb: () => void) {
        ecouteurs.add(cb);
        return { data: { subscription: { unsubscribe: () => { ecouteurs.delete(cb); } } } };
      },
    },
  };
}
