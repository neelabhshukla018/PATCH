"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown } from "lucide-react";
import { StatusPill, type StatusPillTone } from "@/components/workspace/status-pill";

export interface RecordPickerItem {
  id: string;
  label: string;
  sublabel?: string;
  statusLabel: string;
  statusTone: StatusPillTone;
}

interface RecordPickerProps {
  ariaLabel: string;
  items: RecordPickerItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  placeholder?: string;
}

export function RecordPicker({
  ariaLabel,
  items,
  selectedId,
  onSelect,
  placeholder = "Select an item",
}: RecordPickerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();
  const shouldReduceMotion = useReducedMotion();

  const selected = items.find((item) => item.id === selectedId) ?? items[0] ?? null;

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (!selected) return null;

  return (
    <div ref={containerRef} className="relative min-w-0 flex-1">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        onClick={() => setOpen((v) => !v)}
        className={`flex w-full min-w-0 items-center justify-between gap-2.5 rounded-xl border bg-white px-3 py-2 text-left transition-all duration-150 ${
          open
            ? "border-[#111110]/40 shadow-[0_4px_16px_-6px_rgba(17,17,16,0.14)]"
            : "border-[#e3e1da] hover:border-[#c8c5ba]"
        }`}
      >
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[#111110]">
          {selected.label || placeholder}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <StatusPill label={selected.statusLabel} tone={selected.statusTone} />
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-[#6d6b63] transition-transform duration-150 ${
              open ? "rotate-180" : ""
            }`}
          />
        </span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.ul
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            initial={
              shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }
            }
            animate={
              shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }
            }
            transition={{ duration: 0.14, ease: "easeOut" }}
            className="patch-scroll absolute left-0 right-0 top-[calc(100%+6px)] z-40 max-h-64 overflow-y-auto rounded-xl border border-[#e3e1da] bg-white p-1.5 shadow-[0_14px_34px_-12px_rgba(17,17,16,0.2)]"
          >
            {items.map((item) => {
              const active = item.id === selected.id;
              return (
                <li key={item.id} role="option" aria-selected={active}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(item.id);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      active
                        ? "bg-[#f5f4ef] text-[#111110]"
                        : "text-[#3b3a36] hover:bg-[#faf9f6]"
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <Check
                        className={`h-3.5 w-3.5 shrink-0 ${
                          active ? "text-[#111110]" : "invisible"
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12.5px] font-medium text-[#111110]">
                          {item.label}
                        </div>
                        {item.sublabel && (
                          <div className="truncate font-mono text-[10.5px] text-[#6d6b63]">
                            {item.sublabel}
                          </div>
                        )}
                      </div>
                    </div>
                    <StatusPill label={item.statusLabel} tone={item.statusTone} />
                  </button>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
