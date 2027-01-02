import "server-only";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { emailOTP } from "better-auth/plugins";
import { nextCookies } from "better-auth/next-js";
import { prisma } from "@/lib/prisma";
import { getAuthEnv } from "@/lib/env";
import { EmailDeliveryError, sendOtpEmail } from "@/lib/email";
import { getAuthIntentFromHeaders } from "@/lib/auth-intent";

const env = getAuthEnv();

const socialProviders: Parameters<typeof betterAuth>[0]["socialProviders"] = {};

if (env.googleClientId && env.googleClientSecret) {
  socialProviders.google = {
    clientId: env.googleClientId,
    clientSecret: env.googleClientSecret,
    prompt: "select_account",
    disableImplicitSignUp: true,
  };
}

if (env.githubClientId && env.githubClientSecret) {
  socialProviders.github = {
    clientId: env.githubClientId,
    clientSecret: env.githubClientSecret,
    scope: ["read:user", "user:email"],
    disableImplicitSignUp: true,
  };
}

export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24; // 24 hours

export const auth = betterAuth({
  appName: "PATCH",
  secret: env.betterAuthSecret,
  baseURL: env.betterAuthUrl,
  basePath: "/api/auth",
  trustedOrigins: [env.betterAuthUrl],

  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),

  emailAndPassword: {
    enabled: false,
  },

  socialProviders,

  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ["google", "github"],
      allowDifferentEmails: false,
    },
  },

  user: {
    additionalFields: {
      username: {
        type: "string",
        required: false,
        input: false,
      },
      primaryUseCase: {
        type: "string",
        required: false,
        input: false,
      },
      onboardingCompleted: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
    },
  },

  session: {
    expiresIn: SESSION_MAX_AGE_SECONDS, // hard 24-hour expiry
    disableSessionRefresh: true, // do not extend session on activity
    cookieCache: {
      enabled: true,
      maxAge: 60 * 5, // 5 minutes
    },
  },

  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
    storage: "database",
    customRules: {
      "/email-otp/send-verification-otp": {
        window: 60,
        max: 3,
      },
      "/sign-in/email-otp": {
        window: 60,
        max: 10,
      },
    },
  },

  advanced: {
    useSecureCookies: env.isProduction,
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      secure: env.isProduction,
    },
    database: {
      generateId: "uuid",
    },
  },

  onAPIError: {
    errorURL: "/login",
  },

  databaseHooks: {
    user: {
      create: {
        before: async (_user, context) => {
          const requestHeaders = context?.headers ?? context?.request?.headers;
          const intent = getAuthIntentFromHeaders(
            requestHeaders,
            env.betterAuthSecret
          );

          if (intent !== "signup") {
            throw new APIError("FORBIDDEN", {
              code: "ACCOUNT_NOT_FOUND",
              message: "No account found. Please sign up first.",
            });
          }
        },
      },
    },
  },

  plugins: [
    emailOTP({
      otpLength: 6,
      expiresIn: 300, // 5 minutes
      allowedAttempts: 5,
      storeOTP: "hashed",
      resendStrategy: "rotate",
      rateLimit: {
        window: 60,
        max: 3,
      },
      async sendVerificationOTP({ email, otp, type }) {
        try {
          await sendOtpEmail({ email, otp, type });
        } catch (err) {
          if (err instanceof EmailDeliveryError) {
            throw new APIError("BAD_GATEWAY", {
              message: err.message,
              code: err.code,
            });
          }
          throw new APIError("INTERNAL_SERVER_ERROR", {
            message: "Unable to send verification email right now.",
          });
        }
      },
    }),
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
export type AuthUser = typeof auth.$Infer.Session.user;
