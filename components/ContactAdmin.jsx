"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDate } from "@/lib/formatDate";
import {
  buttonClass,
  dangerPanelClass,
  deleteButtonClass,
  fieldErrorClass,
  formErrorClass,
  inputClass,
  labelClass,
  secondaryButtonClass,
} from "./ui";

const editedBadgeClass =
  "rounded-full bg-zinc-200 px-2 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";

function emptyDraft() {
  return { name: "", email: "", message: "" };
}

function draftFromSubmission(submission) {
  return {
    name: submission.name ?? "",
    email: submission.email ?? "",
    message: submission.message ?? "",
  };
}

export default function ContactAdmin() {
  const [submissions, setSubmissions] = useState(null);
  const [listError, setListError] = useState("");
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState(emptyDraft());
  const [status, setStatus] = useState("idle");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busyId, setBusyId] = useState(null);

  const fetchSubmissions = useCallback(async () => {
    const response = await fetch("/api/contacts", { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) {
      throw new Error(body.error ?? "Could not load submissions.");
    }
    return Array.isArray(body.submissions) ? body.submissions : [];
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchSubmissions()
      .then((loaded) => {
        if (!cancelled) {
          setSubmissions(loaded);
          setListError("");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setListError("Network error. Could not load submissions.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [fetchSubmissions]);

  const refreshSubmissions = useCallback(async () => {
    try {
      const loaded = await fetchSubmissions();
      setSubmissions(loaded);
      setListError("");
    } catch (error) {
      setListError(
        error?.message || "Network error. Could not load submissions."
      );
    }
  }, [fetchSubmissions]);

  function openEdit(submission) {
    setEditing(submission.id);
    setDraft(draftFromSubmission(submission));
    setFieldErrors({});
    setFormError("");
  }

  function closeEdit() {
    setEditing(null);
    setDraft(emptyDraft());
    setFieldErrors({});
    setFormError("");
  }

  async function handleSave(event) {
    event.preventDefault();
    setStatus("saving");
    setFieldErrors({});
    setFormError("");
    try {
      const response = await fetch(`/api/contacts/${editing}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const body = await response.json();
      if (response.ok) {
        closeEdit();
        setStatus("idle");
        await refreshSubmissions();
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

  async function handleDelete(submission) {
    if (
      !window.confirm(
        `Delete the submission from "${submission.name}"? This cannot be undone.`
      )
    ) {
      return;
    }
    setBusyId(submission.id);
    try {
      const response = await fetch(`/api/contacts/${submission.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const body = await response.json();
        setListError(body.error ?? "Could not delete the submission.");
        return;
      }
      // Never leave an inline editor pointed at a deleted row.
      if (editing === submission.id) {
        closeEdit();
      }
      await refreshSubmissions();
    } catch {
      setListError("Network error. Could not delete the submission.");
    } finally {
      setBusyId(null);
    }
  }

  if (submissions === null) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Loading submissions...
        </p>
        {listError && <p className={fieldErrorClass}>{listError}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">
          {submissions.length} submission{submissions.length === 1 ? "" : "s"}
        </h2>
      </div>
      {listError && (
        <div className={dangerPanelClass}>
          <p>{listError}</p>
          <button
            type="button"
            onClick={refreshSubmissions}
            className={secondaryButtonClass}
          >
            Retry
          </button>
        </div>
      )}
      {submissions.length === 0 && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No submissions yet. Messages sent through the public contact forms
          will appear here.
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {submissions.map((submission) => (
          <li
            key={submission.id}
            className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
          >
            {editing === submission.id ? (
              <form onSubmit={handleSave} className="flex flex-col gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="contact-name" className={labelClass}>
                    Name
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    required
                    value={draft.name}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        name: event.target.value,
                      }))
                    }
                    className={inputClass}
                  />
                  {fieldErrors.name && (
                    <p className={fieldErrorClass}>{fieldErrors.name}</p>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="contact-email" className={labelClass}>
                    Email
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    required
                    value={draft.email}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        email: event.target.value,
                      }))
                    }
                    className={inputClass}
                  />
                  {fieldErrors.email && (
                    <p className={fieldErrorClass}>{fieldErrors.email}</p>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="contact-message" className={labelClass}>
                    Message
                  </label>
                  <textarea
                    id="contact-message"
                    rows={3}
                    required
                    value={draft.message}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        message: event.target.value,
                      }))
                    }
                    className={inputClass}
                  />
                  {fieldErrors.message && (
                    <p className={fieldErrorClass}>{fieldErrors.message}</p>
                  )}
                </div>
                {formError && <p className={formErrorClass}>{formError}</p>}
                <div className="flex gap-3">
                  <button
                    type="submit"
                    disabled={status === "saving"}
                    className={buttonClass}
                  >
                    {status === "saving" ? "Saving..." : "Save changes"}
                  </button>
                  <button
                    type="button"
                    onClick={closeEdit}
                    disabled={status === "saving"}
                    className={secondaryButtonClass}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">
                    {submission.name}
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    {submission.email}
                  </span>
                  {submission.updatedAt && (
                    <span className={editedBadgeClass}>edited</span>
                  )}
                </div>
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  {submission.message}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  received {formatDate(submission.submittedAt)}
                  {submission.updatedAt
                    ? ` · edited ${formatDate(submission.updatedAt)}`
                    : ""}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(submission)}
                    className={secondaryButtonClass}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(submission)}
                    disabled={busyId === submission.id}
                    className={deleteButtonClass}
                  >
                    Delete
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
