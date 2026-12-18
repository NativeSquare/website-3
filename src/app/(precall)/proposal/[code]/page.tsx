import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { proposition } from "../../../../lib/propositions";
import Telecharger from "./Telecharger";
import "./proposal.css";

/* La proposition envoyee apres le call de vente. Les pages sont des images du
   PDF (lisibles sur telephone), produites depuis atlas/agence/propositions. */

export const metadata: Metadata = {
  title: "Your plan · NativeSquare",
  robots: { index: false, follow: false },
};

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ preview?: string }>;
}) {
  const { code } = await params;
  const p = proposition(code);
  if (!p) notFound();

  return (
    <div className="prop">
      <article>
        <Telecharger code={code} apercu={(await searchParams).preview !== undefined} />
        {Array.from({ length: p.pages }, (_, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={`/proposal/${code}/${i + 1}.png`} alt={`${p.prenom}, your plan, page ${i + 1}`} />
        ))}
        <p>
          A question? Text us or call us at <a href="tel:+12187724594">(218) 772-4594</a>, or{" "}
          <a href="https://cal.com/nativesquare-office-orlgbk/discovery-call">pick a time to talk</a>.
        </p>
      </article>
    </div>
  );
}
