import Link from "next/link";
import { clickableCardClass } from "./ui";

export default function ProjectCard({ project }) {
  return (
    <Link
      href={`/projects/${project.slug}`}
      className={`${clickableCardClass} p-5`}
    >
      <h2 className="text-lg font-semibold text-zinc-950 group-hover:text-emerald-600 group-hover:underline dark:text-zinc-50 dark:group-hover:text-emerald-400">
        {project.title}
      </h2>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        {project.tagline}
      </p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {project.tech.map((item) => (
          <li
            key={item}
            className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
          >
            {item}
          </li>
        ))}
      </ul>
    </Link>
  );
}
