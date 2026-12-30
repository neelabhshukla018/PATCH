"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Loader2 } from "lucide-react";

const USE_CASES = [
  "Building side projects",
  "Shipping at a startup",
  "Engineering on a product team",
  "Code review & refactoring",
  "Learning & exploring codebases",
];

interface OnboardingFormProps {
  initialName: string;
  initialUsername: string;
  email: string;
}

export function OnboardingForm({
  initialName,
  initialUsername,
  email,
}: OnboardingFormProps) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [username, setUsername] = useState(initialUsername);
  const [primaryUseCase, setPrimaryUseCase] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSaving) return;

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError("Please enter a display name (at least 2 characters).");
      return;
    }

    setError(null);
    setIsSaving(true);

    try {
      const response = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          username: username.trim() || undefined,
          primaryUseCase: primaryUseCase || undefined,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!response.ok) {
        setError(data.error || "Unable to save your profile. Please try again.");
        setIsSaving(false);
        return;
      }

      router.replace("/workspace");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
      setIsSaving(false);
    }
  };

  return (
    <div className="card-float space-y-6 rounded-[24px] p-6 sm:p-8">
      <div className="space-y-2">
        <span className="inline-flex rounded-full bg-[#ddf272] px-2.5 py-0.5 font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#2b3407]">
          Quick setup
        </span>
        <h1 className="font-serif text-[34px] font-normal leading-[1.06] tracking-[-0.02em] text-[#111110] sm:text-[38px]">
          Set up your profile.
        </h1>
        <p className="text-[14px] leading-[1.6] text-[#5c5b55]">
          Signed in as{" "}
          <span className="font-mono text-[13px] font-medium text-[#111110]">
            {email}
          </span>
          . Just a few details before we open your workspace.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          aria-live="polite"
          className="flex items-start gap-2.5 rounded-2xl border border-[#e7c4c2] bg-[#fbeceb] px-3.5 py-3 text-[13px] leading-[1.45] text-[#8f2d27]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#8f2d27]" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="onboarding-name"
            className="block text-[12.5px] font-medium text-[#5c5b55]"
          >
            Display name
          </label>
          <input
            id="onboarding-name"
            type="text"
            required
            autoComplete="name"
            placeholder="Alex Rivera"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError(null);
            }}
            disabled={isSaving}
            className="h-11 w-full rounded-full border border-[#e4e2da] bg-[#faf9f6] px-4 text-[14px] text-[#111110] placeholder-[#8b8980] outline-none transition-colors hover:border-[#d8d5cb] focus:border-[#111110] focus:bg-white focus:ring-2 focus:ring-[#111110]/10 disabled:opacity-50"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="onboarding-username"
            className="flex items-center justify-between text-[12.5px] font-medium text-[#5c5b55]"
          >
            <span>Username</span>
            <span className="font-mono text-[10.5px] font-normal text-[#8b8980]">
              optional
            </span>
          </label>
          <div className="flex h-11 items-center overflow-hidden rounded-full border border-[#e4e2da] bg-[#faf9f6] transition-colors hover:border-[#d8d5cb] focus-within:border-[#111110] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#111110]/10">
            <span className="select-none border-r border-[#e8e6df] px-3.5 font-mono text-[13px] text-[#8b8980]">
              @
            </span>
            <input
              id="onboarding-username"
              type="text"
              autoComplete="username"
              placeholder="alex"
              value={username}
              onChange={(e) => {
                setUsername(
                  e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")
                );
                if (error) setError(null);
              }}
              disabled={isSaving}
              className="h-full w-full bg-transparent px-3 font-mono text-[13.5px] text-[#111110] placeholder-[#8b8980] outline-none disabled:opacity-50"
            />
          </div>
        </div>

        <div className="space-y-2">
          <span className="flex items-center justify-between text-[12.5px] font-medium text-[#5c5b55]">
            <span>Primary use case</span>
            <span className="font-mono text-[10.5px] font-normal text-[#8b8980]">
              optional
            </span>
          </span>
          <div className="flex flex-wrap gap-2">
            {USE_CASES.map((option) => {
              const selected = primaryUseCase === option;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() =>
                    setPrimaryUseCase((prev) => (prev === option ? "" : option))
                  }
                  disabled={isSaving}
                  className={`rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                    selected
                      ? "border-[#111110] bg-[#ddf272] text-[#2b3407]"
                      : "border-[#e4e2da] bg-[#faf9f6] text-[#5c5b55] hover:border-[#d8d5cb] hover:text-[#111110]"
                  }`}
                >
                  {option}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          disabled={isSaving || !name.trim()}
          className="group mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#111110] px-5 text-[13.5px] font-medium text-[#faf9f6] shadow-[0_10px_24px_-10px_rgba(17,17,16,0.45)] transition-all duration-200 hover:bg-[#242422] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/30 focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Saving...</span>
            </>
          ) : (
            <>
              <span>Open workspace</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </>
          )}
        </button>
      </form>
    </div>
  );
}
