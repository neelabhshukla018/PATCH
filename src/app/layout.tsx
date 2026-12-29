import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "PATCH — Your codebase. Your AI engineer.",
  description:
    "Meet PATCH, your AI coding workspace. Understand complex repositories, fix bugs, generate code, and ship changes with an AI engineer that works alongside you.",
  keywords: [
    "AI coding agent",
    "developer workspace",
    "code intelligence",
    "automated code review",
    "PATCH",
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark scroll-smooth`}
    >
      <body className="min-h-screen bg-[#08080a] text-[#f4f4f5] font-sans antialiased overflow-x-hidden selection:bg-[#22c55e]/20 selection:text-[#86efac]">
        {children}
      </body>
    </html>
  );
}
