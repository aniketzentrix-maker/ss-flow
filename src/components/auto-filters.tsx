"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

export const resetFilterClass = "inline-flex h-10 w-fit shrink-0 cursor-pointer items-center justify-center self-end rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 focus-visible:ring-2 focus-visible:ring-red-400";

function readFilters(form: HTMLFormElement, reset = false) {
  const params = new URLSearchParams();
  let active = false;
  for (const [name, raw] of new FormData(form)) {
    const value = String(raw).trim();
    if (!value) continue;
    const context = ["view", "tab", "pageSize", "sort", "dir"].includes(name);
    if (!context && reset) continue;
    if (!context) active = true;
    params.append(name, value);
  }
  return { active, query: params.toString() };
}

export function AutoFilters({ children, className, action }: {
  children: ReactNode;
  className: string;
  action?: string;
}) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [active, setActive] = useState(false);
  useEffect(() => () => clearTimeout(timer.current), []);

  function apply(form: HTMLFormElement, delay = 0, reset = false) {
    clearTimeout(timer.current);
    if (reset) {
      for (const field of Array.from(form.elements)) {
        if (field instanceof HTMLSelectElement) field.value = "";
        if (field instanceof HTMLInputElement && field.type !== "hidden") {
          if (field.type === "checkbox") field.checked = false;
          else field.value = "";
        }
      }
    }
    const { active, query } = readFilters(form, reset);
    setActive(active);
    const path = action || window.location.pathname;
    const navigate = () => router.replace(query ? path + "?" + query : path, { scroll: false });
    if (delay) timer.current = setTimeout(navigate, delay);
    else navigate();
  }

  return (
    <form
      ref={form => { if (form) setActive(readFilters(form).active); }}
      method="get"
      action={action}
      className={className}
      onSubmit={event => { event.preventDefault(); apply(event.currentTarget); }}
      onChange={event => {
        const field = event.target;
        const typing = field instanceof HTMLInputElement && ["text", "search", "number"].includes(field.type);
        apply(event.currentTarget, typing ? 300 : 0);
      }}
    >
      {children}
      {active && (
        <button type="button" className={resetFilterClass}
          onClick={event => apply(event.currentTarget.form!, 0, true)}>
          Reset
        </button>
      )}
    </form>
  );
}
