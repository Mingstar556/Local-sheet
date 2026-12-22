import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Local Sheet",
  description: "Minimal Excel-like business & task checklist sheet backed by local SQLite, ready for Telegram Mini App.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <body>
        {/* Optional Telegram Mini App bridge; harmless outside Telegram */}
        <script
          src="https://telegram.org/js/telegram-web-app.js"
          async
          defer
        />
        {children}
      </body>
    </html>
  );
}
