import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { schema } from "@huddle/db";
import { db } from "./db";
import { sendMail, simpleEmail } from "./mailer";

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    resetPasswordTokenExpiresIn: 60 * 60, // one hour
    // A reset signs the account out everywhere, in case the old password leaked.
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      const { text, html } = simpleEmail({
        heading: "Reset your Huddle password",
        lines: [`Hi ${user.name},`, "Someone asked to reset the password for this account. The link works for one hour."],
        buttonLabel: "Choose a new password",
        buttonUrl: url,
        footer: "If you didn't ask for this, ignore this email. Your password stays the same.",
      });
      await sendMail({ to: user.email, subject: "Reset your Huddle password", text, html });
    },
  },
  // Must be last: lets server actions set the session cookie.
  plugins: [nextCookies()],
});
