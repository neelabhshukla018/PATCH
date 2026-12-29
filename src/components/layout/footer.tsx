"use client";

import { CinematicFooter } from "@/components/ui/motion-footer";

interface FooterProps {
  onOpenAuth?: (mode: "start" | "signin") => void;
}

export function Footer({ onOpenAuth }: FooterProps) {
  return (
    <CinematicFooter
      onPrimaryAction={onOpenAuth ? () => onOpenAuth("start") : undefined}
    />
  );
}
