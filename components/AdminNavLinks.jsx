import Link from "next/link";

const LINKS = [
  { href: "/admin/blogs", label: "Blog admin" },
  { href: "/admin/contacts", label: "Contact admin" },
  { href: "/admin/projects", label: "Project admin" },
  { href: "/admin/questions", label: "Q&A admin" },
];

const linkClass =
  "text-sm text-zinc-600 underline underline-offset-4 transition-colors hover:text-emerald-600 dark:text-zinc-400 dark:hover:text-emerald-400";
const activeLinkClass =
  "text-sm font-medium text-emerald-600 underline underline-offset-4 dark:text-emerald-400";

export default function AdminNavLinks({ activeHref }) {
  return (
    <nav aria-label="Admin areas" className="flex flex-wrap gap-4">
      {LINKS.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={href === activeHref ? "page" : undefined}
          className={href === activeHref ? activeLinkClass : linkClass}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
