import { cn } from "@/lib/utils";

interface PatchLogoProps {
  className?: string;
  showWordmark?: boolean;
  size?: "sm" | "md" | "lg";
}

export function PatchLogo({
  className,
  showWordmark = true,
  size = "md",
}: PatchLogoProps) {
  const iconSize = size === "sm" ? "h-6 w-6" : size === "lg" ? "h-8 w-8" : "h-7 w-7";
  const textSize = size === "sm" ? "text-sm" : size === "lg" ? "text-lg" : "text-[15px]";

  return (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <span
        className={cn(
          "relative flex items-center justify-center rounded-[7px] border border-[#2b2b33] bg-[#101014]",
          iconSize
        )}
      >
        {/* Minimalist geometric patch/diff mark */}
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="h-4 w-4"
        >
          <path
            d="M4.5 7.5H13.5M4.5 12H9.5M4.5 16.5H13.5"
            stroke="#f4f4f5"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <path
            d="M16.5 9V15M13.5 12H19.5"
            stroke="#22c55e"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </span>
      {showWordmark && (
        <span
          className={cn(
            "font-mono font-semibold tracking-[0.14em] text-[#f4f4f5]",
            textSize
          )}
        >
          PATCH
        </span>
      )}
    </span>
  );
}
