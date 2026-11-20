"use client";

import { buttonClass } from "./ui";

export default function ScrollToAskButton({ targetId = "ask" }) {
  function handleClick() {
    const section = document.getElementById(targetId);
    if (!section) {
      return;
    }
    section.scrollIntoView({ behavior: "smooth", block: "start" });
    const field = section.querySelector("input, textarea");
    if (field) {
      setTimeout(() => field.focus({ preventScroll: true }), 350);
    }
  }

  return (
    <button type="button" onClick={handleClick} className={buttonClass}>
      Ask a question
    </button>
  );
}
