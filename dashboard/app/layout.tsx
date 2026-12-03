import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Mine Site Sensor Monitor",
  description: "Portfolio OT/IIoT sensor monitoring dashboard",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-status-ok focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-panel-bg"
        >
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
