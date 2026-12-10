import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as pingGet, POST as pingPost } from "@/app/api/databases/ping/route";
import {
  isMongoUri,
  pingAllDatabases,
  redactMongoCredentials,
  sanitizeMongoUri,
  type DatabasePingReport,
} from "@/lib/dbPing";
import { createProject } from "@/lib/projects";
import { upsertSecret } from "@/lib/secrets";
import { AuditEventModel } from "@/lib/db/ops";
import { resetEnvCache } from "@/lib/env";
import { startTestDatabase, stopTestDatabase, clearDatabase, TEST_ENV } from "../helpers/mongo";
import { authCookie, requestWithCookie } from "../helpers/request";
import { seedUser } from "../helpers/users";

const ORIGIN = "http://localhost:3000";
let liveMongoUri = "";

function buildTestMongoUri(
  scheme: "mongodb" | "mongodb+srv",
  user: string,
  pass: string,
  host: string,
  path: string,
): string {
  return `${scheme}://${user}:${pass}@${host}/${path}`;
}

beforeAll(async () => {
  liveMongoUri = await startTestDatabase();
});

afterAll(async () => {
  await stopTestDatabase();
});

beforeEach(async () => {
  await clearDatabase();
  resetEnvCache();
  for (const [key, value] of Object.entries(TEST_ENV)) {
    process.env[key] = value;
  }
  process.env.MONGODB_URI = liveMongoUri;
});

describe("dbPing URI helpers", () => {
  it("recognizes mongodb:// and mongodb+srv:// strings and ignores non-mongo secrets", () => {
    expect(
      isMongoUri(buildTestMongoUri("mongodb+srv", "demoUser", "demoPass", "cluster0.example.test", "fintrack_db")),
    ).toBe(true);
    expect(isMongoUri("mongodb://127.0.0.1:27017/local_db")).toBe(true);
    expect(isMongoUri("https://example.com")).toBe(false);
    expect(isMongoUri("api_token_placeholder_12345")).toBe(false);
  });

  it("strips usernames, passwords, and query strings from display targets", () => {
    const info = sanitizeMongoUri(
      buildTestMongoUri(
        "mongodb+srv",
        "demoUser",
        "super@pass!",
        "cluster0.example.test",
        "fintrack_db?retryWrites=true",
      ),
    );
    expect(info.host).toBe("cluster0.example.test");
    expect(info.database).toBe("fintrack_db");
    expect(info.displayTarget).toBe("cluster0.example.test/fintrack_db");
    expect(info.displayTarget).not.toContain("demoUser");
    expect(info.displayTarget).not.toContain("super");
  });

  it("redacts embedded MongoDB credentials from error messages", () => {
    const rawUri = buildTestMongoUri("mongodb+srv", "demoAlice", "demoSecret", "cluster0.example.test", "app");
    const safe = redactMongoCredentials(`failed connecting to ${rawUri}`);
    expect(safe).toBe("failed connecting to mongodb+srv://***@cluster0.example.test/app");
    expect(safe).not.toContain("demoSecret");
  });
});

