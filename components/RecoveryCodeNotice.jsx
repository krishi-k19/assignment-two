"use client";

import { useState } from "react";

export default function RecoveryCodeNotice({ code, guestName }) {
  const [copied, setCopied] = useState(false);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
      <p className="font-semibold">
        You are posting as {guestName}. Save your recovery code now.
      </p>
      <div className="flex items-center gap-3">
        <code className="rounded bg-white px-3 py-1.5 font-mono text-base font-semibold tracking-wider text-emerald-900 dark:bg-black dark:text-emerald-200">
          {code}
        </code>
        <button
          type="button"
          onClick={copyCode}
          className="rounded-full border border-emerald-400 px-3 py-1 text-xs font-medium transition-colors hover:bg-emerald-100 dark:hover:bg-emerald-900"
        >
          {copied ? "Copied!" : "Copy"}
        </button>
      </div>
      <p className="text-xs">
        This code is the only way to reach your questions and answers from
        another browser or after clearing this one. It is shown only once.
      </p>
    </div>
  );
}
