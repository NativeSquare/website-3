import { proposition } from "../../../../../lib/propositions";
import { noter } from "../../../../../lib/propositions-suivi";

/* Appelee par la page une fois affichee dans un vrai navigateur : un anti-spam
   qui ne fait que telecharger l'adresse ne compte pas comme une ouverture. */
export async function POST(requete: Request, { params }: { params: Promise<{ code: string }> }) {
  const p = proposition((await params).code);
  if (!p) return new Response(null, { status: 404 });
  // ?test : essai technique apres mise en ligne, range a part.
  await noter(requete, p.cle, new URL(requete.url).searchParams.has("test") ? "test" : "open");
  return new Response(null, { status: 204 });
}
