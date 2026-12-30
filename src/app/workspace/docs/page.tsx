import { redirect } from "next/navigation";
import { DEFAULT_DOC_SLUG } from "@/data/docs-content";

export default function WorkspaceDocsIndexPage() {
  redirect(`/workspace/docs/${DEFAULT_DOC_SLUG}`);
}
