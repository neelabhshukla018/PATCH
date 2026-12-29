"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Menu, X } from "lucide-react";
import { PatchLogo } from "@/components/ui/patch-logo";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { label: "Product", href: "#product" },
  { label: "Features", href: "#features" },
  { label: "How It Works", href: "#how-it-works" },
  { label: "Documentation", href: "#workflow" },
];

interface NavbarProps {
  onOpenAuth: (mode: "start" | "signin") => void;
}

export function Navbar({ onOpenAuth }: NavbarProps) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "sticky top-0 z-40 w-full transition-colors duration-300",
        scrolled
          ? "border-b border-[#1e1e23] bg-[#08080a]/82 backdrop-blur-md"
          : "border-b border-transparent bg-[#08080a]/50 backdrop-blur-sm"
      )}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <a
          href="#top"
          className="inline-flex items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22c55e]/60"
          aria-label="PATCH home"
        >
          <PatchLogo />
        </a>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-1 md:flex"
        >
          {NAV_LINKS.map((link) => (
            <a
              key={link.label}
              href={link.href}
              className="rounded-md px-3.5 py-2 text-[13.5px] text-[#a1a1aa] transition-colors hover:bg-[#141418] hover:text-[#f4f4f5]"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <button
            type="button"
            onClick={() => onOpenAuth("signin")}
            className="rounded-md px-3.5 py-2 text-[13.5px] text-[#a1a1aa] transition-colors hover:text-[#f4f4f5]"
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => onOpenAuth("start")}
            className="rounded-lg bg-[#f4f4f5] px-4 py-2 text-[13.5px] font-medium text-[#09090b] transition-colors hover:bg-white"
          >
            Get Started
          </button>
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          aria-expanded={mobileOpen}
          className="inline-flex items-center justify-center rounded-md border border-[#1e1e23] p-2 text-[#a1a1aa] transition-colors hover:bg-[#141418] hover:text-[#f4f4f5] md:hidden"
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
            className="overflow-hidden border-b border-[#1e1e23] bg-[#0a0a0d] md:hidden"
          >
            <div className="space-y-1 px-4 pb-5 pt-3">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  onClick={() => setMobileOpen(false)}
                  className="block rounded-md px-3 py-2.5 text-sm text-[#d4d4d8] transition-colors hover:bg-[#16161c] hover:text-[#f4f4f5]"
                >
                  {link.label}
                </a>
              ))}
              <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-[#1e1e23] pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenAuth("signin");
                  }}
                  className="rounded-lg border border-[#27272e] px-3 py-2.5 text-sm text-[#e4e4e7] transition-colors hover:bg-[#16161c]"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenAuth("start");
                  }}
                  className="rounded-lg bg-[#f4f4f5] px-3 py-2.5 text-sm font-medium text-[#09090b] transition-colors hover:bg-white"
                >
                  Get Started
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
