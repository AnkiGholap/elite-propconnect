import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { db } from "@/server/db";
import { appOrigin, trustedOrigins } from "@/lib/app-origin";
import { sendEmail } from "@/server/integrations/email";

const googleConfigured = !!process.env.GOOGLE_OAUTH_CLIENT_ID && !!process.env.GOOGLE_OAUTH_CLIENT_SECRET;

export const auth = betterAuth({
  appName: "ElitePropConnect",
  baseURL: appOrigin(),
  trustedOrigins: trustedOrigins(),
  secret: process.env.BETTER_AUTH_SECRET,
  telemetry: { enabled: false },
  database: prismaAdapter(db, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
    requireEmailVerification: process.env.APP_ENV === "production",
    sendResetPassword: async ({ user, url }) => {
      await sendEmail({ to: user.email, subject: "Reset your ElitePropConnect password", text: `Reset your password: ${url}\n\nIf you did not request this, ignore this email.` });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmail({ to: user.email, subject: "Verify your email", text: `Verify your email address: ${url}` });
    },
  },
  socialProviders: googleConfigured
    ? { google: { clientId: process.env.GOOGLE_OAUTH_CLIENT_ID!, clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET! } }
    : {},
  user: { additionalFields: { phone: { type: "string", required: false }, active: { type: "boolean", required: false, input: false } } },
  session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24, cookieCache: { enabled: false } },
  advanced: { useSecureCookies: process.env.NODE_ENV === "production", defaultCookieAttributes: { sameSite: "lax", httpOnly: true } },
  rateLimit: { enabled: true, window: 60, max: 30, storage: "database", modelName: "authRateLimit", customRules: { "/sign-in/email": { window: 60, max: 5 } } },
  plugins: [twoFactor({ issuer: "ElitePropConnect" }), nextCookies()],
});
export const googleEnabled = googleConfigured;
