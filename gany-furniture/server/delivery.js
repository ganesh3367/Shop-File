// Delivery coverage by PIN code: where we deliver, how fast, and whether Pay on delivery is offered.
// Edit ZONES to match your real courier coverage. The first matching zone wins.

const ZONES = [
  {
    id: 'metro',
    label: 'Pune & Mumbai',
    prefixes: ['400', '401', '411', '412'],
    days: { ground: [2, 4], air: [1, 2], express: [1, 1] },
    cod: true,
  },
  {
    id: 'maharashtra',
    label: 'Maharashtra & Goa',
    prefixes: ['40', '41', '42', '43', '44'],
    days: { ground: [3, 5], air: [2, 3] },
    cod: true,
  },
  {
    // North-east, Jammu & Kashmir, Ladakh, Andaman & Nicobar, Lakshadweep: longer routes, prepaid only.
    id: 'remote',
    label: 'Remote areas',
    prefixes: ['18', '19', '78', '79', '744', '68255'],
    days: { ground: [9, 14], air: [4, 6] },
    cod: false,
  },
  {
    id: 'india',
    label: 'Rest of India',
    prefixes: ['1', '2', '3', '4', '5', '6', '7', '8'],
    days: { ground: [5, 7], air: [2, 3] },
    cod: true,
  },
];

/** Orders above this are prepaid only: couriers won't carry that much cash. */
export const COD_LIMIT = 100000;

const zoneFor = (pin) =>
  ZONES.map((z) => ({ z, len: Math.max(0, ...z.prefixes.filter((p) => pin.startsWith(p)).map((p) => p.length)) }))
    .filter((x) => x.len > 0)
    // Longest matching prefix wins, so '411' (Pune) beats '41' and '744' (Andamans) beats '7'.
    .sort((a, b) => b.len - a.len)[0]?.z ?? null;

/** Add business days (Mon–Sat; Sundays don't count), counted on the Indian calendar whatever the server's timezone. */
function addBusinessDays(n) {
  const d = new Date(Date.now() + 5.5 * 3600 * 1000); // IST, read with the UTC getters below
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() !== 0) left--;
  }
  return d.toISOString().slice(0, 10);
}

// India Post's free PIN code directory gives the place name. Cached, and optional: if it's down we still answer.
const placeCache = new Map();
async function lookupPlace(pin) {
  if (placeCache.has(pin)) return placeCache.get(pin);
  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`, { signal: AbortSignal.timeout(3500) });
    const [data] = await res.json();
    let place = null;
    if (data?.Status === 'Success' && data.PostOffice?.length) {
      const po = data.PostOffice[0];
      place = { area: po.Name, district: po.District, state: po.State };
    } else if (data?.Status === 'Error' || data?.Status === '404') {
      place = false; // India Post says this PIN doesn't exist
    }
    if (placeCache.size > 5000) placeCache.clear();
    if (place !== null) placeCache.set(pin, place);
    return place;
  } catch {
    return null; // unknown: the lookup service is unavailable
  }
}

/** Delivery promise for a PIN code. `place` is skipped when the caller only needs the rules (order validation). */
export async function deliveryInfo(pin, { withPlace = true } = {}) {
  if (!/^[1-8]\d{5}$/.test(pin)) return { pin, serviceable: false, reason: "That doesn't look like an Indian PIN code" };
  const place = withPlace ? await lookupPlace(pin) : null;
  if (place === false) return { pin, serviceable: false, reason: "We couldn't find that PIN code" };
  const zone = zoneFor(pin);
  if (!zone) return { pin, serviceable: false, reason: "Sorry, we don't deliver to this PIN code yet" };

  const methods = Object.fromEntries(
    Object.entries(zone.days).map(([id, [min, max]]) => [id, { minDays: min, maxDays: max, from: addBusinessDays(min), to: addBusinessDays(max) }]),
  );
  return { pin, serviceable: true, zone: zone.id, zoneLabel: zone.label, place: place || null, cod: zone.cod, codLimit: COD_LIMIT, methods };
}
