// Seller KYC helpers. Real checks where they are free and public (Aadhaar
// checksum, IFSC lookup); the OTP and penny-drop steps are prototypes that
// a licensed KYC / payments partner replaces in production. Raw Aadhaar and
// account numbers never leave this module — only masked forms are stored.

const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1], [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1], [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

/** Verhoeff checksum, the check digit scheme UIDAI uses for Aadhaar numbers. */
export function verhoeffValid(digits: string) {
  let check = 0;
  [...digits].reverse().forEach((digit, index) => {
    check = D[check][P[index % 8][Number(digit)]];
  });
  return check === 0;
}

/** Format-level Aadhaar check: 12 digits, first digit 2–9, valid checksum. */
export function aadhaarProblem(input: string) {
  const digits = input.replace(/\s/g, "");
  if (!/^\d{12}$/.test(digits)) return "Aadhaar has 12 digits.";
  if (/^[01]/.test(digits)) return "Aadhaar numbers don't start with 0 or 1.";
  if (!verhoeffValid(digits)) return "This Aadhaar number has a typo — please check it.";
  return null;
}

export const maskAadhaar = (input: string) => `XXXX XXXX ${input.replace(/\s/g, "").slice(-4)}`;
export const maskAccount = (input: string) => `${"X".repeat(Math.max(0, input.length - 4))}${input.slice(-4)}`;

export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

/** Bank and branch for an IFSC, from Razorpay's free public IFSC API. */
export async function lookupIfsc(ifsc: string): Promise<{ bank: string; branch: string; city: string } | null> {
  if (!IFSC_PATTERN.test(ifsc)) return null;
  try {
    const response = await fetch(`https://ifsc.razorpay.com/${ifsc}`, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const data = (await response.json()) as { BANK?: string; BRANCH?: string; CITY?: string };
    return data.BANK ? { bank: data.BANK, branch: data.BRANCH ?? "", city: data.CITY ?? "" } : null;
  } catch {
    return null;
  }
}

/** Loose name match used by the prototype penny-drop (real APIs return the account holder's registered name). */
export function namesMatch(a: string, b: string) {
  const words = (value: string) => value.toLowerCase().replace(/[^a-zऀ-ॿ ]/g, " ").split(/\s+/).filter((word) => word.length > 1);
  const left = words(a);
  const right = new Set(words(b));
  return left.length > 0 && left.filter((word) => right.has(word)).length >= Math.min(2, left.length);
}

/** One-time reference for an e-KYC attempt (stands in for the KYC partner's transaction id). */
export const kycReference = () => `EKYC-${Date.now().toString(36).toUpperCase()}`;
