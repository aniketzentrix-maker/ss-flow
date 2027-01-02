"use client";

import { useState, type ReactNode } from "react";

export function LeadSections({ overview, products, history, count }: {
  overview: ReactNode;
  products: ReactNode;
  history: ReactNode;
  count: number;
}) {
  const [section, setSection] = useState("Overview");
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <nav aria-label="Lead sections" className="flex flex-wrap gap-4 border-b border-border">
        {["Overview", "Products", "Timeline"].map(name => (
          <button key={name} type="button" aria-pressed={section === name} onClick={() => setSection(name)}
            className="border-b-2 border-transparent px-1 py-3 text-sm font-medium text-muted aria-pressed:border-accent aria-pressed:text-accent">
            {name}{name === "Products" ? ` (${count})` : ""}
          </button>
        ))}
      </nav>
      <div hidden={section !== "Overview"}>{overview}</div>
      <div hidden={section === "Timeline"}>{products}</div>
      <div hidden={section !== "Timeline"}>{history}</div>
    </div>
  );
}
