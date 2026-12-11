"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatDraftTime, useDraftForm } from "./useDraftForm";
import {
  buttonClass,
  fieldErrorClass,
  formErrorClass,
  inputClass,
  labelClass,
  secondaryButtonClass,
} from "./ui";
import RecoveryCodeNotice from "./RecoveryCodeNotice";

const EMPTY_VALUES = { title: "", details: "", topic: "" };
const DRAFT_KEY = "qa.draft.question";

const noticeClass =
  "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400";

export default function AskForm({ viewer }) {
  const router = useRouter();
  const draft = useDraftForm(DRAFT_KEY, EMPTY_VALUES);
  const [status, setStatus] = useState("idle");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [issued, setIssued] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    const clientErrors = {};
    if (!draft.values.title.trim()) {
      clientErrors.title = "Title is required.";
    }
    if (!draft.values.details.trim()) {
      clientErrors.details = "Details are required.";
    }
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setFormError("");
      return;
    }
    setStatus("submitting");
    setFieldErrors({});
    setFormError("");
    // The exact payload being sent. If the user keeps typing while the
    // request is in flight, markPublished keeps their newer text instead
    // of wiping the form back to this snapshot.
    const submitted = {
      title: draft.values.title,
      details: draft.values.details,
      topic: draft.values.topic,
    };
    try {
      const response = await fetch("/api/questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submitted),
      });
      const body = await response.json();
      if (response.status === 201) {
        draft.markPublished(submitted);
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
    <div id="ask" className="flex flex-col gap-3">
      {issued && (
        <RecoveryCodeNotice code={issued.code} guestName={issued.guestName} />
      )}
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Ask a question</h2>
          {hasDraft && (
            <button
              type="button"
              onClick={handleDiscard}
              className={secondaryButtonClass}
            >
              Discard draft
            </button>
          )}
        </div>
        {draft.restored && (
          <div className={noticeClass}>
            <span>Draft restored — you can continue or discard it.</span>
            <button
              type="button"
              onClick={handleDiscard}
              className="font-medium text-emerald-600 underline underline-offset-4 dark:text-emerald-400"
            >
              Discard
            </button>
          </div>
        )}
        {draft.clearFailed && (
          <div className={noticeClass}>
            <span>
              The saved draft could not be deleted from this browser — it may
              reappear after a refresh.
            </span>
            <button
              type="button"
              onClick={() => draft.retryClearDraft()}
              className="font-medium text-emerald-600 underline underline-offset-4 dark:text-emerald-400"
            >
              Retry
            </button>
          </div>
        )}
        {viewer?.guestName && (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Posting as {viewer.guestName}
          </p>
        )}
        <div className="flex flex-col gap-1">
          <label htmlFor="ask-title" className={labelClass}>
            Title
          </label>
          <input
            id="ask-title"
            type="text"
            required
            value={draft.values.title}
            onChange={(event) => draft.setValue("title", event.target.value)}
            className={inputClass}
          />
          {fieldErrors.title && (
            <p className={fieldErrorClass}>{fieldErrors.title}</p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="ask-details" className={labelClass}>
            Details
          </label>
          <textarea
            id="ask-details"
            rows={4}
            required
            value={draft.values.details}
            onChange={(event) => draft.setValue("details", event.target.value)}
            className={inputClass}
          />
          {fieldErrors.details && (
            <p className={fieldErrorClass}>{fieldErrors.details}</p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="ask-topic" className={labelClass}>
            Topic (optional)
          </label>
          <input
            id="ask-topic"
            type="text"
            list="ask-topic-suggestions"
            placeholder="e.g. Analytics, Python, Career"
            value={draft.values.topic}
            onChange={(event) => draft.setValue("topic", event.target.value)}
            className={inputClass}
          />
          <datalist id="ask-topic-suggestions">
            <option value="Analytics" />
            <option value="Python" />
            <option value="AI" />
            <option value="Career" />
            <option value="Projects" />
          </datalist>
          {fieldErrors.topic && (
            <p className={fieldErrorClass}>{fieldErrors.topic}</p>
          )}
        </div>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={status === "submitting"}
            className={buttonClass}
          >
            {status === "submitting" ? "Posting..." : "Post question"}
          </button>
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
