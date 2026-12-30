"use client";

import { motion } from "framer-motion";
import { ArrowRight, CheckCircle2, FileCode2, AlertTriangle } from "lucide-react";
import { CompareSlider } from "@/components/ui/compare-slider";
import { fadeUpVariant, viewportOnce } from "@/lib/motion";

interface FinalCtaProps {
  onOpenAuth: (mode: "start" | "signin") => void;
}

const RAW_DIFF_LINES = [
  { type: "ctx", num: "142", text: "export async function syncRepo(id: string) {" },
  { type: "del", num: "143", text: "  const tree = await fetchAllFiles(id, { recursive: true });" },
  { type: "del", num: "144", text: "  // TODO: figure out why cache invalidates twice" },
  { type: "del", num: "145", text: "  globalCache.clear();" },
  { type: "ctx", num: "146", text: "  for (const file of tree) {" },
  { type: "del", num: "147", text: "    await parseAndDiff(file, null, true);" },
  { type: "err", num: "148", text: "    TypeError: Cannot read properties of undefined (reading 'hunks')" },
  { type: "ctx", num: "149", text: "  }" },
  { type: "del", num: "150", text: "  throw new Error('merge conflict in 14 files');" },
  { type: "ctx", num: "151", text: "}" },
];

const PATCH_DIFF_LINES = [
  { type: "ctx", num: "142", text: "export async function syncRepo(id: string) {" },
  { type: "add", num: "143", text: "  const snapshot = await indexRepository(id, { incremental: true });" },
  { type: "add", num: "144", text: "  const patch = buildStructuredPatch(snapshot.changes);" },
  { type: "ctx", num: "145", text: "  for (const hunk of patch.hunks) {" },
  { type: "add", num: "146", text: "    if (hunk.isSafe) await applyVerifiedHunk(hunk);" },
  { type: "add", num: "147", text: "    else await queueForCalmReview(hunk);" },
  { type: "ctx", num: "148", text: "  }" },
  { type: "add", num: "149", text: "  return { status: 'ready', reviewed: patch.hunks.length };" },
  { type: "ctx", num: "150", text: "}" },
];

