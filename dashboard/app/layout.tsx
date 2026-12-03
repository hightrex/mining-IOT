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
      <body className="min-h-screen font-sans antialiased">{children}</body>
    </html>
  );
}
