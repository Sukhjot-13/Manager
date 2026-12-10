import type { Metadata } from "next";
import { Compass } from "lucide-react";
import { NavigationLink as Link } from "@/components/ui/navigation-link";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Not Found",
};

export const dynamic = "force-dynamic";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-6 py-20">
      <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-zinc-500">
          <Compass size={14} aria-hidden />
          <span>Manager · 404</span>
        </div>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Page not found
        </h1>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          The page or project route you requested does not exist or may have been removed.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link href="/dashboard">
            <Button>Open dashboard</Button>
          </Link>
          <Link href="/">
            <Button variant="outline">Home</Button>
          </Link>
        </div>
      </div>
    </main>
  );
}
