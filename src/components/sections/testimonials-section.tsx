"use client";

import { SectionHeader } from "@/components/ui/section-header";
import {
  TestimonialsWithMarquee,
  type TestimonialItem,
} from "@/components/ui/testimonials-with-marquee";

const TESTIMONIALS: TestimonialItem[] = [
  {
    name: "Sarah Mitchell",
    role: "Product Designer",
    quote:
      "The attention to detail is incredible. Every diff review feels calm, legible, and intentional instead of a wall of noisy output.",
    avatar: "/avatars/sarah.jpg",
    accent: "lavender",
  },
  {
    name: "Alex Turner",
    role: "Tech Lead",
    quote:
      "Our PR turnaround dropped dramatically after switching. Changes stay minimal, well-scoped, and match our repository conventions.",
    avatar: "/avatars/alex.jpg",
    accent: "lime",
  },
  {
    name: "Emma Williams",
    role: "Startup Founder",
    quote:
      "Helped us ship our auth refactor in an afternoon. PATCH actually understands how our routes and tests connect before editing.",
    avatar: "/avatars/emma.jpg",
    accent: "peach",
  },
  {
    name: "Ryan Martinez",
    role: "Software Architect",
    quote:
      "Impressed by the guardrails. Shell commands wait for explicit approval and secrets never sneak into generated patch previews.",
    avatar: "/avatars/ryan.jpg",
    accent: "stone",
  },
  {
    name: "Priya Sharma",
    role: "Staff Frontend Engineer",
    quote:
      "The workspace feels thoughtfully crafted. No bloat, no runaway edits — just clear plans and side-by-side diffs I can trust.",
    avatar: "/avatars/priya.jpg",
    accent: "lavender",
  },
  {
    name: "Rohan Kulkarni",
    role: "Backend Engineer",
    quote:
      "Finally an AI coding tool that respects our existing API contracts. It traced three microservices before proposing a single line.",
    avatar: "/avatars/rohan.jpg",
    accent: "peach",
  },
  {
    name: "David Kim",
    role: "Platform Engineer",
    quote:
      "Best coding workflow we have adopted this year. It reads the dependency graph first, runs the relevant tests, and hands back clean code.",
    avatar: "/avatars/david.jpg",
    accent: "lime",
  },
  {
    name: "Ananya Iyer",
    role: "Full-Stack Developer",
    quote:
      "Reviewing hunks inside PATCH feels effortless. I can approve the exact changes I want and iterate without losing context.",
    avatar: "/avatars/ananya.jpg",
    accent: "stone",
  },
  {
    name: "Vikram Nair",
    role: "Engineering Manager",
    quote:
      "Our team adopted it across two monorepos in a week. Onboarding new engineers is noticeably faster with clear, scoped patches.",
    avatar: "/avatars/vikram.jpg",
    accent: "lime",
  },
  {
    name: "Meera Deshmukh",
    role: "Principal Engineer",
    quote:
      "What sold me was predictability. Every task follows the same inspect, plan, diff, and test loop with zero surprises.",
    avatar: "/avatars/meera.jpg",
    accent: "lavender",
  },
];

export function TestimonialsSection() {
  return (
    <section
      id="testimonials"
      className="relative border-t border-[#e8e6df] py-20 sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeader
          title="Trusted by developers"
          accentWord="worldwide."
          description="See what engineers, designers, and founders are saying about building calmer software with Patch°."
          align="center"
        />
      </div>

      <div className="mt-14 sm:mt-16">
        <TestimonialsWithMarquee items={TESTIMONIALS} />
      </div>
    </section>
  );
}
