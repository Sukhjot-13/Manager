import { redirect } from "next/navigation";
import { BrandMark, MobileNav, Nav, type NavProject } from "@/components/nav";
import { CapabilityProvider } from "@/components/capabilities";
import { ToastProvider } from "@/components/ui/toast";
import { capabilitiesFor, requirePrincipalFromCookieStore } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listProjects, serializeProject } from "@/lib/projects";

export const dynamic = "force-dynamic";

export default async function DashLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const principal = await requirePrincipalFromCookieStore().catch(() => null);
  if (principal === null) {
    redirect("/login");
  }

  let navProjects: NavProject[] = [];
  if (can(principal, "projects.view")) {
    const docs = await listProjects().catch(() => []);
    navProjects = docs.slice(0, 8).map((doc) => {
      const serialized = serializeProject(doc);
      return {
        id: serialized.id,
        slug: serialized.slug,
        name: serialized.name,
        emoji: serialized.emoji,
        status: serialized.status,
      };
    });
  }

  return (
    <CapabilityProvider capabilities={capabilitiesFor(principal)}>
      <ToastProvider>
        <div className="flex min-h-screen flex-col md:flex-row">
          <MobileNav
            projects={navProjects}
            email={principal.email}
            role={principal.role}
          />
          <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col overflow-y-auto border-r border-zinc-200/80 bg-white px-3.5 py-4 md:flex dark:border-zinc-800/90 dark:bg-zinc-950">
            <div className="mb-5">
              <BrandMark />
            </div>
            <Nav
              projects={navProjects}
              email={principal.email}
              role={principal.role}
            />
          </aside>
          <div className="min-w-0 flex-1 px-4 py-6 sm:px-6 md:px-8 lg:px-10">
            <main className="mx-auto w-full max-w-6xl">{children}</main>
          </div>
        </div>
      </ToastProvider>
    </CapabilityProvider>
  );
}
