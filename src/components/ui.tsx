import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Sparkles, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { aiInsight, aiLabel, type InsightTopic } from "../lib/api";
import { voiceLanguage } from "../lib/i18n";
import { useFarm, type Route } from "../lib/store";

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

export function PageHeader({ route, subtitle, actions }: { route: Exclude<Route, "today">; subtitle?: ReactNode; actions?: ReactNode }) {
  const { t } = useFarm();
  return (
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        <p className="kicker">{t(`kicker.${route}`)}</p>
        <h1 className="mt-2 text-3xl font-bold leading-[1.05] tracking-tight sm:text-[40px]">{t(`title.${route}`)}</h1>
        {subtitle && <p className="mt-3 text-[15px] leading-relaxed text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export type Tone = "leaf" | "amber" | "danger" | "sky" | "accent";

export function Badge({ tone = "accent", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx(`tone-${tone}`, "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide", className)}>{children}</span>;
}

export function IconTile({ tone = "accent", children, size = "md" }: { tone?: Tone; children: ReactNode; size?: "sm" | "md" | "lg" }) {
  const sizes = { sm: "h-8 w-8 rounded-xl", md: "h-11 w-11 rounded-2xl", lg: "h-14 w-14 rounded-[20px]" };
  return <span className={cx(`tone-${tone}`, sizes[size], "inline-flex shrink-0 items-center justify-center")}>{children}</span>;
}

export function Segmented<T extends string>({ value, options, onChange, label, size = "md" }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (value: T) => void; label: string; size?: "sm" | "md" }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-full border border-line bg-surface-2 p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cx(
            "rounded-full font-semibold transition",
            size === "sm" ? "px-3 py-1 text-xs" : "px-4 py-1.5 text-sm",
            value === option.value ? "bg-accent text-accent-ink" : "text-muted hover:text-ink",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Labelled form control. Use `group` for button sets (e.g. Segmented): a <label> would name only the first button. */
export function Field({ label, children, hint, group }: { label: ReactNode; children: ReactNode; hint?: ReactNode; group?: boolean }) {
  const Wrapper = group ? "div" : "label";
  return (
    <Wrapper className="field">
      <span>{label}</span>
      {children}
      {hint && <span className="text-[11px] font-normal text-faint">{hint}</span>}
    </Wrapper>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx("animate-spin", className)} size={16} aria-hidden />;
}

export function Meter({ value, tone = "accent", label }: { value: number; tone?: Tone; label: string }) {
  const colors: Record<Tone, string> = { leaf: "bg-leaf", amber: "bg-amber", danger: "bg-danger", sky: "bg-sky", accent: "bg-accent" };
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-3" role="meter" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <motion.div className={cx("h-full rounded-full", colors[tone])} initial={{ width: 0 }} animate={{ width: `${Math.max(2, Math.min(100, value))}%` }} transition={{ duration: 0.7, ease: "easeOut" }} />
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  // Straight into <body>: a `fixed` overlay is positioned against the nearest ancestor that has a
  // transform, filter or backdrop-filter, and the bazaar header has backdrop-blur — a dialog opened
  // from there would be centred on the header strip and cut off at the top of the screen.
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:items-center sm:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={(event) => event.stopPropagation()}
            className={cx("card max-h-[90dvh] w-full overflow-y-auto rounded-b-none p-5 sm:rounded-[22px] sm:p-7", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              <h2 className="text-xl font-bold tracking-tight">{title}</h2>
              <button className="icon-btn h-9 w-9" onClick={onClose} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            {children}
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** "Explain with AI" panel: the server's AI model when available, otherwise a local summary. */
export function AiInsight({ topic, data, fallback }: { topic: InsightTopic; data: () => unknown; fallback: () => string[] }) {
  const { settings, t, ai } = useFarm();
  const [state, setState] = useState<{ status: "idle" | "loading" | "done"; lines: string[]; source: string; note: string }>({ status: "idle", lines: [], source: "", note: "" });
  async function run() {
    setState({ status: "loading", lines: [], source: "", note: "" });
    const result = await aiInsight(topic, data(), voiceLanguage(settings.voice).name);
    if (result.ok) {
      const lines = result.text.split("\n").map((line) => line.replace(/^\s*[-•*]\s*/, "").trim()).filter(Boolean);
      setState({ status: "done", lines, source: result.label, note: "" });
    } else {
      setState({ status: "done", lines: fallback(), source: "Kisaan Sathi rules", note: result.reason === "offline" ? "No AI model is connected — showing rule-based advice." : `AI unavailable (${result.reason}) — showing rule-based advice.` });
    }
  }
  return (
    <div className="card card-pad">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <IconTile tone="accent" size="sm"><Sparkles size={16} /></IconTile>
          <div>
            <p className="font-semibold">AI field advice</p>
            <p className="text-xs text-muted">{ai.available ? `Powered by ${aiLabel(ai)} · in ${voiceLanguage(settings.voice).name}` : "Rule-based advice · connect an AI model for deeper answers"}</p>
          </div>
        </div>
        <button className="btn-primary" onClick={run} disabled={state.status === "loading"}>
          {state.status === "loading" ? <Spinner /> : <Sparkles size={15} />} {t("common.explain")}
        </button>
      </div>
      {state.status === "done" && (
        <motion.ul initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-4 space-y-2 border-t border-line pt-4 text-sm leading-relaxed">
          {state.lines.map((line, index) => (
            <li key={index} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />{line}</li>
          ))}
          <li className="pt-1 text-xs text-faint">{state.note || `Source: ${state.source}`}</li>
        </motion.ul>
      )}
    </div>
  );
}

export function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <rect width="48" height="48" rx="14" fill="var(--accent)" />
      <path d="M24 38V22" stroke="var(--accent-ink)" strokeWidth="3" strokeLinecap="round" />
      <path d="M24 26c0-6.5 4.6-10.5 11-10.5 0 6.6-4.6 10.5-11 10.5Z" fill="var(--accent-ink)" />
      <path d="M24 30c0-5.5-3.9-9-9.5-9 0 5.6 3.9 9 9.5 9Z" fill="var(--accent-ink)" opacity=".75" />
      <circle cx="24" cy="10.5" r="2.6" fill="var(--accent-ink)" />
    </svg>
  );
}

export function Landscape({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 800 420" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1d2f27" />
          <stop offset="1" stopColor="#2e3f2f" />
        </linearGradient>
        <linearGradient id="field" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3f7a45" />
          <stop offset="1" stopColor="#1f3d27" />
        </linearGradient>
      </defs>
      <rect width="800" height="420" fill="url(#sky)" />
      <circle cx="610" cy="120" r="54" fill="#ec7b5c" opacity=".9" />
      <circle cx="610" cy="120" r="88" fill="#ec7b5c" opacity=".12" />
      <path d="M0 230 C140 170 260 210 380 185 C520 155 640 200 800 170 V420 H0Z" fill="#26402f" />
      <path d="M0 270 C160 230 300 262 460 240 C600 222 700 250 800 236 V420 H0Z" fill="#2f5a3a" />
      <path d="M0 300 C200 280 420 300 800 286 V420 H0Z" fill="url(#field)" />
      {Array.from({ length: 14 }, (_, index) => (
        <path key={index} d={`M${400 + (index - 7) * 8} 300 L${(index - 7) * 160 + 400} 420`} stroke="#8fd19e" strokeOpacity=".22" strokeWidth="3" />
      ))}
    </svg>
  );
}

export function EmptyState({ icon, title, detail, action }: { icon: ReactNode; title: string; detail: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[18px] border border-dashed border-line-strong px-6 py-10 text-center">
      <IconTile tone="accent">{icon}</IconTile>
      <p className="font-semibold">{title}</p>
      <p className="max-w-sm text-sm text-muted">{detail}</p>
      {action}
    </div>
  );
}
