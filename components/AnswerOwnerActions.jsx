"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  buttonClass,
  deleteButtonClass,
  fieldErrorClass,
  formErrorClass,
  inputClass,
  secondaryButtonClass,
} from "./ui";

export default function AnswerOwnerActions({ answer, onChanged }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("idle");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");

  if (!answer.canEdit) {
    return null;
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!draft.trim()) {
      setFieldErrors({ details: "Answer is required." });
      return;
    }
    setStatus("saving");
    try {
      const response = await fetch(`/api/answers/${answer.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ details: draft }),
      });
      const body = await response.json();
      if (response.ok) {
        setEditing(false);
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
    if (!window.confirm("Delete this answer? This cannot be undone.")) {
      return;
    }
    setStatus("deleting");
    try {
      const response = await fetch(`/api/answers/${answer.id}`, {
        method: "DELETE",
      });
      if (response.ok) {
        setStatus("idle");
        router.refresh();
        return;
      }
      const body = await response.json();
      setFormError(body.error ?? "Could not delete the answer.");
      setStatus("idle");
    } catch {
      setFormError("Network error. Please try again.");
      setStatus("idle");
    }
  }

  if (editing) {
    return (
      <form onSubmit={handleSave} className="mt-2 flex flex-col gap-2">
        <textarea
          rows={3}
          required
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className={inputClass}
          aria-label="Edit answer"
        />
        {fieldErrors.details && (
          <p className={fieldErrorClass}>{fieldErrors.details}</p>
        )}
        {formError && <p className={formErrorClass}>{formError}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={status === "saving"} className={buttonClass}>
            {status === "saving" ? "Saving..." : "Save"}
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setDraft("");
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
    <div className="mt-1 flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => {
          setDraft(answer.details ?? "");
          setEditing(true);
        }}
        className={secondaryButtonClass}
      >
        Edit
      </button>
      <button
        type="button"
        onClick={handleDelete}
        disabled={status === "deleting"}
        className={deleteButtonClass}
      >
        {status === "deleting" ? "Deleting..." : "Delete"}
      </button>
      {formError && <p className={formErrorClass}>{formError}</p>}
    </div>
  );
}
