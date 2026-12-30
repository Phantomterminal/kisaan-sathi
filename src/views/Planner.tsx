import { Bell, BellOff, BellRing, CalendarDays, Check, CheckCircle2, Download, Droplets, FlaskConical, Plus, Scissors, Search, Sprout, SprayCan, Trash2, Wheat } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { AreaInput, useAreaText } from "../components/land";
import { Badge, cx, Field, IconTile, PageHeader, Segmented } from "../components/ui";
import { CROPS, cropByName, currentSeason, SOIL_HI, SOILS, type Crop, type CropGroup, type Season } from "../lib/crops";
import { bags, cost, fertiliserSchedule, FERTILISERS } from "../lib/fertilizer";
import { addDays, compactRupees, isoDate, parseIsoDate, round, rupees, shortDate } from "../lib/format";
import { notifyPermission, requestNotifyPermission, testNotification, type NotifyPermission } from "../lib/notify";
import { saveTextFile } from "../lib/save-file";
import { useFarm } from "../lib/store";
import { cropTasks, type CropTask, type TaskKind } from "../lib/tasks";

const costPerAcre: Record<CropGroup, number> = { cereal: 18000, pulse: 14000, oilseed: 16000, vegetable: 45000, fibre: 25000, cane: 60000, millet: 10000 };

const taskIcon: Record<TaskKind, typeof Sprout> = { sow: Sprout, fertiliser: FlaskConical, water: Droplets, scout: SprayCan, flower: CheckCircle2, prep: Scissors, harvest: Wheat };
const taskTone: Record<TaskKind, "leaf" | "sky" | "amber" | "accent"> = { sow: "leaf", fertiliser: "accent", water: "sky", scout: "amber", flower: "accent", prep: "amber", harvest: "leaf" };

function nextSowingDate(crop: Crop) {
  const today = new Date();
  for (let offset = 0; offset < 12; offset += 1) {
    const month = ((today.getMonth() + offset) % 12) + 1;
    if (crop.sowMonths.includes(month)) {
      if (offset === 0) return today;
      return new Date(today.getFullYear(), today.getMonth() + offset, 10);
    }
  }
  return today;
}

