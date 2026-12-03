import { DEMO_ADMIN, StockError, addOrderEvent, db, getOrder, hydrateOrders, newOrderId, now, restock, saveOrder, withTx } from '../db.js';
import { asyncRouter } from '../http.js';
import { optionalAuth, requireAuth } from '../auth.js';
import { notifyAdmins } from '../events.js';
import { PAYMENT_METHODS, PricingError, applyCoupon, priceOrder } from '../pricing.js';
import { deliveryInfo } from '../delivery.js';
import { getSettings, publicSettings } from '../settings.js';
import { mailEnabled, newOrderAlertEmail, orderConfirmationEmail, sendMail, siteUrl } from '../mail.js';
import {
  PAYMENT_WINDOW_MIN,
  PaymentError,
  checkoutOptions,
  createRazorpayOrder,
  paymentsEnabled,
  razorpayKeyId,
  verifyCheckoutSignature,
  verifyWebhookSignature,
  webhooksEnabled,
} from '../payments.js';
import { body, couponCheckSchema, messageSchema, orderSchema, subscribeSchema } from '../validate.js';

const router = asyncRouter();

/** What the storefront needs to know about how this server is set up. */
router.get('/config', (_req, res) =>
  res.json({ payments: paymentsEnabled ? { provider: 'razorpay', keyId: razorpayKeyId } : null, email: mailEnabled, demoAdmin: DEMO_ADMIN, ...publicSettings() }),
);

/** Delivery dates, coverage and Pay-on-delivery availability for a PIN code. */
router.get('/delivery/:pin', async (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.json(await deliveryInfo(String(req.params.pin).trim()));
});

/** Confirmation email to the customer and an alert to the shop. Fire-and-forget: mail never blocks a request. */
function announceOrder(order, req) {
  const base = siteUrl(req);
  sendMail(orderConfirmationEmail(order, base));
  const shop = process.env.SHOP_EMAIL || process.env.ADMIN_EMAIL;
  if (shop) sendMail(newOrderAlertEmail(order, base, shop));
}

/**
 * Record a successful online payment. Safe to call twice (checkout callback and webhook can both arrive):
 * only the first call changes anything and sends emails.
 */
async function markPaid(orderId, paymentId, req) {
  const row = await db.get('SELECT status, payment_status FROM orders WHERE id = ?', orderId);
  if (!row || row.payment_status === 'paid') return false;
  const late = row.status === 'Cancelled';
  const { changes } = await db.run(
    "UPDATE orders SET payment_status = 'paid', rzp_payment_id = ?, paid_at = ? WHERE id = ? AND payment_status != 'paid'",
    paymentId,
    now(),
    orderId,
  );
  if (!changes) return false;
  await addOrderEvent(
    db,
    orderId,
    row.status,
    late ? `Payment ${paymentId} arrived after the order was cancelled. Refund it from the Razorpay dashboard.` : `Payment received (${paymentId})`,
  );
  const order = await getOrder(orderId);
  notifyAdmins('order', { id: order.id, name: order.customer.name, total: order.total });
  if (!late) announceOrder(order, req);
  return true;
}

