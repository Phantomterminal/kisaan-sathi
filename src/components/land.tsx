import { ArrowLeftRight, Ruler } from "lucide-react";
import { useState } from "react";
import { stateName } from "../lib/geo";
import { bighaSqft, formatArea, fromAcres, LAND_UNITS, localUnit, toAcres, type LandUnit } from "../lib/land";
import { useFarm } from "../lib/store";
import { cx, Field, Modal } from "./ui";

export function unitLabel(unit: LandUnit, lang: string) {
  const entry = LAND_UNITS.find((item) => item.unit === unit)!;
  return lang === "hi" || lang === "mr" ? `${entry.hi} · ${entry.en}` : entry.en;
}

/** Area field, always in acres (the land converter button handles bigha, hectare and local units). */
export function AreaInput({ acres, onChange, label, className }: { acres: number; onChange: (acres: number) => void; label: string; className?: string }) {
  const { settings } = useFarm();
  const [text, setText] = useState(() => formatArea(acres).replace(/,/g, ""));
  return (
    <div className={cx("flex items-center gap-1.5", className)}>
      <input
        className="input min-w-0 flex-1 py-2"
        type="number"
        min="0"
        step="any"
        inputMode="decimal"
        value={text}
        aria-label={label}
        onChange={(event) => {
          setText(event.target.value);
          const value = Number(event.target.value);
          if (value > 0) onChange(value);
        }}
      />
      <span className="shrink-0 text-sm text-muted">{settings.ui === "hi" || settings.ui === "mr" ? "एकड़" : "acres"}</span>
    </div>
  );
}

export function LandConverter({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile, settings, updateSettings, t } = useFarm();
  const [value, setValue] = useState("1");
  const [unit, setUnit] = useState<LandUnit>(() => localUnit(profile.stateCode));
  const acres = toAcres(Number(value) || 0, unit, profile.stateCode);
  const state = stateName(profile.stateCode);
  return (
    <Modal open={open} onClose={onClose} title={t("land.title")} wide>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr]">
        <Field label={t("land.area")}>
          <input className="input text-lg font-bold" aria-label={t("land.area")} type="number" min="0" step="any" inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} />
        </Field>
        <Field label={t("land.unit")}>
          <select className="input" aria-label={t("land.unit")} value={unit} onChange={(event) => setUnit(event.target.value as LandUnit)}>
            {LAND_UNITS.map((item) => <option key={item.unit} value={item.unit}>{unitLabel(item.unit, settings.ui)}</option>)}
          </select>
        </Field>
      </div>
      <p className="mt-4 flex items-center gap-2 text-sm font-semibold"><ArrowLeftRight size={15} className="text-accent" /> {t("land.equals")}</p>
      <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label={t("land.results")}>
        {LAND_UNITS.filter((item) => item.unit !== unit).map((item) => (
          <li key={item.unit} className={cx("rounded-2xl border p-3", item.unit === "acre" || item.unit === settings.landUnit ? "border-accent bg-accent-soft" : "border-line bg-surface-2")}>
            <p className="text-lg font-bold">{formatArea(fromAcres(acres, item.unit, profile.stateCode))}</p>
            <p className="text-xs text-muted">{unitLabel(item.unit, settings.ui)}</p>
          </li>
        ))}
      </ul>
      <p className="mt-4 rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">
        {t("land.note").replace("{state}", state).replace("{bigha}", Math.round(bighaSqft(profile.stateCode)).toLocaleString("en-IN"))}
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm">
          {t("land.preferred")}
          <select className="input w-auto py-1.5" value={settings.landUnit} onChange={(event) => updateSettings({ landUnit: event.target.value as LandUnit })}>
            {LAND_UNITS.map((item) => <option key={item.unit} value={item.unit}>{unitLabel(item.unit, settings.ui)}</option>)}
          </select>
        </label>
        <button className="btn-primary" onClick={onClose}>{t("common.done")}</button>
      </div>
    </Modal>
  );
}

export function LandConverterButton({ className, compact }: { className?: string; compact?: boolean }) {
  const { t } = useFarm();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={cx(compact ? "icon-btn" : "btn-ghost", className)} onClick={() => setOpen(true)} aria-label={t("land.button")} title={t("land.button")}>
        <Ruler size={compact ? 17 : 15} />{!compact && ` ${t("land.button")}`}
      </button>
      <LandConverter open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Area as text, always in acres, e.g. "4 acres". */
export function useAreaText() {
  const { settings } = useFarm();
  return (acres: number) => `${formatArea(acres)} ${settings.ui === "hi" || settings.ui === "mr" ? "एकड़" : "acres"}`;
}