function downloadCalendar(cropName: string, sowing: Date, tasks: CropTask[], hour: number) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const escape = (text: string) => text.replace(/[\\,;]/g, (match) => `\\${match}`).replace(/\n/g, "\\n");
  const events = tasks.map((task) => {
    const date = addDays(sowing, task.day);
    const day = isoDate(date).replace(/-/g, "");
    const end = isoDate(addDays(date, 1)).replace(/-/g, "");
    // All-day event with an alarm on the morning of the task (TRIGGER is relative to midnight).
    return ["BEGIN:VEVENT", `UID:${cropName}-${task.key}-${day}@kisaansathi`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${end}`, `SUMMARY:${escape(`${cropName}: ${task.title}`)}`, `DESCRIPTION:${escape(task.detail)}`, "BEGIN:VALARM", `TRIGGER:PT${hour}H`, "ACTION:DISPLAY", `DESCRIPTION:${escape(task.title)}`, "END:VALARM", "END:VEVENT"].join("\r\n");
  });
  const body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Kisaan Sathi//Care Calendar//EN", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"].join("\r\n");
  return saveTextFile(`kisaansathi-${cropName.toLowerCase().replace(/\s+/g, "-")}-calendar.ics`, body, "text/calendar;charset=utf-8");
}

function RemindersCard() {
  const { t, tx, settings, updateSettings, reminders, setReminders } = useFarm();
  const [permission, setPermission] = useState<NotifyPermission>("default");
  const [draft, setDraft] = useState({ title: "", date: isoDate(addDays(new Date(), 1)), time: "07:00" });
  useEffect(() => {
    void notifyPermission().then(setPermission);
  }, []);

  async function toggle() {
    if (settings.notify) {
      updateSettings({ notify: false });
      return;
    }
    const result = await requestNotifyPermission();
    setPermission(result);
    if (result === "granted") updateSettings({ notify: true });
  }

  function add(event: FormEvent) {
    event.preventDefault();
    if (!draft.title.trim()) return;
    setReminders([...reminders, { id: `${Date.now()}`, title: draft.title.trim(), date: draft.date, time: draft.time, done: false }].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)));
    setDraft({ ...draft, title: "" });
  }

  const on = settings.notify && permission === "granted";
  return (
    <section className="card card-pad" id="reminders">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <IconTile tone={on ? "leaf" : "amber"}>{on ? <BellRing size={20} /> : <Bell size={20} />}</IconTile>
          <div>
            <p className="kicker">{t("rem.title")}</p>
            <p className="mt-1 max-w-md text-sm text-muted">{t("rem.hint")}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className={on ? "btn-ghost" : "btn-primary"} onClick={() => void toggle()} disabled={permission === "unsupported" || permission === "denied"} aria-pressed={on}>
            {on ? <><BellOff size={15} /> {t("rem.on")}</> : <><Bell size={15} /> {t("rem.off")}</>}
          </button>
          {on && <button className="btn-soft" onClick={() => void testNotification("Kisaan Sathi", tx("Reminders are working. You'll get an alert on the morning of every field task.", "रिमाइंडर काम कर रहे हैं। हर खेत के काम की सुबह आपको सूचना मिलेगी।"))}>{t("rem.test")}</button>}
        </div>
      </div>
      {(permission === "denied" || permission === "unsupported") && <p className="mt-3 rounded-xl bg-amber-soft px-3 py-2 text-xs text-amber">{t(permission === "denied" ? "rem.denied" : "rem.unsupported")}</p>}
      {on && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          {t("rem.hour")}
          <select className="input w-auto py-1.5" value={settings.reminderHour} onChange={(event) => updateSettings({ reminderHour: Number(event.target.value) })}>
            {[5, 6, 7, 8, 9, 17, 18, 19].map((hour) => <option key={hour} value={hour}>{`${hour % 12 || 12}:00 ${hour < 12 ? "AM" : "PM"}`}</option>)}
          </select>
        </label>
      )}

      <form className="mt-5 grid gap-2 border-t border-line pt-4 sm:grid-cols-[1fr_150px_110px_auto]" onSubmit={add}>
        <input className="input" placeholder={tx("e.g. Pay KCC interest, call tractor owner", "जैसे: KCC ब्याज जमा करना, ट्रैक्टर वाले को फोन")} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} aria-label={t("rem.what")} />
        <input className="input" type="date" value={draft.date} onChange={(event) => event.target.value && setDraft({ ...draft, date: event.target.value })} aria-label={t("rem.date")} />
        <input className="input" type="time" value={draft.time} onChange={(event) => setDraft({ ...draft, time: event.target.value || "07:00" })} aria-label={t("rem.time")} />
        <button className="btn-primary"><Plus size={15} /> {t("rem.add")}</button>
      </form>
      <ul className="mt-3 space-y-2">
        {!reminders.length && <li className="text-sm text-muted">{t("rem.empty")}</li>}
        {reminders.map((reminder) => (
          <li key={reminder.id} className={cx("flex items-center gap-3 rounded-2xl border border-line px-3 py-2 text-sm", reminder.done && "opacity-60")}>
            <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={reminder.done} onChange={() => setReminders(reminders.map((entry) => entry.id === reminder.id ? { ...entry, done: !entry.done } : entry))} aria-label={`${t("tasks.markDone")}: ${reminder.title}`} />
            <span className={cx("flex-1", reminder.done && "line-through")}>{reminder.title}</span>
            <span className="text-xs text-muted">{shortDate(parseIsoDate(reminder.date))} · {reminder.time}</span>
            <button className="icon-btn h-8 w-8 hover:text-danger" onClick={() => setReminders(reminders.filter((entry) => entry.id !== reminder.id))} aria-label={`${tx("Delete", "हटाएं")} ${reminder.title}`}><Trash2 size={14} /></button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function FertiliserSummary({ crop, acres }: { crop: Crop; acres: number }) {
  const { profile, tx } = useFarm();
  const doses = fertiliserSchedule(crop, acres, profile.npk);
  const totals = (["urea", "dap", "mop"] as const).map((product) => ({ product, kg: doses.reduce((sum, dose) => sum + (dose.products.find((entry) => entry.product === product)?.kg ?? 0), 0) })).filter((entry) => entry.kg > 0);
  const spend = totals.reduce((sum, entry) => sum + cost(entry.product, entry.kg), 0);
  if (!totals.length) return null;
  return (
    <div className="mt-5 rounded-2xl border border-line bg-surface-2 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold"><FlaskConical size={15} className="text-accent" /> {tx(`Fertiliser for the season · ${round(acres, 2)} acres`, `पूरे सीज़न की खाद · ${round(acres, 2)} एकड़`)}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {totals.map(({ product, kg }) => (
          <div key={product} className="rounded-xl bg-surface p-3">
            <p className="text-lg font-bold">{Math.round(kg)} kg</p>
            <p className="text-xs text-muted">{tx(FERTILISERS[product].name, FERTILISERS[product].hi)} · {round(bags(product, kg), 1)} {tx("bags", "बोरी")}</p>
          </div>
        ))}
        <div className="rounded-xl bg-surface p-3">
          <p className="text-lg font-bold">{rupees(spend)}</p>
          <p className="text-xs text-muted">{tx("at subsidised MRP", "सब्सिडी वाले MRP पर")}</p>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-faint">{tx("General recommended dose adjusted for your soil nutrient levels (My Farm). A Soil Health Card result always takes priority — your KVK can adjust it.", "आपकी मिट्टी के पोषक स्तर (मेरा खेत) के अनुसार सामान्य अनुशंसित मात्रा। मृदा स्वास्थ्य कार्ड का नतीजा हमेशा पहले मानें — KVK इसे बदल सकता है।")}</p>
    </div>
  );
}

export function Planner() {
  const { profile, updateProfile, settings, tx, taskDone, toggleTask } = useFarm();
  const areaText = useAreaText();
  const [season, setSeason] = useState<Season>(currentSeason());
  const [water, setWater] = useState<"low" | "medium" | "high">(profile.method === "rainfed" ? "low" : profile.method === "flood" ? "high" : "medium");
  const [acres, setAcres] = useState(2);
  const [added, setAdded] = useState<string | null>(null);
  const [calendarCropId, setCalendarCropId] = useState(profile.crops[0]?.id ?? "");

  const waterRank = { low: 0, medium: 1, high: 2 };
  const [search, setSearch] = useState("");
  const evaluate = (crop: Crop) => {
    const gap = (Math.abs(profile.npk.N - crop.npk.N) + Math.abs(profile.npk.P - crop.npk.P) + Math.abs(profile.npk.K - crop.npk.K)) / 3;
    const soilFit = crop.soils.includes(profile.soil);
    const waterFit = waterRank[crop.water] <= waterRank[water];
    const yieldPerAcre = crop.baseYield * (soilFit ? 1 : 0.88) * (waterFit ? 1 : 0.75) * (1 - Math.min(0.15, Math.max(0, gap - 12) / 100));
    const gross = yieldPerAcre * crop.price;
    const net = gross - costPerAcre[crop.group];
    const score = (soilFit ? 30 : 0) + (waterFit ? 25 : 0) + Math.max(0, 25 - gap) + Math.min(20, net / 4000);
    return { crop, soilFit, waterFit, yieldPerAcre, gross, net, score };
  };
  const query = search.trim().toLowerCase();
  // Searching looks through every crop in the catalogue (any season); otherwise show the 6 best fits for this season.
  const ranked = (query
    ? CROPS.filter((crop) => crop.name.toLowerCase().includes(query) || crop.hi.includes(search.trim()))
    : CROPS.filter((crop) => crop.seasons.includes(season))
  ).map(evaluate).sort((a, b) => b.score - a.score).slice(0, query ? 12 : 6);
  const seasonLabel = (value: Season) => tx(value, { Kharif: "खरीफ", Rabi: "रबी", Zaid: "ज़ायद" }[value]);

  function addCrop(crop: Crop) {
    const sowing = isoDate(nextSowingDate(crop));
    updateProfile((current) => ({ ...current, crops: [...current.crops, { id: `${crop.name}-${Date.now()}`, name: crop.name, acres: Math.round(acres * 1000) / 1000, sowing }] }));
    setAdded(crop.name);
  }

  const farmCrop = profile.crops.find((crop) => crop.id === calendarCropId) ?? profile.crops[0];
  const calendarCrop = farmCrop ? cropByName(farmCrop.name) : null;
  const sowing = farmCrop ? parseIsoDate(farmCrop.sowing) : new Date();
  const tasks = calendarCrop && farmCrop ? cropTasks(calendarCrop, farmCrop.acres, settings.ui, profile.npk) : [];
  const today = new Date();

  return (
    <>
      <PageHeader route="planner" subtitle={tx("Choose the most profitable crop for your soil, water and season — then follow a dated fertiliser and care calendar from sowing to harvest, with reminders on your phone.", "अपनी मिट्टी, पानी और मौसम के लिए सबसे फ़ायदेमंद फसल चुनें — फिर बुवाई से कटाई तक तारीख वाला खाद और देखभाल कैलेंडर अपनाएं, फ़ोन पर रिमाइंडर के साथ।")} />

      <section className="card card-pad">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><p className="kicker">{tx("Care calendar", "देखभाल कैलेंडर")}</p><h2 className="mt-1 text-xl font-bold">{tx("When to add fertiliser, water and spray", "कब खाद, पानी और दवा डालें")}</h2></div>
          {farmCrop && calendarCrop && (
            <div className="flex flex-wrap gap-2">
              <select className="input w-auto py-2" value={farmCrop.id} onChange={(event) => setCalendarCropId(event.target.value)} aria-label="Crop for calendar">{profile.crops.map((crop) => <option key={crop.id} value={crop.id}>{tx(`${crop.name} · sown ${shortDate(parseIsoDate(crop.sowing))}`, `${CROPS.find((entry) => entry.name === crop.name)?.hi ?? crop.name} · बुवाई ${shortDate(parseIsoDate(crop.sowing))}`)}</option>)}</select>
              <button className="btn-primary" onClick={() => downloadCalendar(calendarCrop.name, sowing, tasks, settings.reminderHour)}><Download size={15} /> {tx("Add to phone calendar (.ics)", "फ़ोन कैलेंडर में जोड़ें (.ics)")}</button>
            </div>
          )}
        </div>
        {farmCrop && calendarCrop && <FertiliserSummary crop={calendarCrop} acres={farmCrop.acres} />}
        {!farmCrop || !calendarCrop ? <p className="mt-4 text-sm text-muted">{tx("Add a crop below or in My Farm to build its calendar.", "कैलेंडर बनाने के लिए नीचे या 'मेरा खेत' में फसल जोड़ें।")}</p> : (
          <ol className="relative mt-6 space-y-4 before:absolute before:bottom-2 before:left-[21px] before:top-2 before:w-px before:bg-line-strong">
            {tasks.map((task) => {
              const date = addDays(sowing, task.day);
              const key = `${farmCrop.id}:${task.key}`;
              const isDone = Boolean(taskDone[key]);
              const isDue = date <= today && date >= addDays(today, -7);
              const Icon = taskIcon[task.kind];
              return (
                <li key={task.key} className="relative flex gap-4">
                  <IconTile tone={isDone ? "leaf" : taskTone[task.kind]}>{isDone ? <Check size={18} /> : <Icon size={18} />}</IconTile>
                  <div className={cx("flex-1 rounded-2xl border border-line p-4", isDone ? "bg-leaf-soft" : task.kind === "fertiliser" ? "bg-accent-soft" : "bg-surface-2")}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold">{task.title}</p>
                      <span className="flex items-center gap-2 text-xs text-muted"><CalendarDays size={13} /> {shortDate(date)} · {tx("day", "दिन")} {task.day}{isDue && !isDone && <Badge tone="amber">{tx("due now", "अभी करें")}</Badge>}</span>
                    </div>
                    <p className="mt-1 text-sm text-muted">{task.detail}</p>
                    <button className={cx("mt-3 chip", isDone && "!border-leaf !text-leaf")} onClick={() => toggleTask(key)} aria-pressed={isDone}>{isDone ? <><Check size={12} /> {tx("Done", "हो गया")}</> : tx("Mark as done", "हो गया चिह्नित करें")}</button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <div className="mt-5"><RemindersCard /></div>

      <section className="mt-5 card card-pad">
        <p className="kicker">{tx("What to sow next", "आगे क्या बोएं")}</p>
        <div className="mt-3 flex flex-wrap items-end gap-4">
          <Field group label={tx("Season", "मौसम")}><Segmented size="sm" label="Season" value={season} onChange={setSeason} options={(["Kharif", "Rabi", "Zaid"] as Season[]).map((value) => ({ value, label: seasonLabel(value) }))} /></Field>
          <Field group label={tx("Water available", "उपलब्ध पानी")}><Segmented size="sm" label="Water availability" value={water} onChange={setWater} options={[{ value: "low", label: tx("Low", "कम") }, { value: "medium", label: tx("Medium", "मध्यम") }, { value: "high", label: tx("High", "ज़्यादा") }]} /></Field>
          <Field label={tx("Soil", "मिट्टी")}><select className="input py-2" value={profile.soil} onChange={(event) => updateProfile({ soil: event.target.value })}>{SOILS.map((soil) => <option key={soil} value={soil}>{tx(soil, SOIL_HI[soil] ?? soil)}</option>)}</select></Field>
          <Field label={tx("Area to plant", "बोने का रकबा")}><AreaInput className="w-56" acres={acres} onChange={(value) => setAcres(Math.max(0.01, value))} label="Area to plant" /></Field>
        </div>
        <label className="mt-4 flex items-center gap-2 rounded-xl border border-line bg-surface-2 px-3 py-2 focus-within:border-accent">
          <Search size={16} className="shrink-0 text-muted" />
          <input className="w-full bg-transparent text-sm outline-none" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tx("Not in the list? Search any crop — e.g. garlic, लहसुन", "सूची में नहीं? कोई भी फसल खोजें — जैसे लहसुन, garlic")} aria-label="Search any crop" />
        </label>
        {query && <p className="mt-2 text-xs text-muted">{ranked.length ? tx(`${ranked.length} crop${ranked.length > 1 ? "s" : ""} found in every season`, `सभी मौसमों में ${ranked.length} फसल मिली`) : tx("No crop by that name in our catalogue yet.", "इस नाम की फसल अभी हमारी सूची में नहीं है।")}</p>}
        {added && <p className="mt-4 rounded-xl bg-leaf-soft px-3 py-2 text-sm text-leaf" role="status">{tx(`${added} added to your farm. Its care calendar is ready above.`, `${added} आपके खेत में जुड़ गई। इसका देखभाल कैलेंडर ऊपर तैयार है।`)}</p>}
        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {ranked.map(({ crop, soilFit, waterFit, yieldPerAcre, gross, net }, index) => (
            <article key={crop.name} className={cx("rounded-[18px] border p-5", index === 0 ? "border-accent bg-accent-soft" : "border-line bg-surface-2")}>
              <div className="flex items-start justify-between gap-2">
                <div><h3 className="text-lg font-bold">{crop.name} <span className="text-sm font-medium text-muted">{crop.hi}</span></h3><p className="text-xs text-muted">{crop.variety} · {crop.duration} {tx("days", "दिन")}{query ? ` · ${crop.seasons.map(seasonLabel).join(", ")}` : ""}</p></div>
                {index === 0 && !query && <Badge tone="accent">{tx("Best fit", "सबसे उपयुक्त")}</Badge>}
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge tone={soilFit ? "leaf" : "amber"}>{soilFit ? tx("Soil match", "मिट्टी उपयुक्त") : tx("Soil OK", "मिट्टी ठीक")}</Badge>
                <Badge tone={waterFit ? "sky" : "danger"}>{tx(`${crop.water} water`, `${{ low: "कम", medium: "मध्यम", high: "ज़्यादा" }[crop.water]} पानी`)}</Badge>
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-surface p-2"><dt className="text-[10px] uppercase text-faint">{tx("Yield/acre", "उपज/एकड़")}</dt><dd className="font-bold">{round(yieldPerAcre)} q</dd></div>
                <div className="rounded-xl bg-surface p-2"><dt className="text-[10px] uppercase text-faint">{tx("Gross", "कुल आय")}</dt><dd className="font-bold">{compactRupees(gross)}</dd></div>
                <div className="rounded-xl bg-surface p-2"><dt className="text-[10px] uppercase text-faint">{tx("Net/acre", "शुद्ध/एकड़")}</dt><dd className={cx("font-bold", net >= 0 ? "text-leaf" : "text-danger")}>{compactRupees(net)}</dd></div>
              </dl>
              <button className="btn-soft mt-4 w-full" onClick={() => addCrop(crop)}>
                <Plus size={15} /> {tx(`Add ${areaText(acres)} · sow ${shortDate(nextSowingDate(crop))}`, `${areaText(acres)} जोड़ें · बुवाई ${shortDate(nextSowingDate(crop))}`)}
              </button>
            </article>
          ))}
        </div>
        <p className="mt-3 text-xs text-faint">{tx("Net per acre uses typical yields, reference prices (MSP where available) and average input costs. Your own costs may differ.", "प्रति एकड़ शुद्ध लाभ सामान्य उपज, संदर्भ भाव (जहां MSP है) और औसत लागत पर आधारित है। आपकी लागत अलग हो सकती है।")}</p>
      </section>
    </>
  );
}
