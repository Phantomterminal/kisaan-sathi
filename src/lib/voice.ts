import { Capacitor } from "@capacitor/core";
import { useCallback, useEffect, useRef, useState } from "react";

// Android WebView has no Web Speech API, so the app uses native plugins there.
const NATIVE = Capacitor.isNativePlatform();

// Minimal Web Speech API typings (not shipped in TypeScript's DOM lib).
type RecognitionResultEvent = { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> };
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionConstructor = new () => Recognition;

const RecognitionImpl: RecognitionConstructor | undefined =
  typeof window === "undefined" ? undefined : ((window as unknown as Record<string, RecognitionConstructor | undefined>).SpeechRecognition ?? (window as unknown as Record<string, RecognitionConstructor | undefined>).webkitSpeechRecognition);

export const speechInputSupported = NATIVE || Boolean(RecognitionImpl);
export const speechOutputSupported = NATIVE || (typeof window !== "undefined" && "speechSynthesis" in window);

const errorText: Record<string, string> = {
  "not-allowed": "Microphone permission was denied. Allow it in your browser settings.",
  "no-speech": "I didn't hear anything. Tap the mic and speak again.",
  "audio-capture": "No microphone was found.",
  network: "Voice could not reach the speech service. Use Google Chrome or Edge with internet, or type below.",
  "language-not-supported": "Voice input is not available for this language on this device.",
};

export function useSpeechInput(language: string) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState("");
  const recognition = useRef<Recognition | null>(null);

  useEffect(() => () => recognition.current?.abort(), []);

  const stop = useCallback(() => {
    if (NATIVE) void import("@capacitor-community/speech-recognition").then(({ SpeechRecognition }) => SpeechRecognition.stop()).catch(() => undefined);
    else recognition.current?.stop();
  }, []);

  const startNative = useCallback(async (onFinal: (text: string) => void) => {
    const { SpeechRecognition } = await import("@capacitor-community/speech-recognition");
    setError("");
    try {
      if (!(await SpeechRecognition.available()).available) {
        setError("Speech recognition is not available on this phone. Install or update the Google app.");
        return;
      }
      if ((await SpeechRecognition.requestPermissions()).speechRecognition !== "granted") {
        setError("Microphone permission was denied. Allow it in the phone's app settings.");
        return;
      }
      setListening(true);
      // Google's speech dialog handles listening and returns the final text.
      const result = await SpeechRecognition.start({ language, maxResults: 1, partialResults: false, popup: true, prompt: "Speak now" });
      const text = result.matches?.[0]?.trim();
      if (text) onFinal(text);
    } catch {
      setError("I didn't catch that. Tap the mic and speak again.");
    } finally {
      setListening(false);
    }
  }, [language]);

  const start = useCallback((onFinal: (text: string) => void) => {
    if (NATIVE) {
      void startNative(onFinal);
      return;
    }
    if (!RecognitionImpl) {
      setError("Voice input isn't supported in this browser. Try Chrome or Edge, or type your question.");
      return;
    }
    recognition.current?.abort();
    const instance = new RecognitionImpl();
    instance.lang = language;
    instance.interimResults = true;
    instance.continuous = false;
    instance.maxAlternatives = 1;
    let finalText = "";
    // Chrome sometimes ends the session (silence, network hiccup) before marking the last
    // phrase final; the words were heard and shown, so use them rather than dropping the command.
    let lastPartial = "";
    instance.onresult = (event) => {
      let partial = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) finalText += result[0].transcript;
        else partial += result[0].transcript;
      }
      lastPartial = partial;
      setInterim(finalText || partial);
    };
    // `abort()` above makes the previous instance fire its end/error handlers late; only the
    // instance that is actually listening may touch the state, or it switches the mic off underneath
    // the new one and nothing is ever heard.
    instance.onerror = (event) => {
      if (recognition.current !== instance) return;
      // Without this the button stays stuck on "Stop listening" when the browser refuses the mic.
      setListening(false);
      setInterim("");
      if (event.error !== "aborted") setError(errorText[event.error] ?? "Voice input stopped unexpectedly.");
    };
    instance.onend = () => {
      if (recognition.current !== instance) return;
      setListening(false);
      setInterim("");
      const heard = (finalText || lastPartial).trim();
      if (heard) onFinal(heard);
    };
    recognition.current = instance;
    setError("");
    setInterim("");
    setListening(true);
    try {
      instance.start();
    } catch {
      setListening(false);
      setError("Could not start the microphone.");
    }
  }, [language, startNative]);

  return { supported: speechInputSupported, listening, interim, error, start, stop, clearError: () => setError("") };
}

export function speak(text: string, language: string, onEnd?: () => void) {
  if (!speechOutputSupported) {
    onEnd?.();
    return;
  }
  const clean = text.replace(/\[\[open:\w+\]\]/g, "").replace(/[*#_`>]/g, "").replace(/\(Source:[^)]*\)/g, "");
  if (NATIVE) {
    void import("@capacitor-community/text-to-speech")
      .then(({ TextToSpeech }) => TextToSpeech.stop().then(() => TextToSpeech.speak({ text: clean, lang: language, rate: 1 })))
      .catch(() => undefined)
      .finally(() => onEnd?.());
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = language;
  const voice = window.speechSynthesis.getVoices().find((candidate) => candidate.lang.replace("_", "-").toLowerCase().startsWith(language.slice(0, 2).toLowerCase()));
  if (voice) utterance.voice = voice;
  utterance.rate = 0.98;
  // Some browsers never fire end/error (no voice installed, or Chrome cutting off long speech),
  // which would leave hands-free mode waiting forever — so finish after the expected duration.
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(watchdog);
    onEnd?.();
  };
  const watchdog = window.setTimeout(finish, Math.min(30_000, 1500 + clean.length * 90));
  utterance.onend = finish;
  utterance.onerror = finish;
  window.speechSynthesis.speak(utterance);
}

export function stopSpeaking() {
  if (NATIVE) void import("@capacitor-community/text-to-speech").then(({ TextToSpeech }) => TextToSpeech.stop()).catch(() => undefined);
  else if (speechOutputSupported) window.speechSynthesis.cancel();
}
