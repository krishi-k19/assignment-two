import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fetchProjects } from "@/lib/publicProjects";

// No generateStaticParams: slugs resolve at request time inside the
// Suspense boundary, so Docker image builds need no database and
// runtime-created projects appear without a rebuild.

export async function generateMetadata({ params }) {
  const { slug } = await params;
  try {
    const projects = await fetchProjects();
    const project = projects.find((item) => item.slug === slug);
    return { title: project ? project.title : "Project" };
  } catch {
    return { title: "Project" };
  }
}

async function ProjectDetail({ slug }) {
  let projects;
  try {
    projects = await fetchProjects();
  } catch {
    return (
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Could not load this project. Please try again later.
      </p>
    );
  }
  const project = projects.find((item) => item.slug === slug);
  if (!project) {
    notFound();
  }

  return (
    <article className="flex flex-col gap-4">
      <h1 className="text-3xl font-semibold tracking-tight">{project.title}</h1>
      <p className="text-lg text-zinc-600 dark:text-zinc-400">
        {project.tagline}
      </p>
      <div className="flex flex-wrap gap-2">
        {project.tech.map((item) => (
          <span
            key={item}
            className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
          >
            {item}
          </span>
        ))}
      </div>
      <p className="text-zinc-600 dark:text-zinc-400">{project.description}</p>
      <div className="mt-2 flex gap-4 text-sm font-medium">
        {project.repo && (
          <a
            href={project.repo}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4"
          >
            View on GitHub
          </a>
        )}
        {project.demo && (
          <a
            href={project.demo}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4"
          >
            Live demo
          </a>
        )}
      </div>
      <Link
        href="/projects"
        className="mt-6 w-fit text-sm text-zinc-600 underline underline-offset-4 dark:text-zinc-400"
      >
        Back to all projects
      </Link>
    </article>
  );
}

export default function ProjectDetailPage({ params }) {
  return (
    <Suspense
      fallback={
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Loading project...
        </p>
      }
    >
      <ProjectDetailLoader params={params} />
    </Suspense>
  );
}

async function ProjectDetailLoader({ params }) {
  const { slug } = await params;
  return <ProjectDetail slug={slug} />;
}
