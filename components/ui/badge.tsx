import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

type Tone = "neutral" | "green" | "amber" | "red" | "blue" | "violet";

const tones: Record<Tone, string> = {
  neutral:
    "bg-zinc-100 text-zinc-700 ring-zinc-200/80 dark:bg-zinc-800/90 dark:text-zinc-300 dark:ring-zinc-700/80",
  green:
    "bg-emerald-50 text-emerald-700 ring-emerald-200/80 dark:bg-emerald-950/70 dark:text-emerald-300 dark:ring-emerald-800/60",
  amber:
    "bg-amber-50 text-amber-800 ring-amber-200/80 dark:bg-amber-950/70 dark:text-amber-300 dark:ring-amber-800/60",
  red:
    "bg-red-50 text-red-700 ring-red-200/80 dark:bg-red-950/70 dark:text-red-300 dark:ring-red-800/60",
  blue:
    "bg-sky-50 text-sky-700 ring-sky-200/80 dark:bg-sky-950/70 dark:text-sky-300 dark:ring-sky-800/60",
  violet:
    "bg-violet-50 text-violet-700 ring-violet-200/80 dark:bg-violet-950/70 dark:text-violet-300 dark:ring-violet-800/60",
};

export function Badge({
  tone = "neutral",
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

export const STATUS_TONE: Record<string, Tone> = {
  idea: "violet",
  building: "amber",
  live: "green",
  paused: "blue",
  archived: "neutral",
};

export const LEVEL_TONE: Record<string, Tone> = {
  trace: "neutral",
  debug: "neutral",
  info: "blue",
  warn: "amber",
  error: "red",
  fatal: "red",
};
