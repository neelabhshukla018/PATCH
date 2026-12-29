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
  const textSize = size === "sm" ? "text-[16px]" : size === "lg" ? "text-[22px]" : "text-[18.5px]";

  return (
    <span className={cn("inline-flex items-center gap-2 select-none", className)}>
      <span
        className={cn(
          "relative flex items-center justify-center rounded-full bg-[#111110] shadow-[0_4px_12px_-4px_rgba(17,17,16,0.28)]",
          iconSize
        )}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="h-3.5 w-3.5"
        >
          <path
            d="M5 8H13M5 12H9.5M5 16H13"
            stroke="#FAF9F6"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <path
            d="M16.5 9V15M13.5 12H19.5"
            stroke="#DDF272"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      </span>
      {showWordmark && (
        <span
          className={cn(
            "font-sans font-semibold tracking-[-0.04em] text-[#111110]",
            textSize
          )}
        >
          Patch
          <span className="ml-[1px] inline-block align-top text-[11px] font-medium text-[#5c5b55]">
            °
          </span>
        </span>
      )}
    </span>
  );
}
