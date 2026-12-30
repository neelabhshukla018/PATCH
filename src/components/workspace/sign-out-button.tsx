"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogOut } from "lucide-react";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleSignOut = async () => {
    setLoading(true);
    try {
      await authClient.signOut();
      router.replace("/login");
      router.refresh();
    } catch {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleSignOut()}
      disabled={loading}
      className="inline-flex items-center gap-2 rounded-full border border-[#e4e2da] bg-white px-4 py-2 text-[13px] font-medium text-[#111110] pill-shadow transition-colors hover:border-[#d3d0c6] hover:bg-[#f7f6f2] disabled:opacity-50"
    >
      {loading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#111110]" />
      ) : (
        <LogOut className="h-3.5 w-3.5 text-[#5c5b55]" />
      )}
      <span>Sign out</span>
    </button>
  );
}
