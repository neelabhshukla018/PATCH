import { redirect } from "next/navigation";
import { DEFAULT_DOC_SLUG } from "@/data/docs-content";

export const instant = false;

export default function DocsIndexPage() {
  redirect(`/docs/${DEFAULT_DOC_SLUG}`);
}
