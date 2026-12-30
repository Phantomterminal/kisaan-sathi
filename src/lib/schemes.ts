import type { IrrigationMethod } from "./yield";

export type Interest = "income" | "insurance" | "credit" | "solar" | "micro-irrigation" | "machinery" | "organic" | "storage" | "selling" | "pension" | "soil" | "horticulture";

export const INTERESTS: { id: Interest; label: string; labelHi: string }[] = [
  { id: "income", label: "Income support", labelHi: "आय सहायता" }, { id: "insurance", label: "Crop insurance", labelHi: "फसल बीमा" }, { id: "credit", label: "Cheap crop loan", labelHi: "सस्ता फसल ऋण" },
  { id: "solar", label: "Solar pump", labelHi: "सोलर पंप" }, { id: "micro-irrigation", label: "Drip / sprinkler", labelHi: "ड्रिप / स्प्रिंकलर" }, { id: "machinery", label: "Farm machinery", labelHi: "कृषि मशीनरी" },
  { id: "organic", label: "Organic farming", labelHi: "जैविक खेती" }, { id: "storage", label: "Storage / warehouse", labelHi: "भंडारण / गोदाम" }, { id: "selling", label: "Sell online", labelHi: "ऑनलाइन बिक्री" },
  { id: "pension", label: "Pension", labelHi: "पेंशन" }, { id: "soil", label: "Soil testing", labelHi: "मिट्टी जांच" }, { id: "horticulture", label: "Fruits & vegetables", labelHi: "फल और सब्ज़ियां" },
];

export type FarmerProfile = {
  stateCode: string;
  acres: number;
  ownership: "owner" | "tenant" | "landless";
  age: number;
  woman: boolean;
  socialCategory: "general" | "obc" | "sc" | "st";
  incomeTaxPayer: boolean;
  govtEmployee: boolean;
  hasKcc: boolean;
  method: IrrigationMethod;
  growsHorticulture: boolean;
  interests: Interest[];
};

export type Verdict = "eligible" | "check" | "not-eligible";
export type SchemeMatch = { scheme: Scheme; verdict: Verdict; score: number; reasons: string[] };

export type Scheme = {
  id: string;
  name: string;
  short: string;
  level: "Central" | "State";
  states?: string[];
  benefit: string;
  documents: string[];
  apply: string;
  url: string;
  interests: Interest[];
  evaluate: (profile: FarmerProfile) => { verdict: Verdict; reasons: string[] };
};

const smallOrMarginal = (acres: number) => acres <= 4.94; // 2 hectares

