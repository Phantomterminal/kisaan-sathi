import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { aiStatus, setProToken, type AiStatus } from "./api";
import { getClimateNormals, type ClimateNormals } from "./climate";
import { cropByName } from "./crops";
import { addDays, isoDate, parseIsoDate, readStore, writeStore } from "./format";
import { locateDistrict, stateName, type Place } from "./geo";
import { dictionaries, pickLang, voiceLanguage, type StringKey, type UiLang, type VoiceCode } from "./i18n";
import { loadMarket } from "./market";
import type { Interest } from "./schemes";
import type { ScanResult } from "./vision";
import { getWeather, weatherAlerts, type Weather } from "./weather";
import type { LandUnit } from "./land";
import { syncReminders, type Reminder } from "./notify";
import { farmTasks, upcomingTasks } from "./tasks";
import type { IrrigationMethod } from "./yield";

export const ROUTES = ["today", "scan", "yield", "irrigation", "climate", "market", "schemes", "insurance", "sell", "planner", "assistant", "farm", "plans"] as const;
export type Route = (typeof ROUTES)[number];

export type FarmCrop = { id: string; name: string; acres: number; sowing: string };
export type SchemeAnswers = {
  ownership: "owner" | "tenant" | "landless";
  age: number;
  woman: boolean;
  socialCategory: "general" | "obc" | "sc" | "st";
  incomeTaxPayer: boolean;
  govtEmployee: boolean;
  hasKcc: boolean;
  interests: Interest[];
};
export type FarmProfile = {
  name: string;
  stateCode: string;
  district: string;
  gps: { lat: number; lon: number; label: string } | null;
  soil: string;
  method: IrrigationMethod;
  pumpLpm: number;
  npk: { N: number; P: number; K: number };
  crops: FarmCrop[];
  scheme: SchemeAnswers;
};
export type AppMode = "farmer" | "seller";
export type Settings = { theme: "dark" | "light"; ui: UiLang; voice: VoiceCode; speakReplies: boolean; landUnit: LandUnit; notify: boolean; reminderHour: number; mode: AppMode };
/** A reminder the farmer added by hand (e.g. "pay KCC interest", "call the tractor owner"). */
export type CustomReminder = { id: string; title: string; date: string; time: string; done: boolean };
export type Plan = { tier: "free" | "pro"; until: number | null; paymentId?: string; token?: string };
export type PriceAlert = { id: string; crop: string; target: number };
export type AppAlert = { id: string; tone: "danger" | "amber" | "sky" | "leaf"; title: string; detail: string; route?: Route };
export type User = { id: string; name: string; email: string; guest: boolean };
export type LoadState = "loading" | "ready" | "error";

/** Sample farm (Indore, MP) for judges and first-time visitors who tap "Try the demo farm". */
export function demoProfile(name: string): FarmProfile {
  const today = new Date();
  return {
    name,
    stateCode: "MP",
    district: "Indore",
    gps: null,
    soil: "Black soil",
    method: "sprinkler",
    pumpLpm: 300,
    npk: { N: 58, P: 50, K: 62 },
    crops: [
      { id: "c1", name: "Soybean", acres: 4, sowing: isoDate(addDays(today, -92)) },
      { id: "c2", name: "Onion", acres: 1.5, sowing: isoDate(addDays(today, -38)) },
      { id: "c3", name: "Chickpea", acres: 2.5, sowing: isoDate(addDays(today, -6)) },
    ],
    scheme: { ownership: "owner", age: 34, woman: false, socialCategory: "general", incomeTaxPayer: false, govtEmployee: false, hasKcc: false, interests: ["income", "insurance", "micro-irrigation"] },
  };
}

/** Empty farm for a real farmer; onboarding fills it in. */
export function blankProfile(name: string): FarmProfile {
  return { ...demoProfile(name), stateCode: "MP", district: "Indore", crops: [], npk: { N: 50, P: 50, K: 50 } };
}

const defaultSettings: Settings = { theme: "dark", ui: "en", voice: "hi-IN", speakReplies: true, landUnit: "acre", notify: false, reminderHour: 7, mode: "farmer" };
export const FREE_AI_SCANS_PER_DAY = 5;

