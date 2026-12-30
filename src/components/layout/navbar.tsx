"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { PatchLogo } from "@/components/ui/patch-logo";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { label: "Features", href: "#features" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Workspace", href: "#product" },
  { label: "Diff Review", href: "#diff-viewer" },
];

interface NavbarProps {
  onOpenAuth: (mode: "start" | "signin") => void;
}

export function Navbar({ onOpenAuth }: NavbarProps) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeHref, setActiveHref] = useState("#product");

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-40 w-full transition-all duration-300",
        scrolled
          ? "border-b border-[#e8e6df]/85 bg-[#faf9f6]/92 backdrop-blur-md"
          : "border-b border-transparent bg-transparent"
      )}
    >
      <div className="mx-auto flex h-[74px] max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <a
          href="#top"
          className="inline-flex items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/20"
          aria-label="PATCH home"
        >
          <PatchLogo />
        </a>

        {/* Centered floating pill navigation matching reference */}
        <nav
          aria-label="Primary navigation"
          className={cn(
            "hidden items-center gap-0.5 rounded-full border p-1 pill-shadow transition-all duration-300 md:flex",
            scrolled
              ? "border-[#e8e6df]/90 bg-[#f2f1ec]/80"
              : "border-white/60 bg-white/55 backdrop-blur-md"
          )}
        >
          {NAV_LINKS.map((link) => {
            const isActive = activeHref === link.href;
            return (
              <a
                key={link.label}
                href={link.href}
                onClick={() => setActiveHref(link.href)}
                className={cn(
                  "relative rounded-full px-4 py-1.5 text-[13px] font-medium transition-all duration-200",
                  isActive
                    ? "bg-white text-[#111110] shadow-[0_2px_10px_-3px_rgba(17,17,16,0.12)]"
                    : "text-[#5c5b55] hover:text-[#111110]"
                )}
              >
                {link.label}
              </a>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <button
            type="button"
            onClick={() => onOpenAuth("signin")}
            className={cn(
              "cursor-pointer rounded-full px-4 py-2 text-[13px] font-medium transition-all duration-300 ease-out hover:bg-[#111110]/5 hover:text-[#111110] active:scale-[0.98]",
              scrolled ? "text-[#5c5b55]" : "text-[#111110]/85"
            )}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => onOpenAuth("start")}
            className="group inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#111110] px-5 py-2.5 text-[13px] font-medium text-[#faf9f6] shadow-[0_8px_20px_-8px_rgba(17,17,16,0.45)] transition-all duration-300 ease-out hover:-translate-y-0.5 hover:bg-[#242422] hover:shadow-[0_14px_28px_-8px_rgba(17,17,16,0.52)] active:translate-y-0 active:scale-[0.98]"
          >
            Sign Up
            <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-300 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          aria-expanded={mobileOpen}
          className="inline-flex items-center justify-center rounded-full border border-[#e8e6df] bg-white p-2.5 text-[#111110] pill-shadow transition-colors hover:bg-[#f3f2ed] md:hidden"
        >
          {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-b border-[#e8e6df] bg-[#faf9f6] md:hidden"
          >
            <div className="space-y-1 px-4 pb-5 pt-3">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  onClick={() => {
                    setActiveHref(link.href);
                    setMobileOpen(false);
                  }}
                  className="block rounded-full px-4 py-2.5 text-[14px] font-medium text-[#3b3a36] transition-colors hover:bg-[#f2f1ec] hover:text-[#111110]"
                >
                  {link.label}
                </a>
              ))}
              <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-[#e8e6df] pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenAuth("signin");
                  }}
                  className="cursor-pointer rounded-full border border-[#e2e0d8] bg-white px-4 py-2.5 text-[13.5px] font-medium text-[#111110] transition-all duration-300 ease-out hover:bg-[#f3f2ed] active:scale-[0.98]"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenAuth("start");
                  }}
                  className="group inline-flex cursor-pointer items-center justify-center gap-1 rounded-full bg-[#111110] px-4 py-2.5 text-[13.5px] font-medium text-[#faf9f6] transition-all duration-300 ease-out hover:bg-[#242422] active:scale-[0.98]"
                >
                  Sign Up
                  <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-300 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
