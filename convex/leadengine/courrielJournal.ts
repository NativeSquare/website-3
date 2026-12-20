/* Remplace l'envoi Resend en developpement : voir convex/auth.ts. */
import { v } from "convex/values";
import { internalMutation } from "../_generated/server";

export const ecrire = internalMutation({
  args: {
    options: v.any(),
    from: v.string(),
    to: v.array(v.string()),
    subject: v.string(),
    text: v.string(),
  },
  returns: v.null(),
  handler: async (_ctx, { to, text }) => {
    console.log(`E-mail non envoye, pour ${to.join(", ")} :\n${text}`);
    return null;
  },
});
