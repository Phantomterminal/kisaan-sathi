import { AnimatePresence, motion } from "framer-motion";
import { Bot, Ear, Mic, MicOff, PhoneCall, SendHorizontal, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { aiChat, aiLabel, type ChatMessage } from "../lib/api";
import { extractActions, runAction, understand, type AgentContext } from "../lib/agent";
import { detectRoute, offlineReply } from "../lib/bot";
import { VOICE_LANGUAGES, voiceLanguage, type VoiceCode } from "../lib/i18n";
import { ROUTES, useFarm, type Route } from "../lib/store";
import { speak, speechOutputSupported, stopSpeaking, useSpeechInput } from "../lib/voice";
import { cx, Spinner } from "./ui";

type DoneAction = { label: string; undo?: () => void };
type Message = { id: string; role: "user" | "assistant"; content: string; source?: string; actions?: DoneAction[] };

const routeNames: Record<Route, string> = {
  today: "Today", scan: "Crop Scan", yield: "Yield", irrigation: "Irrigation", climate: "Micro-Climate",
  market: "Mandi", schemes: "Schemes", planner: "Planner", assistant: "Assistant", farm: "My Farm",
  insurance: "Crop Insurance", plans: "Kisaan Sathi Pro", sell: "Sell on Kisaan Bazaar",
};

const opening: Partial<Record<VoiceCode, (name: string) => string>> = {
  "en-IN": (name) => `Opening ${name}.`,
  "hi-IN": (name) => `${name} खोल रहा हूँ।`,
  "mr-IN": (name) => `${name} उघडत आहे.`,
};

const suggestions: Partial<Record<VoiceCode, string[]>> = {
  "en-IN": ["Should I irrigate today?", "Mandi price of soybean", "Which schemes can I get?", "Weather for the next 3 days", "Open crop scan"],
  "hi-IN": ["क्या आज सिंचाई करूँ?", "सोयाबीन का मंडी भाव", "मुझे कौन सी योजनाएं मिल सकती हैं?", "अगले 3 दिन का मौसम", "फसल स्कैन खोलो"],
  "mr-IN": ["आज पाणी द्यावे का?", "सोयाबीनचा बाजारभाव", "मला कोणत्या योजना मिळतील?", "पुढील ३ दिवसांचे हवामान"],
};

type BotContextValue = {
  messages: Message[];
  busy: boolean;
  handsFree: boolean;
  setHandsFree: (value: boolean) => void;
  send: (text: string) => Promise<void>;
  clear: () => void;
  speech: ReturnType<typeof useSpeechInput>;
  listen: () => void;
  open: boolean;
  setOpen: (value: boolean) => void;
  speaking: boolean;
  callOpen: boolean;
  setCallOpen: (value: boolean) => void;
};

const BotContext = createContext<BotContextValue | null>(null);
export const useBot = () => {
  const value = useContext(BotContext);
  if (!value) throw new Error("useBot must be used inside <BotProvider>");
  return value;
};

export function BotProvider({ children }: { children: ReactNode }) {
  const { settings, ai, navigate, farmContext, profile, weather, place, user, taskDone, toggleTask, reminders, setReminders, priceAlerts, setPriceAlerts, updateProfile } = useFarm();
  const [speaking, setSpeaking] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [handsFree, setHandsFreeState] = useState(false);
  const [open, setOpen] = useState(false);
  const speech = useSpeechInput(settings.voice);
  const handsFreeRef = useRef(false);
  const sendRef = useRef<(text: string) => Promise<void>>(async () => {});

  const listen = useCallback(() => {
    stopSpeaking();
    speech.start((text) => void sendRef.current(text));
  }, [speech]);

  const reply = useCallback((content: string, source: string, actions?: DoneAction[]) => {
    setMessages((current) => [...current, { id: `${Date.now()}-a`, role: "assistant", content, source, actions }]);
    if ((settings.speakReplies || handsFreeRef.current) && speechOutputSupported) {
      setSpeaking(true);
      speak(content, settings.voice, () => {
        setSpeaking(false);
        if (handsFreeRef.current) listen();
      });
    } else if (handsFreeRef.current) {
      listen();
    }
  }, [settings.speakReplies, settings.voice, listen]);

  const send = useCallback(async (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const history: ChatMessage[] = [...messages, { id: "", role: "user" as const, content: text }].map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { id: `${Date.now()}-u`, role: "user", content: text }]);
    // Farm commands ("कल 7 बजे यूरिया की याद दिलाना", "3 bigha gehu me kitna urea") act directly, even offline.
    const agentContext: AgentContext = {
      profile, lang: settings.voice === "hi-IN" || settings.voice === "mr-IN" ? "hi" : "en", taskDone, reminders, priceAlerts,
      setReminders, updateProfile, toggleTask, setPriceAlerts, navigate,
    };
    const handled = understand(text, agentContext);
    if (handled) {
      reply(handled.text, "Kisaan Sathi agent", handled.done);
      return;
    }
    const route = detectRoute(text);
    if (route) {
      navigate(route);
      reply((opening[settings.voice] ?? opening["en-IN"]!)(routeNames[route]), "Voice navigation");
      return;
    }
    setBusy(true);
    try {
      if (ai.available) {
        const result = await aiChat(history, voiceLanguage(settings.voice).name, farmContext());
        if (result.ok) {
          const target = /\[\[open:(\w+)\]\]/.exec(result.reply)?.[1] as Route | undefined;
          if (target && ROUTES.includes(target)) navigate(target);
          // The model may also ask for actions ([[do:{...}]]); they run through the same validated executor.
          const { text: answer, actions } = extractActions(result.reply.replace(/\[\[open:\w+\]\]/g, ""), agentContext);
          const done = actions.flatMap((action) => runAction(action, agentContext).done);
          reply(answer, result.label, done.length ? done : undefined);
          return;
        }
      }
      const fallback = await offlineReply(text, { profile, weather, placeLabel: place?.label ?? profile.district }, settings.voice);
      reply(fallback.text, fallback.source);
    } finally {
      setBusy(false);
    }
  }, [messages, navigate, reply, settings.voice, ai.available, farmContext, profile, weather, place, taskDone, reminders, priceAlerts, setReminders, updateProfile, toggleTask, setPriceAlerts]);

  sendRef.current = send;

  const setHandsFree = (value: boolean) => {
    handsFreeRef.current = value;
    setHandsFreeState(value);
    if (value) listen();
    else {
      speech.stop();
      stopSpeaking();
      setSpeaking(false);
    }
  };

  useEffect(() => {
    if (speech.error && handsFreeRef.current) {
      handsFreeRef.current = false;
      setHandsFreeState(false);
    }
  }, [speech.error]);

  useEffect(() => {
    setMessages([{ id: "hello", role: "assistant", content: `Namaste ${user.name}! I'm Kisaan Sathi Bot. Speak or type in your language — ask about weather, mandi prices, irrigation, diseases or schemes, or say "open mandi" to move around.`, source: "Kisaan Sathi" }]);
  }, [user.name]);

  const clear = () => {
    stopSpeaking();
    setMessages((current) => current.slice(0, 1));
  };

  return <BotContext.Provider value={{ messages, busy, handsFree, setHandsFree, send, clear, speech, listen, open, setOpen, speaking, callOpen, setCallOpen }}>{children}</BotContext.Provider>;
}

