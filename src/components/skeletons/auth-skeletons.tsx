import {
  Skeleton,
  SkeletonAvatar,
  SkeletonButton,
  SkeletonCard,
  SkeletonText,
} from "@/components/ui/skeleton";

export function AuthFormSkeleton({
  label = "Loading authentication form...",
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="card-float rounded-[24px] p-6 sm:p-8"
    >
      <span className="sr-only">{label}</span>
      <div className="space-y-6">
        {/* Heading + subtitle */}
        <div className="flex flex-col items-center space-y-2.5">
          <Skeleton height={34} width="72%" className="rounded-lg" />
          <Skeleton height={13} width="62%" className="rounded-full" />
        </div>

        {/* OAuth buttons */}
        <div className="space-y-2.5">
          <SkeletonButton size="lg" fullWidth />
          <SkeletonButton size="lg" fullWidth />
        </div>

        {/* Divider */}
        <div className="flex items-center gap-3 py-0.5" aria-hidden="true">
          <div className="h-px flex-1 bg-[#e8e6df]" />
          <Skeleton height={10} width={22} className="rounded-full" />
          <div className="h-px flex-1 bg-[#e8e6df]" />
        </div>

        {/* Email input + submit */}
        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <Skeleton height={12} width={88} className="rounded-full" />
            <Skeleton height={44} className="w-full rounded-full" />
          </div>
          <SkeletonButton size="lg" fullWidth />
        </div>

        {/* Footer switch link */}
        <div className="flex justify-center pt-1">
          <Skeleton height={13} width={164} className="rounded-full" />
        </div>
      </div>
    </div>
  );
}

export function VerifyEmailSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="card-float space-y-6 rounded-[24px] p-6 sm:p-8"
    >
      <span className="sr-only">Loading email verification...</span>
      <div className="space-y-2.5">
        <Skeleton height={34} width="68%" className="rounded-lg" />
        <SkeletonText lines={2} lineHeight={13} lastLineWidth="58%" />
      </div>

      <div className="space-y-2">
        <Skeleton height={12} width={76} className="rounded-full" />
        <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <Skeleton
              key={index}
              className="h-12 w-full rounded-2xl sm:h-13"
            />
          ))}
        </div>
      </div>

      <SkeletonButton size="lg" fullWidth />

      <div className="flex items-center justify-between border-t border-[#efede6] pt-4">
        <Skeleton height={12} width={96} className="rounded-full" />
        <Skeleton height={12} width={84} className="rounded-full" />
      </div>
    </div>
  );
}

export function OnboardingSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="card-float space-y-6 rounded-[24px] p-6 sm:p-8"
    >
      <span className="sr-only">Loading profile setup...</span>
      <div className="space-y-2.5">
        <Skeleton height={20} width={88} className="rounded-full" />
        <Skeleton height={34} width="72%" className="rounded-lg" />
        <SkeletonText lines={2} lineHeight={13} lastLineWidth="64%" />
      </div>

      <div className="space-y-4">
        {/* Display name */}
        <div className="space-y-1.5">
          <Skeleton height={12} width={84} className="rounded-full" />
          <Skeleton height={44} className="w-full rounded-full" />
        </div>

        {/* Username */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Skeleton height={12} width={68} className="rounded-full" />
            <Skeleton height={10} width={48} className="rounded-full" />
          </div>
          <Skeleton height={44} className="w-full rounded-full" />
        </div>

        {/* Use cases */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Skeleton height={12} width={104} className="rounded-full" />
            <Skeleton height={10} width={48} className="rounded-full" />
          </div>
          <div className="flex flex-wrap gap-2">
            {[116, 128, 152, 134, 146].map((width, idx) => (
              <Skeleton
                key={idx}
                height={30}
                width={width}
                className="rounded-full"
              />
            ))}
          </div>
        </div>

        <SkeletonButton size="lg" fullWidth className="mt-2" />
      </div>
    </div>
  );
}

