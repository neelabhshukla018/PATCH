import Image from "next/image";
import { cn } from "@/lib/utils";

interface PatchLogoProps {
  className?: string;
  showWordmark?: boolean;
  size?: "sm" | "md" | "lg";
  variant?: "dark" | "light";
}

export function PatchLogo({
  className,
  size = "md",
  variant = "dark",
}: PatchLogoProps) {
  const heightClass =
    size === "sm" ? "h-6" : size === "lg" ? "h-9" : "h-7";
  const isLight = variant === "light";

  return (
    <span className={cn("inline-flex items-center select-none", className)}>
      <Image
        src="/patch-logo.png"
        alt="PATCH"
        width={828}
        height={242}
        priority
        className={cn(
          "w-auto object-contain",
          heightClass,
          isLight ? "invert mix-blend-screen" : "mix-blend-multiply"
        )}
      />
    </span>
  );
}
