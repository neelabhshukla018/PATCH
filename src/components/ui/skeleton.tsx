import type { CSSProperties, HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type SkeletonAnimation = "shimmer" | "pulse" | "none";

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  animation?: SkeletonAnimation;
  variant?: "default" | "subtle" | "strong";
}

function toCssSize(value: number | string | undefined): string | undefined {
  if (value === undefined) return undefined;
  return typeof value === "number" ? `${value}px` : value;
}

function getAnimationClass(animation: SkeletonAnimation): string {
  switch (animation) {
    case "pulse":
      return "skeleton-pulse";
    case "none":
      return "skeleton-static";
    case "shimmer":
    default:
      return "skeleton-shimmer";
  }
}

function getVariantClass(variant: NonNullable<SkeletonProps["variant"]>): string {
  switch (variant) {
    case "subtle":
      return "bg-[#f3f2ed]";
    case "strong":
      return "bg-[#e7e4dc]";
    case "default":
    default:
      return "";
  }
}

export function Skeleton({
  className,
  width,
  height,
  radius,
  animation = "shimmer",
  variant = "default",
  style,
  ...props
}: SkeletonProps) {
  const inlineStyle: CSSProperties = {
    ...(width !== undefined ? { width: toCssSize(width) } : {}),
    ...(height !== undefined ? { height: toCssSize(height) } : {}),
    ...(radius !== undefined ? { borderRadius: toCssSize(radius) } : {}),
    ...style,
  };

  return (
    <div
      aria-hidden="true"
      className={cn(
        "rounded-md",
        getAnimationClass(animation),
        variant !== "default" && getVariantClass(variant),
        className
      )}
      style={inlineStyle}
      {...props}
    />
  );
}

export interface SkeletonTextProps extends HTMLAttributes<HTMLDivElement> {
  lines?: number;
  lineHeight?: number | string;
  gap?: number | string;
  lastLineWidth?: string;
  animation?: SkeletonAnimation;
}

const DEFAULT_LINE_WIDTHS = ["100%", "96%", "88%", "92%", "78%", "84%"];

export function SkeletonText({
  lines = 3,
  lineHeight = 12,
  gap = 8,
  lastLineWidth = "68%",
  animation = "shimmer",
  className,
  ...props
}: SkeletonTextProps) {
  const count = Math.max(1, lines);

  return (
    <div
      aria-hidden="true"
      className={cn("flex w-full flex-col", className)}
      style={{ gap: toCssSize(gap) }}
      {...props}
    >
      {Array.from({ length: count }).map((_, index) => {
        const isLast = index === count - 1 && count > 1;
        const width = isLast
          ? lastLineWidth
          : DEFAULT_LINE_WIDTHS[index % DEFAULT_LINE_WIDTHS.length];
        return (
          <Skeleton
            key={index}
            animation={animation}
            height={lineHeight}
            style={{ width }}
            className="rounded-full"
          />
        );
      })}
    </div>
  );
}

export interface SkeletonAvatarProps extends HTMLAttributes<HTMLDivElement> {
  size?: "xs" | "sm" | "md" | "lg" | number;
  shape?: "circle" | "rounded";
  animation?: SkeletonAnimation;
}

const AVATAR_SIZE_MAP = {
  xs: 24,
  sm: 28,
  md: 36,
  lg: 44,
} as const;

export function SkeletonAvatar({
  size = "sm",
  shape = "circle",
  animation = "shimmer",
  className,
  ...props
}: SkeletonAvatarProps) {
  const px = typeof size === "number" ? size : AVATAR_SIZE_MAP[size];

  return (
    <Skeleton
      animation={animation}
      width={px}
      height={px}
      className={cn(
        "shrink-0",
        shape === "circle" ? "rounded-full" : "rounded-xl",
        className
      )}
      {...props}
    />
  );
}

export interface SkeletonButtonProps extends HTMLAttributes<HTMLDivElement> {
  size?: "sm" | "md" | "lg";
  width?: number | string;
  fullWidth?: boolean;
  animation?: SkeletonAnimation;
}

