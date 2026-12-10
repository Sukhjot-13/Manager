"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";

type State = "checking" | "ok" | "down";

export function AppPing() {
  const [state, setState] = useState<State>("checking");

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const response = await fetch("/api/ping", { cache: "no-store" });
        const body = (await response.json()) as { ok?: boolean };
        if (!cancelled) {
          setState(response.ok && body.ok === true ? "ok" : "down");
        }
      } catch {
        if (!cancelled) {
          setState("down");
        }
      }
    };
    void check();
    const timer = setInterval(() => void check(), 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const label =
    state === "ok" ? "API healthy" : state === "down" ? "API unreachable" : "Checking API…";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium",
        state === "ok"
          ? "border-emerald-200/80 bg-emerald-50/80 text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300"
          : state === "down"
            ? "border-red-200/80 bg-red-50/80 text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
            : "border-zinc-200 bg-white text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400",
      )}
    >
      <span className="relative flex h-2 w-2" aria-hidden>
        {state === "ok" ? (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" />
        ) : null}
        <span
          className={cn(
            "relative inline-flex h-2 w-2 rounded-full",
            state === "ok"
              ? "bg-emerald-500"
              : state === "down"
                ? "bg-red-500"
                : "bg-zinc-400",
          )}
        />
      </span>
      {label}
    </span>
  );
}
