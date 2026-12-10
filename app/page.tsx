import { NavigationLink as Link } from "@/components/ui/navigation-link";
import type { Metadata } from "next";
import {
  ArrowRight,
  BarChart3,
  Command,
  Database,
  FolderGit2,
  Lock,
  ScrollText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { getPrincipalFromCookieStore } from "@/lib/auth";

export const metadata: Metadata = { title: "Manager" };

export const dynamic = "force-dynamic";

const FEATURES = [
  {
    name: "Projects hub",
    icon: FolderGit2,
    body: "Every project with its status, links, tags, notes, and GitHub stats in one registry.",
  },
  {
    name: "Encrypted secrets vault",
    icon: Lock,
    body: "AES-256-GCM per project and environment, masked by default, 30-second reveal, audited.",
  },
  {
    name: "Database keep-alive",
    icon: Database,
    body: "One-click ping across all stored MongoDB clusters so Atlas free tiers never auto-pause.",
  },
  {
    name: "Centralized logging & analytics",
    icon: ScrollText,
    body: "Drop-in SDK with trace correlation, error grouping, live tail, and privacy-first pageviews.",
  },
];

export default async function Home() {
  const principal = await getPrincipalFromCookieStore().catch(() => null);
  return (
    <main className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-6 py-20">
      <div
        className="pointer-events-none absolute inset-x-0 -top-40 h-96 bg-[radial-gradient(ellipse_at_top,rgba(99,102,241,0.14),transparent_65%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(99,102,241,0.22),transparent_65%)]"
        aria-hidden
      />
      <div className="relative w-full max-w-2xl">
        <div className="inline-flex items-center gap-2 rounded-full border border-zinc-200/80 bg-white px-3 py-1 text-xs font-medium text-zinc-600 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-gradient-to-br from-indigo-600 to-violet-600 text-white">
            <Command size={11} aria-hidden />
          </span>
          <span className="font-mono uppercase tracking-wider">Manager</span>
        </div>

        <h1 className="mt-5 text-4xl font-semibold tracking-tight text-zinc-900 sm:text-5xl dark:text-zinc-50">
          Personal Project Control Center
        </h1>
        <p className="mt-4 text-base leading-7 text-zinc-600 sm:text-lg dark:text-zinc-400">
          One hub for every project: registry, encrypted secrets vault, one-click database
          keep-alive, centralized logs, and analytics.
        </p>

        {principal === null ? (
          <div className="mt-7 flex flex-wrap items-center gap-4">
            <Link href="/login">
              <Button size="lg">
                <Lock size={14} />
                Sign in with email code
              </Button>
            </Link>
            <p className="text-xs text-zinc-500">
              Health check: <code>GET /api/ping</code> → <code>{'{"ok":true}'}</code>
            </p>
          </div>
        ) : (
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link href="/dashboard">
              <Button size="lg">
                Open dashboard
                <ArrowRight size={15} />
              </Button>
            </Link>
            <Link href="/analytics">
              <Button variant="outline" size="lg">
                <BarChart3 size={15} />
                Analytics
              </Button>
            </Link>
          </div>
        )}

        <ul className="mt-12 grid gap-3.5 sm:grid-cols-2">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <li
                key={feature.name}
                className="rounded-xl border border-zinc-200/80 bg-white p-5 shadow-2xs transition-colors hover:border-indigo-200 dark:border-zinc-800/90 dark:bg-zinc-900/75 dark:hover:border-indigo-500/30"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 ring-1 ring-inset ring-indigo-200/80 dark:bg-indigo-950/60 dark:text-indigo-400 dark:ring-indigo-800/60">
                  <Icon size={15} aria-hidden />
                </span>
                <h2 className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {feature.name}
                </h2>
                <p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
                  {feature.body}
                </p>
              </li>
            );
          })}
        </ul>
      </div>
    </main>
  );
}
