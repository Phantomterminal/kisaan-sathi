// Land area units used across India. Everything is stored in acres; these
// convert to and from what the farmer's land record (khatauni, 7/12, patta)
// actually says. Bigha, biswa and kattha differ from state to state, so they
// are resolved with the farm's state code.

export type LandUnit = "acre" | "hectare" | "bigha" | "biswa" | "guntha" | "kanal" | "marla" | "cent" | "kattha" | "sqft" | "sqm" | "gaj";

const SQFT_PER_ACRE = 43560;

/** Square feet in one bigha, by state code. Values are the commonly used revenue-record sizes. */
const BIGHA_SQFT: Record<string, number> = {
  AS: 14400, WB: 14400, TR: 14400, ML: 14400, AR: 14400, MN: 14400, NL: 14400, MZ: 14400, SK: 14400,
  BR: 27220, JH: 27220, UP: 27000, HR: 27225, RJ: 27225, DL: 10890,
  MP: 12000, CG: 12000, GJ: 17427, PB: 9070, CH: 9070, HP: 8712, UK: 6804, JK: 5445, LA: 5445,
};
const DEFAULT_BIGHA_SQFT = 27000;

/** Kattha is used in the east: 20 to a bigha in Bihar, Jharkhand, Bengal and Tripura; 5 in Assam. */
const KATTHA_SQFT: Record<string, number> = { BR: 1361, JH: 1361, WB: 720, AS: 2880, TR: 720 };

export function bighaSqft(stateCode: string) {
  return BIGHA_SQFT[stateCode] ?? DEFAULT_BIGHA_SQFT;
}

/** Square feet in one unit, for the given state. */
export function unitSqft(unit: LandUnit, stateCode: string): number {
  switch (unit) {
    case "acre": return SQFT_PER_ACRE;
    case "hectare": return 107639.1;
    case "bigha": return bighaSqft(stateCode);
    case "biswa": return bighaSqft(stateCode) / 20;
    case "guntha": return 1089;
    case "kanal": return 5445;
    case "marla": return 272.25;
    case "cent": return 435.6;
    case "kattha": return KATTHA_SQFT[stateCode] ?? bighaSqft(stateCode) / 20;
    case "sqft": return 1;
    case "sqm": return 10.7639;
    case "gaj": return 9;
  }
}

export const toAcres = (value: number, unit: LandUnit, stateCode: string) => (value * unitSqft(unit, stateCode)) / SQFT_PER_ACRE;
export const fromAcres = (acres: number, unit: LandUnit, stateCode: string) => (acres * SQFT_PER_ACRE) / unitSqft(unit, stateCode);

export const LAND_UNITS: { unit: LandUnit; en: string; hi: string; regional?: boolean }[] = [
  { unit: "acre", en: "Acre", hi: "एकड़" },
  { unit: "hectare", en: "Hectare", hi: "हेक्टेयर" },
  { unit: "bigha", en: "Bigha", hi: "बीघा", regional: true },
  { unit: "biswa", en: "Biswa", hi: "बिस्वा", regional: true },
  { unit: "guntha", en: "Guntha", hi: "गुंठा" },
  { unit: "kanal", en: "Kanal", hi: "कनाल" },
  { unit: "marla", en: "Marla", hi: "मरला" },
  { unit: "cent", en: "Cent", hi: "सेंट" },
  { unit: "kattha", en: "Kattha", hi: "कट्ठा", regional: true },
  { unit: "sqft", en: "Square feet", hi: "वर्ग फुट" },
  { unit: "sqm", en: "Square metre", hi: "वर्ग मीटर" },
  { unit: "gaj", en: "Gaj (sq yard)", hi: "गज" },
];

/** The unit a farmer in this state most likely uses on their land papers. */
export function localUnit(stateCode: string): LandUnit {
  if (["MH", "KA", "GJ", "TG", "GA"].includes(stateCode)) return "guntha";
  if (["PB", "HR", "HP", "JK", "CH"].includes(stateCode)) return "kanal";
  if (["KL", "TN", "AP", "PY"].includes(stateCode)) return "cent";
  if (["BR", "JH"].includes(stateCode)) return "kattha";
  if (["OD"].includes(stateCode)) return "acre";
  return "bigha";
}

export function formatArea(value: number) {
  if (value >= 100) return Math.round(value).toLocaleString("en-IN");
  if (value >= 1) return (Math.round(value * 100) / 100).toLocaleString("en-IN");
  return (Math.round(value * 1000) / 1000).toLocaleString("en-IN");
}
