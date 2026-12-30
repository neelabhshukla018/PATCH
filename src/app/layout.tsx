import type { Metadata } from "next";
import { Geist_Mono, Instrument_Serif, Inter } from "next/font/google";
import { AnimatedToastProvider } from "@/components/ui/animated-toast";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "PATCH — A clearer codebase for faster shipping.",
  description:
    "Meet PATCH, your calm AI coding workspace. Understand complex repositories, implement clean fixes, and ship verified code — all in one focused space.",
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
      className={`${inter.variable} ${instrumentSerif.variable} ${geistMono.variable} scroll-smooth`}
    >
      <body className="min-h-screen bg-[#faf9f6] text-[#111110] font-sans antialiased overflow-x-hidden selection:bg-[#ddf272]/60 selection:text-[#111110]">
        <AnimatedToastProvider position="bottom-right" maxToasts={4}>
          {children}
        </AnimatedToastProvider>
      </body>
    </html>
  );
}
