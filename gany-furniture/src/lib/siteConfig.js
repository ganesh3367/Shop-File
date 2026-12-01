// Shop settings from the server (Admin → Settings): shipping prices, business details, announcement bar, etc.
// Fetched once per page load and shared by every component. Until it arrives, sensible defaults are used.
import { useEffect, useState } from 'react';
import { api } from './api';
import { BUSINESS } from '../data/business';
import { FREE_SHIPPING_AT } from '../data/products';

export const DEFAULT_CONFIG = {
  payments: null,
  email: false,
  business: BUSINESS,
  shipping: { freeShippingAt: FREE_SHIPPING_AT, air: 1499, express: 2999 },
  codLimit: 100000,
  announcement: { enabled: false, text: '', link: '' },
  orders: { paused: false, message: '' },
  loaded: false,
};

let config = DEFAULT_CONFIG;
let request = null;
const listeners = new Set();

function load() {
  request ??= api('/config')
    .then((c) => {
      config = { ...DEFAULT_CONFIG, ...c, loaded: true };
      listeners.forEach((fn) => fn(config));
    })
    .catch(() => {
      request = null; // try again next time a component asks
    });
  return request;
}

/** Re-read settings after the admin saves them, so the storefront in this tab updates too. */
export const reloadSiteConfig = () => {
  request = null;
  return load();
};

export function useSiteConfig() {
  const [value, setValue] = useState(config);
  useEffect(() => {
    listeners.add(setValue);
    if (!config.loaded) load();
    else setValue(config);
    return () => listeners.delete(setValue);
  }, []);
  return value;
}

/** ₹50,000 → "₹50k", ₹1,00,000 → "₹1L" */
export const shortRupees = (n) =>
  n >= 100000 ? `₹${+(n / 100000).toFixed(2)}L` : n >= 1000 ? `₹${+(n / 1000).toFixed(1)}k` : `₹${n}`;
