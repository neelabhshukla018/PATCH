import Link from "next/link";
import type { Metadata } from "next";
import { PatchLogo } from "@/components/ui/patch-logo";

export const metadata: Metadata = {
  title: "Privacy Policy — PATCH",
};

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-[#faf9f6] px-5 py-12 text-[#111110]">
      <div className="mx-auto max-w-2xl space-y-8">
        <Link href="/" className="inline-flex items-center">
          <PatchLogo size="sm" variant="dark" />
        </Link>
        <div className="card-float-sm space-y-3 rounded-[24px] p-8">
          <h1 className="font-serif text-[36px] font-normal tracking-[-0.02em]">
            Privacy Policy
          </h1>
          <p className="text-[14.5px] leading-relaxed text-[#5c5b55]">
            PATCH stores only the account details needed to authenticate you and
            personalize your workspace (email, display name, optional username,
            and linked OAuth provider identifiers). One-time verification codes
            are hashed before storage and expire automatically after 5 minutes.
          </p>
        </div>
        <Link
          href="/login"
          className="inline-block text-sm font-medium text-[#111110] underline decoration-[#d8d5cb] underline-offset-4 hover:decoration-[#111110]"
        >
          Back to Sign In
        </Link>
      </div>
    </main>
  );
}
