import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import type { auth } from "./auth";

/** Login, sign-up and logout from the browser. */
export const authClient = createAuthClient({ plugins: [inferAdditionalFields<typeof auth>()] });
