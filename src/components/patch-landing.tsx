"use client";

import { useRouter } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Hero } from "@/components/sections/hero";
import { InteractiveWorkspace } from "@/components/sections/interactive-workspace";
import { HowItWorks } from "@/components/sections/how-it-works";
import { FeatureShowcase } from "@/components/sections/feature-showcase";
import { CodeDiffSection } from "@/components/sections/code-diff-section";
import { WorkflowSection } from "@/components/sections/workflow-section";
import { SecuritySection } from "@/components/sections/security-section";
import { TestimonialsSection } from "@/components/sections/testimonials-section";
import { FinalCta } from "@/components/sections/final-cta";

export function PatchLanding() {
  const router = useRouter();

  const openAuth = (mode: "start" | "signin") => {
    router.push(mode === "signin" ? "/login" : "/signup");
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen bg-[#faf9f6] text-[#111110]">
        <Navbar onOpenAuth={openAuth} />
        <main className="relative z-10 rounded-b-[32px] border-b border-[#e8e6df] bg-[#faf9f6] shadow-[0_24px_60px_-28px_rgba(17,17,16,0.14)]">
          <Hero onOpenAuth={openAuth} />
          <InteractiveWorkspace />
          <HowItWorks />
          <FeatureShowcase />
          <CodeDiffSection />
          <WorkflowSection />
          <SecuritySection />
          <TestimonialsSection />
          <FinalCta onOpenAuth={openAuth} />
        </main>
        <Footer onOpenAuth={openAuth} />
      </div>
    </MotionConfig>
  );
}
