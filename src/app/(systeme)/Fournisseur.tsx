"use client";

import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import { api } from "../../../convex/_generated/api";

const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

export function Connexion({ children }: { children: React.ReactNode }) {
  return (
    <ConvexAuthProvider client={convex} api={api.auth}>
      {children}
    </ConvexAuthProvider>
  );
}
