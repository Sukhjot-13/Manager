"use client";

import { NavigationLink as Link } from "@/components/ui/navigation-link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import {
  Activity,
  BarChart3,
  Command,
  FolderGit2,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Settings,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PermissionGate } from "@/components/permission-gate";
import { cn } from "@/lib/cn";
import { useToast } from "@/components/ui/toast";

export interface NavProject {
  id: string;
  slug: string;
  name: string;
  emoji: string;
  status: string;
}

const STATUS_DOT: Record<string, string> = {
  live: "bg-emerald-500",
  building: "bg-amber-500",
  paused: "bg-sky-500",
  idea: "bg-violet-500",
  archived: "bg-zinc-400",
};

const WORKSPACE_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, permission: "dashboard.view", exact: true },
  { href: "/projects", label: "Projects", icon: FolderGit2, permission: "projects.view", exact: true },
  { href: "/analytics", label: "Analytics", icon: BarChart3, permission: "analytics.view", exact: false },
] as const;

const ADMIN_ITEMS = [
  { href: "/settings/keys", label: "API Keys", icon: KeyRound, permission: "keys.view", exact: false },
  { href: "/settings/users", label: "Users", icon: Users, permission: "users.manage", exact: false },
  { href: "/settings", label: "Settings", icon: Settings, permission: "settings.manage", exact: true },
] as const;

function isRouteActive(pathname: string, href: string, exact: boolean): boolean {
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function initialsFromEmail(email?: string): string {
  if (!email) return "M";
  const local = email.split("@")[0] ?? "M";
  return local.slice(0, 2).toUpperCase();
}

export function BrandMark() {
  return (
    <Link href="/dashboard" className="group flex items-center gap-2.5 px-2 py-1">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-sm shadow-indigo-600/20 transition-transform group-hover:scale-[1.03]">
        <Command size={15} aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Manager
        </span>
        <span className="block font-mono text-[10px] uppercase tracking-widest text-zinc-500">
          Control Center
        </span>
      </span>
    </Link>
  );
}

export function Nav({
  projects = [],
  email,
  role,
  onNavigate,
}: {
  projects?: NavProject[];
  email?: string;
  role?: string;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { push } = useToast();
  const [signingOut, setSigningOut] = useState(false);

  async function logout() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) {
        push("Could not sign out. Please retry.", "error");
        setSigningOut(false);
        return;
      }
      router.replace("/login");
      router.refresh();
    } catch {
      push("Could not sign out. Check your connection and retry.", "error");
      setSigningOut(false);
    }
  }

  return (
    <nav className="flex flex-1 flex-col justify-between gap-5" aria-label="Main navigation">
      <div className="space-y-5">
        <div>
          <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
            Workspace
          </p>
          <div className="flex flex-col gap-0.5">
            {WORKSPACE_ITEMS.map((item) => (
              <PermissionGate key={item.href} permission={item.permission}>
                <NavLink
                  href={item.href}
                  active={isRouteActive(pathname, item.href, item.exact)}
                  icon={<item.icon size={15} />}
                  label={item.label}
                  onClick={onNavigate}
                />
              </PermissionGate>
            ))}
          </div>
        </div>

        {projects.length > 0 ? (
          <PermissionGate permission="projects.view">
            <div>
              <div className="mb-1.5 flex items-center justify-between px-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                  Projects
                </p>
                <span className="font-mono text-[10px] text-zinc-400 dark:text-zinc-500">
                  {projects.length}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                {projects.map((project) => {
                  const href = `/projects/${project.slug}`;
                  const active = pathname === href || pathname.startsWith(`${href}/`);
                  return (
                    <Link
                      key={project.id}
                      href={href}
                      onClick={onNavigate}
                      className={cn(
                        "group flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors",
                        active
                          ? "bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                          : "text-zinc-600 hover:bg-zinc-100/90 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-100",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="text-sm leading-none" aria-hidden>
                          {project.emoji}
                        </span>
                        <span className="truncate">{project.name}</span>
                      </span>
                      <span
                        className={cn(
                          "h-1.5 w-1.5 shrink-0 rounded-full",
                          STATUS_DOT[project.status] ?? "bg-zinc-400",
                        )}
                        title={project.status}
                        aria-hidden
                      />
                    </Link>
                  );
                })}
              </div>
            </div>
          </PermissionGate>
        ) : null}

        <div>
          <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
            Administration
          </p>
          <div className="flex flex-col gap-0.5">
            {ADMIN_ITEMS.map((item) =>
              item.href === "/settings/users" ? (
                <PermissionGate
                  key={item.href}
                  anyOf={["users.manage", "permissions.manage"]}
                >
                  <NavLink
                    href={item.href}
                    active={isRouteActive(pathname, item.href, item.exact)}
                    icon={<item.icon size={15} />}
                    label={item.label}
                    onClick={onNavigate}
                  />
                </PermissionGate>
              ) : (
                <PermissionGate key={item.href} permission={item.permission}>
                  <NavLink
                    href={item.href}
                    active={isRouteActive(pathname, item.href, item.exact)}
                    icon={<item.icon size={15} />}
                    label={item.label}
                    onClick={onNavigate}
                  />
                </PermissionGate>
              ),
            )}
          </div>
        </div>
      </div>

      <div className="border-t border-zinc-200/80 pt-3 dark:border-zinc-800">
        {email ? (
          <div className="mb-2.5 flex items-center gap-2.5 rounded-lg bg-zinc-50 px-2.5 py-2 dark:bg-zinc-900/80">
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-100 font-mono text-[11px] font-semibold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300"
              aria-hidden
            >
              {initialsFromEmail(email)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-zinc-800 dark:text-zinc-200">
                {email}
              </p>
              {role ? (
                <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                  {role}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          onClick={logout}
          disabled={signingOut}
          aria-busy={signingOut}
          className="w-full justify-start text-zinc-600 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400"
        >
          {signingOut ? (
            <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          ) : (
            <LogOut size={15} />
          )}
          {signingOut ? "Signing out…" : "Sign out"}
        </Button>
      </div>
    </nav>
  );
}

export function MobileNav({
  projects = [],
  email,
  role,
}: {
  projects?: NavProject[];
  email?: string;
  role?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/90 backdrop-blur-md md:hidden dark:border-zinc-800 dark:bg-zinc-950/90">
      <div className="flex h-14 items-center justify-between px-4">
        <BrandMark />
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setOpen((value) => !value)}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
        >
          {open ? <X size={18} /> : <Menu size={18} />}
        </Button>
      </div>
      {open ? (
        <div className="border-t border-zinc-200/80 bg-white px-4 py-4 dark:border-zinc-800 dark:bg-zinc-950">
          <Nav
            projects={projects}
            email={email}
            role={role}
            onNavigate={() => setOpen(false)}
          />
        </div>
      ) : null}
    </header>
  );
}

function NavLink({
  href,
  active,
  icon,
  label,
  onClick,
}: {
  href: string;
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className={cn(
        "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
        active
          ? "bg-zinc-900 font-medium text-white shadow-2xs dark:bg-zinc-100 dark:text-zinc-950"
          : "text-zinc-600 hover:bg-zinc-100/90 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-100",
      )}
    >
      {icon}
      {label}
    </Link>
  );
}

export function TopBar({ title }: { title: string }) {
  return (
    <div className="mb-6 flex items-center gap-2 text-sm text-zinc-500">
      <Activity size={14} />
      <span>{title}</span>
    </div>
  );
}
