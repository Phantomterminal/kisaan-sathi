// Crop insurance plans available to Indian farmers, and a scorer that ranks
// them for one crop on one farm. Premium rates and payout rules follow the
// published scheme guidelines; sums insured are estimates (the district-level
// technical committee fixes the real "scale of finance" every season).
import { cropByName, type Crop, type Season } from "./crops";

export type Risk = "drought" | "flood" | "hail" | "pests" | "postHarvest" | "sowing" | "animals";
export const RISKS: { id: Risk; label: string; labelHi: string }[] = [
  { id: "drought", label: "Drought / dry spell", labelHi: "सूखा / बारिश की कमी" },
  { id: "flood", label: "Excess rain / flood", labelHi: "ज़्यादा बारिश / बाढ़" },
  { id: "hail", label: "Hailstorm / cyclone", labelHi: "ओलावृष्टि / चक्रवात" },
  { id: "pests", label: "Pests & disease", labelHi: "कीट और रोग" },
  { id: "postHarvest", label: "Rain after harvest", labelHi: "कटाई के बाद बारिश" },
  { id: "sowing", label: "Could not sow", labelHi: "बुवाई नहीं हो सकी" },
  { id: "animals", label: "Wild animals", labelHi: "जंगली जानवर" },
];

export type Priority = "cost" | "speed" | "cover";

export type InsuranceInput = {
  stateCode: string;
  crop: Crop;
  season: Season;
  acres: number;
  loanee: boolean;
  risks: Risk[];
  priority: Priority;
};

export type Availability = "available" | "check" | "unavailable";

export type PlanQuote = {
  available: Availability;
  availabilityNote: string;
  /** Farmer's premium for the whole area, ₹. */
  premium: number;
  /** Largest payout possible for the whole area, ₹. */
  maxPayout: number;
  /** Risks this plan pays for. */
  covers: Risk[];
};

export type InsurancePlan = {
  id: string;
  name: string;
  short: string;
  provider: string;
  kind: "Central" | "State" | "Crop-specific" | "Personal";
  claimBasis: string;
  claimSpeed: 1 | 2 | 3;
  deadline: string;
  pros: string[];
  cons: string[];
  enrol: string;
  url: string;
  quote: (input: InsuranceInput) => PlanQuote;
};

export const ACRE_HA = 0.4047;

/** Typical cost of cultivation per acre, used as the estimated sum insured (scale of finance). */
const scaleOfFinance: Record<Crop["group"], number> = { cereal: 22000, pulse: 18000, oilseed: 20000, vegetable: 45000, fibre: 28000, cane: 60000, millet: 13000 };
export const estimatedSumInsured = (crop: Crop, acres: number) => scaleOfFinance[crop.group] * acres;

/** PMFBY / RWBCIS farmer premium cap (share of sum insured). */
export function farmerPremiumRate(crop: Crop, season: Season) {
  if (crop.group === "vegetable" || crop.group === "fibre" || crop.group === "cane") return 0.05;
  return season === "Rabi" ? 0.015 : 0.02;
}

// States that have not run PMFBY / RWBCIS in recent seasons (they run their own schemes or none).
const outsidePmfby: Record<string, string> = {
  WB: "West Bengal runs Bangla Shasya Bima instead of PMFBY.",
  GJ: "Gujarat left PMFBY in 2020 and runs Mukhyamantri Kisan Sahay Yojana.",
  BR: "Bihar runs Rajya Fasal Sahayata Yojana instead of PMFBY.",
  JH: "Jharkhand runs Rajya Fasal Rahat Yojana; PMFBY may not be notified.",
  TG: "Telangana has not run PMFBY in recent seasons; check if it is notified this season.",
  PB: "Punjab has not implemented PMFBY; the state pays ex-gratia relief after disasters instead.",
};

function centralAvailability(input: InsuranceInput): Pick<PlanQuote, "available" | "availabilityNote"> {
  const note = outsidePmfby[input.stateCode];
  if (note) return { available: "check", availabilityNote: note };
  return { available: "available", availabilityNote: input.loanee ? "Your bank may enrol you with your crop loan unless you opt out in writing 7 days before the cut-off." : "Open to all farmers, including tenants and sharecroppers, for notified crops." };
}

const stateOnly = (code: string, name: string) => (input: InsuranceInput): Pick<PlanQuote, "available" | "availabilityNote"> =>
  input.stateCode === code ? { available: "available", availabilityNote: `State scheme for ${name} farmers.` } : { available: "unavailable", availabilityNote: `Only for farmers in ${name}.` };

