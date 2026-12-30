import { Skeleton, SkeletonList } from "@/components/ui/skeleton";

export function GitHubStatusSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="space-y-4 py-2"
    >
      <span className="sr-only">Checking GitHub App connection status...</span>

      {/* Search bar + action buttons placeholder */}
      <div className="flex flex-wrap items-center gap-2" aria-hidden="true">
        <Skeleton height={38} className="min-w-[200px] flex-1 rounded-full" />
        <Skeleton height={36} width={36} className="rounded-full" />
        <Skeleton height={36} width={116} className="rounded-full" />
      </div>

      {/* Connected account bar placeholder */}
      <div
        aria-hidden="true"
        className="flex items-center justify-between gap-2 rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-3.5 py-2.5"
      >
        <Skeleton height={12} width={164} className="rounded-full" />
        <Skeleton height={10} width={132} className="rounded-full" />
      </div>

      {/* Repo cards preview */}
      <SkeletonList items={4} variant="repo" />
    </div>
  );
}

export function GitHubRepoListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading authorized repositories...</span>
      <SkeletonList items={count} variant="repo" />
    </div>
  );
}

export function GitHubBranchSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="flex h-[42px] w-full items-center justify-between rounded-xl border border-[#e4e2da] bg-[#faf9f6] px-3.5"
    >
      <span className="sr-only">Loading repository branches...</span>
      <Skeleton height={13} width={136} className="rounded-full" />
      <Skeleton height={14} width={14} className="rounded" />
    </div>
  );
}
