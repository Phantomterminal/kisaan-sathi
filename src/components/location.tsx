import { Crosshair, MapPin } from "lucide-react";
import { useState } from "react";
import { currentPosition, describePosition, districtsOf, STATES } from "../lib/geo";
import { useFarm } from "../lib/store";
import { Field, Modal, Spinner } from "./ui";

export function useGpsLocator() {
  const { updateProfile } = useFarm();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function locate() {
    setBusy(true);
    setMessage("");
    try {
      const position = await currentPosition();
      let label = `${position.lat.toFixed(4)}, ${position.lon.toFixed(4)}`;
      let patch: { stateCode?: string; district?: string } = {};
      try {
        const described = await describePosition(position.lat, position.lon);
        label = described.label;
        if (described.stateCode) patch = { stateCode: described.stateCode, ...(described.district ? { district: described.district } : { district: districtsOf(described.stateCode)[0] }) };
      } catch {
        // Coordinates alone still give a precise forecast.
      }
      updateProfile({ ...patch, gps: { lat: position.lat, lon: position.lon, label } });
      setMessage(`GPS locked: ${label} (±${Math.round(position.accuracy)} m)`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not read GPS.");
    } finally {
      setBusy(false);
    }
  }
  return { locate, busy, message };
}

export function LocationModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile, updateProfile, t } = useFarm();
  const gps = useGpsLocator();
  return (
    <Modal open={open} onClose={onClose} title={t("common.location")}>
      <div className="space-y-4">
        <button className="btn-primary w-full" onClick={gps.locate} disabled={gps.busy}>
          {gps.busy ? <Spinner /> : <Crosshair size={16} />} {t("common.useGps")}
        </button>
        {gps.message && <p className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted" role="status">{gps.message}</p>}
        <div className="flex items-center gap-3 text-xs text-faint"><span className="h-px flex-1 bg-line" />or choose manually<span className="h-px flex-1 bg-line" /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="State / UT">
            <select className="input" value={profile.stateCode} onChange={(event) => updateProfile({ stateCode: event.target.value, district: districtsOf(event.target.value)[0] ?? "", gps: null })}>
              {STATES.map((state) => <option key={state.code} value={state.code}>{state.name}</option>)}
            </select>
          </Field>
          <Field label="District">
            <select className="input" value={profile.district} onChange={(event) => updateProfile({ district: event.target.value, gps: null })}>
              {districtsOf(profile.stateCode).map((district) => <option key={district}>{district}</option>)}
            </select>
          </Field>
        </div>
        {profile.gps && (
          <p className="flex items-center gap-2 text-xs text-leaf"><MapPin size={13} /> Using GPS point {profile.gps.lat.toFixed(3)}, {profile.gps.lon.toFixed(3)} for micro-climate.</p>
        )}
        <button className="btn-ghost w-full" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}
