import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/connect";
import { ProjectModel } from "@/lib/db/projects";
import { SecretModel, type Environment } from "@/lib/db/secrets";
import { APP_SETTING_KEYS, AppSettingModel } from "@/lib/db/ops";
import { decrypt, type EncryptedValue } from "@/lib/crypto";
import { CURRENT_KEY_VER } from "@/lib/secrets";
import { recordAudit } from "@/lib/users";

const DEFAULT_TIMEOUT_MS = 8_000;
const PING_CONCURRENCY = 5;

const ENV_ORDER: Record<Environment, number> = {
  prod: 0,
  staging: 1,
  dev: 2,
};

export type DiscoveredDatabase = {
  id: string;
  projectId: string;
  projectName: string;
  projectSlug: string;
  projectEmoji: string;
  environment: Environment;
  secretKey: string;
  host: string;
  database: string;
  displayTarget: string;
};

type InternalDatabaseTarget = DiscoveredDatabase & {
  uri: string;
};

export type DatabasePingItemResult = DiscoveredDatabase & {
  ok: boolean;
  latencyMs: number;
  error: string | null;
  checkedAt: string;
};

export type DatabasePingReport = {
  ranAt: string;
  ranBy: string;
  total: number;
  uniqueTargets: number;
  okCount: number;
  failedCount: number;
  results: DatabasePingItemResult[];
};

export type SinglePingResult = {
  ok: boolean;
  latencyMs: number;
  error: string | null;
};

export function isMongoUri(value: string): boolean {
  const trimmed = value.trim();
  return /^mongodb(\+srv)?:\/\/\S+/i.test(trimmed);
}

export function redactMongoCredentials(message: string): string {
  return message.replace(/(mongodb(?:\+srv)?:\/\/)([^@\s/]+)@/gi, "$1***@");
}

export function sanitizeMongoUri(uri: string): {
  host: string;
  database: string;
  displayTarget: string;
} {
  const trimmed = uri.trim();
  const withoutScheme = trimmed.replace(/^mongodb(?:\+srv)?:\/\//i, "");
  // Drop credentials before `@` (handle passwords containing `@` via lastIndexOf)
  const slashIdx = withoutScheme.indexOf("/");
  const authorityPart = slashIdx === -1 ? withoutScheme : withoutScheme.slice(0, slashIdx);
  const pathAndQuery = slashIdx === -1 ? "" : withoutScheme.slice(slashIdx + 1);
  const atIdx = authorityPart.lastIndexOf("@");
  const host = (atIdx === -1 ? authorityPart : authorityPart.slice(atIdx + 1)).split("?")[0] || "unknown-host";
  const database = pathAndQuery.split("?")[0]?.trim() || "";
  const displayTarget = database ? `${host}/${database}` : host;
  return { host, database, displayTarget };
}

async function discoverInternalTargets(projectSlug?: string): Promise<InternalDatabaseTarget[]> {
  await connectToDatabase();

  const projectFilter =
    projectSlug !== undefined && projectSlug.trim() !== ""
      ? { slug: projectSlug.trim().toLowerCase() }
      : {};
  const projects = await ProjectModel.find(projectFilter)
    .select("_id name slug emoji")
    .sort({ name: 1 })
    .lean();

  if (projects.length === 0) {
    return [];
  }

  const projectMap = new Map(
    projects.map((p) => [
      String(p._id),
      {
        id: String(p._id),
        name: String(p.name),
        slug: String(p.slug),
        emoji: String(p.emoji ?? "📁"),
      },
    ]),
  );

  const projectIds = projects.map((p) => p._id);
  const secrets = await SecretModel.find({ projectId: { $in: projectIds } })
    .select("_id projectId environment key valueEnc iv tag keyVer")
    .lean();

  const targets: InternalDatabaseTarget[] = [];

  for (const row of secrets) {
    const project = projectMap.get(String(row.projectId));
    if (project === undefined) continue;

    let plaintext: string;
    try {
      const payload: EncryptedValue = {
        valueEnc: row.valueEnc,
        iv: row.iv,
        tag: row.tag,
        keyVer: row.keyVer ?? CURRENT_KEY_VER,
      };
      plaintext = decrypt(payload).trim();
    } catch {
      // Skip unreadable/corrupted secret rows without failing the whole sweep.
      continue;
    }

    if (!isMongoUri(plaintext)) {
      continue;
    }

    const { host, database, displayTarget } = sanitizeMongoUri(plaintext);
    targets.push({
      id: String(row._id),
      projectId: project.id,
      projectName: project.name,
      projectSlug: project.slug,
      projectEmoji: project.emoji,
      environment: row.environment as Environment,
      secretKey: row.key,
      host,
      database,
      displayTarget,
      uri: plaintext,
    });
  }

  targets.sort((a, b) => {
    const byProject = a.projectName.localeCompare(b.projectName);
    if (byProject !== 0) return byProject;
    const byEnv = (ENV_ORDER[a.environment] ?? 9) - (ENV_ORDER[b.environment] ?? 9);
    if (byEnv !== 0) return byEnv;
    return a.secretKey.localeCompare(b.secretKey);
  });

  return targets;
}

export async function listDiscoveredDatabases(
  projectSlug?: string,
): Promise<DiscoveredDatabase[]> {
  const targets = await discoverInternalTargets(projectSlug);
  return targets.map((target) => ({
    id: target.id,
    projectId: target.projectId,
    projectName: target.projectName,
    projectSlug: target.projectSlug,
    projectEmoji: target.projectEmoji,
    environment: target.environment,
    secretKey: target.secretKey,
    host: target.host,
    database: target.database,
    displayTarget: target.displayTarget,
  }));
}

export async function pingMongoUri(
  uri: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<SinglePingResult> {
  const started = Date.now();
  // Respect an explicit serverSelectionTimeoutMS in the URI if shorter than our default.
  const uriTimeoutMatch = /[?&]serverSelectionTimeoutMS=(\d+)/i.exec(uri);
  const effectiveTimeoutMs = uriTimeoutMatch
    ? Math.min(timeoutMs, Math.max(50, Number(uriTimeoutMatch[1])))
    : timeoutMs;
  const connection = mongoose.createConnection(uri, {
    serverSelectionTimeoutMS: effectiveTimeoutMs,
    connectTimeoutMS: effectiveTimeoutMs,
    socketTimeoutMS: effectiveTimeoutMs,
    maxPoolSize: 1,
    minPoolSize: 0,
  });

  try {
    await connection.asPromise();
    const db = connection.db;
    if (db === undefined) {
      throw new Error("Connected to MongoDB, but database handle was unavailable");
    }
    await db.command({ ping: 1 });
    return {
      ok: true,
      latencyMs: Math.max(1, Date.now() - started),
      error: null,
    };
  } catch (error) {
    const raw = error instanceof Error ? error.message : "Database ping failed";
    return {
      ok: false,
      latencyMs: Math.max(1, Date.now() - started),
      error: redactMongoCredentials(raw).slice(0, 240),
    };
  } finally {
    await connection.close().catch(() => {});
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx]);
    }
  }

  const count = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(Array.from({ length: count }, () => next()));
  return results;
}

