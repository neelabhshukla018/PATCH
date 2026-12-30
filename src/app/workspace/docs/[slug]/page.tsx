import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDocPageBySlug } from "@/data/docs-content";
import {
  DocPageSkeleton,
  DocsArticleView,
} from "@/components/docs/docs-article-view";

interface WorkspaceDocPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: WorkspaceDocPageProps): Promise<Metadata> {
  const { slug } = await params;
  const resolved = getDocPageBySlug(slug);
  if (!resolved) {
    return { title: "Docs — PATCH Workspace" };
  }
  return {
    title: `${resolved.page.title} — PATCH Docs`,
    description: resolved.page.summary,
  };
}

async function WorkspaceDocDetailContent({ params }: WorkspaceDocPageProps) {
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
      basePath="/workspace/docs"
    />
  );
}

export default function WorkspaceDocDetailPage({
  params,
}: WorkspaceDocPageProps) {
  return (
    <Suspense fallback={<DocPageSkeleton />}>
      <WorkspaceDocDetailContent params={params} />
    </Suspense>
  );
}
