"use client";

import { NavigationLink as Link } from "@/components/ui/navigation-link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Code2,
  KeyRound,
  LayoutGrid,
  Lock,
  ScrollText,
} from "lucide-react";
import { can, type Principal } from "@/lib/permissions";
import { cn } from "@/lib/cn";

const TABS = [
  { href: "", label: "Overview", icon: LayoutGrid, permission: "projects.view" },
  { href: "/logs", label: "Logs", icon: ScrollText, permission: "logs.view" },
  { href: "/analytics", label: "Analytics", icon: BarChart3, permission: "analytics.view" },
  { href: "/env", label: "Env vault", icon: Lock, permission: "secrets.view" },
  { href: "/keys", label: "API keys", icon: KeyRound, permission: "keys.view" },
  { href: "/integrate", label: "Integrate", icon: Code2, permission: "keys.view" },
] as const;

export function ProjectTabs({
  slug,
  principal,
}: {
  slug: string;
  principal: Principal;
}) {
  const pathname = usePathname();
  const base = `/projects/${slug}`;
  return (
    <nav
      aria-label="Project sections"
      className="mt-5 flex items-center gap-1 overflow-x-auto border-b border-zinc-200/80 dark:border-zinc-800"
    >
      {TABS.map((tab) => {
        if (!can(principal, tab.permission)) {
          return null;
        }
        const href = `${base}${tab.href}`;
        const active =
          tab.href === ""
            ? pathname === base
            : pathname.startsWith(href);
        const Icon = tab.icon;
        return (
          <Link
            key={tab.href}
            href={href}
            className={cn(
              "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
              active
                ? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400"
                : "border-transparent text-zinc-500 hover:border-zinc-300 hover:text-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100",
            )}
          >
            <Icon size={14} aria-hidden />
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