const BUTTON_HEIGHT_MAP = {
  sm: "h-8",
  md: "h-10",
  lg: "h-11",
} as const;

export function SkeletonButton({
  size = "md",
  width,
  fullWidth = false,
  animation = "shimmer",
  className,
  ...props
}: SkeletonButtonProps) {
  return (
    <Skeleton
      animation={animation}
      width={fullWidth ? "100%" : width ?? (size === "sm" ? 88 : size === "lg" ? 160 : 124)}
      className={cn(
        "shrink-0 rounded-full",
        BUTTON_HEIGHT_MAP[size],
        fullWidth && "w-full",
        className
      )}
      {...props}
    />
  );
}

export interface SkeletonCardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "compact" | "elevated";
  padding?: "sm" | "md" | "lg";
  children?: React.ReactNode;
}

const CARD_PADDING_MAP = {
  sm: "p-4",
  md: "p-5",
  lg: "p-6 sm:p-8",
} as const;

export function SkeletonCard({
  variant = "default",
  padding = "md",
  className,
  children,
  ...props
}: SkeletonCardProps) {
  return (
    <div
      className={cn(
        "border border-[#e8e6df] bg-white",
        variant === "compact"
          ? "rounded-[16px]"
          : variant === "elevated"
            ? "card-float rounded-[24px]"
            : "rounded-[20px]",
        CARD_PADDING_MAP[padding],
        className
      )}
      {...props}
    >
      {children ?? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <Skeleton height={22} width={84} className="rounded-full" />
            <SkeletonAvatar size="sm" />
          </div>
          <Skeleton height={18} width="60%" />
          <SkeletonText lines={2} lineHeight={11} />
          <div className="flex items-center justify-between border-t border-[#f0eee8] pt-3.5">
            <Skeleton height={11} width={96} className="rounded-full" />
            <SkeletonButton size="sm" width={92} />
          </div>
        </div>
      )}
    </div>
  );
}

export interface SkeletonListProps extends HTMLAttributes<HTMLDivElement> {
  items?: number;
  variant?: "default" | "compact" | "repo";
  animation?: SkeletonAnimation;
}

export function SkeletonList({
  items = 4,
  variant = "default",
  animation = "shimmer",
  className,
  ...props
}: SkeletonListProps) {
  return (
    <div aria-hidden="true" className={cn("space-y-2", className)} {...props}>
      {Array.from({ length: Math.max(1, items) }).map((_, index) => (
        <div
          key={index}
          className={cn(
            "flex items-center justify-between gap-4 border border-[#e8e6df] bg-white",
            variant === "compact"
              ? "rounded-xl px-3 py-2"
              : "rounded-2xl p-4"
          )}
        >
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2">
              <Skeleton
                animation={animation}
                height={variant === "compact" ? 12 : 14}
                style={{ width: index % 2 === 0 ? "46%" : "58%" }}
              />
              {variant === "repo" && (
                <Skeleton
                  animation={animation}
                  height={18}
                  width={52}
                  className="rounded-full"
                />
              )}
            </div>
            {variant !== "compact" && (
              <Skeleton
                animation={animation}
                height={11}
                style={{ width: index % 3 === 0 ? "78%" : "64%" }}
                className="rounded-full"
              />
            )}
            {variant === "repo" && (
              <div className="flex items-center gap-3 pt-0.5">
                <Skeleton animation={animation} height={10} width={64} className="rounded-full" />
                <Skeleton animation={animation} height={10} width={88} className="rounded-full" />
              </div>
            )}
          </div>
          <Skeleton
            animation={animation}
            height={variant === "compact" ? 20 : 28}
            width={variant === "compact" ? 44 : 62}
            className="shrink-0 rounded-full"
          />
        </div>
      ))}
    </div>
  );
}

export interface SkeletonTableProps extends HTMLAttributes<HTMLDivElement> {
  rows?: number;
  columns?: number;
  showHeader?: boolean;
  animation?: SkeletonAnimation;
}

