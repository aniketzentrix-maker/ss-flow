"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { usePost } from "@/components/use-post";

export type BellNote = {
  id: string;
  title: string;
  body: string;
  href: string | null;
  unread: boolean;
  when: string;
};

/** Lead-only links should open the Quotations dialog (older notifications). */
function resolveNotificationHref(href: string | null) {
  if (!href) return null;
  try {
    const url = new URL(href, window.location.origin);
    if (url.origin !== window.location.origin || !url.pathname.startsWith("/")) return null;
    if (/^\/leads\/[^/]+\/?$/.test(url.pathname)) {
      if (!url.searchParams.has("quotation") && url.searchParams.get("open") !== "quotations") {
        url.searchParams.set("open", "quotations");
      }
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

function isQuotationLeadHref(href: string | null) {
  if (!href) return false;
  return (
    href.startsWith("/leads/") &&
    (href.includes("quotation=") ||
      href.includes("open=quotations") ||
      /^\/leads\/[^/?#]+$/.test(href))
  );
}

type NotificationsPayload = {
  unread?: number;
  notes?: BellNote[];
};

export function NotificationBell({
  notes: initialNotes,
  unread: initialUnread,
  variant = "default",
}: {
  notes: BellNote[];
  unread: number;
  variant?: "default" | "desk";
}) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState(initialNotes);
  const [unread, setUnread] = useState(initialUnread);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { post, pending } = usePost();

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/notifications?take=8", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: NotificationsPayload;
      } | null;
      if (!res.ok || !json?.data) return;
      setUnread(Number(json.data.unread ?? 0));
      setNotes(Array.isArray(json.data.notes) ? json.data.notes : []);
    } catch {
      // Keep last-known bell state if the refresh fails.
    }
  }, []);

  useEffect(() => {
    setNotes(initialNotes);
    setUnread(initialUnread);
  }, [initialNotes, initialUnread]);

  // Live refresh so seniors see new approval requests without a hard reload.
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    function onFocus() {
      void refresh();
    }
    function onVisible() {
      if (document.visibilityState === "visible") void refresh();
    }
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    void refresh();
    function onPointer(event: MouseEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, refresh]);

  return (
    <div className={`relative ${variant === "desk" ? "" : "ml-auto md:ml-0"}`} ref={ref}>
      <button
        type="button"
        className={`cursor-pointer relative grid size-10 place-items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] transition hover:bg-[var(--bg)] hover:text-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${variant === "desk" ? "" : "rounded-[10px] border-border"}`}
        aria-label="Notifications"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((value) => !value)}
      >
        <Bell className="size-4" />
        {unread > 0 ? (
          <span className="absolute -top-1 -right-1 grid min-w-5 place-items-center rounded-full bg-[#b42318] px-1 text-[10px] font-bold text-white">
            {unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute top-12 right-0 z-40 w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-border bg-card shadow-lg"
        >
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <p className="font-semibold">Notifications</p>
            <button
              type="button"
              disabled={unread === 0 || pending}
              className="cursor-pointer text-sm font-semibold text-accent transition hover:text-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
              onClick={() => {
                void post("/api/v1/notifications/read", {}).then(() => {
                  void refresh();
                });
              }}
            >
              {pending ? "Updating…" : "Mark all read"}
            </button>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {notes.length ? (
              notes.map((note) => {
                const href = resolveNotificationHref(note.href);
                const openQuote = isQuotationLeadHref(note.href);
                const body = (
                  <>
                    <span className="flex items-start justify-between gap-2">
                      <span className={`font-semibold ${href ? "text-accent" : ""}`}>
                        {note.title}
                      </span>
                      {note.unread ? (
                        <span
                          className="mt-1 size-2 shrink-0 rounded-full bg-danger"
                          aria-label="Unread"
                        />
                      ) : null}
                    </span>
                    <span className="mt-1 block text-sm text-muted">{note.body}</span>
                    {openQuote ? (
                      <span className="mt-1.5 block text-xs font-semibold text-accent">
                        Open quotation to review & edit →
                      </span>
                    ) : null}
                    <span className="mt-1 block text-xs text-muted">{note.when}</span>
                  </>
                );
                return href ? (
                  <Link
                    key={note.id}
                    href={href}
                    onClick={(event) => {
                      event.preventDefault();
                      setOpen(false);
                      router.push(href);
                    }}
                    className="block cursor-pointer border-b border-border px-4 py-3 last:border-b-0 transition hover:bg-accent-soft"
                  >
                    {body}
                  </Link>
                ) : (
                  <div key={note.id} className="border-b border-border px-4 py-3 last:border-b-0">
                    {body}
                  </div>
                );
              })
            ) : (
              <p className="px-4 py-6 text-sm text-muted">No notifications yet.</p>
            )}
          </div>
          <Link
            href="/notifications"
            onClick={() => setOpen(false)}
            className="block border-t border-border px-4 py-3 text-center text-sm font-semibold transition hover:bg-accent-soft hover:text-accent"
          >
            View all
          </Link>
        </div>
      ) : null}
    </div>
  );
}
