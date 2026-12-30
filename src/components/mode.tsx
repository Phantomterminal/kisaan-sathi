import { motion } from "framer-motion";
import { Sprout, Store } from "lucide-react";
import { useFarm, type AppMode } from "../lib/store";
import { cx } from "./ui";

/** Farmer ⇄ Seller slider. Seller mode swaps the whole interface for the seller app. */
export function ModeSwitch({ className }: { className?: string }) {
  const { settings, switchMode, tx } = useFarm();
  const options: { mode: AppMode; label: string; icon: typeof Sprout }[] = [
    { mode: "farmer", label: tx("Farmer", "किसान"), icon: Sprout },
    { mode: "seller", label: tx("Seller", "विक्रेता"), icon: Store },
  ];
  return (
    <div role="radiogroup" aria-label="App mode" className={cx("relative inline-flex h-10 items-center rounded-full border border-line bg-surface-2 p-1", className)}>
      {options.map(({ mode, label, icon: Icon }) => {
        const active = settings.mode === mode;
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={mode === "farmer" ? "Farmer mode" : "Seller mode"}
            onClick={() => switchMode(mode)}
            className={cx("relative z-10 inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold transition-colors sm:px-3", active ? "text-accent-ink" : "text-muted hover:text-ink")}
          >
            {active && <motion.span layoutId="mode-knob" className="absolute inset-0 -z-10 rounded-full bg-accent" transition={{ type: "spring", stiffness: 420, damping: 32 }} />}
            <Icon size={14} /> <span className="max-[420px]:hidden">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