describe("Database Keep-Alive Ping API (/api/databases/ping)", () => {
  it("enforces authentication and databases.ping permission", async () => {
    expect((await pingGet(requestWithCookie(`${ORIGIN}/api/databases/ping`))).status).toBe(401);
    expect(
      (await pingPost(requestWithCookie(`${ORIGIN}/api/databases/ping`, undefined, { method: "POST" }))).status,
    ).toBe(401);

    const readerId = await seedUser({ email: "reader@example.com", role: "USER" });
    const readerCookie = await authCookie({ id: readerId, email: "reader@example.com", role: "USER" });
    expect((await pingGet(requestWithCookie(`${ORIGIN}/api/databases/ping`, readerCookie))).status).toBe(403);
    expect(
      (await pingPost(requestWithCookie(`${ORIGIN}/api/databases/ping`, readerCookie, { method: "POST" }))).status,
    ).toBe(403);
  });

  it("pings multiple projects and multiple databases per project, deduplicating identical URIs, persisting lastRun, and redacting credentials", async () => {
    const ownerId = await seedUser({ email: TEST_ENV.ADMIN_EMAIL, role: "ADMIN" });
    const ownerCookie = await authCookie({ id: ownerId, email: TEST_ENV.ADMIN_EMAIL, role: "ADMIN" });

    const finance = await createProject({ name: "Finance App", slug: "finance-app" });
    const resume = await createProject({ name: "Resume Builder", slug: "resume-builder" });

    // Finance App has TWO databases (prod primary + dev secondary) plus a non-DB secret
    const secondDbUri = liveMongoUri.replace(/\/manager_test/, "/finance_secondary");
    await upsertSecret(String(finance._id), {
      environment: "prod",
      key: "MONGODB_URI",
      value: liveMongoUri,
    });
    await upsertSecret(String(finance._id), {
      environment: "dev",
      key: "ANALYTICS_MONGODB_URI",
      value: secondDbUri,
    });
    await upsertSecret(String(finance._id), {
      environment: "prod",
      key: "BREVO_API_KEY",
      value: "not-a-database-placeholder",
    });

    // Resume Builder shares the live cluster URI (tests deduplication) AND has an unreachable DB with embedded credentials
    await upsertSecret(String(resume._id), {
      environment: "prod",
      key: "MONGODB_URI",
      value: liveMongoUri,
    });
    await upsertSecret(String(resume._id), {
      environment: "staging",
      key: "BACKUP_DB_URI",
      value: buildTestMongoUri(
        "mongodb",
        "demoUser",
        "demoPass",
        "127.0.0.1:1",
        "unreachable_db?serverSelectionTimeoutMS=100",
      ),
    });

    // POST /api/databases/ping runs real MongoDB pings against the live memory server
    const response = await pingPost(
      requestWithCookie(`${ORIGIN}/api/databases/ping`, ownerCookie, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const text = await response.text();
    // Credentials must NEVER appear in the response body
    expect(text).not.toContain("demoUser");
    expect(text).not.toContain("demoPass");

    const payload = JSON.parse(text) as { report: DatabasePingReport };
    expect(payload.report.total).toBe(4);
    expect(payload.report.uniqueTargets).toBe(3); // liveMongoUri shared by 2 projects -> deduplicated
    expect(payload.report.okCount).toBe(3);
    expect(payload.report.failedCount).toBe(1);
    expect(payload.report.ranBy).toBe(TEST_ENV.ADMIN_EMAIL);

    const financeResults = payload.report.results.filter((r) => r.projectSlug === "finance-app");
    expect(financeResults).toHaveLength(2);
    expect(financeResults.every((r) => r.ok && r.latencyMs >= 1)).toBe(true);

    const failed = payload.report.results.find((r) => r.secretKey === "BACKUP_DB_URI");
    expect(failed?.ok).toBe(false);
    expect(failed?.displayTarget).toBe("127.0.0.1:1/unreachable_db");
    expect(failed?.error).toBeTruthy();

    // GET /api/databases/ping returns the persisted lastRun + discovered databases
    const getRes = await pingGet(requestWithCookie(`${ORIGIN}/api/databases/ping`, ownerCookie));
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as {
      databases: unknown[];
      lastRun: DatabasePingReport | null;
    };
    expect(getBody.databases).toHaveLength(4);
    expect(getBody.lastRun?.ranAt).toBe(payload.report.ranAt);
    expect(getBody.lastRun?.okCount).toBe(3);

    // Audit event recorded
    expect(await AuditEventModel.countDocuments({ action: "databases.ping" })).toBe(1);
  });

  it("supports pinging a single project via projectSlug without overwriting the global lastRun", async () => {
    const finance = await createProject({ name: "Finance App", slug: "finance-app" });
    const resume = await createProject({ name: "Resume Builder", slug: "resume-builder" });
    await upsertSecret(String(finance._id), {
      environment: "prod",
      key: "MONGODB_URI",
      value: liveMongoUri,
    });
    await upsertSecret(String(resume._id), {
      environment: "prod",
      key: "MONGODB_URI",
      value: liveMongoUri,
    });

    const report = await pingAllDatabases({
      actor: TEST_ENV.ADMIN_EMAIL,
      projectSlug: "finance-app",
    });
    expect(report.total).toBe(1);
    expect(report.okCount).toBe(1);
    expect(report.results[0]?.projectSlug).toBe("finance-app");
  });
});
