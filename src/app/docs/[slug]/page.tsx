import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, FolderOpen } from "lucide-react";
import { ALL_DOC_PAGES, getDocPageBySlug } from "@/data/docs-content";
import { DocsRenderer } from "@/components/docs/docs-renderer";
import { cn } from "@/lib/utils";

const STATUS_TONES = {
  lime: {
    bar: "border-[#dfdcd2] bg-white text-[#111110]",
    badge: "bg-[#111110] text-white",
  },
  lavender: {
    bar: "border-[#dfdcd2] bg-[#f4f3ef] text-[#111110]",
    badge: "bg-[#111110] text-white",
  },
  peach: {
    bar: "border-[#dfdcd2] bg-[#f4f3ef] text-[#111110]",
    badge: "bg-[#111110] text-white",
  },
} as const;

export function generateStaticParams() {
  return ALL_DOC_PAGES.map((page) => ({ slug: page.slug }));
}

interface DocPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: DocPageProps): Promise<Metadata> {
  const { slug } = await params;
  const resolved = getDocPageBySlug(slug);
  if (!resolved) {
    return { title: "Docs — PATCH" };
  }
  return {
    title: `${resolved.page.title} — PATCH Docs`,
    description: resolved.page.summary,
  };
}

function DocPageSkeleton() {
  return (
    <div className="min-w-0 animate-pulse space-y-6">
      <div className="flex items-center gap-2">
        <div className="h-6 w-32 rounded-full bg-[#efede6]" />
        <div className="h-6 w-14 rounded-full bg-[#efede6]" />
      </div>
      <div className="h-12 w-2/3 rounded-2xl bg-[#efede6]" />
      <div className="space-y-2.5">
        <div className="h-4 w-full rounded-full bg-[#efede6]" />
        <div className="h-4 w-5/6 rounded-full bg-[#efede6]" />
      </div>
      <div className="border-t border-[#eceae2] pt-8 space-y-4">
        <div className="h-4 w-full rounded-full bg-[#efede6]" />
        <div className="h-4 w-11/12 rounded-full bg-[#efede6]" />
        <div className="h-4 w-3/4 rounded-full bg-[#efede6]" />
      </div>
    </div>
  );
}

async function DocDetailContent({ params }: DocPageProps) {
  const { slug } = await params;
  const resolved = getDocPageBySlug(slug);

  if (!resolved) {
    notFound();
  }

  const { page, folder, prev, next } = resolved;

  return (
    <article className="min-w-0">
      {/* Folder Context Eyebrow */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d8d5cb] bg-white px-3 py-1 text-[11.5px] font-semibold text-[#111110] shadow-[0_2px_8px_-6px_rgba(17,17,16,0.14)]">
          <FolderOpen className="h-3 w-3 text-[#5c5b55]" />
          {folder.title}
        </span>
        <span className="rounded-full border border-[#e5e2d9] bg-[#f3f2ed] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#111110]">
          V.1.0
        </span>
        <span className="font-mono text-[11px] text-[#8b8980]">
          Updated {page.updated}
        </span>
      </div>

      {/* Page Title & Lead Summary */}
      <h1 className="font-serif text-[42px] font-normal leading-[1.06] tracking-[-0.025em] text-[#111110] sm:text-[52px]">
        {page.title}
      </h1>
      <p className="mt-4 text-[17px] leading-[1.65] text-[#5c5b55]">
        {page.summary}
      </p>

      {/* Status Strip */}
      {page.status ? (
        <div
          className={cn(
            "mt-6 flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3",
            STATUS_TONES[page.status.tone].bar
          )}
        >
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.07em]",
              STATUS_TONES[page.status.tone].badge
            )}
          >
            {page.status.label}
          </span>
          <span className="text-[13px] font-medium opacity-90">
            {page.status.detail}
          </span>
        </div>
      ) : null}

      {/* Article Body */}
      <div className="mt-8 border-t border-[#eceae2] pt-8">
        <DocsRenderer blocks={page.blocks} />
      </div>

      {/* Previous / Next Navigation Cards */}
      <div className="mt-14 grid grid-cols-1 gap-3.5 border-t border-[#e8e6df] pt-8 sm:grid-cols-2">
        {prev ? (
          <Link
            href={`/docs/${prev.slug}`}
            className="group flex flex-col items-start rounded-2xl border border-[#e5e2d9] bg-white p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#111110]/40 hover:shadow-[0_12px_28px_-20px_rgba(17,17,16,0.2)]"
          >
            <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#8b8980] group-hover:text-[#111110]">
              <ArrowLeft className="h-3 w-3 transition-transform group-hover:-translate-x-0.5" />
              Previous
            </span>
            <span className="mt-1.5 text-[15px] font-semibold text-[#111110]">
              {prev.title}
            </span>
          </Link>
        ) : (
          <div />
        )}

        {next ? (
          <Link
            href={`/docs/${next.slug}`}
            className="group flex flex-col items-end rounded-2xl border border-[#e5e2d9] bg-white p-4 text-right transition-all duration-200 hover:-translate-y-0.5 hover:border-[#111110]/40 hover:shadow-[0_12px_28px_-20px_rgba(17,17,16,0.2)]"
          >
            <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#8b8980] group-hover:text-[#111110]">
              Next
              <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
            </span>
            <span className="mt-1.5 text-[15px] font-semibold text-[#111110]">
              {next.title}
            </span>
          </Link>
        ) : null}
      </div>

      {/* Compact Docs Footer */}
      <footer className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-[#eceae2] pt-6 text-[12px] text-[#8b8980]">
        <span>© 2026 PATCH Workspace Documentation</span>
        <div className="flex items-center gap-4">
          <Link href="/docs/privacy-policy" className="hover:text-[#111110]">
            Privacy Policy
          </Link>
          <Link href="/docs/terms-of-service" className="hover:text-[#111110]">
            Terms
          </Link>
          <Link href="/docs/contact" className="hover:text-[#111110]">
            Contact
          </Link>
        </div>
      </footer>
    </article>
  );
}

export default function DocDetailPage({ params }: DocPageProps) {
  return (
    <Suspense fallback={<DocPageSkeleton />}>
      <DocDetailContent params={params} />
    </Suspense>
  );
}
