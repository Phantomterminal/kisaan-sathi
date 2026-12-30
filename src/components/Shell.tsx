import { AnimatePresence, motion } from "framer-motion";
import {
  Bell, Bot, CalendarRange, ChevronDown, CloudSunRain, Crown, Droplets, Grid2x2, Landmark, LayoutDashboard, LogOut, MapPin, Moon,
  ScanLine, Sprout, Store, Sun, TrendingUp, Umbrella, UserRound, X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { stateName } from "../lib/geo";
import type { StringKey } from "../lib/i18n";
import { useFarm, type Route } from "../lib/store";
import { conditionLabel } from "../lib/weather";
import { BotDock } from "./bot";
import { SathiCall } from "./call";
import { LandConverterButton } from "./land";
import { ModeSwitch } from "./mode";
import { LocationModal } from "./location";
import { cx, Logo } from "./ui";

export const NAV: { route: Route; icon: typeof Sprout }[] = [
  { route: "today", icon: LayoutDashboard },
  { route: "scan", icon: ScanLine },
  { route: "yield", icon: Sprout },
  { route: "irrigation", icon: Droplets },
  { route: "climate", icon: CloudSunRain },
  { route: "market", icon: TrendingUp },
  { route: "schemes", icon: Landmark },
  { route: "insurance", icon: Umbrella },
  { route: "sell", icon: Store },
  { route: "planner", icon: CalendarRange },
  { route: "assistant", icon: Bot },
];

function useClickAway(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

const toneDot = { danger: "bg-danger", amber: "bg-amber", sky: "bg-sky", leaf: "bg-leaf" };

function AlertsMenu() {
  const { alerts, navigate, t } = useFarm();
  const [open, setOpen] = useState(false);
  const ref = useClickAway(open, () => setOpen(false));
  return (
    <div className="relative" ref={ref}>
      <button className="icon-btn relative" onClick={() => setOpen(!open)} aria-label={`${t("common.alerts")} (${alerts.length})`} aria-expanded={open}>
        <Bell size={17} />
        {alerts.length > 0 && <span className="absolute -right-0.5 -top-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-ink">{alerts.length}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="card absolute right-0 top-12 z-50 w-[min(360px,calc(100vw-24px))] p-2" role="menu">
            <p className="px-3 pb-2 pt-2 text-sm font-bold">{t("common.alerts")}</p>
            {alerts.length === 0 && <p className="px-3 pb-3 text-sm text-muted">{t("common.noAlerts")}</p>}
            {alerts.map((alert) => (
              <button key={alert.id} role="menuitem" className="flex w-full gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-surface-2" onClick={() => { setOpen(false); if (alert.route) navigate(alert.route); }}>
                <span className={cx("mt-1.5 h-2 w-2 shrink-0 rounded-full", toneDot[alert.tone])} />
                <span><span className="block text-sm font-semibold">{alert.title}</span><span className="block text-xs text-muted">{alert.detail}</span></span>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ProfileMenu() {
  const { user, navigate, signOut, t, tx, isPro } = useFarm();
  const [open, setOpen] = useState(false);
  const ref = useClickAway(open, () => setOpen(false));
  const initials = user.name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "F";
  return (
    <div className="relative" ref={ref}>
      <button className="inline-flex h-10 items-center gap-1 rounded-full border border-line bg-surface-2 pl-1 pr-1 min-[360px]:pr-2" onClick={() => setOpen(!open)} aria-label="Account menu" aria-expanded={open}>
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-leaf-soft text-xs font-bold text-leaf">{initials}</span>
        <ChevronDown size={14} className="hidden text-muted min-[360px]:block" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="card absolute right-0 top-12 z-50 w-64 p-2" role="menu">
            <div className="px-3 py-2">
              <p className="font-semibold">{user.name}</p>
              <p className="truncate text-xs text-muted">{user.guest ? "Guest session (saved on this device)" : user.email}</p>
            </div>
            <button role="menuitem" className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-surface-2" onClick={() => { setOpen(false); navigate("farm"); }}><UserRound size={15} /> {t("nav.farm")}</button>
            <button role="menuitem" className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-surface-2" onClick={() => { setOpen(false); navigate("plans"); }}><Crown size={15} className="text-accent" /> {isPro ? tx("Pro · active", "प्रो · चालू") : tx("Upgrade to Pro", "प्रो लें")}</button>
            <button role="menuitem" className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-danger hover:bg-danger-soft" onClick={() => { setOpen(false); signOut(); }}><LogOut size={15} /> {user.guest ? "Exit guest mode" : t("common.signOut")}</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function MoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { navigate, route, t, switchMode } = useFarm();
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.nav className="card absolute inset-x-0 bottom-0 rounded-b-none p-5 pb-8" initial={{ y: 80 }} animate={{ y: 0 }} exit={{ y: 80 }} onClick={(event) => event.stopPropagation()} aria-label="All sections">
            <div className="mb-4 flex items-center justify-between">
              <p className="kicker">All tools</p>
              <button className="icon-btn h-9 w-9" onClick={onClose} aria-label="Close menu"><X size={16} /></button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[...NAV, { route: "farm" as Route, icon: UserRound }, { route: "plans" as Route, icon: Crown }].map(({ route: target, icon: Icon }) => (
                <button key={target} onClick={() => { if (target === "sell") switchMode("seller"); else navigate(target); onClose(); }} className={cx("flex flex-col items-center gap-2 rounded-2xl border border-line px-2 py-4 text-xs font-semibold", route === target ? "bg-accent text-accent-ink" : "bg-surface-2")}>
                  <Icon size={20} /> {t(`nav.${target}`)}
                </button>
              ))}
            </div>
            <LandConverterButton className="mt-3 w-full" />
            <a href="#/bazaar" className="btn-soft mt-2 w-full">🧺 Kisaan Bazaar — buy direct from farmers</a>
          </motion.nav>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { route, navigate, t, settings, updateSettings, profile, place, weather, weatherState, isPro, switchMode } = useFarm();
  // "Sell" opens the seller app rather than a page inside the farmer app.
  const open = (target: Route) => (target === "sell" ? switchMode("seller") : navigate(target));
  const [locationOpen, setLocationOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const locationLabel = profile.gps ? profile.gps.label : `${profile.district}, ${stateName(profile.stateCode)}`;
  const dock = ["today", "scan", "planner", "market"] as const satisfies readonly Route[];

  return (
    <div className="min-h-dvh pb-28 lg:pb-12">
      <header className="sticky top-0 z-40 border-b border-line bg-bg/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1320px] items-center gap-2 px-4 py-3 sm:gap-3 sm:px-6">
          <button className="flex items-center gap-2.5" onClick={() => navigate("today")} aria-label="Kisaan Sathi home">
            <Logo size={38} />
            <span className="text-left leading-none max-[429px]:hidden">
              <span className="block text-lg font-extrabold tracking-tight">Kisaan Sathi</span>
              <span className="hidden text-[11px] font-medium text-muted sm:block">AI for every field</span>
            </span>
          </button>
          <button className="chip ml-1 hidden max-w-[260px] truncate hover:text-ink md:inline-flex" onClick={() => setLocationOpen(true)} aria-label={`${t("common.location")}: ${locationLabel}`}>
            <MapPin size={13} className="shrink-0 text-accent" /> <span className="truncate">{locationLabel}</span> <ChevronDown size={12} />
          </button>
          <div className="ml-auto flex min-w-0 items-center gap-1 min-[360px]:gap-1.5 sm:gap-2">
            <ModeSwitch />
            <button className="chip hidden hover:text-ink xl:inline-flex" onClick={() => navigate("climate")} aria-label="Current weather">
              {weather ? <><Sun size={13} className="text-amber" /> {Math.round(weather.current.temp)}°C · {conditionLabel[weather.current.condition]}</> : weatherState === "loading" ? "Loading weather…" : "Weather offline"}
            </button>
            <button className="icon-btn md:hidden" onClick={() => setLocationOpen(true)} aria-label={t("common.location")}><MapPin size={17} /></button>
            <LandConverterButton compact className="max-sm:hidden" />
            {!isPro && <button className="chip hidden font-bold text-accent hover:text-ink lg:inline-flex" onClick={() => navigate("plans")}><Crown size={13} /> Pro</button>}
            <button className="icon-btn w-auto px-3 text-xs font-bold" onClick={() => updateSettings({ ui: settings.ui === "en" ? "hi" : "en" })} aria-label="Switch app language">
              {settings.ui === "en" ? "हिं" : "EN"}
            </button>
            <button className="icon-btn max-sm:hidden" onClick={() => updateSettings({ theme: settings.theme === "dark" ? "light" : "dark" })} aria-label={settings.theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>
              {settings.theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <AlertsMenu />
            <ProfileMenu />
          </div>
        </div>
        <nav className="no-scrollbar mx-auto hidden max-w-[1320px] gap-1 overflow-x-auto px-4 pb-3 sm:px-6 lg:flex" aria-label="Sections">
          {NAV.map(({ route: target, icon: Icon }) => (
            <button key={target} onClick={() => open(target)} aria-current={route === target ? "page" : undefined} className={cx("inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition", route === target ? "bg-ink text-bg" : "text-muted hover:bg-surface-2 hover:text-ink")}>
              <Icon size={16} /> {t(`nav.${target}`)}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-[1320px] px-4 pt-6 sm:px-6 sm:pt-8">
        <motion.div key={route} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
          {children}
        </motion.div>
        <footer className="mt-14 flex flex-col gap-2 border-t border-line pt-6 text-xs text-faint sm:flex-row sm:justify-between">
          <span>Kisaan Sathi · advice is guidance only — confirm treatments with your local Krishi Vigyan Kendra. · <a className="font-semibold text-accent" href="#/bazaar">Kisaan Bazaar →</a></span>
          <span>Weather: {weather?.source ?? "—"} · Climate normals: NASA POWER · Maps: © OpenStreetMap{place?.precision === "state" ? " · approximate location" : ""}</span>
        </footer>
      </main>

      <nav className="fixed inset-x-3 bottom-3 z-40 grid grid-cols-5 rounded-[22px] border border-line bg-surface/95 p-1.5 shadow-card backdrop-blur-xl lg:hidden" aria-label="Quick sections">
        {dock.map((target) => {
          const Icon = NAV.find((item) => item.route === target)!.icon;
          return (
            <button key={target} onClick={() => navigate(target)} aria-current={route === target ? "page" : undefined} className={cx("flex flex-col items-center gap-1 rounded-2xl py-2 text-[11px] font-semibold", route === target ? "bg-accent text-accent-ink" : "text-muted")}>
              <Icon size={19} /> {t(`short.${target}` satisfies StringKey)}
            </button>
          );
        })}
        <button onClick={() => setMoreOpen(true)} className="flex flex-col items-center gap-1 rounded-2xl py-2 text-[11px] font-semibold text-muted" aria-label="All sections">
          <Grid2x2 size={19} /> {t("common.more")}
        </button>
      </nav>

      <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} />
      <LocationModal open={locationOpen} onClose={() => setLocationOpen(false)} />
      <BotDock />
      <SathiCall />
    </div>
  );
}
