import { NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../../../../../convex/_generated/api";
import { accesRequete } from "../../../lib/interne";

/* La recherche de prospects de la page de reservation : les leads du formulaire dont
   le nom, l'e-mail ou le telephone contient `q` (les plus recents sans `q`). */
export async function GET(requete: Request) {
  if (!(await accesRequete(requete))) {
    return NextResponse.json({ erreur: "Access denied. Reload the page and enter the password." }, { status: 401 });
  }
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  const secret = process.env.MOTEUR_SECRET;
  if (!convexUrl || !secret) {
    return NextResponse.json({ erreur: "Setup error: the database settings are incomplete." }, { status: 500 });
  }

  const q = new URL(requete.url).searchParams.get("q") ?? "";
  const convex = new ConvexHttpClient(convexUrl);
  const prospects = await convex.query(api.leads.chercher, { secret, q: q.slice(0, 80) });
  return NextResponse.json({ prospects });
}
