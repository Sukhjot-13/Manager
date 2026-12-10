"use client";

import { useState } from "react";
import { Activity, ArrowUpRight, CheckCircle2, Database, RefreshCw, XCircle } from "lucide-react";
import { NavigationLink as Link } from "@/components/ui/navigation-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import type {
  DatabasePingItemResult,
  DatabasePingReport,
  DiscoveredDatabase,
} from "@/lib/dbPing";

function formatTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function DatabasePingCard({
  initialDatabases,
  initialLastRun,
}: {
  initialDatabases: DiscoveredDatabase[];
  initialLastRun: DatabasePingReport | null;
}) {
  const { push } = useToast();
  const [databases, setDatabases] = useState<DiscoveredDatabase[]>(initialDatabases);
  const [report, setReport] = useState<DatabasePingReport | null>(initialLastRun);
  const [pinging, setPinging] = useState(false);

  const projectCount = new Set(databases.map((db) => db.projectId)).size;
  const resultById = new Map<string, DatabasePingItemResult>(
    (report?.results ?? []).map((item) => [item.id, item]),
  );

  async function handlePingAll() {
    if (pinging) return;
    setPinging(true);
    try {
      const response = await fetch("/api/databases/ping", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        report?: DatabasePingReport;
        error?: string;
      };
      if (!response.ok || payload.report === undefined) {
        push(
          payload.error === "forbidden"
            ? "You do not have permission to ping databases."
            : "Database ping failed. Please try again.",
          "error",
        );
        return;
      }

      const nextReport = payload.report;
      setReport(nextReport);
      setDatabases(
        nextReport.results.map((item) => ({
          id: item.id,
          projectId: item.projectId,
          projectName: item.projectName,
          projectSlug: item.projectSlug,
          projectEmoji: item.projectEmoji,
          environment: item.environment,
          secretKey: item.secretKey,
          host: item.host,
          database: item.database,
          displayTarget: item.displayTarget,
        })),
      );

      if (nextReport.total === 0) {
        push("No MongoDB URIs found in any project's Env Vault yet.", "info");
      } else if (nextReport.failedCount === 0) {
        push(
          `Pinged ${nextReport.okCount}/${nextReport.total} databases — all healthy.`,
          "success",
        );
      } else {
        push(
          `Pinged ${nextReport.total} databases: ${nextReport.okCount} healthy, ${nextReport.failedCount} unreachable.`,
          "error",
        );
      }
    } catch {
      push("Could not reach Manager API to ping databases.", "error");
    } finally {
      setPinging(false);
    }
  }

  return (
    <Card className="mb-6 overflow-hidden">
      <CardHeader className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 bg-zinc-50/50 dark:border-zinc-800/80 dark:bg-zinc-900/50">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-400 dark:ring-emerald-800/60">
            <Database size={16} aria-hidden />
          </span>
          <div>
            <CardTitle>Database Keep-Alive</CardTitle>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              {databases.length === 0
                ? "Auto-discovers every MongoDB URI stored in any project's Env Vault (one or multiple per project)."
                : `${databases.length} ${databases.length === 1 ? "database" : "databases"} across ${projectCount} ${projectCount === 1 ? "project" : "projects"} · keeps MongoDB Atlas clusters active`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {report !== null ? (
            <div className="text-right text-xs text-zinc-500">
              <div className="flex items-center justify-end gap-1.5">
                <Badge tone={report.failedCount === 0 ? "green" : "amber"}>
                  {report.okCount}/{report.total} reachable
                </Badge>
              </div>
              <p className="mt-0.5 text-[11px]">Last pinged {formatTimestamp(report.ranAt)}</p>
            </div>
          ) : null}
          <Button
            onClick={() => void handlePingAll()}
            disabled={pinging}
            size="sm"
          >
            {pinging ? (
              <>
                <RefreshCw size={14} className="animate-spin" />
                Pinging…
              </>
            ) : (
              <>
                <Activity size={14} />
                Ping all databases
              </>
            )}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="pt-4">
        {databases.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-200 bg-zinc-50/60 p-4 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950/40 dark:text-zinc-400">
            No MongoDB connection strings found yet. Store{" "}
            <code className="rounded bg-zinc-200/70 px-1.5 py-0.5 text-xs dark:bg-zinc-800">
              MONGODB_URI
            </code>{" "}
            (or any{" "}
            <code className="rounded bg-zinc-200/70 px-1.5 py-0.5 text-xs dark:bg-zinc-800">
              mongodb://
            </code>{" "}
            /{" "}
            <code className="rounded bg-zinc-200/70 px-1.5 py-0.5 text-xs dark:bg-zinc-800">
              mongodb+srv://
            </code>{" "}
            secret) in a project&apos;s <strong>Env vault</strong> and click{" "}
            <strong>Ping all databases</strong> to keep every cluster active with one click.
          </div>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {databases.map((db) => {
              const outcome = resultById.get(db.id);
              return (
                <li
                  key={db.id}
                  className="-mx-2 flex flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-sm transition-colors hover:bg-zinc-50/90 dark:hover:bg-zinc-800/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/projects/${db.projectSlug}/env`}
                        className="inline-flex items-center gap-1.5 font-medium text-zinc-900 hover:text-indigo-600 dark:text-zinc-100 dark:hover:text-indigo-400"
                      >
                        <span aria-hidden>{db.projectEmoji}</span>
                        <span>{db.projectName}</span>
                        <ArrowUpRight size={12} className="text-zinc-400" aria-hidden />
                      </Link>
                      <Badge tone="neutral">{db.environment}</Badge>
                      <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                        {db.secretKey}
                      </code>
                    </div>
                    <p className="mt-1 truncate font-mono text-xs text-zinc-500 dark:text-zinc-400">
                      {db.displayTarget}
                    </p>
                    {outcome !== undefined && !outcome.ok && outcome.error !== null ? (
                      <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                        {outcome.error}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2.5">
                    {outcome === undefined ? (
                      <Badge tone="neutral">Not pinged yet</Badge>
                    ) : outcome.ok ? (
                      <>
                        <span className="font-mono text-xs tabular-nums text-zinc-500">
                          {outcome.latencyMs} ms
                        </span>
                        <Badge tone="green">
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 size={12} aria-hidden />
                            Healthy
                          </span>
                        </Badge>
                      </>
                    ) : (
                      <>
                        <span className="font-mono text-xs tabular-nums text-zinc-500">
                          {outcome.latencyMs} ms
                        </span>
                        <Badge tone="red">
                          <span className="inline-flex items-center gap-1">
                            <XCircle size={12} aria-hidden />
                            Unreachable
                          </span>
                        </Badge>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
