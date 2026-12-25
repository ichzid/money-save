import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SuccessToastProvider } from "./forms";
import "./globals.css";

export const metadata: Metadata = {
  title: "Money Save",
  description: "Catatan keuangan pribadi berdasarkan periode gaji.",
  robots: { index: false, follow: false },
};

export const runtime = "nodejs";

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="id" className={GeistSans.variable}><body><SuccessToastProvider>{children}</SuccessToastProvider></body></html>;
}
