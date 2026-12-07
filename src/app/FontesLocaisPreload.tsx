"use client";

import { preload } from "react-dom";

// React deduplicates these hints across SSR and hydration; preload only Latin.
export default function FontesLocaisPreload() {
  preload("/fonts/chefe/archivo-latin.7150c0ec5ad3.woff2", { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  preload("/fonts/chefe/geist-mono-latin.5f3d6ad60f29.woff2", { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  return null;
}
