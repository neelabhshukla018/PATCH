"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronDown,
  Loader2,
  LogOut,
  Mail,
  User,
} from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { PATCH_EASE } from "@/lib/motion";
import { SkeletonAvatar } from "@/components/ui/skeleton";

export interface WorkspaceUserSummary {
  name: string;
  email: string;
  image: string | null;
  username: string | null;
  primaryUseCase: string | null;
  emailVerified: boolean;
}

interface UserProfileMenuProps {
  user: WorkspaceUserSummary;
}

function getInitials(name: string, email: string): string {
  const source = name.trim() || email.split("@")[0] || "P";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function UserProfileMenu({ user }: UserProfileMenuProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [avatarLoaded, setAvatarLoaded] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const displayName = user.name || user.email.split("@")[0];
  const initials = getInitials(displayName, user.email);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await authClient.signOut();
      router.replace("/login");
      router.refresh();
    } catch {
      setSigningOut(false);
    }
  };

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex items-center gap-2.5 rounded-full border border-[#e4e2da] bg-white py-1.5 pl-1.5 pr-3 text-left pill-shadow transition-colors hover:border-[#d3d0c6] hover:bg-[#f7f6f2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/20"
      >
        {user.image && !avatarError ? (
          <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-full">
            {!avatarLoaded && (
              <SkeletonAvatar
                size="sm"
                className="absolute inset-0"
              />
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={user.image}
              alt={displayName}
              onLoad={() => setAvatarLoaded(true)}
              onError={() => setAvatarError(true)}
              className={`h-7 w-7 rounded-full object-cover transition-opacity duration-200 ${
                avatarLoaded ? "opacity-100" : "opacity-0"
              }`}
            />
          </span>
        ) : (
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#111110] font-mono text-[11px] font-medium text-[#faf9f6]">
            {initials}
          </span>
        )}
        <span className="hidden max-w-[120px] truncate text-[13px] font-medium text-[#111110] sm:block">
          {displayName}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-[#5c5b55] transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: PATCH_EASE }}
            className="absolute right-0 top-[calc(100%+8px)] z-50 w-[264px] overflow-hidden rounded-[20px] border border-[#e8e6df] bg-white p-1.5 shadow-[0_20px_50px_-20px_rgba(17,17,16,0.18),0_2px_8px_-2px_rgba(17,17,16,0.06)]"
          >
            <div className="rounded-[14px] bg-[#faf9f6] px-3 py-3">
              <div className="flex items-center gap-2.5">
                {user.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.image}
                    alt={displayName}
                    className="h-9 w-9 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#111110] font-mono text-[12px] font-medium text-[#faf9f6]">
                    {initials}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-semibold text-[#111110]">
                    {displayName}
                  </div>
                  <div className="truncate font-mono text-[11px] text-[#5c5b55]">
                    {user.username ? `@${user.username}` : user.email}
                  </div>
                </div>
              </div>

              <div className="mt-2.5 space-y-1 border-t border-[#eceae2] pt-2.5 text-[11.5px] text-[#5c5b55]">
                <div className="flex items-center gap-2 truncate">
                  <Mail className="h-3 w-3 shrink-0 text-[#8b8980]" />
                  <span className="truncate">{user.email}</span>
                </div>
                {user.primaryUseCase && (
                  <div className="flex items-center gap-2">
                    <User className="h-3 w-3 shrink-0 text-[#8b8980]" />
                    <span className="truncate">{user.primaryUseCase}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-1 border-t border-[#f0eee8] pt-1">
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
                className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-[13px] font-medium text-[#111110] transition-colors hover:bg-[#f3f2ed] disabled:opacity-50"
              >
                {signingOut ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#5c5b55]" />
                ) : (
                  <LogOut className="h-3.5 w-3.5 text-[#5c5b55]" />
                )}
                <span>Sign out</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
