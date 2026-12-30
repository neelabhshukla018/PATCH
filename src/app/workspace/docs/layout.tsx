import { Suspense, type ReactNode } from "react";
import { requireOnboardedUser } from "@/lib/session";
import { WorkspaceDocsShell } from "@/components/docs/workspace-docs-shell";

async function WorkspaceDocsLayoutContent({ children }: { children: ReactNode }) {
  const user = await requireOnboardedUser();

  return (
    <WorkspaceDocsShell
      user={{
        name: user.name,
        email: user.email,
        image: user.image,
        username: user.username,
        primaryUseCase: user.primaryUseCase,
        emailVerified: user.emailVerified,
      }}
    >
      {children}
    </WorkspaceDocsShell>
  );
}

export default function WorkspaceDocsLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#faf9f6]" />}>
      <WorkspaceDocsLayoutContent>{children}</WorkspaceDocsLayoutContent>
    </Suspense>
  );
}
