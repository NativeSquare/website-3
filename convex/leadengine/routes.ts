import type { HttpRouter } from "convex/server";
import { internal } from "../_generated/api";
import { httpAction } from "../_generated/server";
import { NOMS } from "./noms";

/* Le prefixe /leadengine evite toute collision avec les routes du site. */
export function ajouterRoutesLeadEngine(http: HttpRouter) {
  for (const nom of NOMS) {
    const handler = httpAction(async (ctx, request) => {
      const entetes: Record<string, string> = {};
      request.headers.forEach((valeur, k) => {
        if (/^[a-z0-9-]+$/.test(k)) entetes[k] = valeur;
      });
      const r: { status: number; headers: Record<string, string>; corps: ArrayBuffer } = await ctx.runAction(
        internal.leadengine.serveur.appeler,
        {
          nom,
          method: request.method,
          headers: entetes,
          query: Object.fromEntries(new URL(request.url).searchParams),
          body: request.method === "GET" ? "" : await request.text(),
        },
      );
      return new Response(r.status === 204 || r.status === 304 ? null : r.corps, { status: r.status, headers: r.headers });
    });
    http.route({ path: `/leadengine/api/${nom}`, method: "GET", handler });
    http.route({ path: `/leadengine/api/${nom}`, method: "POST", handler });
  }
}
