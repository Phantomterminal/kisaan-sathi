import { AnimatePresence, motion } from "framer-motion";
import { Mic, MicOff, PhoneCall, PhoneOff, SendHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { voiceLanguage } from "../lib/i18n";
import { useFarm } from "../lib/store";
import { speak, speechOutputSupported } from "../lib/voice";
import { useBot } from "./bot";
import { cx, Logo } from "./ui";

const prompts = {
  hi: ["3 बीघा गेहूं में कितना यूरिया लगेगा?", "कल सुबह 7 बजे खाद डालने की याद दिलाना", "40% नुकसान पर सोयाबीन का बीमा कितना मिलेगा?", "आज क्या काम करना है?"],
  en: ["How much urea for 3 bigha of wheat?", "Remind me tomorrow at 7 am to apply fertiliser", "What would insurance pay for a 40% soybean loss?", "What should I do this week?"],
};

/** Hands-free "phone call" with Kisaan Sathi: listen → act → speak → listen, for farmers who'd rather talk than tap. */
export function SathiCall() {
  const { callOpen, setCallOpen, setHandsFree, handsFree, speech, speaking, busy, messages, send } = useBot();
  const { user, settings, tx } = useFarm();
  const [seconds, setSeconds] = useState(0);
  const [draft, setDraft] = useState("");
  const startedFrom = useRef(0);
  const hindi = settings.voice === "hi-IN" || settings.voice === "mr-IN";

  useEffect(() => {
    if (!callOpen) return;
    startedFrom.current = messages.length;
    setSeconds(0);
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    const greeting = hindi ? `नमस्ते ${user.name} जी! बोलिए, खेत का कौन सा काम करूं?` : `Namaste ${user.name}! Tell me what you need on the farm.`;
    if (speechOutputSupported) {
      speak(greeting, settings.voice, () => setHandsFree(true));
    } else {
      setHandsFree(true);
    }
    return () => {
      window.clearInterval(timer);
      setHandsFree(false);
    };
    // Starts once per call; the greeting must not restart when settings change mid-call.
  }, [callOpen]);

  const recent = messages.slice(startedFrom.current);
  const lastUser = [...recent].reverse().find((message) => message.role === "user");
  const lastReply = [...recent].reverse().find((message) => message.role === "assistant");
  const actions = recent.flatMap((message) => message.actions ?? []);
  const state = busy ? "thinking" : speaking ? "speaking" : speech.listening ? "listening" : "idle";
  const stateText = {
    thinking: tx("Working on it…", "काम कर रहा हूँ…"),
    speaking: tx("Speaking…", "बोल रहा हूँ…"),
    listening: tx("Listening…", "सुन रहा हूँ…"),
    idle: handsFree ? tx("Connecting…", "जुड़ रहा है…") : tx("Mic paused", "माइक बंद है"),
  }[state];

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    void send(draft);
    setDraft("");
  }

  return (
    <AnimatePresence>
      {callOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Sathi Call"
          data-theme="dark"
          className="fixed inset-0 z-[95] flex flex-col overflow-y-auto px-4 pb-6 pt-6 text-ink backdrop-blur-xl"
          // Dark, blurred backdrop over the app (same look in light and dark themes).
          style={{ background: "radial-gradient(circle at 50% 30%, rgba(236,123,92,0.22), transparent 60%), rgba(8,12,10,0.78)", WebkitBackdropFilter: "blur(24px)" }}
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 30 }}
        >
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
            <div className="flex items-center justify-between text-sm text-muted">
              <span className="chip">{voiceLanguage(settings.voice).native}</span>
              <span className="font-mono">{String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}</span>
            </div>

            <div className="mt-8 flex flex-col items-center text-center">
              <div className="relative flex h-40 w-40 items-center justify-center">
                {(state === "listening" || state === "speaking") && [0, 1, 2].map((ring) => (
                  <motion.span
                    key={ring}
                    className={cx("absolute inset-0 rounded-full border-2", state === "listening" ? "border-accent" : "border-leaf")}
                    initial={{ scale: 0.7, opacity: 0.7 }}
                    animate={{ scale: 1.5, opacity: 0 }}
                    transition={{ duration: 1.8, repeat: Infinity, delay: ring * 0.6 }}
                  />
                ))}
                <motion.div animate={state === "thinking" ? { rotate: [0, 8, -8, 0] } : { rotate: 0 }} transition={{ duration: 1, repeat: state === "thinking" ? Infinity : 0 }}>
                  <Logo size={112} />
                </motion.div>
              </div>
              <h2 className="mt-6 text-2xl font-bold">Kisaan Sathi</h2>
              <p className={cx("mt-1 text-sm font-semibold", state === "listening" ? "text-accent" : state === "speaking" ? "text-leaf" : "text-muted")} aria-live="polite">{stateText}</p>
            </div>

            <div className="mt-6 min-h-[120px] space-y-3 text-center" aria-live="polite">
              {(speech.interim || lastUser) && <p className="text-lg text-muted">“{speech.interim || lastUser?.content}”</p>}
              {lastReply && !speech.interim && <p className="text-[17px] font-semibold leading-relaxed">{lastReply.content}</p>}
            </div>

            {actions.length > 0 && (
              <ul className="mt-4 space-y-2" aria-label={tx("Done on this call", "इस कॉल में हुए काम")}>
                {actions.slice(-3).map((action, index) => (
                  <motion.li key={`${action.label}-${index}`} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className="flex items-center gap-2 rounded-2xl bg-leaf-soft px-4 py-2.5 text-sm font-semibold text-leaf">
                    ✓ {action.label}
                  </motion.li>
                ))}
              </ul>
            )}

            {speech.error && <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-center text-xs text-danger">{speech.error}</p>}

            <div className="mt-auto">
              {recent.length < 2 && (
                <div className="no-scrollbar -mx-1 mb-3 flex gap-2 overflow-x-auto px-1">
                  {prompts[hindi ? "hi" : "en"].map((prompt) => (
                    <button key={prompt} className="chip shrink-0 hover:text-ink" onClick={() => void send(prompt)}>{prompt}</button>
                  ))}
                </div>
              )}
              <form onSubmit={submit} className="mb-5 flex gap-2">
                <input className="input h-11 rounded-full px-4" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={tx("Or type here…", "या यहां लिखें…")} aria-label={tx("Type to Kisaan Sathi", "किसान साथी को लिखें")} />
                <button className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-3" disabled={!draft.trim() || busy} aria-label={tx("Send", "भेजें")}><SendHorizontal size={17} /></button>
              </form>
              <div className="flex items-center justify-center gap-8">
                <button
                  className={cx("inline-flex h-16 w-16 items-center justify-center rounded-full", handsFree ? "bg-surface-3 text-ink" : "bg-amber-soft text-amber")}
                  onClick={() => setHandsFree(!handsFree)}
                  aria-label={handsFree ? tx("Pause mic", "माइक बंद करें") : tx("Resume mic", "माइक चालू करें")}
                  aria-pressed={!handsFree}
                  disabled={!speech.supported}
                >
                  {handsFree ? <Mic size={24} /> : <MicOff size={24} />}
                </button>
                <button className="inline-flex h-20 w-20 items-center justify-center rounded-full bg-danger text-white shadow-lg" onClick={() => setCallOpen(false)} aria-label={tx("End call", "कॉल खत्म करें")}>
                  <PhoneOff size={30} />
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Big "call Kisaan Sathi" button for the Today screen and the bot. */
export function CallButton({ className }: { className?: string }) {
  const { setCallOpen, setOpen } = useBot();
  const { tx } = useFarm();
  return (
    <button className={cx("btn-primary", className)} onClick={() => { setOpen(false); setCallOpen(true); }}>
      <PhoneCall size={16} /> {tx("Call Sathi", "साथी को कॉल करें")}
    </button>
  );
}
