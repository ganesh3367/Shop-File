// Shop settings the owner edits from Admin → Settings: business details, shipping prices,
// Pay-on-delivery limit, the storefront announcement bar and a switch to pause new orders.
// Stored as one JSON row in the `settings` table and kept in memory (there is a single server).
import { z } from 'zod';
import { BUSINESS } from '../src/data/business.js';
import { FREE_SHIPPING_AT } from '../src/data/products.js';
import { db } from './db.js';

const KEY = 'store_settings';

export const DEFAULT_SETTINGS = {
  business: { ...BUSINESS },
  shipping: { freeShippingAt: FREE_SHIPPING_AT, air: 1499, express: 2999 },
  codLimit: 100000,
  announcement: { enabled: false, text: '', link: '' },
  orders: { paused: false, message: "We're taking a short break and will be back soon. Browse now and order when we return." },
};

let current = structuredClone(DEFAULT_SETTINGS);

/** Merge saved values over the defaults, so settings added in later versions get sensible values. */
const merge = (saved) =>
  Object.fromEntries(
    Object.entries(DEFAULT_SETTINGS).map(([k, def]) => [k, typeof def === 'object' ? { ...def, ...(saved?.[k] ?? {}) } : (saved?.[k] ?? def)]),
  );

export async function loadSettings() {
  const row = await db.get('SELECT value FROM settings WHERE key = ?', KEY);
  current = merge(row ? JSON.parse(row.value) : null);
}

export const getSettings = () => current;

export async function saveSettings(next) {
  current = merge(next);
  await db.run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    KEY,
    JSON.stringify(current),
  );
  return current;
}

/** The part the storefront is allowed to see. */
export const publicSettings = () => {
  const { business, shipping, codLimit, announcement, orders } = current;
  return { business, shipping, codLimit, announcement, orders };
};

const rupees = (max) => z.coerce.number({ invalid_type_error: 'Enter an amount in rupees' }).int('Whole rupees only').min(0).max(max);
const str = (max) => z.string().trim().max(max);

export const settingsSchema = z.object({
  business: z.object({
    name: str(120).min(2, 'Business name is required'),
    address: str(300).min(3, 'Address is required'),
    state: str(60).min(2, 'State is required'),
    email: z.string().trim().email('Enter a valid email').max(160),
    phone: str(30).min(8, 'Enter a phone number'),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^$|^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'GSTIN should look like 27ABCDE1234F1Z5'),
  }),
  shipping: z.object({
    freeShippingAt: rupees(10_000_000),
    air: rupees(100_000),
    express: rupees(100_000),
  }),
  codLimit: rupees(10_000_000),
  announcement: z.object({
    enabled: z.boolean(),
    text: str(160),
    link: z
      .string()
      .trim()
      .max(300)
      .regex(/^$|^\/|^https?:\/\//, 'Link must start with / or https://'),
  }),
  orders: z.object({ paused: z.boolean(), message: str(300) }),
});
