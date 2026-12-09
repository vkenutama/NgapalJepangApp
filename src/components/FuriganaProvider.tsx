"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export type FuriganaMode = "hover" | "show" | "hide";

interface FuriganaContextValue {
  furiganaMode: FuriganaMode;
  setFuriganaMode: (mode: FuriganaMode) => void;
}

const FuriganaContext = createContext<FuriganaContextValue>({
  furiganaMode: "hover",
  setFuriganaMode: () => {},
});

export function FuriganaProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [furiganaMode, setFuriganaMode] = useState<FuriganaMode>("hover");

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((data) => {
        const mode = data?.settings?.furiganaMode;
        if (mode === "hover" || mode === "show" || mode === "hide") {
          setFuriganaMode(mode);
        }
      })
      .catch(() => {});
  }, []);

  const contextValue = useMemo(
    () => ({ furiganaMode, setFuriganaMode }),
    [furiganaMode]
  );

  return (
    <FuriganaContext.Provider value={contextValue}>
      {children}
    </FuriganaContext.Provider>
  );
}

export function useFurigana() {
  return useContext(FuriganaContext);
}
