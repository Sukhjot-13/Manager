import { NavigationLink as Link } from "@/components/ui/navigation-link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  Eye,
  FolderGit2,
  KeyRound,
  Lock,
  ScrollText,
  Users,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, STATUS_TONE } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requirePrincipalFromCookieStore } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listProjects, serializeProject } from "@/lib/projects";
import { listAllApiKeys } from "@/lib/keyManagement";
import { listUsers } from "@/lib/users";
import { getSettings } from "@/lib/settings";
import { countLogs } from "@/lib/ingest";
import { projectTotals } from "@/lib/analytics";
import { getLastDatabasePing, listDiscoveredDatabases } from "@/lib/dbPing";
import { AppPing } from "@/components/dashboard/app-ping";
import { DatabasePingCard } from "@/components/dashboard/database-ping-card";
import { PermissionGate } from "@/components/permission-gate";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const principal = await requirePrincipalFromCookieStore().catch(() => null);
  if (principal === null) {
    redirect("/login");
  }
  const projects = (await listProjects()).map(serializeProject);
  const settings = await getSettings();
  const totals = (await projectTotals({ range: "30d" })).totals;
  const keys = can(principal, "keys.view") ? await listAllApiKeys({}) : [];
  const users = can(principal, "users.manage") ? await listUsers() : [];
  const canPingDatabases = can(principal, "databases.ping");
  const canViewSecrets = can(principal, "secrets.view");
  const canViewLogs = can(principal, "logs.view");
  const canViewAnalytics = can(principal, "analytics.view");
  const [discoveredDatabases, lastDatabasePing] = canPingDatabases
    ? await Promise.all([listDiscoveredDatabases(), getLastDatabasePing()])
    : [[], null];
  const recentLogs = canViewLogs
    ? await Promise.all(
        projects.slice(0, 8).map(async (project) => ({
          slug: project.slug,
          name: project.name,
          count: await countLogs(project.id, {}),
        })),
      )
    : [];
  const logCountBySlug = new Map(recentLogs.map((entry) => [entry.slug, entry.count]));

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Dashboard
          </h1>
          <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">
            Signed in as <span className="font-medium text-zinc-700 dark:text-zinc-300">{principal.email}</span> · {principal.role}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <AppPing />
          {can(principal, "projects.view") ? (
            <Link href="/projects">
              <Button variant="outline" size="sm">
                <FolderGit2 size={14} />
                All projects
              </Button>
            </Link>
          ) : null}
        </div>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Projects"
          value={projects.length}
          icon={<FolderGit2 size={15} />}
          tone="indigo"
          href={can(principal, "projects.view") ? "/projects" : undefined}
        />
        <StatCard
          label="Pageviews (30d)"
          value={totals.pageviews}
          icon={<Eye size={15} />}
          tone="sky"
          href={canViewAnalytics ? "/analytics" : undefined}
        />
        <StatCard
          label="Visitors (30d)"
          value={totals.visitors}
          icon={<Users size={15} />}
          tone="violet"
          href={canViewAnalytics ? "/analytics" : undefined}
        />
        <StatCard
          label="Active API keys"
          value={keys.filter((key) => key.revokedAt === null).length}
          icon={<KeyRound size={15} />}
          tone="emerald"
          href={can(principal, "keys.view") ? "/settings/keys" : undefined}
        />
      </div>

      <PermissionGate permission="databases.ping">
        <DatabasePingCard
          initialDatabases={discoveredDatabases}
          initialLastRun={lastDatabasePing}
        />
      </PermissionGate>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="border-b border-zinc-100 dark:border-zinc-800/80">
            <div>
              <CardTitle>Projects</CardTitle>
              <p className="mt-0.5 text-xs text-zinc-500">
                Jump directly into any project&apos;s vault, logs, or analytics.
              </p>
            </div>
            <Link
              href="/projects"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
            >
              View all
              <ArrowRight size={12} aria-hidden />
            </Link>
          </CardHeader>
          <CardContent className="pt-3">
            {projects.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-200 p-6 text-center dark:border-zinc-800">
                <p className="text-sm text-zinc-500">
                  No projects yet. Create one to attach API keys, secrets, databases, and analytics.
                </p>
                {can(principal, "projects.create") ? (
                  <div className="mt-3">
                    <Link href="/projects">
                      <Button size="sm">Create your first project</Button>
                    </Link>
                  </div>
                ) : null}
              </div>
            ) : (
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {projects.slice(0, 8).map((project) => {
                  const logCount = logCountBySlug.get(project.slug);
                  return (
                    <li
                      key={project.id}
                      className="-mx-2 flex flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-zinc-50/90 dark:hover:bg-zinc-800/40"
                    >
                      <Link
                        href={`/projects/${project.slug}`}
                        className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-zinc-900 hover:text-indigo-600 dark:text-zinc-100 dark:hover:text-indigo-400"
                      >
                        <span
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-base dark:bg-zinc-800/90"
                          aria-hidden
                        >
                          {project.emoji}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate">{project.name}</span>
                          <span className="block font-mono text-[11px] font-normal text-zinc-500">
                            /{project.slug}
                          </span>
                        </span>
                      </Link>
                      <div className="flex flex-wrap items-center gap-2">
                        {logCount !== undefined ? (
                          <span className="font-mono text-xs tabular-nums text-zinc-500">
                            {logCount.toLocaleString()} logs
                          </span>
                        ) : null}
                        <Badge tone={STATUS_TONE[project.status] ?? "neutral"}>
                          {project.status}
                        </Badge>
                        <div className="flex items-center gap-1 pl-1">
                          {canViewSecrets ? (
                            <QuickShortcut
                              href={`/projects/${project.slug}/env`}
                              label="Env"
                              icon={<Lock size={11} />}
                            />
                          ) : null}
                          {canViewLogs ? (
                            <QuickShortcut
                              href={`/projects/${project.slug}/logs`}
                              label="Logs"
                              icon={<ScrollText size={11} />}
                            />
                          ) : null}
                          {canViewAnalytics ? (
                            <QuickShortcut
                              href={`/projects/${project.slug}/analytics`}
                              label="Stats"
                              icon={<BarChart3 size={11} />}
                            />
                          ) : null}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader className="border-b border-zinc-100 dark:border-zinc-800/80">
              <CardTitle>Ingest Controls</CardTitle>
              {can(principal, "settings.manage") ? (
                <Link
                  href="/settings"
                  className="text-xs font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
                >
                  Configure
                </Link>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-2.5 pt-4 text-sm">
              <Row label="Log ingest" on={settings.ingestEnabled} />
              <Row label="Analytics ingest" on={settings.analyticsEnabled} />
              <Row
                label="All projects ingesting"
                on={projects.length > 0 && projects.every((project) => project.ingestEnabled)}
              />
              <p className="pt-1 text-xs text-zinc-500">
                Global kill switches live in{" "}
                {can(principal, "settings.manage") ? (
                  <Link href="/settings" className="underline hover:text-zinc-800 dark:hover:text-zinc-200">
                    settings
                  </Link>
                ) : (
                  "settings"
                )}
                .
              </p>
            </CardContent>
          </Card>

          {users.length > 0 ? (
            <Card>
              <CardHeader className="border-b border-zinc-100 dark:border-zinc-800/80">
                <CardTitle>Users</CardTitle>
                {can(principal, "users.manage") ? (
                  <Link
                    href="/settings/users"
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
                  >
                    Manage
                  </Link>
                ) : null}
              </CardHeader>
              <CardContent className="pt-3">
                <ul className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800/80">
                  {users.map((user) => (
                    <li key={user.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="truncate text-zinc-700 dark:text-zinc-300">
                        {user.email}
                      </span>
                      <Badge tone={user.role === "ADMIN" ? "violet" : "neutral"}>
                        {user.role}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const STAT_TONES = {
  indigo:
    "bg-indigo-50 text-indigo-600 ring-indigo-200/80 dark:bg-indigo-950/60 dark:text-indigo-400 dark:ring-indigo-800/60",
  sky: "bg-sky-50 text-sky-600 ring-sky-200/80 dark:bg-sky-950/60 dark:text-sky-400 dark:ring-sky-800/60",
  violet:
    "bg-violet-50 text-violet-600 ring-violet-200/80 dark:bg-violet-950/60 dark:text-violet-400 dark:ring-violet-800/60",
  emerald:
    "bg-emerald-50 text-emerald-600 ring-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-400 dark:ring-emerald-800/60",
} as const;

function StatCard({
  label,
  value,
  icon,
  tone,
  href,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  tone: keyof typeof STAT_TONES;
  href?: string;
}) {
  const body = (
    <Card
      className={
        href !== undefined
          ? "group p-4 transition-all hover:border-indigo-300/80 hover:shadow-sm dark:hover:border-indigo-500/40"
          : "p-4"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{label}</p>
        <span
          className={`flex h-7 w-7 items-center justify-center rounded-lg ring-1 ring-inset ${STAT_TONES[tone]}`}
          aria-hidden
        >
          {icon}
        </span>
      </div>
      <div className="mt-2.5 flex items-baseline justify-between gap-2">
        <p className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-50">
          {value.toLocaleString()}
        </p>
        {href !== undefined ? (
          <ArrowRight
            size={13}
            className="text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-500"
            aria-hidden
          />
        ) : null}
      </div>
    </Card>
  );
  return href === undefined ? body : <Link href={href}>{body}</Link>;
}

function QuickShortcut({
  href,
  label,
  icon,
}: {
  href: string;
  label: string;
  icon: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1 rounded-md border border-zinc-200/80 bg-white px-2 py-1 text-[11px] font-medium text-zinc-600 transition-colors hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 dark:border-zinc-700/80 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/15 dark:hover:text-indigo-300"
    >
      {icon}
      <span>{label}</span>
    </Link>
  );
}

function Row({ label, on }: { label: string; on: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-zinc-600 dark:text-zinc-400">{label}</span>
      <Badge tone={on ? "green" : "red"}>{on ? "on" : "off"}</Badge>
    </div>
  );
}