type FarmContextValue = {
  user: User;
  profile: FarmProfile;
  updateProfile: (patch: Partial<FarmProfile> | ((current: FarmProfile) => FarmProfile)) => void;
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  route: Route;
  navigate: (route: Route) => void;
  t: (key: StringKey) => string;
  /** Picks Hindi or English copy for longer, screen-specific text. */
  tx: (english: string, hindi: string) => string;
  place: Place | null;
  weather: Weather | null;
  weatherState: LoadState;
  weatherError: string;
  refreshWeather: () => void;
  normals: ClimateNormals | null;
  ai: AiStatus;
  scans: ScanResult[];
  addScan: (scan: ScanResult) => void;
  clearScans: () => void;
  priceAlerts: PriceAlert[];
  setPriceAlerts: (alerts: PriceAlert[]) => void;
  alerts: AppAlert[];
  totalAcres: number;
  primaryCrop: FarmCrop | null;
  voiceName: string;
  farmContext: () => Record<string, unknown>;
  signOut: () => void;
  onboarded: "demo" | "farm" | null;
  finishOnboarding: (kind: "demo" | "farm", profile?: FarmProfile) => void;
  taskDone: Record<string, boolean>;
  toggleTask: (id: string) => void;
  reminders: CustomReminder[];
  setReminders: (reminders: CustomReminder[]) => void;
  plan: Plan;
  setPlan: (plan: Plan) => void;
  isPro: boolean;
  /** Switch between the farmer app and the seller app (seller plays the growth animation first). */
  switchMode: (mode: AppMode) => void;
  /** Set while the farmer → seller animation plays. */
  modeTransition: AppMode | null;
  finishModeTransition: () => void;
  aiScansToday: number;
  countAiScan: () => void;
};

const FarmContext = createContext<FarmContextValue | null>(null);

export function useFarm() {
  const value = useContext(FarmContext);
  if (!value) throw new Error("useFarm must be used inside <FarmProvider>");
  return value;
}