export const INSURANCE_PLANS: InsurancePlan[] = [
  {
    id: "pmfby", name: "PMFBY", short: "Pradhan Mantri Fasal Bima Yojana", provider: "Agriculture Insurance Co. & empanelled insurers", kind: "Central",
    claimBasis: "Area yield (crop-cutting experiments) + individual assessment for local calamities and post-harvest loss",
    claimSpeed: 2,
    deadline: "Kharif: usually 31 July · Rabi: usually 31 December (your state may notify a different date)",
    pros: [
      "Very low premium: 2% (Kharif), 1.5% (Rabi) or 5% (commercial/horticulture) — the government pays the rest",
      "Widest cover: prevented sowing, standing crop, post-harvest rain (14 days) and local calamities",
      "Sum insured equals the district scale of finance, so a total loss pays close to your cost of cultivation",
      "Local losses (hail, flooding, landslide) are surveyed for your own field if reported within 72 hours",
    ],
    cons: [
      "Yield loss is judged for the whole insurance unit (village/area) — your field can lose while the area average looks fine",
      "Claims can take months after harvest",
      "Only notified crops in notified areas are covered; you must enrol before the cut-off",
    ],
    enrol: "Through your bank (automatic for crop loans unless you opt out), a Common Service Centre, the PMFBY portal or the Crop Insurance app. Helpline 14447.",
    url: "https://pmfby.gov.in",
    quote: (input) => {
      const sum = estimatedSumInsured(input.crop, input.acres);
      return { ...centralAvailability(input), premium: sum * farmerPremiumRate(input.crop, input.season), maxPayout: sum, covers: ["drought", "flood", "hail", "pests", "postHarvest", "sowing", ...(["OD", "MH", "KA", "UK", "HP", "GA"].includes(input.stateCode) ? ["animals" as const] : [])] };
    },
  },
  {
    id: "rwbcis", name: "RWBCIS", short: "Restructured Weather Based Crop Insurance Scheme", provider: "Agriculture Insurance Co. & empanelled insurers", kind: "Central",
    claimBasis: "Weather index — rainfall, temperature, humidity or wind recorded at the reference weather station",
    claimSpeed: 3,
    deadline: "Same cut-offs as PMFBY; notified crop-wise and district-wise",
    pros: [
      "Same low premium caps as PMFBY",
      "Payout is automatic when the weather crosses the trigger — no crop-cutting or survey needed",
      "Usually the fastest claims, often within weeks of the risk period",
      "Suits rain- and heat-sensitive horticulture crops",
    ],
    cons: [
      "Basis risk: the weather station may be far from your field and miss your loss",
      "Does not pay for pests, disease or local losses that the weather data does not show",
      "Offered only for some crops in some districts",
    ],
    enrol: "Same channels as PMFBY: bank, Common Service Centre, PMFBY portal or the Crop Insurance app.",
    url: "https://pmfby.gov.in",
    quote: (input) => {
      const sum = estimatedSumInsured(input.crop, input.acres);
      const availability = centralAvailability(input);
      const weatherCrop = input.crop.group === "vegetable" || input.crop.water === "low";
      return {
        ...availability,
        available: availability.available === "available" && !weatherCrop ? "check" : availability.available,
        availabilityNote: weatherCrop ? availability.availabilityNote : "Mostly notified for horticulture and rain-sensitive crops — check whether your crop and district are covered.",
        premium: sum * farmerPremiumRate(input.crop, input.season), maxPayout: sum, covers: ["drought", "flood", "hail"],
      };
    },
  },
  {
    id: "bangla-shasya-bima", name: "Bangla Shasya Bima", short: "West Bengal crop insurance", provider: "Government of West Bengal", kind: "State",
    claimBasis: "Area yield, like PMFBY, plus individual assessment for local calamities",
    claimSpeed: 2,
    deadline: "Notified each season by the state (Kharif around July–August, Rabi around December)",
    pros: ["No premium for most food crops — the state pays it", "Covers yield loss, prevented sowing and post-harvest loss", "Sharecroppers and tenants can join"],
    cons: ["Only for West Bengal", "Area-based assessment, so individual losses can be missed", "Commercial crops such as potato may need a small premium share"],
    enrol: "At the block agriculture office, Krishak Bandhu centres or the Bangla Shasya Bima portal.",
    url: "http://banglashasyabima.net",
    quote: (input) => ({ ...stateOnly("WB", "West Bengal")(input), premium: input.crop.name === "Potato" || input.crop.name === "Sugarcane" ? estimatedSumInsured(input.crop, input.acres) * 0.0485 : 0, maxPayout: estimatedSumInsured(input.crop, input.acres), covers: ["drought", "flood", "hail", "pests", "postHarvest", "sowing"] }),
  },
  {
    id: "mksy", name: "Mukhyamantri Kisan Sahay Yojana", short: "Gujarat crop-loss assistance", provider: "Government of Gujarat", kind: "State",
    claimBasis: "Fixed assistance per hectare when the state declares 33%+ crop loss from drought, excess rain or unseasonal rain",
    claimSpeed: 2,
    deadline: "No enrolment or premium; apply online after the state notifies affected areas (Kharif)",
    pros: ["Zero premium and no registration fee", "₹20,000/ha for 33–60% loss, ₹25,000/ha above 60%", "Covers up to 4 hectares"],
    cons: ["Only for Gujarat and only Kharif", "Fixed amount, not linked to your crop's value", "Pays only when your area is declared affected; pests and disease are not covered"],
    enrol: "Apply on the Digital Gujarat portal or at the village VCE after the loss is notified.",
    url: "https://www.digitalgujarat.gov.in",
    quote: (input) => {
      const hectares = Math.min(4, input.acres * ACRE_HA);
      const available = stateOnly("GJ", "Gujarat")(input);
      return { ...available, available: available.available === "available" && input.season !== "Kharif" ? "check" : available.available, premium: 0, maxPayout: 25000 * hectares, covers: ["drought", "flood"] };
    },
  },
  {
    id: "bihar-rfsy", name: "Bihar Rajya Fasal Sahayata Yojana", short: "Bihar crop assistance scheme", provider: "Government of Bihar (Cooperative Dept.)", kind: "State",
    claimBasis: "Area yield compared with the past 7 years' average",
    claimSpeed: 2,
    deadline: "Register on the DBT Agriculture portal each season (Kharif / Rabi windows)",
    pros: ["No premium", "₹7,500/ha for up to 20% loss, ₹10,000/ha above 20%", "Raiyat and non-raiyat (tenant) farmers can apply"],
    cons: ["Only for Bihar", "Capped at 2 hectares", "Fixed assistance — lower than PMFBY's sum insured for costly crops"],
    enrol: "Register on the Bihar DBT Agriculture / cooperative portal or through the PACS.",
    url: "https://esahkari.bihar.gov.in",
    quote: (input) => ({ ...stateOnly("BR", "Bihar")(input), premium: 0, maxPayout: 10000 * Math.min(2, input.acres * ACRE_HA), covers: ["drought", "flood", "hail", "pests"] }),
  },
  {
    id: "jharkhand-frry", name: "Jharkhand Rajya Fasal Rahat Yojana", short: "Jharkhand crop relief scheme", provider: "Government of Jharkhand", kind: "State",
    claimBasis: "Area crop-loss assessment after natural calamities",
    claimSpeed: 2,
    deadline: "Register online during the season window announced by the state",
    pros: ["No premium", "₹3,000/acre for 30–50% loss, ₹4,000/acre above 50%", "Covers up to 5 acres; landless sharecroppers can apply"],
    cons: ["Only for Jharkhand", "Fixed relief well below the crop's value", "Loss below 30% gets nothing"],
    enrol: "Register on the Jharkhand Rajya Fasal Rahat Yojana portal or at a Pragya Kendra.",
    url: "https://jrfry.jharkhand.gov.in",
    quote: (input) => ({ ...stateOnly("JH", "Jharkhand")(input), premium: 0, maxPayout: 4000 * Math.min(5, input.acres), covers: ["drought", "flood", "hail", "pests"] }),
  },
  {
    id: "upis", name: "UPIS", short: "Unified Package Insurance Scheme (pilot)", provider: "Empanelled insurers", kind: "Central",
    claimBasis: "Crop part works like PMFBY / RWBCIS; extra sections for life, accident, house and farm equipment",
    claimSpeed: 2,
    deadline: "Same as PMFBY in pilot districts",
    pros: ["One policy for crop, life, accident, house and tractor/pump", "Crop section has the same low premium as PMFBY"],
    cons: ["Pilot in a limited number of districts only", "The extra sections cost extra premium", "Few banks and agents offer it"],
    enrol: "Ask your bank or agriculture office whether your district is in the UPIS pilot.",
    url: "https://pmfby.gov.in",
    quote: (input) => {
      const sum = estimatedSumInsured(input.crop, input.acres);
      return { available: "check", availabilityNote: "Offered only in pilot districts.", premium: sum * farmerPremiumRate(input.crop, input.season), maxPayout: sum, covers: ["drought", "flood", "hail", "pests", "postHarvest"] };
    },
  },
  {
    id: "cpis", name: "Coconut Palm Insurance Scheme", short: "For coconut growers", provider: "Agriculture Insurance Co. & Coconut Development Board", kind: "Crop-specific",
    claimBasis: "Per-palm loss assessment after natural calamities, pests or disease",
    claimSpeed: 2,
    deadline: "Open all year; cover starts after a waiting period",
    pros: ["Small premium per palm — most of it is shared by the Coconut Development Board and the state", "Covers death or damage of palms from storms, floods, pests and disease"],
    cons: ["Only for coconut palms (at least 5 healthy palms)", "Pays per palm, not for lost nut yield"],
    enrol: "Through Agriculture Insurance Company offices or the Coconut Development Board.",
    url: "https://www.coconutboard.gov.in",
    quote: () => ({ available: "unavailable", availabilityNote: "Only for coconut palms.", premium: 0, maxPayout: 0, covers: ["hail", "flood", "pests"] }),
  },
];

