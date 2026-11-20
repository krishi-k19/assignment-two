import { Suspense } from "react";
import { notFound } from "next/navigation";
import { fetchQuestionDetail } from "@/lib/qaPublic";
import seededQa from "@/data/qa.json";
import QuestionCard from "@/components/QuestionCard";
import QuestionOwnerActions from "@/components/QuestionOwnerActions";
import AnswerCard from "@/components/AnswerCard";
import AnswerOwnerActions from "@/components/AnswerOwnerActions";
import AnswerForm from "@/components/AnswerForm";
import { dangerPanelClass } from "@/components/ui";

export async function generateStaticParams() {
  return seededQa.map((question) => ({ id: String(question.id) }));
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const seeded = seededQa.find((question) => String(question.id) === id);
  return { title: seeded ? seeded.title : "Community Q&A" };
}

async function QuestionDetail({ params }) {
  const { id } = await params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId < 1) {
    notFound();
  }
  let data;
  try {
    data = await fetchQuestionDetail(numericId);
  } catch {
    return (
      <div className={dangerPanelClass}>
        <p>Could not load this question. Please try again later.</p>
      </div>
    );
  }
  if (!data?.question) {
    notFound();
  }
  const { viewer, question } = data;
  return (
    <div className="flex flex-col gap-8">
      <QuestionCard
        question={question}
        actions={<QuestionOwnerActions question={question} />}
      />
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold tracking-tight">
          {question.answers.length} answer
          {question.answers.length === 1 ? "" : "s"}
        </h2>
        {question.answers.length === 0 && (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No answers yet. Know the answer? Share it below.
          </p>
        )}
        {question.answers.map((answer) => (
          <AnswerCard
            key={answer.id}
            answer={answer}
            actions={<AnswerOwnerActions answer={answer} />}
          />
        ))}
      </section>
      <AnswerForm questionId={question.id} viewer={viewer} />
    </div>
  );
}

export default function QuestionDetailPage({ params }) {
  return (
    <Suspense
      fallback={
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Loading question…
        </p>
      }
    >
      <QuestionDetail params={params} />
    </Suspense>
  );
}
