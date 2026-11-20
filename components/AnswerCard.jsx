import { formatDate } from "@/lib/formatDate";
import { cardClass } from "./ui";

const metaTextClass = "text-xs text-zinc-500 dark:text-zinc-400";

export default function AnswerCard({ answer, actions }) {
  const edited =
    answer.updatedAt && answer.updatedAt !== answer.createdAt;
  return (
    <article className={`${cardClass} flex flex-col gap-1.5 p-4`}>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {answer.details}
      </p>
      <p className={metaTextClass}>
        {answer.authorName} · {formatDate(answer.createdAt)}
        {edited ? " · edited" : ""}
      </p>
      {actions}
    </article>
  );
}