/** Personal cover every farming family should consider alongside crop insurance. */
export const PERSONAL_COVER = [
  { name: "PM Suraksha Bima Yojana", detail: "Accident cover of ₹2 lakh for ₹20 a year (age 18–70), auto-debited from your bank account.", url: "https://jansuraksha.gov.in" },
  { name: "PM Jeevan Jyoti Bima Yojana", detail: "Life cover of ₹2 lakh for ₹436 a year (join at age 18–50).", url: "https://jansuraksha.gov.in" },
  { name: "Livestock insurance", detail: "Subsidised cattle, buffalo, goat and sheep insurance under the National Livestock Mission — ask your veterinary hospital.", url: "https://nlm.udyamimitra.in" },
];

export type RankedPlan = { plan: InsurancePlan; quote: PlanQuote; coverShare: number; score: number; missing: Risk[] };

/** Ranks the plans for this farm: cover of the farmer's chosen risks, cost, payout and claim speed. */
export function rankPlans(input: InsuranceInput): RankedPlan[] {
  const weights = { cost: { cover: 40, cost: 35, payout: 15, speed: 10 }, speed: { cover: 40, cost: 15, payout: 15, speed: 30 }, cover: { cover: 55, cost: 15, payout: 20, speed: 10 } }[input.priority];
  const sumInsured = estimatedSumInsured(input.crop, input.acres);
  const risks = input.risks.length ? input.risks : RISKS.map((risk) => risk.id);
  return INSURANCE_PLANS.filter((plan) => plan.kind !== "Personal").map((plan) => {
    const quote = plan.quote(input);
    const covered = risks.filter((risk) => quote.covers.includes(risk));
    const coverShare = covered.length / risks.length;
    const costScore = quote.premium <= 0 ? 1 : Math.max(0, 1 - quote.premium / (sumInsured * 0.06));
    const payoutScore = sumInsured ? Math.min(1, quote.maxPayout / sumInsured) : 0;
    const raw = weights.cover * coverShare + weights.cost * costScore + weights.payout * payoutScore + weights.speed * (plan.claimSpeed / 3);
    const penalty = quote.available === "unavailable" ? 0 : quote.available === "check" ? 0.8 : 1;
    return { plan, quote, coverShare, score: Math.round(raw * penalty), missing: risks.filter((risk) => !quote.covers.includes(risk)) };
  }).sort((a, b) => b.score - a.score);
}

