import Link from "next/link";
import { formatDate } from "@/lib/formatDate";
import { cardClass, clickableCardClass } from "./ui";

const topicBadgeClass =
  "rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";
const metaTextClass = "text-xs text-zinc-500 dark:text-zinc-400";
const detailsTextClass = "text-sm text-zinc-600 dark:text-zinc-400";

export default function QuestionCard({ question, href, actions }) {
  const content = (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold tracking-tight group-hover:text-emerald-600 group-hover:underline dark:group-hover:text-emerald-400">
          {question.title}
        </h2>
        {question.topic ? (
          <span className={topicBadgeClass}>{question.topic}</span>
        ) : null}
      </div>
      <p className={metaTextClass}>
        {question.authorName} · {formatDate(question.createdAt)}
        {question.answerCount !== undefined
          ? ` · ${question.answerCount} answer${
              question.answerCount === 1 ? "" : "s"
            }`
          : ""}
      </p>
      {question.details ? (
        <p className={detailsTextClass}>{question.details}</p>
      ) : null}
      {actions}
    </>
  );

  if (href) {
    return (
      <Link href={href} className={`${clickableCardClass} gap-2 p-5`}>
        {content}
      </Link>
    );
  }
  return (
    <article className={`${cardClass} flex flex-col gap-2 p-5`}>{content}</article>
  );
}
