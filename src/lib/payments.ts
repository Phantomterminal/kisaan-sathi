// Razorpay checkout for Kisaan Sathi Pro. The server creates the order and
// verifies the signature (server/kisaansathi-api.ts); the browser only opens
// Razorpay's own checkout sheet, so card/UPI details never touch our code.
import { API_BASE } from "./api";

/** Shows UPI (apps on phones, QR on desktop) at the top whenever it is enabled on the Razorpay account; other methods follow. */
const UPI_FIRST = {
  display: {
    blocks: { upi: { name: "Pay with UPI", instruments: [{ method: "upi" }] } },
    sequence: ["block.upi"],
    preferences: { show_default_blocks: true },
  },
};

export type PlanId = "pro-month" | "pro-season" | "pro-year";

type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayInstance = { open: () => void; on: (event: string, handler: (response: { error?: { description?: string } }) => void) => void };
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

let checkoutScript: Promise<void> | null = null;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  checkoutScript ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve();
    script.onerror = () => {
      checkoutScript = null;
      reject(new Error("Could not load Razorpay. Check your internet connection."));
    };
    document.head.appendChild(script);
  });
  return checkoutScript;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Server error ${response.status}`);
  return data;
}

export type Purchase = { paymentId: string; plan: PlanId; until: number; token: string };

/** Starts the 7-day trial on the server, which signs the entitlement. */
export function startTrial(user = "") {
  return postJson<{ until: number; token: string }>("/api/pay/trial", { user });
}

/** Opens Razorpay for a plan and resolves once the server has verified the payment. */
export async function buyPlan(plan: PlanId, customer: { name: string; email: string }): Promise<Purchase> {
  const order = await postJson<{ orderId: string; amount: number; currency: string; keyId: string; label: string }>("/api/pay/order", { plan, user: customer.email || customer.name });
  await loadCheckout();
  return new Promise<Purchase>((resolve, reject) => {
    let lastFailure: string | null = null;
    const checkout = new window.Razorpay!({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: "Kisaan Sathi",
      description: order.label,
      image: `${window.location.origin}/icon-192.png`,
      prefill: { name: customer.name, email: customer.email },
      theme: { color: "#ec7b5c" },
      config: UPI_FIRST,
      handler: (response: RazorpayResponse) => {
        postJson<{ verified: boolean; paymentId: string; until: number; token: string }>("/api/pay/verify", { ...response, plan })
          .then((result) => resolve({ paymentId: result.paymentId, plan, until: result.until, token: result.token }))
          .catch(reject);
      },
      // Closing the window ends the purchase; report the last failed attempt, if any, instead of a bare "dismissed".
      modal: { ondismiss: () => reject(new Error(lastFailure ?? "dismissed")) },
    });
    // A failed attempt is not the end: Razorpay lets the buyer retry another method in the same window, and that
    // payment must still be picked up by `handler`. So remember the failure instead of rejecting.
    checkout.on("payment.failed", (response) => { lastFailure = response.error?.description ?? "Payment failed."; });
    checkout.open();
  });
}

/** Prepaid checkout for a Kisaan Bazaar order (demo marketplace). Resolves with the verified payment id. */
/** Pays for a basket; returns the payment id and the server's signed proof the marketplace needs for a prepaid order. */
export async function payForOrder(amount: number, ref: string, customer: { name: string; phone: string }): Promise<{ paymentId: string; proof: string }> {
  const order = await postJson<{ orderId: string; amount: number; currency: string; keyId: string }>("/api/pay/market/order", { amount, ref });
  await loadCheckout();
  return new Promise<{ paymentId: string; proof: string }>((resolve, reject) => {
    let lastFailure: string | null = null;
    const checkout = new window.Razorpay!({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: "Kisaan Bazaar",
      description: "Fresh produce, direct from farmers",
      image: `${window.location.origin}/icon-192.png`,
      prefill: { name: customer.name, contact: customer.phone },
      theme: { color: "#ec7b5c" },
      config: UPI_FIRST,
      handler: (response: RazorpayResponse) => {
        postJson<{ verified: boolean; paymentId: string; proof: string }>("/api/pay/market/verify", response).then((result) => resolve({ paymentId: result.paymentId, proof: result.proof })).catch(reject);
      },
      // Closing the window ends the purchase; report the last failed attempt, if any, instead of a bare "dismissed".
      modal: { ondismiss: () => reject(new Error(lastFailure ?? "dismissed")) },
    });
    // A failed attempt is not the end: Razorpay lets the buyer retry another method in the same window, and that
    // payment must still be picked up by `handler`. So remember the failure instead of rejecting.
    checkout.on("payment.failed", (response) => { lastFailure = response.error?.description ?? "Payment failed."; });
    checkout.open();
  });
}