const routeFromHash = (): Route => {
  const candidate = window.location.hash.replace(/^#\/?/, "").split("?")[0] as Route;
  return ROUTES.includes(candidate) ? candidate : "today";
};

export function FarmProvider({ user, onSignOut, children }: { user: User; onSignOut: () => void; children: ReactNode }) {
  const keys = useMemo(() => ({
    profile: `kisaansathi:${user.id}:profile`, settings: "kisaansathi:settings", scans: `kisaansathi:${user.id}:scans`, priceAlerts: `kisaansathi:${user.id}:price-alerts`,
    onboarded: `kisaansathi:${user.id}:onboarded`, done: `kisaansathi:${user.id}:calendar-done`, reminders: `kisaansathi:${user.id}:reminders`,
    plan: `kisaansathi:${user.id}:plan`, usage: `kisaansathi:${user.id}:ai-usage`,
  }), [user.id]);
  // Profiles saved before onboarding existed count as onboarded, so nobody loses their farm.
  const [onboarded, setOnboarded] = useState<"demo" | "farm" | null>(() => readStore<"demo" | "farm" | null>(keys.onboarded, null) ?? (readStore<Partial<FarmProfile> | null>(keys.profile, null) ? "farm" : null));
  const [profile, setProfile] = useState<FarmProfile>(() => ({ ...(onboarded === "demo" ? demoProfile(user.name) : blankProfile(user.name)), ...readStore<Partial<FarmProfile>>(keys.profile, {}) }));
  const [taskDone, setTaskDone] = useState<Record<string, boolean>>(() => readStore(keys.done, {}));
  const [reminders, setRemindersState] = useState<CustomReminder[]>(() => readStore(keys.reminders, []));
  const [plan, setPlanState] = useState<Plan>(() => readStore<Plan>(keys.plan, { tier: "free", until: null }));
  const [modeTransition, setModeTransition] = useState<AppMode | null>(null);
  const [usage, setUsage] = useState<{ day: string; count: number }>(() => readStore(keys.usage, { day: "", count: 0 }));
  const [settings, setSettings] = useState<Settings>(() => ({ ...defaultSettings, ...readStore<Partial<Settings>>(keys.settings, {}) }));
  const [scans, setScans] = useState<ScanResult[]>(() => readStore<ScanResult[]>(keys.scans, []));
  const [priceAlerts, setPriceAlertsState] = useState<PriceAlert[]>(() => readStore<PriceAlert[]>(keys.priceAlerts, []));
  const [route, setRoute] = useState<Route>(routeFromHash);
  const [place, setPlace] = useState<Place | null>(null);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [weatherState, setWeatherState] = useState<LoadState>("loading");
  const [weatherError, setWeatherError] = useState("");
  const [normals, setNormals] = useState<ClimateNormals | null>(null);
  const [ai, setAi] = useState<AiStatus>({ available: false, provider: null, model: null });
  const [priceAlertHits, setPriceAlertHits] = useState<AppAlert[]>([]);
  const weatherRequest = useRef(0);

  useEffect(() => {
    if (onboarded) writeStore(keys.profile, profile);
  }, [keys.profile, profile, onboarded]);
  useEffect(() => writeStore(keys.done, taskDone), [keys.done, taskDone]);
  useEffect(() => writeStore(keys.reminders, reminders), [keys.reminders, reminders]);
  useEffect(() => {
    writeStore(keys.plan, plan);
    setProToken(plan.token);
  }, [keys.plan, plan]);
  useEffect(() => writeStore(keys.usage, usage), [keys.usage, usage]);
  useEffect(() => writeStore(keys.settings, settings), [keys.settings, settings]);
  useEffect(() => writeStore(keys.scans, scans), [keys.scans, scans]);
  useEffect(() => writeStore(keys.priceAlerts, priceAlerts), [keys.priceAlerts, priceAlerts]);
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.lang = settings.ui;
  }, [settings.theme, settings.ui]);
  useEffect(() => {
    aiStatus().then(setAi);
  }, []);
  useEffect(() => {
    const onHash = () => {
      setRoute(routeFromHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const loadWeather = useCallback(async (force: boolean) => {
    const request = ++weatherRequest.current;
    setWeatherState("loading");
    setWeatherError("");
    try {
      const resolved: Place = profile.gps
        ? { lat: profile.gps.lat, lon: profile.gps.lon, label: profile.gps.label, precision: "gps" }
        : await locateDistrict(profile.stateCode, profile.district);
      if (request !== weatherRequest.current) return;
      setPlace(resolved);
      getClimateNormals(resolved.lat, resolved.lon, profile.stateCode).then((result) => {
        if (request === weatherRequest.current) setNormals(result);
      });
      const result = await getWeather(resolved.lat, resolved.lon, force);
      if (request !== weatherRequest.current) return;
      setWeather(result);
      setWeatherState("ready");
    } catch {
      if (request !== weatherRequest.current) return;
      setWeather(null);
      setWeatherState("error");
      setWeatherError("Weather services are unreachable. Check your internet connection.");
    }
  }, [profile.gps, profile.stateCode, profile.district]);

  useEffect(() => {
    loadWeather(false);
  }, [loadWeather]);

  useEffect(() => {
    let cancelled = false;
    if (!priceAlerts.length) {
      setPriceAlertHits([]);
      return;
    }
    Promise.all(priceAlerts.map(async (alert) => {
      const market = await loadMarket(profile.stateCode, profile.district, alert.crop);
      return market.current >= alert.target
        ? { id: `price-${alert.id}`, tone: "leaf" as const, title: `${alert.crop} reached ₹${market.current.toLocaleString("en-IN")}`, detail: `Your target was ₹${alert.target.toLocaleString("en-IN")}/qtl. Consider selling.`, route: "market" as Route }
        : null;
    })).then((hits) => {
      if (!cancelled) setPriceAlertHits(hits.filter((hit): hit is NonNullable<typeof hit> => Boolean(hit)));
    });
    return () => {
      cancelled = true;
    };
  }, [priceAlerts, profile.stateCode, profile.district]);

  const updateProfile = useCallback((patch: Partial<FarmProfile> | ((current: FarmProfile) => FarmProfile)) => {
    setProfile((current) => (typeof patch === "function" ? patch(current) : { ...current, ...patch }));
  }, []);
  const updateSettings = useCallback((patch: Partial<Settings>) => setSettings((current) => ({ ...current, ...patch })), []);
  const navigate = useCallback((next: Route) => {
    if (routeFromHash() === next) return;
    window.location.hash = `/${next}`;
  }, []);
  const t = useCallback((key: StringKey) => (dictionaries[settings.ui] ?? dictionaries.en)[key] ?? dictionaries.en[key] ?? key, [settings.ui]);
  const tx = useCallback((english: string, hindi: string) => pickLang(settings.ui, english, hindi), [settings.ui]);
  const addScan = useCallback((scan: ScanResult) => setScans((current) => [scan, ...current].slice(0, 12)), []);

  const alerts = useMemo<AppAlert[]>(() => {
    const list: AppAlert[] = weather ? weatherAlerts(weather).map((alert) => ({ ...alert, route: "climate" as Route })) : [];
    // Field tasks due today or overdue by up to 3 days (fertiliser, irrigation, harvest…).
    const todayIso = isoDate(new Date());
    for (const task of upcomingTasks(profile, settings.ui, taskDone, 3, 0)) {
      list.push({ id: `task-${task.id}`, tone: task.date < todayIso ? "danger" : "amber", title: `${task.cropName}: ${task.title}`, detail: task.detail || task.title, route: "planner" });
    }
    for (const reminder of reminders) {
      if (!reminder.done && reminder.date <= todayIso) list.push({ id: `rem-${reminder.id}`, tone: "sky", title: reminder.title, detail: `${reminder.date} ${reminder.time}`, route: "planner" });
    }
    const latest = scans[0];
    if (latest && !latest.healthy && (latest.severity === "high" || latest.severity === "moderate") && Date.now() - latest.time < 7 * 86400000) {
      list.unshift({ id: `scan-${latest.id}`, tone: "danger", title: `${latest.title} on ${latest.crop}`, detail: "Detected in your latest scan. Open the treatment plan.", route: "scan" });
    }
    return [...priceAlertHits, ...list];
  }, [weather, scans, priceAlertHits, profile, settings.ui, taskDone, reminders]);

  // Push every crop task and custom reminder to the phone's notifications.
  useEffect(() => {
    if (!settings.notify || !onboarded) return;
    const build = (): Reminder[] => {
      const atHour = (date: string, hour: number, minute = 0) => {
        const day = parseIsoDate(date);
        day.setHours(hour, minute, 0, 0);
        return day.getTime();
      };
      const tasks = farmTasks(profile, settings.ui).filter((task) => !taskDone[task.id]).map((task) => ({
        id: `task-${task.id}-${task.date}`, title: `${task.cropName}: ${task.title}`, body: task.detail, at: atHour(task.date, settings.reminderHour), route: "planner",
      }));
      const own = reminders.filter((reminder) => !reminder.done).map((reminder) => {
        const [hour, minute] = reminder.time.split(":").map(Number);
        return { id: `rem-${reminder.id}`, title: reminder.title, body: settings.ui === "en" ? "Your Kisaan Sathi reminder" : "आपका किसान साथी रिमाइंडर", at: atHour(reminder.date, hour || settings.reminderHour, minute || 0), route: "planner" };
      });
      return [...tasks, ...own];
    };
    void syncReminders(build());
    const timer = window.setInterval(() => void syncReminders(build()), 15 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [settings.notify, settings.ui, settings.reminderHour, onboarded, profile, taskDone, reminders]);

  const totalAcres = Math.round(profile.crops.reduce((sum, crop) => sum + crop.acres, 0) * 100) / 100;
  const isPro = plan.tier === "pro" && (plan.until == null || plan.until > Date.now());
  const aiScansToday = usage.day === isoDate(new Date()) ? usage.count : 0;
  const primaryCrop = [...profile.crops].sort((a, b) => b.acres - a.acres)[0] ?? null;
  const voiceName = voiceLanguage(settings.voice).name;

  const farmContext = useCallback(() => ({
    farmer: profile.name,
    location: place?.label ?? `${profile.district}, ${stateName(profile.stateCode)}`,
    soil: profile.soil,
    irrigation: profile.method,
    crops: profile.crops.map((crop) => ({ name: crop.name, acres: crop.acres, sown: crop.sowing, duration: cropByName(crop.name).duration })),
    weatherNow: weather ? { tempC: Math.round(weather.current.temp), humidity: Math.round(weather.current.rh), windKmh: Math.round(weather.current.wind), next7Days: weather.days.map((day) => ({ date: day.date, max: Math.round(day.tMax), min: Math.round(day.tMin), rainMm: Math.round(day.rain) })) } : "unavailable",
    latestScan: scans[0] ? { crop: scans[0].crop, result: scans[0].title, severity: scans[0].severity } : null,
    today: new Date().toDateString(),
  }), [profile, place, weather, scans]);

  const value: FarmContextValue = {
    user, profile, updateProfile, settings, updateSettings, route, navigate, t, tx, place, weather, weatherState, weatherError,
    refreshWeather: () => loadWeather(true), normals, ai, scans, addScan, clearScans: () => setScans([]),
    priceAlerts, setPriceAlerts: setPriceAlertsState, alerts, totalAcres, primaryCrop, voiceName, farmContext, signOut: onSignOut,
    onboarded,
    finishOnboarding: (kind, next) => {
      const chosen = next ?? (kind === "demo" ? demoProfile(user.name) : blankProfile(user.name));
      setProfile(chosen);
      writeStore(keys.profile, chosen);
      writeStore(keys.onboarded, kind);
      setOnboarded(kind);
    },
    taskDone,
    toggleTask: (id) => setTaskDone((current) => ({ ...current, [id]: !current[id] })),
    reminders,
    setReminders: setRemindersState,
    plan,
    setPlan: setPlanState,
    isPro,
    switchMode: (mode) => {
      if (mode === settings.mode) return;
      if (mode === "seller") setModeTransition("seller");
      else updateSettings({ mode });
    },
    modeTransition,
    finishModeTransition: () => {
      if (modeTransition) updateSettings({ mode: modeTransition });
      setModeTransition(null);
    },
    aiScansToday,
    countAiScan: () => setUsage((current) => (current.day === isoDate(new Date()) ? { ...current, count: current.count + 1 } : { day: isoDate(new Date()), count: 1 })),
  };
  return <FarmContext.Provider value={value}>{children}</FarmContext.Provider>;
}
