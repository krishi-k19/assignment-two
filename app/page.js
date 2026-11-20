import Link from "next/link";
import {
  buttonClass,
  clickableCardClass,
  secondaryButtonClass,
} from "@/components/ui";

const features = [
  {
    href: "/projects",
    title: "Projects",
    description:
      "Case studies in analytics and engineering — from a Python inventory CLI to AI-powered vulnerability ranking.",
  },
  {
    href: "/blogs",
    title: "Blog",
    description:
      "Notes on data, AI, and the things I am building and learning right now.",
  },
  {
    href: "/questions",
    title: "Community Q&A",
    description:
      "Ask me anything about my work, or answer questions from other visitors.",
  },
  {
    href: "/contact-me",
    title: "Contact",
    description:
      "Send me a message through the site and it lands in my admin inbox.",
  },
];

export default function Home() {
  return (
    <div className="flex flex-col gap-12 py-10">
      <div className="flex flex-col items-center gap-6 py-10 text-center">
        <h1 className="text-4xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          Hi, I&apos;m Krishi Konindala
        </h1>
        <p className="max-w-md text-lg text-zinc-600 dark:text-zinc-400">
          MS Business Analytics student with a computer science background,
          interested in AI. I build tools that turn messy data into useful
          decisions.
        </p>
        <div className="flex flex-wrap justify-center gap-4">
          <Link href="/projects" className={buttonClass}>
            View my projects
          </Link>
          <Link href="/contact-me" className={secondaryButtonClass}>
            Contact me
          </Link>
        </div>
      </div>
      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold tracking-tight">
          Explore the site
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {features.map(({ href, title, description }) => (
            <Link key={href} href={href} className={`${clickableCardClass} p-5`}>
              <h3 className="text-lg font-semibold text-zinc-950 group-hover:text-emerald-600 dark:text-zinc-50 dark:group-hover:text-emerald-400">
                {title}
              </h3>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                {description}
              </p>
              <span className="mt-3 text-sm font-medium text-emerald-600 dark:text-emerald-400">
                Visit &rarr;
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
