"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { planPublish, clearDraft, loadDraft, saveDraft } from "@/lib/draftStorage";

const AUTOSAVE_DELAY_MS = 500;

export function useDraftForm(draftKey, emptyValues) {
  const emptyValuesRef = useRef(emptyValues);
  const [fieldNames] = useState(() => Object.keys(emptyValues));
  const [values, setValues] = useState(emptyValues);
  const [savedAt, setSavedAt] = useState(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [clearFailed, setClearFailed] = useState(false);
  const [restored, setRestored] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [lastSaved, setLastSaved] = useState(emptyValues);
  const timerRef = useRef(null);
  const publishedRef = useRef(false);
  // Tracks which draft key the current values belong to. When the key
  // changes (e.g. navigating between questions reuses the component), the
  // old values must never be saved under the new key.
  const activeKeyRef = useRef(draftKey);
  const valuesRef = useRef(values);
  const lastSavedJsonRef = useRef(JSON.stringify(emptyValues));
  const failedClearJsonRef = useRef(null);

  useEffect(() => {
    valuesRef.current = values;
  }, [values]);

  useEffect(() => {
    if (activeKeyRef.current !== draftKey) {
      // Key switched: empty the form SYNCHRONOUSLY so the autosave can
      // never persist the previous key's text under the new key, then
      // rehydrate from the new key's stored draft below.
      activeKeyRef.current = draftKey;
      publishedRef.current = false;
      lastSavedJsonRef.current = JSON.stringify(emptyValuesRef.current);
      setValues({ ...emptyValuesRef.current });
      setLastSaved({ ...emptyValuesRef.current });
      setSavedAt(null);
      setSaveFailed(false);
      setRestored(false);
    }
    const timer = setTimeout(() => {
      if (publishedRef.current) {
        setHydrated(true);
        return;
      }
      const empty = emptyValuesRef.current;
      const draft = loadDraft(draftKey);
      if (draft) {
        const next = { ...empty };
        let hasContent = false;
        for (const name of fieldNames) {
          if (typeof draft[name] === "string") {
            next[name] = draft[name];
            if (draft[name].trim()) {
              hasContent = true;
            }
          }
        }
        if (hasContent) {
          setValues(next);
          setLastSaved(next);
          setRestored(true);
          if (typeof draft.savedAt === "string") {
            const parsed = new Date(draft.savedAt);
            if (!Number.isNaN(parsed.getTime())) {
              setSavedAt(parsed);
            }
          }
        }
      }
      setHydrated(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [draftKey, fieldNames]);

  const hasContent = fieldNames.some(
    (name) => values[name] && values[name].trim()
  );
  const pending =
    hydrated &&
    hasContent &&
    JSON.stringify(values) !== JSON.stringify(lastSaved);

  const saveNow = useCallback(() => {
    if (publishedRef.current) {
      return;
    }
    if (activeKeyRef.current !== draftKey) {
      // A key switch is in flight — never save stale values.
      return;
    }
    const current = valuesRef.current;
    const contentExists = fieldNames.some(
      (name) => current[name] && current[name].trim()
    );
    if (!contentExists) {
      const removed = clearDraft(draftKey);
      setClearFailed(!removed);
      lastSavedJsonRef.current = JSON.stringify(emptyValuesRef.current);
      setLastSaved({ ...emptyValuesRef.current });
      setSavedAt(null);
      setSaveFailed(false);
      return;
    }
    const json = JSON.stringify(current);
    if (json === lastSavedJsonRef.current) {
      return;
    }
    const ok = saveDraft(draftKey, {
      ...current,
      savedAt: new Date().toISOString(),
    });
    if (ok) {
      lastSavedJsonRef.current = json;
      setLastSaved(current);
      setSavedAt(new Date());
      setSaveFailed(false);
    } else {
      setSaveFailed(true);
    }
  }, [draftKey, fieldNames]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    const timer = setTimeout(saveNow, AUTOSAVE_DELAY_MS);
    timerRef.current = timer;
    return () => clearTimeout(timer);
  }, [values, hydrated, saveNow]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    const flush = () => {
      saveNow();
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
    };
  }, [hydrated, saveNow]);

  const setValue = useCallback((name, value) => {
    if (publishedRef.current) {
      publishedRef.current = false;
    }
    setValues((current) => ({ ...current, [name]: value }));
  }, []);

  const stopDraft = useCallback(
    ({ resetForm, submittedValues = null }) => {
      publishedRef.current = true;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      const current = valuesRef.current;
      const before = JSON.stringify(current);
      const removed = clearDraft(draftKey);
      if (removed) {
        failedClearJsonRef.current = null;
        setClearFailed(false);
        const keep =
          resetForm && planPublish(current, submittedValues) === "keep";
        if (keep) {
          // The user kept typing while the post was in flight. Their
          // newer text survives publishing: it stays in the form and is
          // re-saved as the live draft (clearDraft just removed whatever
          // was stored). Only the autosave flag flips back on.
          publishedRef.current = false;
          const ok = saveDraft(draftKey, {
            ...current,
            savedAt: new Date().toISOString(),
          });
          if (ok) {
            lastSavedJsonRef.current = JSON.stringify(current);
            setLastSaved(current);
            setSavedAt(new Date());
            setSaveFailed(false);
          } else {
            lastSavedJsonRef.current = JSON.stringify(emptyValuesRef.current);
            setLastSaved({ ...emptyValuesRef.current });
            setSaveFailed(true);
          }
          return removed;
        }
        lastSavedJsonRef.current = JSON.stringify(emptyValuesRef.current);
        setLastSaved({ ...emptyValuesRef.current });
        setValues({ ...emptyValuesRef.current });
        setSavedAt(null);
        setSaveFailed(false);
        setRestored(false);
      } else {
        failedClearJsonRef.current = before;
        setClearFailed(true);
        publishedRef.current = false;
      }
      return removed;
    },
    [draftKey]
  );

  const discardDraft = useCallback(() => {
    return stopDraft({ resetForm: false });
  }, [stopDraft]);

  const markPublished = useCallback((submittedValues = null) => {
    return stopDraft({ resetForm: true, submittedValues });
  }, [stopDraft]);

  const retryClearDraft = useCallback(() => {
    const current = valuesRef.current;
    const typedSince =
      failedClearJsonRef.current !== null &&
      JSON.stringify(current) !== failedClearJsonRef.current &&
      fieldNames.some((name) => current[name] && current[name].trim());
    if (
      typedSince &&
      !window.confirm(
        "Retrying will replace the old saved draft with your latest text. Continue?"
      )
    ) {
      return false;
    }
    const removed = clearDraft(draftKey);
    setClearFailed(!removed);
    if (removed) {
      failedClearJsonRef.current = null;
      setSaveFailed(false);
      if (typedSince) {
        const ok = saveDraft(draftKey, {
          ...current,
          savedAt: new Date().toISOString(),
        });
        if (ok) {
          lastSavedJsonRef.current = JSON.stringify(current);
          setLastSaved(current);
          setSavedAt(new Date());
        } else {
          setSaveFailed(true);
        }
      } else {
        // Nothing typed since the failed clear: the stored draft is gone,
        // so the form must show empty values too — otherwise a refresh
        // would resurrect nothing, but the visible text and storage
        // disagree until the next keystroke.
        lastSavedJsonRef.current = JSON.stringify(emptyValuesRef.current);
        setLastSaved({ ...emptyValuesRef.current });
        setValues({ ...emptyValuesRef.current });
        setSavedAt(null);
        setRestored(false);
      }
    }
    return removed;
  }, [draftKey, fieldNames]);

  return {
    values,
    setValue,
    pending,
    savedAt,
    saveFailed,
    clearFailed,
    restored,
    discardDraft,
    markPublished,
    retryClearDraft,
  };
}

export function formatDraftTime(date) {
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}
