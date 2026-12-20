/* Les deux objets que les fonctions du template attendaient de Vercel. */
export type VercelRequest = {
  method: string;
  headers: Record<string, string | undefined>;
  query: Record<string, string | undefined>;
  body?: unknown;
};

export type VercelResponse = {
  status(code: number): VercelResponse;
  json(valeur: unknown): VercelResponse;
  send(corps: string | Uint8Array): VercelResponse;
  setHeader(nom: string, valeur: string): VercelResponse;
  end(corps?: string): VercelResponse;
};

export function reponse() {
  const sortie = { status: 200, headers: {} as Record<string, string>, corps: new Uint8Array() };
  const poser = (corps: string | Uint8Array) => {
    sortie.corps = typeof corps === "string" ? new TextEncoder().encode(corps) : new Uint8Array(corps);
  };
  const res: VercelResponse = {
    status(code) { sortie.status = code; return res; },
    json(valeur) {
      sortie.headers["content-type"] = "application/json; charset=utf-8";
      poser(JSON.stringify(valeur));
      return res;
    },
    send(corps) { poser(corps); return res; },
    setHeader(nom, valeur) { sortie.headers[nom.toLowerCase()] = valeur; return res; },
    end(corps) { if (corps) poser(corps); return res; },
  };
  return { res, sortie };
}
