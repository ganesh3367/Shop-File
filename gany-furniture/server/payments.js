// Online payments through Razorpay (UPI, cards, netbanking, wallets).
// Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to turn it on; test keys (rzp_test_…) take no real money.
// Without them, UPI/Card orders are recorded without collecting payment, as before.
import crypto from 'node:crypto';

const KEY_ID = process.env.RAZORPAY_KEY_ID;
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;

export const paymentsEnabled = !!(KEY_ID && KEY_SECRET);
export const webhooksEnabled = paymentsEnabled && !!WEBHOOK_SECRET;
export const razorpayKeyId = KEY_ID;

/** How long a shopper has to finish paying before the order is cancelled and its stock released. */
export const PAYMENT_WINDOW_MIN = 30;

export class PaymentError extends Error {}

/** Create a Razorpay order for our order. Amounts are in paise. */
export async function createRazorpayOrder(order) {
  let res;
  try {
    res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: order.total * 100,
        currency: 'INR',
        receipt: order.id,
        notes: { order_id: order.id, email: order.email },
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    console.error('[pay] Razorpay unreachable:', err.message);
    throw new PaymentError("We couldn't reach the payment provider. Please try again, or choose Pay on delivery.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[pay] Razorpay order failed:', res.status, JSON.stringify(data));
    throw new PaymentError("We couldn't start the payment. Please try again, or choose Pay on delivery.");
  }
  return data; // { id: 'order_…', amount, currency, … }
}

const hmac = (secret, payload) => crypto.createHmac('sha256', secret).update(payload).digest('hex');
const safeEqual = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The checkout popup returns a signature proving the payment really happened for this Razorpay order. */
export const verifyCheckoutSignature = (rzpOrderId, paymentId, signature) =>
  safeEqual(signature, hmac(KEY_SECRET, `${rzpOrderId}|${paymentId}`));

/** Webhooks are signed over the raw request body. */
export const verifyWebhookSignature = (rawBody, signature) => safeEqual(signature, hmac(WEBHOOK_SECRET, rawBody));

/** What the browser needs to open Razorpay Checkout for an order. */
export const checkoutOptions = (order, rzpOrderId) => ({
  keyId: KEY_ID,
  orderId: rzpOrderId,
  amount: order.total * 100,
  currency: 'INR',
  name: order.name,
  email: order.email,
  phone: order.phone,
});