function ActionChips({ actions }: { actions: DoneAction[] }) {
  const [undone, setUndone] = useState<Record<number, boolean>>({});
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {actions.map((action, index) => (
        <span key={index} className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold", undone[index] ? "bg-surface-3 text-faint line-through" : "bg-leaf-soft text-leaf")}>
          {undone[index] ? "" : "✓ "}{action.label}
          {action.undo && !undone[index] && (
            <button className="underline underline-offset-2" onClick={() => { action.undo!(); setUndone({ ...undone, [index]: true }); }}>Undo</button>
          )}
        </span>
      ))}
    </div>
  );
}

export function ChatPanel({ compact = false }: { compact?: boolean }) {
  const { messages, busy, send, clear, speech, listen, handsFree, setHandsFree, setOpen, setCallOpen } = useBot();
  const { settings, updateSettings, t, ai } = useFarm();
  const [draft, setDraft] = useState("");
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy, speech.interim]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const text = draft;
    setDraft("");
    void send(text);
  }

  return (
    <div className={cx("flex min-h-0 flex-col", compact ? "h-full" : "h-[calc(100dvh-260px)] min-h-[480px]")}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
        <label className="sr-only" htmlFor={compact ? "voice-lang-compact" : "voice-lang"}>Voice language</label>
        <select id={compact ? "voice-lang-compact" : "voice-lang"} className="input w-auto py-1.5 text-xs" value={settings.voice} onChange={(event) => updateSettings({ voice: event.target.value as VoiceCode })}>
          {VOICE_LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.native} · {language.name}</option>)}
        </select>
        <button className={cx("chip", settings.speakReplies && "!border-accent !text-accent")} onClick={() => { stopSpeaking(); updateSettings({ speakReplies: !settings.speakReplies }); }} aria-pressed={settings.speakReplies}>
          {settings.speakReplies ? <Volume2 size={13} /> : <VolumeX size={13} />} Read aloud
        </button>
        <button className={cx("chip", handsFree && "!border-accent !bg-accent !text-accent-ink")} onClick={() => setHandsFree(!handsFree)} aria-pressed={handsFree} disabled={!speech.supported} title={speech.supported ? "Talk continuously without typing" : "Voice input is not supported in this browser"}>
          <Ear size={13} /> Zero typing
        </button>
        <span className={cx("chip ml-auto", ai.available ? "!text-leaf" : "")}>{ai.available ? aiLabel(ai) : t("common.offline")}</span>
        <button className="icon-btn h-8 w-8" onClick={() => { setOpen(false); setCallOpen(true); }} aria-label="Start Sathi Call" title="Sathi Call — talk hands-free"><PhoneCall size={14} /></button>
        <button className="icon-btn h-8 w-8" onClick={clear} aria-label="Clear conversation"><Trash2 size={14} /></button>
      </div>

      <div ref={scroller} className="no-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto py-4" aria-live="polite">
        {messages.map((message) => (
          <motion.div key={message.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={cx("flex", message.role === "user" ? "justify-end" : "justify-start")}>
            <div className={cx("max-w-[85%] whitespace-pre-wrap rounded-[18px] px-4 py-2.5 text-[15px] leading-relaxed", message.role === "user" ? "rounded-br-md bg-accent text-accent-ink" : "rounded-bl-md bg-surface-2")}>
              {message.content}
              {message.actions && message.actions.length > 0 && <ActionChips actions={message.actions} />}
              {message.role === "assistant" && message.source && (
                <div className="mt-1.5 flex items-center gap-2 text-[11px] text-faint">
                  {message.source}
                  {speechOutputSupported && <button className="underline-offset-2 hover:underline" onClick={() => speak(message.content, settings.voice)}>▶ play</button>}
                </div>
              )}
            </div>
          </motion.div>
        ))}
        {(busy || speech.interim) && (
          <div className="flex justify-start">
            <div className="flex items-center gap-2 rounded-[18px] rounded-bl-md bg-surface-2 px-4 py-2.5 text-sm text-muted">
              {busy ? <><Spinner /> Thinking…</> : <><Mic size={14} className="text-accent" /> {speech.interim}</>}
            </div>
          </div>
        )}
      </div>

      {messages.length <= 2 && (
        <div className="no-scrollbar -mx-1 mb-3 flex gap-2 overflow-x-auto px-1">
          {(suggestions[settings.voice] ?? suggestions["en-IN"]!).map((suggestion) => (
            <button key={suggestion} className="chip shrink-0 hover:text-ink" onClick={() => void send(suggestion)}>{suggestion}</button>
          ))}
        </div>
      )}
      {speech.error && <p role="alert" className="mb-2 rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger">{speech.error}</p>}

      <form onSubmit={submit} className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => (speech.listening ? speech.stop() : listen())}
          className={cx("inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition", speech.listening ? "listening-ring bg-accent text-accent-ink" : "bg-surface-3 text-ink hover:bg-accent hover:text-accent-ink")}
          aria-label={speech.listening ? "Stop listening" : t("common.listen")}
          title={speech.supported ? t("common.listen") : "Voice input is not supported in this browser"}
        >
          {speech.supported ? <Mic size={20} /> : <MicOff size={20} />}
        </button>
        <input className="input h-12 rounded-full px-5" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={speech.listening ? t("common.listening") : t("common.typeHere")} aria-label="Message Kisaan Sathi Bot" />
        <button className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink disabled:opacity-40" disabled={!draft.trim() || busy} aria-label={t("common.send")}>
          <SendHorizontal size={18} />
        </button>
      </form>
    </div>
  );
}