export function SkeletonTable({
  rows = 5,
  columns = 4,
  showHeader = true,
  animation = "shimmer",
  className,
  ...props
}: SkeletonTableProps) {
  const safeCols = Math.max(1, columns);
  const safeRows = Math.max(1, rows);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "overflow-hidden rounded-[20px] border border-[#e8e6df] bg-white",
        className
      )}
      {...props}
    >
      {showHeader && (
        <div
          className="grid gap-4 border-b border-[#f0eee8] bg-[#faf9f6] px-4 py-3"
          style={{ gridTemplateColumns: `repeat(${safeCols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: safeCols }).map((_, colIndex) => (
            <Skeleton
              key={colIndex}
              animation={animation}
              height={10}
              style={{ width: colIndex === 0 ? "70%" : "52%" }}
              className="rounded-full"
            />
          ))}
        </div>
      )}
      <div className="divide-y divide-[#f0eee8]">
        {Array.from({ length: safeRows }).map((_, rowIndex) => (
          <div
            key={rowIndex}
            className="grid items-center gap-4 px-4 py-3.5"
            style={{ gridTemplateColumns: `repeat(${safeCols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: safeCols }).map((_, colIndex) => (
              <Skeleton
                key={colIndex}
                animation={animation}
                height={12}
                style={{
                  width:
                    colIndex === 0
                      ? rowIndex % 2 === 0
                        ? "82%"
                        : "68%"
                      : colIndex === safeCols - 1
                        ? "45%"
                        : "64%",
                }}
                className="rounded-full"
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export interface SkeletonSidebarProps extends HTMLAttributes<HTMLDivElement> {
  items?: number;
  nested?: boolean;
  showSearch?: boolean;
  animation?: SkeletonAnimation;
}

const TREE_WIDTHS = ["72%", "58%", "84%", "64%", "50%", "78%", "68%", "56%", "80%", "60%"];

export function SkeletonSidebar({
  items = 9,
  nested = true,
  showSearch = true,
  animation = "shimmer",
  className,
  ...props
}: SkeletonSidebarProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex flex-col overflow-hidden rounded-[20px] border border-[#e8e6df] bg-white",
        className
      )}
      {...props}
    >
      <div className="flex items-center justify-between border-b border-[#f0eee8] px-4 py-3">
        <div className="flex items-center gap-2">
          <Skeleton animation={animation} width={14} height={14} className="rounded" />
          <Skeleton animation={animation} width={64} height={12} className="rounded-full" />
        </div>
        <Skeleton animation={animation} width={20} height={12} className="rounded-full" />
      </div>

      {showSearch && (
        <div className="border-b border-[#f0eee8] p-2.5">
          <Skeleton animation={animation} height={30} className="w-full rounded-lg" />
        </div>
      )}

      <div className="flex-1 space-y-2.5 p-3">
        {Array.from({ length: Math.max(1, items) }).map((_, index) => {
          const indent =
            nested && index % 4 === 1
              ? 16
              : nested && index % 4 === 2
                ? 28
                : nested && index % 4 === 3
                  ? 16
                  : 0;
          return (
            <div
              key={index}
              className="flex items-center gap-2"
              style={{ paddingLeft: indent }}
            >
              <Skeleton
                animation={animation}
                width={13}
                height={13}
                className="shrink-0 rounded"
              />
              <Skeleton
                animation={animation}
                height={11}
                style={{ width: TREE_WIDTHS[index % TREE_WIDTHS.length] }}
                className="rounded-full"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface SkeletonPageProps extends HTMLAttributes<HTMLDivElement> {
  label?: string;
  children: React.ReactNode;
}

export function SkeletonPage({
  label = "Loading content...",
  className,
  children,
  ...props
}: SkeletonPageProps) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className={cn("min-h-screen bg-[#faf9f6] text-[#111110]", className)}
      {...props}
    >
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