/** Place an order. Works for guests; linked to the account (and optionally saves the address) when logged in. */
router.post('/orders', optionalAuth, body(orderSchema), async (req, res) => {
  const { customer, items, method, payment, coupon, saveAddress } = req.body;
  const settings = getSettings();
  if (settings.orders.paused) return res.status(503).json({ error: settings.orders.message || 'We are not taking orders right now.' });
  let priced;
  try {
    priced = await priceOrder(items, method, coupon || null);
  } catch (err) {
    if (err instanceof PricingError) return res.status(400).json({ error: err.message, field: err.field });
    throw err;
  }

  // Delivery rules for this PIN code: coverage, which speeds reach it, and whether cash on delivery is allowed.
  const delivery = await deliveryInfo(customer.zip, { withPlace: false });
  if (!delivery.serviceable) return res.status(400).json({ error: delivery.reason, field: 'customer.zip' });
  if (!delivery.methods[method]) {
    return res.status(400).json({ error: `${priced.method} delivery isn't available for PIN ${customer.zip}`, field: 'method' });
  }
  if (payment === 'cod' && !delivery.cod) {
    return res.status(400).json({ error: `Pay on delivery isn't available for PIN ${customer.zip}. Please pay online.`, field: 'payment' });
  }
  if (payment === 'cod' && priced.total > settings.codLimit) {
    return res.status(400).json({
      error: `Orders over ₹${settings.codLimit.toLocaleString('en-IN')} need to be paid online.`,
      field: 'payment',
    });
  }
  const online = payment !== 'cod' && paymentsEnabled;

  const order = {
    id: await newOrderId(),
    user_id: req.user?.id ?? null,
    status: 'Pending',
    ...customer,
    method: priced.method,
    payment: PAYMENT_METHODS[payment],
    subtotal: priced.subtotal,
    discount: priced.discount,
    coupon_code: priced.coupon?.code ?? null,
    shipping: priced.shipping,
    gst: priced.gst,
    total: priced.total,
    demo: 0,
    created_at: now(),
    payment_status: payment === 'cod' ? 'cod' : online ? 'awaiting' : 'unpaid',
    items: priced.lines,
  };

  // Open the payment with Razorpay first, so a provider outage doesn't leave stock reserved for nothing.
  let rzp = null;
  if (online) {
    try {
      rzp = await createRazorpayOrder(order);
    } catch (err) {
      if (err instanceof PaymentError) return res.status(502).json({ error: err.message, field: 'payment' });
      throw err;
    }
  }

  try {
    await saveOrder(order);
    if (rzp) await db.run('UPDATE orders SET rzp_order_id = ? WHERE id = ?', rzp.id, order.id);
  } catch (err) {
    if (err instanceof StockError) return res.status(409).json({ error: err.message });
    throw err;
  }

  if (req.user && saveAddress) {
    const { name, phone, address, city, state, zip, country } = customer;
    const exists = await db.get('SELECT 1 AS x FROM addresses WHERE user_id = ? AND address = ? AND zip = ?', req.user.id, address, zip);
    if (!exists) {
      const first = !(await db.get('SELECT 1 AS x FROM addresses WHERE user_id = ?', req.user.id));
      await db.run(
        'INSERT INTO addresses (user_id, label, name, phone, address, city, state, zip, country, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        req.user.id,
        'Home',
        name,
        phone,
        address,
        city,
        state,
        zip,
        country,
        first ? 1 : 0,
      );
    }
  }

  const saved = await getOrder(order.id);
  if (rzp) {
    // Confirmation goes out once the payment succeeds (see markPaid).
    return res.status(201).json({ order: saved, payment: checkoutOptions(order, rzp.id), payWithinMinutes: PAYMENT_WINDOW_MIN });
  }
  notifyAdmins('order', { id: saved.id, name: saved.customer.name, total: saved.total });
  announceOrder(saved, req);
  res.status(201).json({ order: saved });
});

