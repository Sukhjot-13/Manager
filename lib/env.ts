const REQUIRED_MESSAGE = "Missing required environment variable";

function read(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    throw new Error(`${REQUIRED_MESSAGE}: ${name}`);
  }
  return value.trim();
}

function readFirst(names: readonly string[]): string {
  for (const name of names) {
    const value = process.env[name];
    if (value !== undefined && value.trim() !== "") {
      return value.trim();
    }
  }
  throw new Error(`${REQUIRED_MESSAGE}: ${names[0]}`);
}

function readOptional(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value.trim() === "" ? fallback : value.trim();
}

export type ServerEnv = {
  MONGODB_URI: string;
  AUTH_SECRET: string;
  ADMIN_EMAIL: string;
  BREVO_API_KEY: string;
  BREVO_SENDER_EMAIL: string;
  ENV_MASTER_KEY: string;
  VISITOR_PEPPER: string;
  GITHUB_TOKEN?: string;
  APP_URL?: string;
  APP_TZ: string;
};

let cached: ServerEnv | null = null;

export function serverEnv(): ServerEnv {
  if (cached !== null) {
    return cached;
  }
  const githubToken = process.env.GITHUB_TOKEN?.trim();
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
  cached = {
    MONGODB_URI: read("MONGODB_URI"),
    AUTH_SECRET: read("AUTH_SECRET"),
    ADMIN_EMAIL: read("ADMIN_EMAIL").toLowerCase(),
    BREVO_API_KEY: read("BREVO_API_KEY"),
    BREVO_SENDER_EMAIL: readFirst(["BREVO_SENDER_EMAIL", "EMAIL_FROM"]),
    ENV_MASTER_KEY: read("ENV_MASTER_KEY"),
    VISITOR_PEPPER: read("VISITOR_PEPPER"),
    ...(githubToken === undefined || githubToken === "" ? {} : { GITHUB_TOKEN: githubToken }),
    ...(appUrl === "" ? {} : { APP_URL: appUrl }),
    APP_TZ: readOptional("APP_TZ", "UTC"),
  };
  return cached;
}

export function resetEnvCache(): void {
  cached = null;
}

export function authSecret(): Uint8Array {
  const secret = serverEnv().AUTH_SECRET;
  if (secret.length < 32) {
    throw new Error("AUTH_SECRET must be at least 32 characters");
  }
  return new TextEncoder().encode(secret);
}

export function visitorPepper(): string {
  return serverEnv().VISITOR_PEPPER;
}

export function adminEmail(): string {
  return serverEnv().ADMIN_EMAIL;
}

export function brevoConfig(): { apiKey: string; senderEmail: string } {
  const env = serverEnv();
  return { apiKey: env.BREVO_API_KEY, senderEmail: env.BREVO_SENDER_EMAIL };
}

export function appUrl(): string | undefined {
  return serverEnv().APP_URL;
}

export function appTimezone(): string {
  return serverEnv().APP_TZ;
}
