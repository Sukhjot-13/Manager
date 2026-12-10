import { NavigationLink as Link } from "@/components/ui/navigation-link";
import { notFound, redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import type { Principal } from "@/lib/permissions";
import { getProjectBySlug, serializeProject } from "@/lib/projects";
import { requirePrincipalFromCookieStore } from "@/lib/auth";
import { ProjectTabs } from "@/components/projects/project-tabs";
import { ProjectHeader } from "@/components/projects/project-header";

export const dynamic = "force-dynamic";

export default async function ProjectLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const principal = await requirePrincipalFromCookieStore().catch(() => null);
  if (principal === null) {
    redirect("/login");
  }
  const { slug } = await params;
  const project = await getProjectBySlug(slug);
  if (project === null) {
    notFound();
  }
  const serialized = serializeProject(project);
  return (
    <div>
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-zinc-500">
        <Link
          href="/projects"
          className="transition-colors hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          Projects
        </Link>
        <ChevronRight size={13} className="text-zinc-400" aria-hidden />
        <span className="font-medium text-zinc-700 dark:text-zinc-300">
          {serialized.name}
        </span>
      </nav>
      <ProjectHeader project={serialized} principal={principal} />
      <ProjectTabs
        slug={project.slug}
        principal={principal as Principal}
      />
      <div className="mt-6">{children}</div>
    </div>
  );
}
