import { Suspense, type ReactNode } from "react";
import { DocsLayoutShell } from "@/components/docs/docs-layout-shell";

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#faf9f6]" />}>
      <DocsLayoutShell>{children}</DocsLayoutShell>
    </Suspense>
  );
}
