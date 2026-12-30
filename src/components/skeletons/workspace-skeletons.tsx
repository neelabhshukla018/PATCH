import {
  Skeleton,
  SkeletonAvatar,
  SkeletonButton,
  SkeletonCard,
  SkeletonPage,
  SkeletonSidebar,
  SkeletonText,
} from "@/components/ui/skeleton";

export function WorkspaceHeaderSkeleton({
  showBack = false,
}: {
  showBack?: boolean;
}) {
  return (
    <header
      aria-hidden="true"
      className="sticky top-0 z-30 border-b border-[#e8e6df]/90 bg-[#faf9f6]/92 backdrop-blur-md"
    >
      <div className="mx-auto flex h-[70px] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <Skeleton height={26} width={96} className="shrink-0 rounded-full" />
          <span className="hidden h-4 w-px bg-[#e8e6df] sm:block" />
          {showBack ? (
            <Skeleton
              height={24}
              width={92}
              className="hidden rounded-full sm:block"
            />
          ) : (
            <Skeleton
              height={12}
              width={78}
              className="hidden rounded-full sm:block"
            />
          )}
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3">
          <Skeleton
            height={28}
            width={64}
            className="hidden rounded-full sm:block"
          />
          <div className="inline-flex items-center gap-2.5 rounded-full border border-[#e8e6df] bg-white py-1.5 pl-1.5 pr-3">
            <SkeletonAvatar size="sm" />
            <Skeleton
              height={12}
              width={76}
              className="hidden rounded-full sm:block"
            />
            <Skeleton height={12} width={12} className="rounded" />
          </div>
        </div>
      </div>
    </header>
  );
}

export function WelcomeSectionSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="flex flex-col items-center space-y-3 text-center"
    >
      <Skeleton height={11} width={156} className="rounded-full" />
      <Skeleton
        height={44}
        width="min(520px, 88%)"
        className="rounded-xl"
      />
      <Skeleton
        height={15}
        width="min(420px, 76%)"
        className="rounded-full"
      />
    </div>
  );
}

export function ProjectCardSkeleton() {
  return (
    <SkeletonCard padding="md" className="flex min-h-[208px] flex-col justify-between">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex items-center gap-2">
              <Skeleton height={22} width={78} className="rounded-full" />
              <Skeleton height={18} width={48} className="rounded-full" />
            </div>
            <Skeleton height={20} width="64%" className="rounded-md" />
          </div>
          <Skeleton height={32} width={32} className="shrink-0 rounded-full" />
        </div>

        <div className="mt-2.5">
          <SkeletonText lines={2} lineHeight={11} lastLineWidth="70%" />
        </div>

        <div className="mt-4 flex items-center gap-3">
          <Skeleton height={11} width={96} className="rounded-full" />
          <Skeleton height={11} width={58} className="rounded-full" />
        </div>
      </div>

      <div className="mt-5 flex items-center justify-between border-t border-[#f0eee8] pt-3.5">
        <Skeleton height={11} width={104} className="rounded-full" />
        <SkeletonButton size="sm" width={106} />
      </div>
    </SkeletonCard>
  );
}

export function ProjectSourceCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="flex h-full min-h-[268px] flex-col justify-between rounded-[22px] border border-[#e8e6df] bg-white p-6"
    >
      <div>
        <div className="mb-5 flex items-start justify-between gap-3">
          <Skeleton height={44} width={44} className="rounded-2xl" />
          <Skeleton height={20} width={68} className="rounded-full" />
        </div>
        <Skeleton height={20} width="58%" className="rounded-md" />
        <div className="mt-3">
          <SkeletonText lines={2} lineHeight={12} lastLineWidth="82%" />
        </div>
        <div className="mt-3.5">
          <SkeletonText lines={2} lineHeight={10} lastLineWidth="62%" />
        </div>
      </div>
      <div className="mt-6 pt-1">
        <SkeletonButton size="md" fullWidth />
      </div>
    </div>
  );
}

