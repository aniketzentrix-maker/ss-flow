"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { UseFormWatch } from "react-hook-form";

export type DraftSaveStatus = "idle" | "saving" | "saved" | "offline" | "error";

type AutosaveResult = {
  id: string;
  leadNumber: string;
  created: boolean;
  autosavedAt: string;
};

function stableStringify(value: unknown): string {
  if (value == null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries.map(([key, val]) => `${JSON.stringify(key)}:${stableStringify(val)}`).join(",")}}`;
}

// The API stores contentHash as an identifier, not as the form contents.
// Hashing keeps large/Unicode-rich drafts well below the database/API limit.
function contentHash(value: unknown): string {
  const input = stableStringify(value);
  let first = 2166136261;
  let second = 16777619;
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ (code + index), 2246822519);
  }
  return `${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0).toString(16).padStart(8, "0")}`;
}

function localKey(userHint: string) {
  return `ssflow:lead-draft:${userHint || "session"}`;
}

export function useLeadDraftAutosave<T extends Record<string, unknown>>({
  watch,
  enabled,
  initialDraftId,
  userHint,
  buildPayload,
}: {
  watch: UseFormWatch<T>;
  enabled: boolean;
  initialDraftId?: string;
  userHint: string;
  buildPayload: (
    values: T,
    meta: { draftId: string | null; contentHash: string; meaningfulChange: boolean },
  ) => Record<string, unknown>;
}) {
  const [draftId, setDraftId] = useState<string | null>(initialDraftId ?? null);
  const [leadNumber, setLeadNumber] = useState<string | null>(null);
  const [status, setStatus] = useState<DraftSaveStatus>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const draftIdRef = useRef(draftId);
  const lastHashRef = useRef<string>("");
  const lastSyncedHashRef = useRef<string>("");
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const periodicRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    draftIdRef.current = draftId;
  }, [draftId]);

  useEffect(() => {
    if (initialDraftId) setDraftId(initialDraftId);
  }, [initialDraftId]);

  const persistLocal = useCallback(
    (values: T, id: string | null) => {
      try {
        localStorage.setItem(
          localKey(userHint),
          JSON.stringify({ draftId: id, values, savedAt: new Date().toISOString() }),
        );
      } catch {
        /* ignore quota */
      }
    },
    [userHint],
  );

  const clearLocal = useCallback(() => {
    try {
      localStorage.removeItem(localKey(userHint));
    } catch {
      /* ignore */
    }
  }, [userHint]);

  const saveNow = useCallback(
    async (values: T, opts?: { forceMeaningful?: boolean; beacon?: boolean }) => {
      if (!enabled) return null;
      const hash = contentHash(values);
      const meaningfulChange =
        opts?.forceMeaningful === true || hash !== lastSyncedHashRef.current;
      // Skip no-op network saves unless forced (still keep local copy).
      if (!meaningfulChange && draftIdRef.current && !opts?.forceMeaningful) {
        persistLocal(values, draftIdRef.current);
        return null;
      }

      if (savingRef.current) {
        if (opts?.beacon && typeof navigator.sendBeacon === "function") {
          const payload = buildPayload(values, {
            draftId: draftIdRef.current,
            contentHash: hash,
            meaningfulChange,
          });
          persistLocal(values, draftIdRef.current);
          const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
          navigator.sendBeacon("/api/v1/leads/draft", blob);
          return null;
        }
        pendingRef.current = true;
        persistLocal(values, draftIdRef.current);
        return null;
      }

      savingRef.current = true;
      setStatus(navigator.onLine ? "saving" : "offline");
      setError(null);
      persistLocal(values, draftIdRef.current);

      const payload = buildPayload(values, {
        draftId: draftIdRef.current,
        contentHash: hash,
        meaningfulChange,
      });

      try {
        if (!navigator.onLine) {
          setStatus("offline");
          return null;
        }

        if (opts?.beacon && typeof navigator.sendBeacon === "function") {
          const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
          const ok = navigator.sendBeacon("/api/v1/leads/draft", blob);
          if (ok) {
            lastSyncedHashRef.current = hash;
            setStatus("saved");
            setLastSavedAt(new Date().toISOString());
            return null;
          }
        }

        const response = await fetch("/api/v1/leads/draft", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "idempotency-key": crypto.randomUUID(),
          },
          body: JSON.stringify(payload),
          keepalive: Boolean(opts?.beacon),
        });
        const json = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(json?.error?.message ?? "Draft save failed");
        }
        const data = json.data as AutosaveResult;
        draftIdRef.current = data.id;
        setDraftId(data.id);
        setLeadNumber(data.leadNumber);
        lastSyncedHashRef.current = hash;
        setLastSavedAt(data.autosavedAt);
        setStatus("saved");
        persistLocal(values, data.id);
        return data;
      } catch (err) {
        setStatus(navigator.onLine ? "error" : "offline");
        setError(err instanceof Error ? err.message : "Draft save failed");
        return null;
      } finally {
        savingRef.current = false;
        if (pendingRef.current) {
          pendingRef.current = false;
          const latest = watch();
          void saveNow(latest as T);
        }
      }
    },
    [buildPayload, enabled, persistLocal, watch],
  );

  // Debounced autosave on form changes
  useEffect(() => {
    if (!enabled) return;
    const subscription = watch((values) => {
      const hash = contentHash(values);
      if (hash === lastHashRef.current) return;
      lastHashRef.current = hash;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        void saveNow(values as T);
      }, 1500);
    });
    return () => {
      subscription.unsubscribe();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [enabled, saveNow, watch]);

  // Periodic safety net while the form is open
  useEffect(() => {
    if (!enabled) return;
    periodicRef.current = setInterval(() => {
      void saveNow(watch() as T);
    }, 60_000);
    return () => {
      if (periodicRef.current) clearInterval(periodicRef.current);
    };
  }, [enabled, saveNow, watch]);

  // Flush on hide / unload + sync when back online
  useEffect(() => {
    if (!enabled) return;

    const flush = () => {
      void saveNow(watch() as T, { beacon: true, forceMeaningful: true });
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const onOnline = () => {
      void saveNow(watch() as T, { forceMeaningful: true });
    };

    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
    };
  }, [enabled, saveNow, watch]);

  const readLocal = useCallback(() => {
    try {
      const raw = localStorage.getItem(localKey(userHint));
      if (!raw) return null;
      return JSON.parse(raw) as { draftId: string | null; values: T; savedAt: string };
    } catch {
      return null;
    }
  }, [userHint]);

  return {
    draftId,
    setDraftId,
    leadNumber,
    setLeadNumber,
    status,
    lastSavedAt,
    error,
    saveNow,
    clearLocal,
    readLocal,
    markSyncedHash: (values: T) => {
      lastSyncedHashRef.current = contentHash(values);
      lastHashRef.current = lastSyncedHashRef.current;
    },
  };
}

export function draftSaveStatusLabel(status: DraftSaveStatus, lastSavedAt: string | null) {
  if (status === "saving") return "Saving…";
  if (status === "offline") return "Offline – Changes pending sync";
  if (status === "error") return "Save failed – Retry";
  if (status === "saved") {
    if (!lastSavedAt) return "Saved";
    const at = new Date(lastSavedAt);
    return `Saved ${at.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`;
  }
  return "";
}
