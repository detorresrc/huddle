import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  // The sign-in form handles the second step itself, so no automatic redirect.
  plugins: [twoFactorClient()],
});
