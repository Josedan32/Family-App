import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";

import { ToastStack } from "@/components/ui/ToastStack";
import { THEME_STORAGE_KEY } from "@/lib/theme";

export const metadata: Metadata = {
  title: "Orbit",
  manifest: "/manifest.webmanifest",
  // iOS keeps the icon it saw at an address, so a new drawing needs a new name.
  // Declaring any icon here drops the link Next adds for icon.svg.
  icons: {
    icon: { url: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    apple: { url: "/orbit-apple-touch.png", sizes: "180x180", type: "image/png" },
  },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Orbit" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Renders <meta name="viewport" content="...viewport-fit=cover">, required
  // for env(safe-area-inset-*) to resolve to anything but 0.
  viewportFit: "cover",
  themeColor: "#0F766E",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-CO">
      <body>
        {/* Runs before paint so a stored theme applies immediately — without
            this, the page would flash the system theme first. */}
        <Script id="theme-init" strategy="beforeInteractive">
          {`try {
            var t = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
            if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
          } catch (e) {}`}
        </Script>
        {children}
        <ToastStack />
      </body>
    </html>
  );
}
