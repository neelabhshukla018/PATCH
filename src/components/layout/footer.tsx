import { PatchLogo } from "@/components/ui/patch-logo";

const PRODUCT_LINKS = [
  { label: "Workspace Demo", href: "#product" },
  { label: "How It Works", href: "#how-it-works" },
  { label: "Features", href: "#features" },
  { label: "Diff Viewer", href: "#diff-viewer" },
  { label: "Security", href: "#security" },
];

const RESOURCE_LINKS = [
  { label: "Documentation", href: "#workflow" },
  { label: "Workflow Guide", href: "#workflow" },
  { label: "GitHub", href: "https://github.com", external: true },
];

const LEGAL_LINKS = [
  { label: "Privacy", href: "#security" },
  { label: "Terms", href: "#security" },
];

export function Footer() {
  return (
    <footer className="border-t border-[#16161a] bg-[#070709]">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div>
            <PatchLogo size="sm" />
            <p className="mt-4 max-w-xs text-[13.5px] leading-relaxed text-[#71717a]">
              Your codebase. Your AI engineer. A focused workspace for
              understanding repositories, shipping clean patches, and staying in
              control.
            </p>
          </div>

          <div>
            <h3 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717a]">
              Product
            </h3>
            <ul className="mt-4 space-y-2.5 text-[13.5px] text-[#a1a1aa]">
              {PRODUCT_LINKS.map((item) => (
                <li key={item.label}>
                  <a
                    href={item.href}
                    className="transition-colors hover:text-[#f4f4f5]"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717a]">
              Resources
            </h3>
            <ul className="mt-4 space-y-2.5 text-[13.5px] text-[#a1a1aa]">
              {RESOURCE_LINKS.map((item) => (
                <li key={item.label}>
                  <a
                    href={item.href}
                    target={item.external ? "_blank" : undefined}
                    rel={item.external ? "noreferrer" : undefined}
                    className="transition-colors hover:text-[#f4f4f5]"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717a]">
              Legal
            </h3>
            <ul className="mt-4 space-y-2.5 text-[13.5px] text-[#a1a1aa]">
              {LEGAL_LINKS.map((item) => (
                <li key={item.label}>
                  <a
                    href={item.href}
                    className="transition-colors hover:text-[#f4f4f5]"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-3 border-t border-[#16161a] pt-6 text-[12.5px] text-[#52525b] sm:flex-row sm:items-center">
          <p>© 2026 PATCH. All rights reserved.</p>
          <p className="font-mono text-[11px]">
            Frontend preview · Interactive simulations use mock repository data.
          </p>
        </div>
      </div>
    </footer>
  );
}
