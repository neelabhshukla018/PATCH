import "server-only";

export interface AuthEnv {
  databaseUrl: string;
  betterAuthSecret: string;
  betterAuthUrl: string;
  googleClientId?: string;
  googleClientSecret?: string;
  githubClientId?: string;
  githubClientSecret?: string;
  resendApiKey?: string;
  emailFrom: string;
  isProduction: boolean;
}

function readEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : undefined;
}

export function getAuthEnv(): AuthEnv {
  const isProduction = process.env.NODE_ENV === "production";
  const databaseUrl = readEnv("DATABASE_URL");
  const betterAuthSecret = readEnv("BETTER_AUTH_SECRET");
  const betterAuthUrl =
    readEnv("BETTER_AUTH_URL") ||
    (isProduction ? undefined : "http://localhost:3000");

  if (!databaseUrl) {
    throw new Error(
      "Missing DATABASE_URL environment variable. Configure it in .env."
    );
  }

  if (!betterAuthSecret) {
    throw new Error(
      "Missing BETTER_AUTH_SECRET environment variable. Generate a strong secret and add it to .env."
    );
  }

  if (!betterAuthUrl) {
    throw new Error(
      "Missing BETTER_AUTH_URL environment variable for production."
    );
  }

  return {
    databaseUrl,
    betterAuthSecret,
    betterAuthUrl,
    googleClientId: readEnv("GOOGLE_CLIENT_ID"),
    googleClientSecret: readEnv("GOOGLE_CLIENT_SECRET"),
    githubClientId: readEnv("GITHUB_CLIENT_ID"),
    githubClientSecret: readEnv("GITHUB_CLIENT_SECRET"),
    resendApiKey: readEnv("RESEND_API_KEY"),
    emailFrom: readEnv("EMAIL_FROM") || "PATCH <onboarding@resend.dev>",
    isProduction,
  };
}

export function getConfiguredProviders() {
  return {
    google: Boolean(
      readEnv("GOOGLE_CLIENT_ID") && readEnv("GOOGLE_CLIENT_SECRET")
    ),
    github: Boolean(
      readEnv("GITHUB_CLIENT_ID") && readEnv("GITHUB_CLIENT_SECRET")
    ),
    email: Boolean(readEnv("RESEND_API_KEY")),
  };
}
