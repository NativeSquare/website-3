import { readFile } from "node:fs/promises";
import path from "node:path";
import { proposition } from "../../../../../lib/propositions";
import { noter } from "../../../../../lib/propositions-suivi";

/* Les PDF ne sont pas dans /public : ils ne sortent que par ici, et chaque
   telechargement est note. `?preview=1` (nos relectures) ne note rien. */
export async function GET(
  requete: Request,
  { params }: { params: Promise<{ code: string; doc: string }> },
) {
  const { code, doc } = await params;
  const p = proposition(code);
  if (!p || (doc !== "summary" && doc !== "agreement")) return new Response(null, { status: 404 });

  const fichier = await readFile(
    path.join(process.cwd(), "documents", "proposals", p.cle, `${doc}.pdf`),
  );
  if (!new URL(requete.url).searchParams.has("preview")) await noter(requete, p.cle, doc);

  return new Response(new Uint8Array(fichier), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${p.fichiers[doc]}"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
