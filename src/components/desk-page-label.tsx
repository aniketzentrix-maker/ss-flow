"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";

type DeskPageNavState = {
  currentLabel: string | null;
  setCurrentLabel: (label: string | null) => void;
};

const DeskPageNavContext = createContext<DeskPageNavState | null>(null);

export function DeskPageNavProvider({ children }: { children: React.ReactNode }) {
  const [currentLabel, setCurrentLabel] = useState<string | null>(null);
  const value = useMemo(() => ({ currentLabel, setCurrentLabel }), [currentLabel]);
  return <DeskPageNavContext.Provider value={value}>{children}</DeskPageNavContext.Provider>;
}

export function useDeskPageNavLabel() {
  return useContext(DeskPageNavContext)?.currentLabel ?? null;
}

/** Set the last breadcrumb label for the current page (e.g. lead number, product name). */
export function DeskPageLabel({ label }: { label: string }) {
  const setCurrentLabel = useContext(DeskPageNavContext)?.setCurrentLabel;

  useEffect(() => {
    if (!setCurrentLabel) return;
    setCurrentLabel(label);
    return () => setCurrentLabel(null);
  }, [setCurrentLabel, label]);

  return null;
}