export function AuthCallbackSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="flex min-h-screen items-center justify-center bg-[#faf9f6] px-4 text-[#111110]"
    >
      <span className="sr-only">Completing sign-in and preparing your workspace...</span>
      <SkeletonCard variant="elevated" padding="lg" className="w-full max-w-[380px]">
        <div className="flex flex-col items-center space-y-5 text-center">
          <SkeletonAvatar size="lg" shape="rounded" />
          <div className="flex w-full flex-col items-center space-y-2">
            <Skeleton height={26} width="68%" className="rounded-lg" />
            <Skeleton height={12} width="82%" className="rounded-full" />
          </div>
          <div className="w-full space-y-2.5 rounded-2xl border border-[#f0eee8] bg-[#faf9f6] p-4">
            <div className="flex items-center gap-2.5">
              <SkeletonAvatar size="xs" />
              <Skeleton height={11} width="58%" className="rounded-full" />
            </div>
            <div className="flex items-center gap-2.5">
              <SkeletonAvatar size="xs" />
              <Skeleton height={11} width="72%" className="rounded-full" />
            </div>
          </div>
          <Skeleton height={11} width={140} className="rounded-full" />
        </div>
      </SkeletonCard>
    </div>
  );
}

export function AuthRouteSkeleton({
  variant = "form",
}: {
  variant?: "form" | "verify" | "onboarding";
}) {
  return (
    <div className="grid min-h-screen w-full grid-cols-1 bg-[#faf9f6] text-[#111110] lg:grid-cols-[minmax(0,1.08fr)_minmax(420px,0.92fr)]">
      {/* Left showcase panel skeleton matching AuthShell */}
      <aside
        aria-hidden="true"
        className="hidden border-r border-[#e8e6df] bg-[#f3f2ed]/60 lg:block"
      >
        <div className="sticky top-0 flex h-screen flex-col justify-between px-8 py-10 lg:px-12 lg:py-12">
          <Skeleton height={26} width={96} className="rounded-full" />
          <div className="my-auto flex flex-col gap-7 py-8">
            <div className="max-w-md space-y-3">
              <Skeleton height={40} width="56%" className="rounded-lg" />
              <Skeleton height={40} width="64%" className="rounded-lg" />
              <SkeletonText lines={2} lineHeight={13} lastLineWidth="74%" />
            </div>
            <div className="overflow-hidden rounded-[22px] border border-[#e8e6df] bg-white">
              <div className="flex items-center justify-between border-b border-[#efede6] bg-[#faf9f6] px-4 py-3">
                <Skeleton height={12} width={132} className="rounded-full" />
                <Skeleton height={18} width={56} className="rounded-full" />
              </div>
              <div className="space-y-2.5 p-4">
                {[70, 86, 60, 74, 52, 80, 66].map((pct, i) => (
                  <Skeleton
                    key={i}
                    height={11}
                    style={{ width: `${pct}%` }}
                    className="rounded-full"
                  />
                ))}
              </div>
              <div className="flex items-center justify-between border-t border-[#efede6] bg-[#faf9f6] px-4 py-2.5">
                <Skeleton height={10} width="52%" className="rounded-full" />
                <Skeleton height={10} width="22%" className="rounded-full" />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Skeleton height={6} className="flex-1 rounded-full" />
              <Skeleton height={6} className="flex-1 rounded-full" />
              <Skeleton height={6} className="flex-1 rounded-full" />
            </div>
          </div>
        </div>
      </aside>

      {/* Right form panel skeleton matching AuthShell */}
      <main className="relative flex min-h-screen flex-col items-center justify-between bg-[#faf9f6] px-5 py-8 sm:px-8 sm:py-10">
        <div
          aria-hidden="true"
          className="flex w-full max-w-[400px] items-center justify-between lg:justify-end"
        >
          <Skeleton height={24} width={84} className="rounded-full lg:hidden" />
          <Skeleton height={30} width={108} className="rounded-full" />
        </div>

        <div className="my-10 w-full max-w-[400px]">
          {variant === "verify" ? (
            <VerifyEmailSkeleton />
          ) : variant === "onboarding" ? (
            <OnboardingSkeleton />
          ) : (
            <AuthFormSkeleton />
          )}
        </div>

        <Skeleton
          aria-hidden="true"
          height={12}
          width={240}
          className="max-w-full rounded-full"
        />
      </main>
    </div>
  );
}
