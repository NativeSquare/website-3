import type { Metadata } from "next";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../../../../../convex/_generated/api";
import { acces } from "../../../lib/interne";
import { PROPOSITIONS } from "../../../../lib/propositions";
import Entrer from "../booker/Entrer";

/* Qui a ouvert sa proposition et telecharge les fichiers. Lit les 2 000
   dernieres visites : assez pour les semaines qui suivent un envoi. */

export const metadata: Metadata = {
  title: "Proposals · interne",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const LIBELLES: Record<string, string> = {
  open: "Page ouverte",
  summary: "PDF téléchargé",
  test: "Essai technique (pas le prospect)",
};

export default async function ProposalsPage() {
  if (!(await acces())) return <Entrer />;
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) return <p>Base non branchée.</p>;
  const visites = await new ConvexHttpClient(url).query(api.visites.dernieres, { limite: 2000 });
  const heure = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <div style={{ maxWidth: 720, margin: "0 auto", padding: "96px 20px", lineHeight: 1.6 }}>
      {Object.entries(PROPOSITIONS).map(([code, p]) => {
        const lignes = visites.filter((v) => v.chemin.startsWith(`/proposal-track/${p.cle}/`));
        return (
          <section key={code}>
            <h1 style={{ fontSize: 28 }}>{p.prenom}</h1>
            <p>
              <a href={`/proposal/${code}?preview=1`}>Voir la page sans être compté</a>
            </p>
            {lignes.length === 0 ? (
              <p>Rien pour l&rsquo;instant.</p>
            ) : (
              <ul>
                {lignes.map((v) => (
                  <li key={v._id}>
                    {heure.format(v._creationTime)} (Paris) : <b>{LIBELLES[v.chemin.split("/").pop() ?? ""]}</b>
                    {v.pays ? ` · depuis ${v.pays}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
