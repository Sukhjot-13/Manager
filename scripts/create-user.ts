#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import process from "node:process";

const VALID_ROLES = new Set(["admin", "developer", "user"]);
const RANKS: Record<string, number> = { admin: 0, developer: 50, user: 100 };

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

async function prompt(question: string): Promise<string> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });
  const answer = await rl.question(question);
  rl.close();
  return answer.trim();
}

async function resolve(name: string, label: string): Promise<string> {
  const fromEnv = process.env[name];
  if (fromEnv !== undefined && fromEnv.trim() !== "") {
    return fromEnv.trim();
  }
  if (process.stdin.isTTY !== true) {
    fail(
      `${name} is not set and stdin is not interactive. Provide ${name} (and the other CREATE_USER_* vars) as environment variables.`,
    );
  }
  return prompt(`${label}: `);
}

function validateEmail(email: string): void {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail("Email is not valid.");
  }
}

function validateRole(role: string): string {
  const normalized = role.toLowerCase();
  if (!VALID_ROLES.has(normalized)) {
    fail(`Role must be one of: ${[...VALID_ROLES].join(", ")}`);
  }
  return normalized;
}

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (uri === undefined || uri.trim() === "") {
    fail("MONGODB_URI is not set. Add it to .env.local and export it before running this script.");
  }

  const email = (await resolve("CREATE_USER_EMAIL", "Email")).toLowerCase();
  validateEmail(email);
  const name = await resolve("CREATE_USER_NAME", "Display name (optional)");
  const role = validateRole(await resolve("CREATE_USER_ROLE", "Role (admin|developer|user)"));

  const [{ default: mongoose }, connect] = await Promise.all([
    import("mongoose"),
    import("../lib/db/connect"),
  ]);

  await connect.connectToDatabase(uri);
  const collection = mongoose.connection.collection("users");
  const accessLevel = RANKS[role];
  const document = {
    email,
    name,
    passwordHash: "",
    role: role.toUpperCase(),
    accessLevel,
    disabled: false,
    updatedAt: new Date(),
  };

  const result = await collection.updateOne(
    { email },
    { $set: document, $setOnInsert: { createdAt: new Date() } },
    { upsert: true },
  );

  process.stdout.write(
    `${result.upsertedCount > 0 ? "Created" : "Updated"} user ${email} (${document.role}, rank ${accessLevel}) — signs in via Brevo email OTP.\n`,
  );
  process.stdout.write(
    accessLevel === 0
      ? "Warning: this user is a root admin with unrestricted access.\n"
      : "",
  );
  await connect.disconnectFromDatabase();
  await mongoose.disconnect().catch(() => undefined);
}

main().catch((error) => {
  process.stderr.write(`create-user failed: ${error?.message ?? error}\n`);
  process.exit(1);
});