export const seasonsFor = (cropName: string) => cropByName(cropName).seasons.filter((season): season is Season => season !== "Zaid");

// ---------- Adapters for the rest of the app (voice agent, farm report) ----------

/** Season from a sowing date: Jun–Sep Kharif, Oct–Mar Rabi, Apr–May Zaid. */
export function seasonOf(sowing: string): Season {
  const month = Number(sowing.slice(5, 7));
  if (month >= 6 && month <= 9) return "Kharif";
  if (month === 4 || month === 5) return "Zaid";
  return "Rabi";
}

export type Policy = { crop: Crop; acres: number; season: Season; sumInsured: number; farmerPremium: number; rate: number };

/** PMFBY cover for one crop on the farm (the default plan for most farmers). */
export function policyFor(cropName: string, acres: number, sowing: string): Policy {
  const crop = cropByName(cropName);
  const season = seasonOf(sowing);
  const rate = farmerPremiumRate(crop, season === "Zaid" ? "Kharif" : season);
  const sumInsured = Math.round(estimatedSumInsured(crop, acres));
  return { crop, acres, season, sumInsured, farmerPremium: Math.round(sumInsured * rate), rate };
}

/** PMFBY yield-loss claim: (threshold − actual) ÷ threshold × sum insured. */
export const claimFor = (policy: Policy, lossPercent: number) => Math.round((policy.sumInsured * Math.max(0, Math.min(100, lossPercent))) / 100);
