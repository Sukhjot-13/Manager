"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { NavigationLink as Link } from "@/components/ui/navigation-link";
import { Button } from "@/components/ui/button";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[Manager] Unhandled route error", error.digest ?? error.message);
  }, [error]);

  return (
    <main className="flex flex-1 flex-col items-center justify-center px-6 py-20">
      <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-red-600 dark:text-red-400">
          <AlertTriangle size={14} aria-hidden />
          <span>Manager · Error</span>
        </div>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Something went wrong
        </h1>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          An unexpected error interrupted this page. Your stored projects and vault secrets were not
          modified.
        </p>
        {error.digest ? (
          <p className="mt-3 font-mono text-xs text-zinc-500">
            Reference: <code>{error.digest}</code>
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button onClick={reset}>
            <RotateCcw size={14} />
            Try again
          </Button>
          <Link href="/dashboard">
            <Button variant="outline">Back to dashboard</Button>
          </Link>
        </div>
      </div>
    </main>
  );
}
