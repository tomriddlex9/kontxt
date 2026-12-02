"use client";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

// UI preferences kept per viewer. Storage access is wrapped so the app
// still works where localStorage is blocked.
const safeStorage = createJSONStorage(() => {
  try {
    const k = "__cs_probe";
    window.localStorage.setItem(k, "1");
    window.localStorage.removeItem(k);
    return window.localStorage;
  } catch {
    const mem = new Map<string, string>();
    return {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    };
  }
});

interface UiState {
  engineerView: boolean;
  previewAs: string | null;
  domain: "HR" | "Finance" | "IT";
  setEngineerView: (v: boolean) => void;
  setPreviewAs: (id: string | null) => void;
  setDomain: (d: UiState["domain"]) => void;
}

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      engineerView: false,
      previewAs: null,
      domain: "HR",
      setEngineerView: (engineerView) => set({ engineerView }),
      setPreviewAs: (previewAs) => set({ previewAs }),
      setDomain: (domain) => set({ domain }),
    }),
    { name: "context-studio-ui", storage: safeStorage },
  ),
);
