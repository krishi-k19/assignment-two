import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { fetchPublicQuestions } from "@/lib/qaPublic";
import QuestionCard from "@/components/QuestionCard";
import AskForm from "@/components/AskForm";
import ReclaimPanel from "@/components/ReclaimPanel";
import ScrollToAskButton from "@/components/ScrollToAskButton";
import { dangerPanelClass } from "@/components/ui";

export const metadata = {
  title: "Community Q&A",
};

const sectionHeadingClass = "text-xl font-semibold tracking-tight";

const filterIdleClass =
  "rounded-full border border-zinc-300 px-3 py-1 text-xs font-medium text-zinc-600 transition-colors hover:border-emerald-500/60 hover:text-zinc-950 dark:border-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-50";
const filterActiveClass =
  "rounded-full border border-emerald-600 bg-emerald-600 px-3 py-1 text-xs font-medium text-white";

function normalizeTopic(value) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed ? trimmed : "";
}

function buildTopicCounts(questions) {
  const counts = new Map();
  for (const question of questions) {
    const topic = normalizeTopic(question.topic);
    if (topic) {
      counts.set(topic, (counts.get(topic) ?? 0) + 1);
    }
  }
  return new Map(
    [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  );
}

async function QuestionList({ searchParams }) {
  // Opts into dynamic rendering. During the prerender pass this rejects —
  // that rejection is React's signal to leave the boundary out of the
  // static shell, so it must happen OUTSIDE the try/catch below (and any
  // digest-carrying rejection reaching the catch is rethrown).
  await connection();
  const resolvedSearchParams = await searchParams;
  const selectedTopic = normalizeTopic(resolvedSearchParams?.topic);
  let data;
  try {
    data = await fetchPublicQuestions();
  } catch (error) {
    if (error && typeof error.digest === "string") {
      throw error;
    }
    console.error("[questions page] load failed:", error);
    return (
      <div className={dangerPanelClass}>
        <p>Could not load questions. Please try again later.</p>
      </div>
    );
  }
  const { viewer, questions } = data;
  const topicCounts = buildTopicCounts(questions);
  const visibleQuestions = selectedTopic
    ? questions.filter(
        (question) => normalizeTopic(question.topic) === selectedTopic
      )
    : questions;

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4">
        <AskForm viewer={viewer} />
        <ReclaimPanel />
      </section>
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            Filter
          </span>
          <Link
            href="/questions"
            className={selectedTopic ? filterIdleClass : filterActiveClass}
          >
            All topics
          </Link>
          {[...topicCounts.entries()].map(([topic, count]) => (
            <Link
              key={topic}
              href={`/questions?topic=${encodeURIComponent(topic)}`}
              className={topic === selectedTopic ? filterActiveClass : filterIdleClass}
            >
              {topic} ({count})
            </Link>
          ))}
        </div>
        <h2 className={sectionHeadingClass}>
          {visibleQuestions.length} question
          {visibleQuestions.length === 1 ? "" : "s"}
          {selectedTopic ? ` in “${selectedTopic}”` : ""}
        </h2>
        {visibleQuestions.length === 0 &&
          (selectedTopic ? (
            <div className="flex flex-col items-start gap-3 rounded-lg border border-zinc-200 p-6 dark:border-zinc-800">
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                No questions found for the topic{" "}
                <span className="font-medium">“{selectedTopic}”</span> yet. It
                may have been removed, or nobody has asked about it — you can
                be the first.
              </p>
              <Link
                href="/questions"
                className="text-sm font-medium text-emerald-600 underline underline-offset-4 dark:text-emerald-400"
              >
                Show all topics
              </Link>
            </div>
          ) : (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              No questions yet. Be the first to ask one above.
            </p>
          ))}
        {visibleQuestions.map((question) => (
          <QuestionCard
            key={question.id}
            question={question}
            href={`/questions/${question.id}`}
          />
        ))}
      </section>
    </div>
  );
}

function ListFallback() {
  return (
    <p className="text-sm text-zinc-600 dark:text-zinc-400">Loading…</p>
  );
}

export default function QuestionsPage({ searchParams }) {
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Community Q&amp;A
          </h1>
          <p className="text-zinc-600 dark:text-zinc-400">
            Ask about my work or answer questions from other visitors.
          </p>
        </div>
        <ScrollToAskButton targetId="ask" />
      </div>
      <Suspense fallback={<ListFallback />}>
        <QuestionList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
