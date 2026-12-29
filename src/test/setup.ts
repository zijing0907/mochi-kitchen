import "@testing-library/jest-dom/vitest";

import { refuseLiveDatabase } from "./local-only";

refuseLiveDatabase({ ...process.env, VITE_SUPABASE_URL: import.meta.env["VITE_SUPABASE_URL"] });

Object.defineProperty(window, "scrollTo", {
  writable: true,
  value: () => {},
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
