import { getSettings } from './settings.js';

// Transactional email through Resend (resend.com, free tier: 3,000 emails/month).
// Set RESEND_API_KEY and MAIL_FROM to turn it on. Without them, emails are only logged, so the site still works.

const API_KEY = process.env.RESEND_API_KEY;
const FROM = process.env.MAIL_FROM || "Gany's Furniture <onboarding@resend.dev>";
const REPLY_TO = process.env.MAIL_REPLY_TO || undefined;

export const mailEnabled = !!API_KEY;

/** Public address of the site, for links inside emails. Render sets RENDER_EXTERNAL_URL automatically. */
export const siteUrl = (req) =>
  (process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || (req ? `${req.protocol}://${req.get('host')}` : 'http://localhost:5173')).replace(
    /\/$/,
    '',
  );

/**
 * Send one email. Never throws: a mail outage must not fail an order or a password reset.
 * Returns true when the provider accepted it.
 */
export async function sendMail({ to, subject, html, text }) {
  if (!API_KEY) {
    console.log(`[mail] (not configured) Would send "${subject}" to ${to}`);
    return false;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [to], subject, html, text, ...(REPLY_TO && { reply_to: REPLY_TO }) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(`[mail] Resend refused "${subject}" to ${to}: ${res.status} ${await res.text().catch(() => '')}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[mail] Could not send "${subject}" to ${to}: ${err.message}`);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Templates. Inline styles only: email clients ignore <style> blocks and web fonts.
// ---------------------------------------------------------------------------
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

function layout({ preheader, heading, body, cta }) {
  return `<!doctype html><html><body style="margin:0;background:#f3efe8;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c1a17">
<span style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3efe8;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fbf9f5;border-radius:16px;overflow:hidden">
<tr><td style="background:#b5562f;padding:20px 28px;color:#fbf9f5;font-size:18px;font-weight:700;letter-spacing:.3px">Gany's Furniture</td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;font-family:Georgia,serif;font-weight:600">${esc(heading)}</h1>
${body}
${cta ? `<p style="margin:28px 0 4px"><a href="${esc(cta.url)}" style="display:inline-block;background:#1c1a17;color:#fbf9f5;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600;font-size:14px">${esc(cta.label)}</a></p>` : ''}
</td></tr>
<tr><td style="padding:18px 28px;border-top:1px solid #e6dfd3;font-size:12px;color:#635c53">${esc(getSettings().business.name)} · Questions? Call ${esc(getSettings().business.phone)}</td></tr>
</table></td></tr></table></body></html>`;
}

const p = (html) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6">${html}</p>`;

function itemsTable(order) {
  const rows = order.items
    .map(
      (i) => `<tr><td style="padding:8px 0;border-bottom:1px solid #e6dfd3;font-size:14px">${esc(i.name)} × ${i.qty}<br><span style="color:#635c53;font-size:12px">${esc(i.color)} · ${esc(i.material)}</span></td>
<td align="right" style="padding:8px 0;border-bottom:1px solid #e6dfd3;font-size:14px">${inr(i.price * i.qty)}</td></tr>`,
    )
    .join('');
  const line = (label, value, bold) =>
    `<tr><td style="padding:4px 0;font-size:14px${bold ? ';font-weight:700' : ''}">${label}</td><td align="right" style="padding:4px 0;font-size:14px${bold ? ';font-weight:700' : ''}">${value}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0">${rows}
${line('Subtotal', inr(order.subtotal))}
${order.discount ? line(`Discount${order.couponCode ? ` (${esc(order.couponCode)})` : ''}`, `−${inr(order.discount)}`) : ''}
${line('Shipping', order.shipping ? inr(order.shipping) : 'Free')}
${line('GST (18%)', inr(order.gst))}
${line('Total', inr(order.total), true)}</table>`;
}

const address = (c) => `${esc(c.name)}<br>${esc(c.address)}<br>${esc(c.city)}, ${esc(c.state)} ${esc(c.zip)}`;

/** "Thanks for your order": sent once the order is confirmed (straight away for COD, after payment otherwise). */
export function orderConfirmationEmail(order, base) {
  const paid = order.paymentStatus === 'paid';
  return {
    to: order.customer.email,
    subject: `Order ${order.id} confirmed`,
    html: layout({
      preheader: `We've received your order ${order.id}.`,
      heading: `Thank you, ${order.customer.name.split(' ')[0]}. Your order is confirmed.`,
      body:
        p(`Order <strong>${esc(order.id)}</strong> · ${esc(order.method)} delivery · ${paid ? `Paid by ${esc(order.payment)}` : esc(order.payment)}`) +
        itemsTable(order) +
        p(`<strong>Delivering to</strong><br>${address(order.customer)}`) +
        p('Our delivery team will call you to book a time slot before dispatch.'),
      cta: order.userId ? { label: 'Track your order', url: `${base}/account/orders/${order.id}` } : null,
    }),
    text: `Order ${order.id} confirmed. Total ${inr(order.total)}. We'll call you to book delivery.`,
  };
}

const STATUS_COPY = {
  Processing: ['is being prepared', 'Our workshop is preparing your pieces for dispatch.'],
  Shipped: ['is on its way', 'Your order has left our workshop. Our delivery team will call before arriving.'],
  Delivered: ['has been delivered', 'We hope you love it. If anything is not right, you can request a return within 30 days.'],
  Cancelled: ['has been cancelled', 'If you paid online, the refund goes back to your original payment method within 5–7 business days.'],
};
export const NOTIFY_STATUSES = Object.keys(STATUS_COPY);

const trackingBlock = (t) =>
  p(
    `<strong>Tracking</strong><br>${esc(t.carrier || 'Courier')}${t.number ? ` · ${esc(t.number)}` : ''}${
      t.url ? `<br><a href="${esc(t.url)}" style="color:#b5562f">Track your parcel</a>` : ''
    }`,
  );

/** Sent when an admin moves an order to a customer-relevant status. */
export function orderStatusEmail(order, status, note, base) {
  const [phrase, detail] = STATUS_COPY[status];
  return {
    to: order.customer.email,
    subject: `Your order ${order.id} ${phrase}`,
    html: layout({
      preheader: `Order ${order.id} ${phrase}.`,
      heading: `Your order ${phrase}.`,
      body:
        p(`Order <strong>${esc(order.id)}</strong>`) +
        p(detail) +
        (note ? p(`<em>${esc(note)}</em>`) : '') +
        (status === 'Shipped' && order.tracking ? trackingBlock(order.tracking) : ''),
      cta: order.userId ? { label: 'View your order', url: `${base}/account/orders/${order.id}` } : null,
    }),
    text: `Order ${order.id} ${phrase}. ${detail}${note ? ` ${note}` : ''}`,
  };
}

export function passwordResetEmail(to, url, minutes) {
  return {
    to,
    subject: "Reset your Gany's password",
    html: layout({
      preheader: 'Use this link to choose a new password.',
      heading: 'Reset your password',
      body:
        p(`Someone (hopefully you) asked to reset the password for this account. The link works once and expires in ${minutes} minutes.`) +
        p("If you didn't ask for this, you can ignore this email. Your password won't change."),
      cta: { label: 'Choose a new password', url },
    }),
    text: `Reset your password (valid ${minutes} minutes): ${url}`,
  };
}

/** Heads-up to the shop owner when a confirmed order comes in. */
export function newOrderAlertEmail(order, base, to) {
  return {
    to,
    subject: `New order ${order.id} · ${inr(order.total)}`,
    html: layout({
      preheader: `${order.customer.name} placed an order.`,
      heading: `New order from ${order.customer.name}`,
      body: p(`${esc(order.customer.email)} · ${esc(order.customer.phone)} · ${esc(order.payment)}`) + itemsTable(order),
      cta: { label: 'Open admin', url: `${base}/admin` },
    }),
    text: `New order ${order.id} from ${order.customer.name}: ${inr(order.total)}`,
  };
}
