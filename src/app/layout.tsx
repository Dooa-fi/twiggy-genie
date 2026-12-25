import type { Metadata, Viewport } from "next";
import { APP_NAME } from "@/lib/brand";
import "./globals.css";

export const viewport: Viewport = { viewportFit: "cover", interactiveWidget: "resizes-content" };

export const metadata: Metadata = {
  title: APP_NAME,
  description: "Order food by saying what you want. Check the dishes, total and delivery time before you confirm.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The theme script sets data-theme before React loads, so that one attribute may differ.
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: "try { if (localStorage.getItem('theme') === 'dark') document.documentElement.dataset.theme = 'dark' } catch {}" }} />
        {children}
      </body>
    </html>
  );
}
