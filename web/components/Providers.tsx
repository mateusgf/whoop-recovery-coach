"use client";

import { ThemeProvider } from "@fragments-sdk/ui";

// Dark only. `mode` (controlled) rather than `defaultMode`, so a theme saved in
// localStorage from earlier visits can't switch it back to light.
export function Providers({ children }: { children: React.ReactNode }) {
  return <ThemeProvider mode="dark">{children}</ThemeProvider>;
}
