#!/usr/bin/env node
/**
 * Unit tests for planPublish (lib/draftStorage.js) — the decision that
 * governs what happens to the form after a successful post:
 *   "keep"  = text typed while the post was in flight survives
 *   "reset" = the form may be cleared back to empty
 */
import { planPublish } from "../lib/draftStorage.js";

let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) {
    passed += 1;
    console.log(`ok   - ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL - ${name}${detail ? ` (${detail})` : ""}`);
  }
};

// Nothing typed during the flight -> reset is safe.
check(
  "unchanged during flight -> reset",
  planPublish({ title: "A", details: "B", topic: "" }, { title: "A", details: "B", topic: "" }) === "reset"
);
check(
  "no submitted snapshot (e.g. discard path) -> reset",
  planPublish({ title: "A" }, null) === "reset"
);
check(
  "undefined current values -> reset",
  planPublish(undefined, { title: "A" }) === "reset"
);
// Typed during the flight -> keep.
check(
  "extra text typed during flight -> keep",
  planPublish(
    { title: "A", details: "B plus newer words", topic: "" },
    { title: "A", details: "B", topic: "" }
  ) === "keep"
);
check(
  "new field filled during flight -> keep",
  planPublish({ title: "A", details: "B", topic: "sql" }, { title: "A", details: "B", topic: "" }) === "keep"
);
check(
  "text removed and retyped during flight -> keep (still content)",
  planPublish({ details: "rewritten" }, { details: "original" }) === "keep"
);
// Typed during the flight but nothing left to keep -> reset.
check(
  "emptied during flight -> reset (nothing to preserve)",
  planPublish({ title: "", details: "" }, { title: "A", details: "B" }) === "reset"
);
check(
  "whitespace-only after flight -> reset (no content)",
  planPublish({ details: "   " }, { details: "original" }) === "reset"
);

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed > 0 ? 1 : 0;
