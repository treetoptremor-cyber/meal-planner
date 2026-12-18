import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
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
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#e6e1d6", colorScheme: "light" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${fraunces.variable} ${figtree.variable}`}>
      <body>
        {/* The paintings are multiplied onto the paper, after this slight lift (from the handoff's lift.svg). */}
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
          <defs>
            <filter id="paper-lift" colorInterpolationFilters="sRGB">
              <feColorMatrix type="matrix" values="1.17 0 0 0 -.048  0 1.22 0 0 .003  0 0 1.30 0 .027  0 0 0 1 0" />
            </filter>
          </defs>
        </svg>
        {children}
      </body>
    </html>
  );
}