/** Razorpay Checkout finished: check its signature, then mark the order paid. */
router.post('/orders/:id/payment', async (req, res) => {
  const { razorpay_order_id: rzpOrderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body ?? {};
  const row = await db.get('SELECT id, rzp_order_id FROM orders WHERE id = ?', req.params.id);
  if (!row || !row.rzp_order_id) return res.status(404).json({ error: 'Order not found' });
  if (rzpOrderId !== row.rzp_order_id || typeof paymentId !== 'string' || !verifyCheckoutSignature(rzpOrderId, paymentId, signature)) {
    return res.status(400).json({ error: "We couldn't verify this payment. If money was taken, contact us with your order number." });
  }
  await markPaid(row.id, paymentId, req);
  res.json({ order: await getOrder(row.id) });
});

/** Re-open the payment popup for an order that hasn't been paid yet (e.g. the shopper closed it). */
router.post('/orders/:id/pay-again', async (req, res) => {
  const row = await db.get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (!row || row.payment_status !== 'awaiting' || row.status === 'Cancelled' || !row.rzp_order_id) {
    return res.status(409).json({ error: 'This order no longer needs paying. Please place it again.' });
  }
  // Order numbers can be guessed, so this reply carries no personal details.
  const { name: _n, email: _e, phone: _p, ...options } = checkoutOptions(row, row.rzp_order_id);
  res.json({ payment: options });
});

/**
 * Razorpay webhook (Dashboard → Webhooks → events payment.captured, order.paid). Catches payments where the
 * shopper closed the tab before the checkout callback reached us. Mounted with a raw body in index.js.
 */
export async function razorpayWebhook(req, res) {
  if (!webhooksEnabled) return res.status(404).json({ error: 'Not found' });
  const raw = req.body instanceof Buffer ? req.body.toString('utf8') : '';
  if (!verifyWebhookSignature(raw, req.get('x-razorpay-signature'))) return res.status(400).json({ error: 'Bad signature' });
  const event = JSON.parse(raw);
  const payment = event.payload?.payment?.entity;
  if (['payment.captured', 'order.paid'].includes(event.event) && payment?.order_id) {
    const row = await db.get('SELECT id FROM orders WHERE rzp_order_id = ?', payment.order_id);
    if (row) await markPaid(row.id, payment.id, req);
  }
  res.json({ ok: true });
}

/** Cancel online orders that were never paid, and put their stock back on the shelf. Runs every few minutes. */
export async function expireUnpaidOrders() {
  const cutoff = new Date(Date.now() - PAYMENT_WINDOW_MIN * 60 * 1000).toISOString();
  const stale = await db.all(
    "SELECT id, coupon_code FROM orders WHERE payment_status = 'awaiting' AND status = 'Pending' AND created_at < ?",
    cutoff,
  );
  for (const o of stale) {
    await withTx(async (tx) => {
      const { changes } = await tx.run(
        "UPDATE orders SET status = 'Cancelled', payment_status = 'failed' WHERE id = ? AND payment_status = 'awaiting'",
        o.id,
      );
      if (!changes) return; // paid in the meantime
      await restock(tx, o.id);
      if (o.coupon_code) await tx.run('UPDATE coupons SET used = MAX(used - 1, 0) WHERE code = ?', o.coupon_code);
      await addOrderEvent(tx, o.id, 'Cancelled', 'Payment was not completed');
    });
  }
  if (stale.length) console.log(`[pay] Released ${stale.length} unpaid order(s)`);
}

/** Check a discount code against the current bag before placing the order. */
router.post('/coupons/check', body(couponCheckSchema), async (req, res) => {
  try {
    const { subtotal } = await priceOrder(req.body.items, 'ground', null, { checkStock: false });
    res.json(await applyCoupon(req.body.code, subtotal));
  } catch (err) {
    if (err instanceof PricingError) return res.status(400).json({ error: err.message, field: 'coupon' });
    throw err;
  }
});

/** The logged-in customer's own orders. */
router.get('/orders/mine', requireAuth, async (req, res) => {
  const rows = await db.all('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC', req.user.id);
  res.json({ orders: await hydrateOrders(rows) });
});

/** One order, visible to its owner (or an admin). */
router.get('/orders/:id', requireAuth, async (req, res) => {
  const order = await getOrder(req.params.id);
  if (!order || (order.userId !== req.user.id && req.user.role !== 'admin')) return res.status(404).json({ error: 'Order not found' });
  res.json({ order });
});

router.post('/messages', body(messageSchema), async (req, res) => {
  const { name, email, topic, message } = req.body;
  const { lastInsertRowid } = await db.run(
    'INSERT INTO messages (name, email, topic, message) VALUES (?, ?, ?, ?)',
    name,
    email,
    topic,
    message,
  );
  notifyAdmins('message', { id: lastInsertRowid, name, topic });
  res.status(201).json({ ok: true });
});

router.post('/subscribers', body(subscribeSchema), async (req, res) => {
  // Subscribing twice is fine — no error, no duplicate.
  await db.run('INSERT OR IGNORE INTO subscribers (email) VALUES (?)', req.body.email);
  res.status(201).json({ ok: true });
});

export default router;
