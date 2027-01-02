"use client";

import { createContext, useContext, useEffect, useState } from "react";

const DialogCloseContext = createContext<(() => void) | null>(null);

export function useDialogClose() {
  return useContext(DialogCloseContext);
}

export function CreateDialog({
  label,
  title,
  children,
  secondary = false,
  closeOnSave = true,
  wide = false,
  triggerClassName,
  defaultOpen = false,
  onOpen,
}: {
  secondary?: boolean;
  closeOnSave?: boolean;
  wide?: boolean;
  triggerClassName?: string;
  label: React.ReactNode;
  title: string;
  children: React.ReactNode;
  /** Open immediately (e.g. deep-link from a notification). */
  defaultOpen?: boolean;
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className={
          triggerClassName ?? (secondary ? "cursor-pointer btn-ghost" : "cursor-pointer btn-primary")
        }
        onClick={() => { onOpen?.(); setOpen(true); }}
      >
        {label}
      </button>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#242626]/55 p-3 sm:items-center sm:p-6"
          onMouseDown={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={`max-h-[92vh] w-full ${wide ? "max-w-6xl" : "max-w-2xl"} overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-lg`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">{title}</h2>
              <button
                type="button"
                className="cursor-pointer btn-ghost h-10"
                onClick={() => setOpen(false)}
              >
                Close
              </button>
            </div>
            <DialogCloseContext.Provider value={closeOnSave ? () => setOpen(false) : null}>
              {children}
            </DialogCloseContext.Provider>
          </div>
        </div>
      ) : null}
    </>
  );
}