function BeforePanel() {
  return (
    <div className="flex h-full min-h-[380px] flex-col justify-between bg-[#f4f1ec] p-6 sm:min-h-[430px] sm:p-10">
      <div className="flex items-center justify-between border-b border-[#e3dfd6] pb-3 font-mono text-[11px] text-[#8b8980]">
        <span className="inline-flex items-center gap-1.5 text-[#8f2d27]">
          <AlertTriangle className="h-3.5 w-3.5" />
          14 conflicting files · unstructured diff
        </span>
        <span className="hidden sm:inline">git diff HEAD~3</span>
      </div>

      <div className="my-5 space-y-1.5 overflow-hidden rounded-2xl border border-[#e3dfd6] bg-[#faf8f5] p-4 font-mono text-[12px] leading-relaxed shadow-inner sm:p-5 sm:text-[13px]">
        {RAW_DIFF_LINES.map((line, i) => (
          <div
            key={i}
            className={`flex gap-3 rounded px-2 py-0.5 ${
              line.type === "del"
                ? "bg-[#fbeceb] text-[#8f2d27]"
                : line.type === "err"
                  ? "bg-[#f8dcd9] font-medium text-[#7a1e18]"
                  : "text-[#6e6c65]"
            }`}
          >
            <span className="w-7 shrink-0 select-none text-right text-[#a7a49a]">
              {line.num}
            </span>
            <span className="w-3 shrink-0 select-none">
              {line.type === "del" ? "-" : line.type === "err" ? "!" : " "}
            </span>
            <span className="truncate">{line.text}</span>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#8f2d27]">
        <span className="rounded-md bg-[#fbeceb] px-2.5 py-1">−842 lines</span>
        <span className="rounded-md bg-[#fbeceb] px-2.5 py-1">3 broken imports</span>
        <span className="rounded-md bg-[#e9e5dc] px-2.5 py-1 text-[#5c5b55]">manual triage</span>
      </div>
    </div>
  );
}

function AfterPanel() {
  return (
    <div className="relative flex h-full min-h-[380px] flex-col justify-between overflow-hidden bg-white p-6 sm:min-h-[430px] sm:p-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-0 h-[220px] w-[78%] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_top,rgba(221,242,114,0.28),rgba(201,190,247,0.18),transparent_72%)]"
      />

      <div className="relative flex items-center justify-between border-b border-[#e8e6df] pb-3 font-mono text-[11px] text-[#5c5b55]">
        <span className="inline-flex items-center gap-1.5 text-[#2f5e10]">
          <FileCode2 className="h-3.5 w-3.5" />
          src/sync/engine.ts · structured patch
        </span>
        <span className="hidden items-center gap-1 text-[#2f5e10] sm:inline-flex">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Checks passing
        </span>
      </div>

      <div className="relative my-5 space-y-1.5 overflow-hidden rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-4 font-mono text-[12px] leading-relaxed sm:p-5 sm:text-[13px]">
        {PATCH_DIFF_LINES.map((line, i) => (
          <div
            key={i}
            className={`flex gap-3 rounded px-2 py-0.5 ${
              line.type === "add"
                ? "bg-[#edf7e3] text-[#2f5e10]"
                : "text-[#5c5b55]"
            }`}
          >
            <span className="w-7 shrink-0 select-none text-right text-[#a7a49a]">
              {line.num}
            </span>
            <span className="w-3 shrink-0 select-none">
              {line.type === "add" ? "+" : " "}
            </span>
            <span className="truncate">{line.text}</span>
          </div>
        ))}
      </div>

      <div className="relative flex flex-wrap items-center gap-2 font-mono text-[11px]">
        <span className="rounded-md bg-[#edf7e3] px-2.5 py-1 text-[#2f5e10]">+6 clean lines</span>
        <span className="rounded-md bg-[#f1eefc] px-2.5 py-1 text-[#25194d]">1 atomic hunk</span>
        <span className="rounded-md bg-[#ddf272]/55 px-2.5 py-1 text-[#2b3407]">ready to merge</span>
      </div>
    </div>
  );
}

export function FinalCta({ onOpenAuth }: FinalCtaProps) {
  return (
    <section className="relative border-t border-[#e8e6df] py-24 sm:py-32">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <motion.div
          variants={fadeUpVariant}
          initial="hidden"
          whileInView="visible"
          viewport={viewportOnce}
        >
          <div className="mb-10 text-center">
            <h2 className="font-serif text-[40px] font-normal leading-[1.04] tracking-[-0.025em] text-[#111110] sm:text-[54px]">
              See the chaos <em className="italic">turn calm.</em>
            </h2>
            <p className="mx-auto mt-3 max-w-lg text-[15px] leading-[1.65] text-[#5c5b55] sm:text-[16px]">
              Drag across to compare a tangled diff against a structured Patch° review.
            </p>
          </div>

          <CompareSlider
            firstContent={<BeforePanel />}
            secondContent={<AfterPanel />}
            initialSliderPercentage={50}
            slideMode="drag"
            showHandlebar={true}
          />

          <div className="mt-10 flex flex-col items-center justify-center gap-3 text-center sm:flex-row">
            <button
              type="button"
              onClick={() => onOpenAuth("start")}
              className="group inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#111110] px-7 py-3.5 text-[14px] font-medium text-[#faf9f6] shadow-[0_14px_30px_-12px_rgba(17,17,16,0.45)] transition-all duration-300 ease-out hover:-translate-y-0.5 hover:bg-[#242422] hover:shadow-[0_20px_38px_-12px_rgba(17,17,16,0.55)] active:translate-y-0 active:scale-[0.98] sm:w-auto"
            >
              Get started free
              <ArrowRight className="h-4 w-4 transition-transform duration-300 ease-out group-hover:translate-x-0.5" />
            </button>
            <a
              href="#product"
              className="inline-flex w-full cursor-pointer items-center justify-center rounded-full border border-[#e2e0d8] bg-white px-7 py-3.5 text-[14px] font-medium text-[#111110] pill-shadow transition-all duration-300 ease-out hover:-translate-y-0.5 hover:border-[#d3d0c6] hover:bg-[#f6f5f1] active:translate-y-0 active:scale-[0.98] sm:w-auto"
            >
              Explore Patch°
            </a>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
