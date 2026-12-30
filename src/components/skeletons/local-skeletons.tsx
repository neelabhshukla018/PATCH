import { Skeleton } from "@/components/ui/skeleton";

const TREE_PLACEHOLDERS = [
  { indent: 0, width: "38%" },
  { indent: 16, width: "56%" },
  { indent: 16, width: "44%" },
  { indent: 0, width: "50%" },
  { indent: 0, width: "42%" },
  { indent: 0, width: "60%" },
];

export function LocalScanSkeleton({
  scannedCount = 0,
  currentPath,
  onCancel,
}: {
  scannedCount?: number;
  currentPath?: string;
  onCancel?: () => void;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="space-y-3 rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="text-[13px] font-semibold text-[#111110]">
            Scanning project structure...
          </div>
          <p className="truncate font-mono text-[11px] text-[#5c5b55]">
            {scannedCount > 0
              ? `${scannedCount} entries scanned${currentPath ? ` · ${currentPath}` : ""}`
              : currentPath || "Inspecting directories in read-only mode..."}
          </p>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="shrink-0 rounded-full border border-[#e4e2da] bg-white px-3 py-1 text-[11.5px] font-medium text-[#5c5b55] transition-colors hover:border-[#d3d0c6] hover:text-[#111110]"
          >
            Cancel
          </button>
        )}
      </div>

      {/* Metadata pills skeleton */}
      <div className="flex flex-wrap gap-1.5" aria-hidden="true">
        <Skeleton height={24} width={118} className="rounded-full" />
        <Skeleton height={24} width={76} className="rounded-full" />
        <Skeleton height={24} width={64} className="rounded-full" />
        <Skeleton height={24} width={84} className="rounded-full" />
      </div>

      {/* Directory tree skeleton matching scanned preview */}
      <div
        aria-hidden="true"
        className="space-y-2.5 rounded-xl border border-[#e8e6df] bg-white p-3"
      >
        {TREE_PLACEHOLDERS.map((row, idx) => (
          <div
            key={idx}
            className="flex items-center gap-2"
            style={{ paddingLeft: row.indent }}
          >
            <Skeleton height={12} width={12} className="shrink-0 rounded" />
            <Skeleton
              height={11}
              style={{ width: row.width }}
              className="rounded-full"
            />
          </div>
        ))}
      </div>

      {/* Config detection line skeleton */}
      <div className="flex items-center gap-2" aria-hidden="true">
        <Skeleton height={11} width={104} className="rounded-full" />
        <Skeleton height={11} width="45%" className="rounded-full" />
      </div>
    </div>
  );
}