export const SCHEMES: Scheme[] = [
  {
    id: "pm-kisan", name: "PM-KISAN", short: "Pradhan Mantri Kisan Samman Nidhi", level: "Central",
    benefit: "₹6,000 a year paid in three ₹2,000 instalments straight to your bank account.",
    documents: ["Aadhaar (eKYC done)", "Land record in your name", "Aadhaar-seeded bank account"],
    apply: "Self-register on the portal (New Farmer Registration) or at a Common Service Centre.",
    url: "https://pmkisan.gov.in", interests: ["income"],
    evaluate: (p) => {
      if (p.ownership !== "owner") return { verdict: "not-eligible", reasons: ["Needs cultivable land recorded in the family's name."] };
      if (p.incomeTaxPayer || p.govtEmployee) return { verdict: "not-eligible", reasons: ["Income-tax payers and government employees/pensioners are excluded."] };
      return { verdict: "eligible", reasons: ["Landholding farmer family", "Not in an excluded category"] };
    },
  },
  {
    id: "pmfby", name: "PMFBY", short: "Pradhan Mantri Fasal Bima Yojana", level: "Central",
    benefit: "Insurance for notified crops against drought, flood, pests and local disasters. You pay only 2% of the sum insured for Kharif, 1.5% for Rabi, 5% for commercial/horticulture crops.",
    documents: ["Land record or tenancy/sowing certificate", "Aadhaar", "Bank passbook", "Sowing details"],
    apply: "Enrol through your bank, CSC, or the portal before the season's cut-off date (check the date for your crop).",
    url: "https://pmfby.gov.in", interests: ["insurance"],
    evaluate: (p) => p.ownership === "landless"
      ? { verdict: "check", reasons: ["Sharecroppers can enrol with a valid tenancy or sowing certificate."] }
      : { verdict: "eligible", reasons: [p.ownership === "tenant" ? "Tenant farmers can enrol with a tenancy agreement" : "Owner-cultivators of notified crops are covered", p.method === "rainfed" ? "Rainfed fields carry higher weather risk — strongly advised" : "Protects your season's investment"] },
  },
  {
    id: "kcc", name: "Kisan Credit Card", short: "KCC with interest subvention", level: "Central",
    benefit: "Revolving crop loan for seeds, fertilizer and labour. Interest subvention brings the rate to about 4% a year when you repay on time.",
    documents: ["Land record or tenancy proof", "Aadhaar and PAN", "Passport photo", "Crop plan"],
    apply: "Apply at any bank branch; a simple KCC form is also available on the PM-KISAN portal.",
    url: "https://pmkisan.gov.in", interests: ["credit"],
    evaluate: (p) => p.hasKcc
      ? { verdict: "check", reasons: ["You already have a KCC — ask your bank to review the limit for this season."] }
      : { verdict: p.ownership === "landless" ? "check" : "eligible", reasons: [p.ownership === "landless" ? "Sharecroppers and oral lessees can apply, often through a joint liability group." : "Owner and tenant farmers are eligible"] },
  },
  {
    id: "pm-kusum", name: "PM-KUSUM", short: "Solar pumps (Component B)", level: "Central",
    benefit: "Standalone solar pumps up to 7.5 HP: the centre pays 30% (50% in north-east and hill states) and the state at least 30%; the rest can be a bank loan.",
    documents: ["Land record", "Aadhaar", "Bank account", "Water source details (well/borewell)"],
    apply: "Apply through your state's renewable energy or agriculture nodal agency.",
    url: "https://pmkusum.mnre.gov.in", interests: ["solar"],
    evaluate: (p) => p.ownership !== "owner"
      ? { verdict: "check", reasons: ["Usually needs land and a water source in your name."] }
      : { verdict: "eligible", reasons: ["Cuts diesel and electricity costs for irrigation", p.method === "rainfed" ? "Could let you irrigate fields that are rainfed today" : "Pairs well with your irrigation"] },
  },
  {
    id: "pmksy", name: "PMKSY – Per Drop More Crop", short: "Drip & sprinkler subsidy", level: "Central",
    benefit: "Subsidy on drip and sprinkler systems: 55% of unit cost for small and marginal farmers, 45% for others.",
    documents: ["Land record", "Aadhaar", "Bank account", "Water source proof", "Quotation from a registered supplier"],
    apply: "Apply on your state's micro-irrigation / horticulture portal.",
    url: "https://pmksy.gov.in", interests: ["micro-irrigation"],
    evaluate: (p) => {
      if (p.ownership === "landless") return { verdict: "not-eligible", reasons: ["Needs land and a water source."] };
      const reasons = [smallOrMarginal(p.acres) ? "Small/marginal farmer: higher 55% subsidy" : "Eligible for the 45% subsidy"];
      if (p.method === "flood" || p.method === "rainfed") reasons.push("You use flood/rainfed irrigation — drip could save 30–50% water");
      if (p.method === "drip") return { verdict: "check", reasons: ["You already use drip; subsidy is usually once per land parcel."] };
      return { verdict: "eligible", reasons };
    },
  },
  {
    id: "shc", name: "Soil Health Card", short: "Free soil testing", level: "Central",
    benefit: "Free soil test of your field with crop-wise fertilizer doses, so you buy only what the soil needs.",
    documents: ["Aadhaar", "Field location / survey number"],
    apply: "Ask your agriculture extension officer or Krishi Vigyan Kendra to collect a sample.",
    url: "https://soilhealth.dac.gov.in", interests: ["soil"],
    evaluate: () => ({ verdict: "eligible", reasons: ["Open to every farmer", "Gives the N-P-K values used by the yield forecast"] }),
  },
  {
    id: "smam", name: "SMAM", short: "Farm machinery subsidy", level: "Central",
    benefit: "40–50% subsidy on tractors, power tillers, seed drills and sprayers; higher for SC/ST, women, and small and marginal farmers. Also funds custom hiring centres.",
    documents: ["Aadhaar", "Land record", "Bank account", "Caste certificate if applicable"],
    apply: "Register on the agricultural machinery portal and apply when your state opens the window.",
    url: "https://agrimachinery.nic.in", interests: ["machinery"],
    evaluate: (p) => ({
      verdict: p.ownership === "landless" ? "check" : "eligible",
      reasons: [p.woman || p.socialCategory === "sc" || p.socialCategory === "st" || smallOrMarginal(p.acres) ? "You qualify for the higher subsidy rate" : "Standard subsidy rate applies"],
    }),
  },
  {
    id: "pkvy", name: "PKVY", short: "Paramparagat Krishi Vikas Yojana (organic)", level: "Central",
    benefit: "Support per hectare over three years for organic inputs, PGS organic certification and marketing, through farmer clusters.",
    documents: ["Aadhaar", "Land record", "Bank account"],
    apply: "Join an organic cluster through the district agriculture office.",
    url: "https://pgsindia-ncof.gov.in", interests: ["organic"],
    evaluate: (p) => ({ verdict: p.ownership === "landless" ? "not-eligible" : "eligible", reasons: [p.ownership === "landless" ? "Needs land to convert to organic." : "Open to farmers who join a cluster"] }),
  },
  {
    id: "enam", name: "e-NAM", short: "National Agriculture Market", level: "Central",
    benefit: "Sell to buyers across connected mandis online, with transparent bidding and direct payment.",
    documents: ["Aadhaar", "Bank account", "Mobile number"],
    apply: "Register free on the e-NAM portal or app, or at your nearest e-NAM mandi.",
    url: "https://enam.gov.in", interests: ["selling"],
    evaluate: () => ({ verdict: "eligible", reasons: ["Free for all farmers", "Compare bids beyond your local mandi"] }),
  },
  {
    id: "pm-kmy", name: "PM Kisan Maan-Dhan", short: "Pension for small farmers", level: "Central",
    benefit: "₹3,000 a month pension after age 60. You pay ₹55–₹200 a month depending on your joining age, and the government matches it.",
    documents: ["Aadhaar", "Savings bank account", "Land record"],
    apply: "Enrol at a Common Service Centre.",
    url: "https://maandhan.in", interests: ["pension"],
    evaluate: (p) => {
      if (p.age < 18 || p.age > 40) return { verdict: "not-eligible", reasons: ["Entry age must be 18–40 years."] };
      if (!smallOrMarginal(p.acres)) return { verdict: "not-eligible", reasons: ["Only for farmers with up to 2 hectares (≈4.9 acres)."] };
      if (p.incomeTaxPayer) return { verdict: "not-eligible", reasons: ["Income-tax payers are excluded."] };
      return { verdict: "eligible", reasons: [`Joining at ${p.age} years`, "Small/marginal landholding"] };
    },
  },
  {
    id: "aif", name: "Agriculture Infrastructure Fund", short: "Storage & processing loans", level: "Central",
    benefit: "3% interest subvention and credit guarantee on loans up to ₹2 crore for warehouses, cold storage, sorting/grading and primary processing.",
    documents: ["Project report", "Land/lease documents", "KYC", "Bank account"],
    apply: "Apply on the AIF portal; the loan is sanctioned by your bank.",
    url: "https://agriinfra.dac.gov.in", interests: ["storage"],
    evaluate: (p) => ({ verdict: "check", reasons: [p.acres >= 5 ? "Useful if you store or process produce for better prices" : "Often accessed through an FPO or cooperative for small farmers"] }),
  },
  {
    id: "midh", name: "MIDH", short: "Mission for Integrated Development of Horticulture", level: "Central",
    benefit: "Assistance for fruit and vegetable area expansion, polyhouses and shade nets, mulching, and pack houses.",
    documents: ["Land record", "Aadhaar", "Bank account", "Project estimate"],
    apply: "Apply through the district horticulture office.",
    url: "https://midh.gov.in", interests: ["horticulture"],
    evaluate: (p) => ({ verdict: p.growsHorticulture ? "eligible" : "check", reasons: [p.growsHorticulture ? "You grow vegetables/fruit crops" : "Relevant if you plan to grow vegetables or fruit"] }),
  },
  ...([
    ["MP", "Mukhyamantri Kisan Kalyan Yojana", "State income support for PM-KISAN beneficiaries in Madhya Pradesh"],
    ["MH", "Namo Shetkari Mahasanman Nidhi", "State income support for PM-KISAN beneficiaries in Maharashtra"],
    ["OD", "KALIA", "Odisha support for small and marginal farmers and landless agricultural households"],
    ["TG", "Rythu Bharosa", "Telangana investment support per acre each season"],
    ["WB", "Krishak Bandhu", "West Bengal assured income support for farmers"],
    ["AP", "Annadata Sukhibhava", "Andhra Pradesh income support alongside PM-KISAN"],
  ] as const).map(([state, name, short]): Scheme => ({
    id: `state-${state}`, name, short, level: "State", states: [state],
    benefit: `${short}. Amounts and rules are set by the state government and change between years.`,
    documents: ["Aadhaar", "Land record", "Bank account"],
    apply: "Check the state agriculture department or myScheme for the current rules and window.",
    url: "https://www.myscheme.gov.in", interests: ["income"],
    evaluate: (p) => p.incomeTaxPayer || p.govtEmployee
      ? { verdict: "not-eligible", reasons: ["Income-tax payers and government employees are usually excluded."] }
      : { verdict: "check", reasons: ["Available in your state — confirm the current criteria"] },
  })),
];

export function matchSchemes(profile: FarmerProfile): SchemeMatch[] {
  return SCHEMES
    .filter((scheme) => !scheme.states || scheme.states.includes(profile.stateCode))
    .map((scheme) => {
      const { verdict, reasons } = scheme.evaluate(profile);
      const interestHit = scheme.interests.some((interest) => profile.interests.includes(interest));
      const score = (verdict === "eligible" ? 60 : verdict === "check" ? 30 : 0) + (interestHit ? 35 : 0) + (scheme.level === "State" ? 5 : 0);
      return { scheme, verdict, score, reasons };
    })
    .sort((a, b) => b.score - a.score);
}
