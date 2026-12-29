import { PatchLogo } from "@/components/ui/patch-logo";

const PRODUCT_LINKS = [
  { label: "Workspace Demo", href: "#product" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Features", href: "#features" },
  { label: "Diff Viewer", href: "#diff-viewer" },
  { label: "Security", href: "#security" },
];

const RESOURCE_LINKS = [
  { label: "Workflow Guide", href: "#workflow" },
  { label: "Documentation", href: "#workflow" },
  { label: "GitHub", href: "https://github.com", external: true },
];

const LEGAL_LINKS = [
  { label: "Privacy", href: "#security" },
  { label: "Terms", href: "#security" },
];

export function Footer() {
  return (
    <footer className="border-t border-[#e8e6df] bg-[#f5f4ef]">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-12 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
          <div>
            <PatchLogo size="sm" />
            <p className="mt-4 max-w-xs text-[13.5px] leading-relaxed text-[#5c5b55]">
              A calmer codebase for faster shipping. Understand repositories,
              craft clean patches, and stay in complete control of every diff.
            </p>
            <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-[#e2e0d8] bg-white px-3 py-1.5 text-[11.5px] font-medium text-[#5c5b55]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#639b2d]" />
              Less chaos. More clarity.
            </div>
          </div>

          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8b8980]">
              Product
            </h3>
            <ul className="mt-4 space-y-2.5 text-[13.5px] text-[#5c5b55]">
              {PRODUCT_LINKS.map((item) => (
                <li key={item.label}>
                  <a
                    href={item.href}
                    className="transition-colors hover:text-[#111110]"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8b8980]">
              Resources
            </h3>
            <ul className="mt-4 space-y-2.5 text-[13.5px] text-[#5c5b55]">
              {RESOURCE_LINKS.map((item) => (
                <li key={item.label}>
                  <a
                    href={item.href}
                    target={item.external ? "_blank" : undefined}
                    rel={item.external ? "noreferrer" : undefined}
                    className="transition-colors hover:text-[#111110]"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8b8980]">
              Legal
            </h3>
            <ul className="mt-4 space-y-2.5 text-[13.5px] text-[#5c5b55]">
              {LEGAL_LINKS.map((item) => (
                <li key={item.label}>
                  <a
                    href={item.href}
                    className="transition-colors hover:text-[#111110]"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-14 flex flex-col items-start justify-between gap-3 border-t border-[#e2e0d8] pt-6 text-[12.5px] text-[#8b8980] sm:flex-row sm:items-center">
          <p>© 2026 Patch°. All rights reserved.</p>
          <p className="font-mono text-[11px]">
            Frontend preview · Interactive simulations use mock repository data.
          </p>
        </div>
      </div>
    </footer>
  );
}
