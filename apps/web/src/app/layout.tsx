import { connection } from "next/server";
import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Providers } from "@/components/shell/providers";
import "./globals.css";
export const metadata: Metadata = {
  title: { default: "Context Studio", template: "%s · Context Studio" },
  description:
    "Build, test and run governed Contexts from Helio Knowledge Products.",
};
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Every HTML document, including login, must receive a fresh CSP nonce.
  await connection();
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:bg-ink focus:p-3 focus:text-white"
        >
          Skip to content
        </a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
