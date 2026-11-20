"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass, formErrorClass, inputClass } from "./ui";

export default function ReclaimPanel() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [status, setStatus] = useState("idle");
  const [formError, setFormError] = useState("");
  const [reclaimed, setReclaimed] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!code.trim()) {
      setFormError("Recovery code is required.");
      return;
    }
    setStatus("verifying");
    setFormError("");
    try {
      const response = await fetch("/api/qa/reclaim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const body = await response.json();
      if (response.ok) {
        setReclaimed(body.viewer ?? null);
        setCode("");
        setStatus("idle");
        setOpen(false);
        router.refresh();
        return;
      }
      setFormError(body.error ?? "Could not verify the recovery code.");
      setStatus("idle");
    } catch {
      setFormError("Network error. Please try again.");
      setStatus("idle");
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      {reclaimed && (
        <p className="rounded-lg border border-green-300 bg-green-50 p-3 text-sm text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-300">
          Welcome back, {reclaimed.guestName} — your questions and answers are
          restored in this browser.
        </p>
      )}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="w-fit text-sm font-medium text-emerald-600 underline underline-offset-4 dark:text-emerald-400"
        >
          Posted before? Restore your posts with a recovery code
        </button>
      )}
      {open && (
        <form onSubmit={handleSubmit} className="flex flex-col gap-2">
          <label htmlFor="reclaim-code" className="text-sm font-medium">
            Recovery code
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="reclaim-code"
              type="text"
              required
              placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className={`${inputClass} max-w-xs font-mono uppercase`}
            />
            <button
              type="submit"
              disabled={status === "verifying"}
              className={buttonClass}
            >
              {status === "verifying" ? "Verifying..." : "Restore"}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setFormError("");
              }}
              className="text-xs text-zinc-500 underline underline-offset-4 dark:text-zinc-400"
            >
              Cancel
            </button>
          </div>
          {formError && <p className={formErrorClass}>{formError}</p>}
        </form>
      )}
    </div>
  );
}
