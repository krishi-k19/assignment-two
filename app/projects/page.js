import { Suspense } from "react";
import { connection } from "next/server";
import { fetchProjects } from "@/lib/publicProjects";
import ProjectCard from "@/components/ProjectCard";
import { dangerPanelClass } from "@/components/ui";

export const metadata = {
  title: "My Projects",
};

async function ProjectList() {
  // Dynamic opt-in OUTSIDE the try/catch — see app/questions/page.js.
  await connection();
  let projects;
  try {
    projects = await fetchProjects();
  } catch (error) {
    if (error && typeof error.digest === "string") {
      throw error;
    }
    return (
      <div className={dangerPanelClass}>
        <p>Could not load projects. Please try again later.</p>
      </div>
    );
  }
  if (projects.length === 0) {
    return (
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        No projects yet. Check back soon.
      </p>
    );
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {projects.map((project) => (
        <ProjectCard key={project.slug} project={project} />
      ))}
    </div>
  );
}

function ProjectListFallback() {
  return (
    <p className="text-sm text-zinc-600 dark:text-zinc-400">
      Loading projects...
    </p>
  );
}

export default function ProjectsPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">My Projects</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          A selection of projects I have built.
        </p>
      </div>
      <Suspense fallback={<ProjectListFallback />}>
        <ProjectList />
      </Suspense>
    </div>
  );
}
