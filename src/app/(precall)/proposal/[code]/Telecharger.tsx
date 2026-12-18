"use client";

import { useEffect } from "react";

/* Note l'ouverture, et pose les deux boutons de telechargement. `apercu` :
   nos relectures (?preview=1), qui ne comptent pas. */
export default function Telecharger({ code, apercu }: { code: string; apercu: boolean }) {
  useEffect(() => {
    if (apercu) return;
    void fetch(`/api/proposal/${code}/open`, { method: "POST", keepalive: true }).catch(() => {});
  }, [code, apercu]);

  const suffixe = apercu ? "?preview=1" : "";
  return (
    <div className="prop-dl">
      <a href={`/api/proposal/${code}/summary${suffixe}`}>Download this summary (PDF)</a>
      <a className="alt" href={`/api/proposal/${code}/agreement${suffixe}`}>
        Download the service agreement (PDF)
      </a>
    </div>
  );
}
