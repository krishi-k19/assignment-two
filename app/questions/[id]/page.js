import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { fetchQuestionDetail } from "@/lib/qaPublic";
import QuestionCard from "@/components/QuestionCard";
import QuestionOwnerActions from "@/components/QuestionOwnerActions";
import AnswerCard from "@/components/AnswerCard";
import AnswerOwnerActions from "@/components/AnswerOwnerActions";
import AnswerForm from "@/components/AnswerForm";
import { dangerPanelClass } from "@/components/ui";

// No generateStaticParams: ids resolve at request time inside the
// Suspense boundary, so Docker image builds need no database and
// newly posted questions appear without a rebuild.

export async function generateMetadata({ params }) {
  const { id } = await params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId < 1) {
    return { title: "Community Q&A" };
  }
  try {
    const data = await fetchQuestionDetail(numericId);
    return { title: data?.question?.title ?? "Community Q&A" };
  } catch (error) {
    // Prerender-abort rejections must reach React (see QuestionDetail).
    if (error && typeof error.digest === "string") {
      throw error;
    }
    return { title: "Community Q&A" };
  }
}

async function QuestionDetail({ params }) {
  // Dynamic opt-in OUTSIDE the try/catch — see app/questions/page.js.
  await connection();
  const { id } = await params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId < 1) {
    notFound();
  }
  let data;
  try {
    data = await fetchQuestionDetail(numericId);
  } catch (error) {
    if (error && typeof error.digest === "string") {
      throw error;
    }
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
