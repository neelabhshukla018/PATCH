import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ALL_DOC_PAGES, getDocPageBySlug } from "@/data/docs-content";
import {
  DocPageSkeleton,
  DocsArticleView,
} from "@/components/docs/docs-article-view";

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

async function DocDetailContent({ params }: DocPageProps) {
  const { slug } = await params;
  const resolved = getDocPageBySlug(slug);

  if (!resolved) {
    notFound();
  }

  return (
    <DocsArticleView
      page={resolved.page}
      folder={resolved.folder}
      prev={resolved.prev}
      next={resolved.next}
      basePath="/docs"
    />
  );
}

export default function DocDetailPage({ params }: DocPageProps) {
  return (
    <Suspense fallback={<DocPageSkeleton />}>
      <DocDetailContent params={params} />
    </Suspense>
  );
}
