// Proof that a Razorpay payment really happened, for a known amount. The pay
// server issues it after checking Razorpay's signature and the order's paid
// amount; the marketplace accepts a prepaid order only with a valid proof for
// exactly the basket total, and each payment can be used once.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

let ephemeral = "";
function secret() {
  const configured = process.env.PRO_TOKEN_SECRET?.trim() || process.env.RAZORPAY_KEY_SECRET?.trim();
  if (configured) return `payment-proof:${configured}`;
  ephemeral ||= randomBytes(32).toString("hex");
  return ephemeral;
}

export type PaymentProof = { orderId: string; paymentId: string; amountPaise: number; at: number };
const sign = (body: string) => createHmac("sha256", secret()).update(body).digest("base64url");

export function issuePaymentProof(proof: Omit<PaymentProof, "at">) {
  const body = Buffer.from(JSON.stringify({ ...proof, at: Date.now() })).toString("base64url");
  return `${body}.${sign(body)}`;
}

/** The proof's contents, or null if it was forged, altered or is older than an hour. */
export function readPaymentProof(token: unknown): PaymentProof | null {
  if (typeof token !== "string" || token.length > 600) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const proof = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as PaymentProof;
    return Date.now() - proof.at < 60 * 60 * 1000 ? proof : null;
  } catch {
    return null;
  }
}
