import type { Metadata } from "next";
import "@fragments-sdk/ui/styles"; // component styles
import "./theme.scss"; // design tokens (--fui-*), derived from our seed values
import "./globals.css";
import { AppHeader } from "@/components/AppHeader";
import { Providers } from "@/components/Providers";

export const metadata: Metadata = {
  title: "Recovery Coach",
  description: "Daily readiness from your Whoop data, analysed by Claude",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-theme is set in the server HTML so the first paint is already dark (no light flash).
    // suppressHydrationWarning: the theme provider also manages this attribute in the browser.
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <body>
        <Providers>
          <AppHeader />
          {children}
        </Providers>
      </body>
    </html>
  );
}