export function RecentProjectsSkeleton({
  count = 3,
  includeHeading = false,
}: {
  count?: number;
  includeHeading?: boolean;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="space-y-4"
    >
      <span className="sr-only">Loading projects...</span>
      {includeHeading && (
        <div className="space-y-1.5" aria-hidden="true">
          <Skeleton height={22} width={152} className="rounded-md" />
          <Skeleton height={13} width={220} className="rounded-full" />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: count }).map((_, index) => (
          <ProjectCardSkeleton key={index} />
        ))}
      </div>
    </div>
  );
}

export function WorkspaceDashboardSkeleton() {
  return (
    <SkeletonPage label="Loading your PATCH workspace...">
      <WorkspaceHeaderSkeleton />
      <main className="mx-auto max-w-6xl space-y-12 px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <WelcomeSectionSkeleton />

        {/* Action area skeleton matching quick-action pills */}
        <div
          aria-hidden="true"
          className="flex flex-wrap items-center justify-center gap-2.5"
        >
          <SkeletonButton size="md" width={166} />
          <SkeletonButton size="md" width={144} />
          <SkeletonButton size="md" width={156} />
        </div>

        {/* Recent projects skeleton */}
        <section className="space-y-4" aria-hidden="true">
          <div className="space-y-1.5">
            <Skeleton height={22} width={152} className="rounded-md" />
            <Skeleton height={13} width={228} className="rounded-full" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <ProjectCardSkeleton />
            <ProjectCardSkeleton />
            <ProjectCardSkeleton />
          </div>
        </section>
      </main>
    </SkeletonPage>
  );
}

const CODE_SKELETON_ROWS = [
  { num: 1, width: "36%", indent: 0 },
  { num: 2, width: "52%", indent: 0 },
  { num: 3, width: "28%", indent: 0 },
  { num: 4, width: "0%", indent: 0 },
  { num: 5, width: "64%", indent: 0 },
  { num: 6, width: "48%", indent: 20 },
  { num: 7, width: "70%", indent: 20 },
  { num: 8, width: "42%", indent: 20 },
  { num: 9, width: "56%", indent: 40 },
  { num: 10, width: "38%", indent: 40 },
  { num: 11, width: "62%", indent: 20 },
  { num: 12, width: "24%", indent: 20 },
  { num: 13, width: "16%", indent: 0 },
];

