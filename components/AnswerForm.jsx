"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatDraftTime, useDraftForm } from "./useDraftForm";
import {
  buttonClass,
  fieldErrorClass,
  formErrorClass,
  inputClass,
} from "./ui";
import RecoveryCodeNotice from "./RecoveryCodeNotice";

export default function AnswerForm({ questionId, viewer }) {
  const router = useRouter();
  const draft = useDraftForm(`qa.draft.answer.${questionId}`, {
    details: "",
  });
  const [status, setStatus] = useState("idle");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [issued, setIssued] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!draft.values.details.trim()) {
      setFieldErrors({ details: "Answer is required." });
      setFormError("");
      return;
    }
    setStatus("submitting");
    setFieldErrors({});
    setFormError("");
    // The exact payload being sent. Text typed while the request is in
    // flight is newer than this snapshot and must survive publishing.
    const submitted = {
      questionId,
      details: draft.values.details,
    };
    try {
      const response = await fetch("/api/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submitted),
      });
      const body = await response.json();
      if (response.status === 201) {
        draft.markPublished({ details: submitted.details });
        setStatus("idle");
        setIssued(
          body.recoveryCode
            ? { code: body.recoveryCode, guestName: body.viewer?.guestName ?? "" }
            : null
        );
        router.refresh();
        return;
      }
      if (response.status === 400) {
        setFieldErrors(body.errors ?? {});
        setFormError(body.error ?? "");
        setStatus("idle");
        return;
      }
      setFormError(body.error ?? "Something went wrong. Please try again.");
      setStatus("idle");
    } catch {
      setFormError("Network error. Your draft is safe — please try again.");
      setStatus("idle");
    }
  }

  function handleDiscard() {
    if (window.confirm("Discard this draft? This cannot be undone.")) {
      draft.discardDraft();
      setFieldErrors({});
      setFormError("");
    }
  }

  const hasDraft = draft.savedAt || draft.pending || draft.saveFailed;

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Your answer</h2>
      {issued && (
        <RecoveryCodeNotice code={issued.code} guestName={issued.guestName} />
      )}
      {draft.restored && !issued && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Draft restored — you can continue or discard it.
        </p>
      )}
      {draft.clearFailed && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          The saved draft could not be deleted from this browser — it may
          reappear after a refresh.{" "}
          <button
            type="button"
            onClick={() => draft.retryClearDraft()}
            className="font-medium underline underline-offset-4"
          >
            Retry
          </button>
        </p>
      )}
      {viewer?.guestName && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Posting as {viewer.guestName}
        </p>
      )}
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="answer-details" className="sr-only">
            Your answer
          </label>
          <textarea
            id="answer-details"
            rows={4}
            required
            placeholder="Share what you know…"
            value={draft.values.details}
            onChange={(event) => draft.setValue("details", event.target.value)}
            className={inputClass}
          />
          {fieldErrors.details && (
            <p className={fieldErrorClass}>{fieldErrors.details}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={status === "submitting"}
            className={buttonClass}
          >
            {status === "submitting" ? "Posting..." : "Post answer"}
          </button>
          {hasDraft && (
            <button
              type="button"
              onClick={handleDiscard}
              className="text-xs text-zinc-500 underline underline-offset-4 dark:text-zinc-400"
            >
              Discard draft
            </button>
          )}
          {draft.pending && (
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Saving…
            </span>
          )}
          {!draft.pending && draft.savedAt && !draft.saveFailed && (
            <span className="text-xs text-emerald-600 dark:text-emerald-400">
              Draft saved · {formatDraftTime(draft.savedAt)}
            </span>
          )}
          {draft.saveFailed && (
            <span className="text-xs text-amber-600 dark:text-amber-400">
              Draft not saved — storage unavailable in this browser.
            </span>
          )}
        </div>
        {formError && <p className={formErrorClass}>{formError}</p>}
      </form>
    </div>
  );
}
