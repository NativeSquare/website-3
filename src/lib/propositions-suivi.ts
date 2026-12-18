import { ConvexHttpClient } from "convex/browser";
import { api } from "../../convex/_generated/api";

/* Une ligne par evenement : un `visiteId` neuf a chaque fois, sinon la seconde
   ouverture ou le telechargement d'un meme navigateur serait ignore. Une base
   qui ne repond pas ne bloque jamais la page ni le fichier. */
export async function noter(
  requete: Request,
  cle: string,
  evenement: "open" | "summary" | "agreement",
) {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  const secret = process.env.MOTEUR_SECRET;
  if (!url || !secret) return;
  const visiteur = /(?:^|;\s*)ns_visiteur=([^;]+)/.exec(requete.headers.get("cookie") ?? "")?.[1];
  try {
    await new ConvexHttpClient(url).mutation(api.visites.enregistrer, {
      secret,
      visite: {
        visiteId: crypto.randomUUID(),
        visiteurId: visiteur ?? "inconnu",
        chemin: `/proposal-track/${cle}/${evenement}`,
        pays: requete.headers.get("x-vercel-ip-country") ?? undefined,
        agent: requete.headers.get("user-agent")?.slice(0, 300) ?? undefined,
      },
    });
  } catch (erreur) {
    console.error("[proposal] suivi impossible", erreur);
  }
}