export function BotDock() {
  const { open, setOpen, speech } = useBot();
  const { route, t } = useFarm();
  if (route === "assistant") return null;
  return (
    <>
      <motion.button
        onClick={() => setOpen(!open)}
        className={cx("fixed bottom-24 right-4 z-50 inline-flex h-14 items-center gap-2 rounded-full bg-accent pl-4 pr-5 font-semibold text-accent-ink shadow-[0_14px_40px_-12px_rgba(236,123,92,0.8)] lg:bottom-6 lg:right-6", speech.listening && "listening-ring")}
        whileTap={{ scale: 0.95 }}
        aria-label={open ? "Close Kisaan Sathi Bot" : t("common.askBot")}
        aria-expanded={open}
      >
        {open ? <X size={20} /> : <Bot size={20} />}
        <span className="hidden sm:inline">{open ? "Close" : t("common.askBot")}</span>
      </motion.button>
      <AnimatePresence>
        {open && (
          <motion.aside
            className="card fixed inset-x-3 bottom-40 z-50 flex h-[min(560px,calc(100dvh-220px))] flex-col p-4 sm:inset-x-auto sm:right-6 sm:w-[400px] lg:bottom-24"
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            aria-label="Kisaan Sathi Bot"
          >
            <ChatPanel compact />
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}
