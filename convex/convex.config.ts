import { defineApp } from "convex/server";
import auth from "@convex-dev/auth/convex.config.js";
import authEmail from "@convex-dev/auth/components/email/convex.config.js";
import resend from "@convex-dev/resend/convex.config.js";

/* Connexion par lien e-mail du systeme client (convex/auth.ts). */
const app = defineApp();
app.use(auth);
app.use(authEmail);
app.use(resend);

export default app;
