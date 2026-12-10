"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  buttonClass,
  fieldErrorClass,
  formErrorClass,
  inputClass,
  secondaryButtonClass,
} from "./ui";

export default function QuestionOwnerActions({ question, onChanged }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState("idle");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");

  if (!question.canEdit) {
    return null;
  }

  function startEdit() {
    setDraft({
      title: question.title ?? "",
      details: question.details ?? "",
      topic: question.topic ?? "",
    });
    setFieldErrors({});
    setFormError("");
    setEditing(true);
  }

  async function handleSave(event) {
    event.preventDefault();
    const clientErrors = {};
    if (!draft.title.trim()) {
      clientErrors.title = "Title is required.";
    }
    if (!draft.details.trim()) {
      clientErrors.details = "Details are required.";
    }
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      return;
    }
    setStatus("saving");
    try {
      const response = await fetch(`/api/questions/${question.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const body = await response.json();
      if (response.ok) {
        setEditing(false);
        setDraft(null);
        setStatus("idle");
        router.refresh();
        if (onChanged) {
          await onChanged();
        }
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
      setFormError("Network error. Please try again.");
      setStatus("idle");
    }
  }

  async function handleDelete() {
    if (!window.confirm(`Delete "${question.title}"? Its answers will be removed too. This cannot be undone.`)) {
      return;
    }
    setStatus("deleting");
    try {
      const response = await fetch(`/api/questions/${question.id}`, {
        method: "DELETE",
      });
      if (response.ok) {
        setStatus("idle");
        if (onChanged) {
          await onChanged();
        } else {
          router.push("/questions");
        }
        router.refresh();
        return;
      }
      const body = await response.json();
      setFormError(body.error ?? "Could not delete the question.");
      setStatus("idle");
    } catch {
      setFormError("Network error. Please try again.");
      setStatus("idle");
    }
  }

  if (editing) {
    return (
      <form
        onSubmit={handleSave}
        className="mt-2 flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={`q-edit-title-${question.id}`} className="text-sm font-medium">
            Title
          </label>
          <input
            id={`q-edit-title-${question.id}`}
            type="text"
            required
            value={draft.title}
            onChange={(event) =>
              setDraft((current) => ({ ...current, title: event.target.value }))
            }
            className={inputClass}
          />
          {fieldErrors.title && (
            <p className={fieldErrorClass}>{fieldErrors.title}</p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`q-edit-details-${question.id}`} className="text-sm font-medium">
            Details
          </label>
          <textarea
            id={`q-edit-details-${question.id}`}
            rows={4}
            value={draft.details}
            onChange={(event) =>
              setDraft((current) => ({ ...current, details: event.target.value }))
            }
            className={inputClass}
          />
          {fieldErrors.details && (
            <p className={fieldErrorClass}>{fieldErrors.details}</p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`q-edit-topic-${question.id}`} className="text-sm font-medium">
            Topic
          </label>
          <input
            id={`q-edit-topic-${question.id}`}
            type="text"
            value={draft.topic}
            onChange={(event) =>
              setDraft((current) => ({ ...current, topic: event.target.value }))
            }
            className={inputClass}
          />
          {fieldErrors.topic && (
            <p className={fieldErrorClass}>{fieldErrors.topic}</p>
          )}
        </div>
        {formError && <p className={formErrorClass}>{formError}</p>}
        <div className="flex gap-3">
          <button type="submit" disabled={status === "saving"} className={buttonClass}>
            {status === "saving" ? "Saving..." : "Save changes"}
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setDraft(null);
            }}
            disabled={status === "saving"}
            className={secondaryButtonClass}
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" onClick={startEdit} className={secondaryButtonClass}>
        Edit
      </button>
      <button
        type="button"
        onClick={handleDelete}
        disabled={status === "deleting"}
        className="rounded-full border border-red-300 px-4 py-1.5 text-xs font-medium text-red-700 transition-all hover:border-red-500/60 hover:shadow-[0_0_14px_rgba(239,68,68,0.25)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-50 dark:border-red-800 dark:text-red-400"
      >
        {status === "deleting" ? "Deleting..." : "Delete"}
      </button>
      {formError && <p className={formErrorClass}>{formError}</p>}
    </div>
  );
}
