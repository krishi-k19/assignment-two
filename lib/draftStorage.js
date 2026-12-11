export function loadDraft(key) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveDraft(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(key) {
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

// Decision for after a successful post: text typed while the request was
// in flight is NEWER than what was sent. It must never be wiped from the
// form (or the draft) — publishing only resets the form when the current
// values are still exactly what was submitted and there is nothing left
// to keep. Pure so it can be unit-tested outside React.
export function planPublish(currentValues, submittedValues) {
  const current = currentValues ?? {};
  const hasContent = Object.values(current).some(
    (v) => typeof v === "string" && v.trim()
  );
  const typedDuringFlight =
    submittedValues !== null &&
    submittedValues !== undefined &&
    JSON.stringify(current) !== JSON.stringify(submittedValues);
  return typedDuringFlight && hasContent ? "keep" : "reset";
}