export function EditorContentSkeleton({
  fileName,
}: {
  fileName?: string;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="flex min-h-0 flex-1 flex-col"
    >
      <span className="sr-only">
        {fileName ? `Loading ${fileName}...` : "Loading file content..."}
      </span>
      {/* File toolbar skeleton */}
      <div
        aria-hidden="true"
        className="flex items-center justify-between gap-2 border-b border-[#f0eee8] px-4 py-2"
      >
        <Skeleton height={12} width={168} className="rounded-full" />
        <div className="flex items-center gap-2.5">
          <Skeleton height={12} width={52} className="rounded-full" />
          <Skeleton height={12} width={44} className="rounded-full" />
          <Skeleton height={22} width={54} className="rounded-md" />
        </div>
      </div>

      {/* Gutter + abstract line bars (no fake readable code) */}
      <div
        aria-hidden="true"
        className="flex-1 overflow-hidden bg-[#faf9f6]/55 p-4"
      >
        <div className="space-y-3">
          {CODE_SKELETON_ROWS.map((row) => (
            <div key={row.num} className="flex items-center gap-4">
              <Skeleton
                height={10}
                width={18}
                className="shrink-0 rounded-full opacity-60"
              />
              {row.width === "0%" ? (
                <div className="h-[11px]" />
              ) : (
                <div
                  className="flex-1"
                  style={{ paddingLeft: row.indent }}
                >
                  <Skeleton
                    height={11}
                    style={{ width: row.width }}
                    className="rounded-full"
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ProjectWorkspaceSkeleton() {
  return (
    <SkeletonPage label="Opening project workspace...">
      <div className="flex min-h-screen flex-col">
        <WorkspaceHeaderSkeleton showBack />

        {/* Project identity bar skeleton */}
        <div
          aria-hidden="true"
          className="border-b border-[#e8e6df] bg-white/80"
        >
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <Skeleton height={28} width={196} className="rounded-lg" />
                <Skeleton height={22} width={86} className="rounded-full" />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Skeleton height={12} width={120} className="rounded-full" />
                <Skeleton height={12} width={72} className="rounded-full" />
                <Skeleton height={12} width={84} className="rounded-full" />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <SkeletonButton size="sm" width={132} />
              <SkeletonButton size="sm" width={108} />
            </div>
          </div>
        </div>

        {/* 3-pane workspace grid matching ProjectWorkspaceShell */}
        <main
          aria-hidden="true"
          className="mx-auto grid w-full max-w-[1440px] flex-1 gap-4 px-4 py-4 sm:px-6 lg:h-[calc(100vh-146px)] lg:grid-cols-[270px_minmax(0,1fr)_300px] lg:px-8"
        >
          {/* Pane 1: Explorer skeleton */}
          <SkeletonSidebar
            items={10}
            className="min-h-[280px]"
          />

          {/* Pane 2: Editor / Overview skeleton */}
          <section className="flex min-h-[420px] min-w-0 flex-col overflow-hidden rounded-[20px] border border-[#e8e6df] bg-white">
            {/* Tabs bar */}
            <div className="flex items-center gap-1.5 border-b border-[#f0eee8] bg-[#faf9f6]/60 px-2.5 py-2">
              <Skeleton height={28} width={96} className="rounded-lg" />
              <Skeleton height={28} width={118} className="rounded-lg" />
              <Skeleton height={28} width={104} className="hidden rounded-lg sm:block" />
            </div>

            {/* Project overview skeleton matching default Overview tab */}
            <div className="flex flex-1 flex-col gap-6 p-6">
              <div className="space-y-3">
                <Skeleton height={11} width={128} className="rounded-full" />
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-3.5 py-2.5"
                    >
                      <Skeleton height={10} width="54%" className="rounded-full" />
                      <Skeleton
                        height={14}
                        width="72%"
                        className="mt-2 rounded-full"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <Skeleton height={11} width={184} className="rounded-full" />
                <div className="flex flex-wrap gap-2">
                  {[112, 98, 126, 88].map((w, i) => (
                    <Skeleton
                      key={i}
                      height={26}
                      width={w}
                      className="rounded-full"
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <Skeleton height={11} width={142} className="rounded-full" />
                <div className="flex flex-wrap gap-2">
                  {[92, 84, 72].map((w, i) => (
                    <Skeleton
                      key={i}
                      height={26}
                      width={w}
                      className="rounded-full"
                    />
                  ))}
                </div>
              </div>

              <Skeleton
                height={54}
                className="mt-auto w-full rounded-2xl border border-dashed border-[#d8d5cb]"
              />
            </div>
          </section>

          {/* Pane 3: AI Agent panel skeleton */}
          <section className="flex flex-col overflow-hidden rounded-[20px] border border-[#e8e6df] bg-white">
            <div className="flex items-center justify-between border-b border-[#f0eee8] px-4 py-3">
              <div className="flex items-center gap-2">
                <Skeleton height={14} width={14} className="rounded" />
                <Skeleton height={12} width={86} className="rounded-full" />
              </div>
              <Skeleton height={18} width={76} className="rounded-full" />
            </div>

            <div className="flex flex-1 flex-col justify-between gap-4 p-5">
              <div className="space-y-3">
                <Skeleton height={15} width="72%" className="rounded-md" />
                <SkeletonText lines={3} lineHeight={12} lastLineWidth="68%" />
              </div>
              <div className="space-y-2">
                <Skeleton height={38} className="w-full rounded-xl" />
                <Skeleton height={36} className="w-full rounded-full" />
              </div>
            </div>
          </section>
        </main>
      </div>
    </SkeletonPage>
  );
}
