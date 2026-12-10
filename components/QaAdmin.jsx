"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QuestionOwnerActions from "./QuestionOwnerActions";
import AnswerCard from "./AnswerCard";
import AnswerOwnerActions from "./AnswerOwnerActions";
import { dangerPanelClass, secondaryButtonClass } from "./ui";

function formatDateTime(iso) {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return "";
  }
}

export default function QaAdmin() {
  const [questions, setQuestions] = useState(null);
  const [listError, setListError] = useState("");
  const [expandedId, setExpandedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  // Guards against a slow response for question A landing after question
  // B was expanded — stale responses must never populate the detail panel.
  const detailRequestRef = useRef(0);

  const fetchQuestions = useCallback(async () => {
    const response = await fetch("/api/questions", { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) {
      throw new Error(body.error ?? "Could not load questions.");
    }
    return Array.isArray(body.questions) ? body.questions : [];
  }, []);

  const refreshQuestions = useCallback(async () => {
    try {
      const loaded = await fetchQuestions();
      setQuestions(loaded);
      setListError("");
    } catch (error) {
      setListError(error?.message || "Network error. Could not load questions.");
    }
  }, [fetchQuestions]);

  useEffect(() => {
    let cancelled = false;
    fetchQuestions()
      .then((loaded) => {
        if (!cancelled) {
          setQuestions(loaded);
          setListError("");
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setListError(error?.message || "Network error. Could not load questions.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [fetchQuestions]);

  const loadDetail = useCallback(async (id) => {
    const token = ++detailRequestRef.current;
    setDetailLoading(true);
    try {
      const response = await fetch(`/api/questions/${id}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error ?? "Could not load the question.");
      }
      if (token !== detailRequestRef.current) {
        return;
      }
      setDetail(body.question);
    } catch (error) {
      if (token !== detailRequestRef.current) {
        return;
      }
      setListError(error?.message || "Network error. Could not load the question.");
      setDetail(null);
    } finally {
      if (token === detailRequestRef.current) {
        setDetailLoading(false);
      }
    }
  }, []);

  async function toggleExpand(id) {
    if (expandedId === id) {
      setExpandedId(null);
      setDetail(null);
      return;
    }
    setExpandedId(id);
    setDetail(null);
    await loadDetail(id);
  }

  async function refetchAll() {
    await refreshQuestions();
    if (expandedId !== null) {
      await loadDetail(expandedId);
    }
  }

  async function handleQuestionDeleted() {
    setExpandedId(null);
    setDetail(null);
    await refreshQuestions();
  }

  if (questions === null) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Loading questions...
        </p>
        {listError && <p className="text-sm text-red-600 dark:text-red-400">{listError}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">
          {questions.length} question{questions.length === 1 ? "" : "s"}
        </h2>
        <button type="button" onClick={refreshQuestions} className={secondaryButtonClass}>
          Refresh
        </button>
      </div>
      {listError && (
        <div className={dangerPanelClass}>
          <p>{listError}</p>
          <button type="button" onClick={refreshQuestions} className={secondaryButtonClass}>
            Retry
          </button>
        </div>
      )}
      {questions.length === 0 && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No questions yet.
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {questions.map((question) => (
          <li
            key={question.id}
            className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => toggleExpand(question.id)}
                className="text-left font-semibold hover:underline"
              >
                {expandedId === question.id ? "▼" : "▶"} {question.title}
              </button>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                {question.answerCount} answer{question.answerCount === 1 ? "" : "s"} ·{" "}
                {formatDateTime(question.createdAt)}
              </span>
            </div>
            {question.topic && (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Topic: {question.topic}
              </p>
            )}
            {expandedId === question.id && (
              <div className="flex flex-col gap-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                {detailLoading && (
                  <p className="text-sm text-zinc-600 dark:text-zinc-400">
                    Loading...
                  </p>
                )}
                {detail && (
                  <>
                    <div className="flex flex-col gap-2">
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Asked by {detail.authorName} (owner {detail.ownerId})
                      </p>
                      {detail.details && (
                        <p className="text-sm text-zinc-600 dark:text-zinc-400">
                          {detail.details}
                        </p>
                      )}
                      <QuestionOwnerActions
                        question={detail}
                        onChanged={handleQuestionDeleted}
                      />
                    </div>
                    <div className="flex flex-col gap-3">
                      {detail.answers.length === 0 ? (
                        <p className="text-sm text-zinc-600 dark:text-zinc-400">
                          No answers yet.
                        </p>
                      ) : (
                        detail.answers.map((answer) => (
                          <div
                            key={answer.id}
                            className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800"
                          >
                            <AnswerCard answer={answer} />
                            <p className="text-xs text-zinc-500 dark:text-zinc-400">
                              Answered by {answer.authorName} (owner {answer.ownerId})
                            </p>
                            <AnswerOwnerActions
                              answer={answer}
                              onChanged={refetchAll}
                            />
                          </div>
                        ))
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
