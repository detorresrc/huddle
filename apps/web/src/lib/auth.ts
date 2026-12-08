import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { twoFactor } from "better-auth/plugins";
import { schema } from "@huddle/db";
import { db } from "./db";
import { sendMail, simpleEmail } from "./mailer";
import { canSignUp, SIGNUP_CLOSED_MESSAGE } from "./signup-policy";

export const auth = betterAuth({
  appName: "Huddle",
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
  emailVerification: {
    expiresIn: 60 * 60 * 24, // one day
    // Only used for email changes: the link goes to the new address, and the email changes when it's opened.
    // Sign-ups are not emailed (sendOnSignUp stays off).
    sendVerificationEmail: async ({ user, url }) => {
      const { text, html } = simpleEmail({
        heading: "Confirm your new email address",
        lines: [`Hi ${user.name},`, `Open this link to start using ${user.email} for your Huddle account. It works for 24 hours.`],
        buttonLabel: "Confirm email address",
        buttonUrl: url,
        footer: "If you didn't ask for this, ignore this email. Your account keeps its current address.",
      });
      await sendMail({ to: user.email, subject: "Confirm your new Huddle email address", text, html });
    },
  },
  user: {
    changeEmail: { enabled: true },
  },
  hooks: {
    // Invite-only sign-ups (see lib/signup-policy). The sign-up form sends the invite page it
    // came from as callbackURL; it is checked against the database here, not trusted.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-up/email") return;
      const body = (ctx.body ?? {}) as { email?: unknown; callbackURL?: unknown };
      const email = typeof body.email === "string" ? body.email : "";
      const from = typeof body.callbackURL === "string" ? body.callbackURL : null;
      if (!(await canSignUp(email, from))) throw new APIError("FORBIDDEN", { message: SIGNUP_CLOSED_MESSAGE });
    }),
  },
  plugins: [
    // Authenticator-app codes (TOTP) with backup codes. A code must be confirmed before 2FA turns on.
    twoFactor({ issuer: "Huddle" }),
    // Must be last: lets server actions set the session cookie.
    nextCookies(),
  ],
});
