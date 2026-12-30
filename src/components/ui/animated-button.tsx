"use client";

import React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

interface BaseAnimatedButtonProps {
  variant?: "primary" | "secondary";
  size?: "sm" | "md";
  className?: string;
  children: React.ReactNode;
}

type ButtonProps = BaseAnimatedButtonProps &
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children"> & {
    href?: undefined;
  };

type LinkProps = BaseAnimatedButtonProps & {
  href: string;
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
  "aria-label"?: string;
};

export type AnimatedButtonProps = ButtonProps | LinkProps;

export function AnimatedButton(props: AnimatedButtonProps) {
  const {
    variant = "primary",
    size = "md",
    className,
    children,
    href,
    ...rest
  } = props;

  const isPrimary = variant === "primary";

  const baseClass = cn(
    "group/anim-btn relative inline-flex cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-full border font-medium transition-all duration-[600ms] ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/25",
    size === "sm"
      ? "px-4 py-1.5 text-[12px]"
      : "px-6 py-2.5 text-[13px]",
    isPrimary
      ? "border-[#111110] bg-[#111110] text-[#faf9f6] shadow-[0_8px_22px_-10px_rgba(17,17,16,0.52)] hover:text-[#111110]"
      : "border-[#111110]/25 bg-white/85 text-[#111110] shadow-[0_6px_18px_-10px_rgba(17,17,16,0.2)] backdrop-blur-md hover:border-[#111110] hover:text-[#faf9f6]",
    className
  );

  const innerContent = (
    <>
      {/* Expanding circular FlowButton fill */}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-0 transition-all duration-[750ms] ease-[cubic-bezier(0.19,1,0.22,1)] group-hover/anim-btn:h-[340px] group-hover/anim-btn:w-[340px] group-hover/anim-btn:opacity-100",
          isPrimary ? "bg-[#faf9f6]" : "bg-[#111110]"
        )}
      />

      {/* Flowing content label & icon */}
      <span className="relative z-10 inline-flex items-center gap-2 transition-transform duration-[600ms] ease-[cubic-bezier(0.23,1,0.32,1)] group-hover/anim-btn:translate-x-[2px]">
        {children}
      </span>
    </>
  );

  if (href !== undefined) {
    return (
      <Link
        href={href}
        className={baseClass}
        onClick={(rest as LinkProps).onClick}
        aria-label={(rest as LinkProps)["aria-label"]}
      >
        {innerContent}
      </Link>
    );
  }

  return (
    <button
      type={(rest as ButtonProps).type ?? "button"}
      onClick={(rest as ButtonProps).onClick}
      disabled={(rest as ButtonProps).disabled}
      aria-label={(rest as ButtonProps)["aria-label"]}
      className={baseClass}
    >
      {innerContent}
    </button>
  );
}
