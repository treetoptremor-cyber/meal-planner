import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { RegisterWorker } from "@/components/offline/RegisterWorker";
import "./globals.css";

// Self-hosted (SIL Open Font License, see ./fonts), so builds never reach out for them.
const fraunces = localFont({
  src: [
    { path: "./fonts/fraunces-latin-soft-normal.woff2", style: "normal", weight: "100 900" },
    { path: "./fonts/fraunces-latin-soft-italic.woff2", style: "italic", weight: "100 900" },
  ],
  variable: "--font-fraunces",
  display: "swap",
  fallback: ["Georgia", "serif"],
});

const figtree = localFont({
  src: "./fonts/figtree-latin-wght-normal.woff2",
  weight: "300 900",
  variable: "--font-figtree",
  display: "swap",
  fallback: ["system-ui", "sans-serif"],
});

export const metadata: Metadata = {
  title: { default: "Déjeuner", template: "%s · Déjeuner" },
  description: "Plan the week from what you have.",
  applicationName: "Déjeuner",
  // iPhones take the Home Screen name, icon and full-screen view from these.
  appleWebApp: { capable: true, title: "Déjeuner", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#e6e1d6", colorScheme: "light" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${fraunces.variable} ${figtree.variable}`}>
      <body>
        {/* Blend against the paper inside the filter. An iOS scroll layer can hide the page
            background from mix-blend-mode, leaving a white rectangle around the painting. */}
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
          <defs>
            <filter id="paper-lift" colorInterpolationFilters="sRGB">
              <feColorMatrix type="matrix" values="1.17 0 0 0 -.048  0 1.22 0 0 .003  0 0 1.30 0 .027  0 0 0 1 0" result="lifted" />
              <feFlood floodColor="var(--paper)" result="paper" />
              <feBlend in="lifted" in2="paper" mode="multiply" />
              <feComposite in2="SourceAlpha" operator="in" />
            </filter>
          </defs>
        </svg>
        {children}
        <RegisterWorker />
      </body>
    </html>
  );
}
