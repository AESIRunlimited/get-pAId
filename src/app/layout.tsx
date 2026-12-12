import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GET pAId — Stripe Account Copilot",
  description:
    "Guided 26-question intake, deterministic code audits, and approval-gated Stripe provisioning — from Test Mode to live revenue without breaking a thing.",
};

export const viewport: Viewport = {
  themeColor: "#000000",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="bg-black">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