export async function getLastDatabasePing(): Promise<DatabasePingReport | null> {
  await connectToDatabase();
  const row = await AppSettingModel.findOne({
    key: APP_SETTING_KEYS.lastDatabasePing,
  }).lean();
  if (row === null || row === undefined || row.value === null || typeof row.value !== "object") {
    return null;
  }
  return row.value as DatabasePingReport;
}

export async function pingAllDatabases(options: {
  actor: string;
  ip?: string;
  projectSlug?: string;
  timeoutMs?: number;
  pingUri?: (uri: string, timeoutMs: number) => Promise<SinglePingResult>;
}): Promise<DatabasePingReport> {
  const targets = await discoverInternalTargets(options.projectSlug);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const runner = options.pingUri ?? pingMongoUri;

  // Deduplicate connections by exact trimmed URI so shared clusters are only
  // pinged once, while still reporting status for every project/environment key.
  const uniqueUris = Array.from(new Set(targets.map((t) => t.uri)));
  const outcomeByUri = new Map<string, SinglePingResult & { checkedAt: string }>();

  await mapWithConcurrency(uniqueUris, PING_CONCURRENCY, async (uri) => {
    const outcome = await runner(uri, timeoutMs);
    outcomeByUri.set(uri, { ...outcome, checkedAt: new Date().toISOString() });
  });

  const results: DatabasePingItemResult[] = targets.map((target) => {
    const outcome = outcomeByUri.get(target.uri) ?? {
      ok: false,
      latencyMs: 0,
      error: "Ping did not execute",
      checkedAt: new Date().toISOString(),
    };
    return {
      id: target.id,
      projectId: target.projectId,
      projectName: target.projectName,
      projectSlug: target.projectSlug,
      projectEmoji: target.projectEmoji,
      environment: target.environment,
      secretKey: target.secretKey,
      host: target.host,
      database: target.database,
      displayTarget: target.displayTarget,
      ok: outcome.ok,
      latencyMs: outcome.latencyMs,
      error: outcome.error,
      checkedAt: outcome.checkedAt,
    };
  });

  const okCount = results.filter((r) => r.ok).length;
  const failedCount = results.length - okCount;
  const report: DatabasePingReport = {
    ranAt: new Date().toISOString(),
    ranBy: options.actor,
    total: results.length,
    uniqueTargets: uniqueUris.length,
    okCount,
    failedCount,
    results,
  };

  // Persist last full-sweep report so the dashboard remembers when the owner
  // last sent keep-alive pings across all projects.
  if (options.projectSlug === undefined || options.projectSlug.trim() === "") {
    await AppSettingModel.updateOne(
      { key: APP_SETTING_KEYS.lastDatabasePing },
      { $set: { value: report } },
      { upsert: true },
    ).exec();
  }

  await recordAudit({
    action: "databases.ping",
    actor: options.actor,
    targetType: options.projectSlug ? "project" : "all",
    targetId: options.projectSlug ?? "",
    detail: {
      total: report.total,
      uniqueTargets: report.uniqueTargets,
      okCount: report.okCount,
      failedCount: report.failedCount,
    },
    ip: options.ip ?? "",
  });

  return report;
}
