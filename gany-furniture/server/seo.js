// Search engines and link previews (WhatsApp, Instagram, Facebook, X) read the HTML before any JavaScript runs,
// so the server writes each page's title, description, preview image and product data into index.html itself.
import fs from 'node:fs';
import { CATEGORIES, formatPrice } from '../src/data/products.js';
import { db, getProduct } from './db.js';
import { siteUrl } from './mail.js';

const SITE = "Gany's Furniture";
const DEFAULT_DESC = "Gany's Furniture: handcrafted seating, tables and lighting from Pune. Made for comfort, designed to inspire.";
const DEFAULT_IMAGE = CATEGORIES[0].cover;

const PAGES = {
  '/': { title: `${SITE}: Crafted for Comfort`, desc: DEFAULT_DESC },
  '/shop': { title: `Shop all furniture | ${SITE}`, desc: 'Browse sofas, lounge chairs, dining and side tables and lighting, handcrafted in Pune and delivered across India.' },
  '/about': { title: `About us | ${SITE}`, desc: 'The workshop, the makers and the materials behind Gany\u2019s Furniture.' },
  '/careers': { title: `Careers | ${SITE}`, desc: 'Join the team building furniture that lasts.' },
  '/contact': { title: `Contact us | ${SITE}`, desc: 'Questions about an order, a custom piece or delivery? Talk to us.' },
  '/help': { title: `Help & FAQ | ${SITE}`, desc: 'Delivery, payment, returns and care: answers to common questions.' },
  '/returns': { title: `Returns | ${SITE}`, desc: '30-day returns on every piece. Here is how it works.' },
  '/wishlist': { title: `Wishlist | ${SITE}`, desc: DEFAULT_DESC, noindex: true },
  '/login': { title: `Sign in | ${SITE}`, desc: DEFAULT_DESC, noindex: true },
};
const PRIVATE = ['/account', '/checkout', '/forgot-password', '/reset-password', '/admin', '/print'];

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const absolute = (url, base) => (/^https?:\/\//.test(url) ? url : `${base}${url.startsWith('/') ? '' : '/'}${url}`);
const clip = (s, n = 160) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Title, description, image and structured data for a URL path. */
async function metaFor(pathname, base) {
  const productMatch = pathname.match(/^\/product\/([^/]+)\/?$/);
  if (productMatch) {
    const p = await getProduct(decodeURIComponent(productMatch[1]));
    if (!p || !p.active) return { title: `Not found | ${SITE}`, desc: DEFAULT_DESC, noindex: true, status: 404 };
    const image = absolute(p.image, base);
    return {
      title: `${p.name}: ${formatPrice(p.price)} | ${SITE}`,
      desc: clip(`${p.name}. ${p.story}`),
      image,
      type: 'product',
      price: p.price,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: p.name,
        description: p.story,
        image: [image],
        sku: p.id,
        category: p.type,
        brand: { '@type': 'Brand', name: SITE },
        offers: {
          '@type': 'Offer',
          url: `${base}/product/${p.id}`,
          priceCurrency: 'INR',
          price: p.price,
          availability: p.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
          itemCondition: 'https://schema.org/NewCondition',
        },
        ...(p.reviews > 0 && { aggregateRating: { '@type': 'AggregateRating', ratingValue: p.rating, reviewCount: p.reviews } }),
      },
    };
  }

  const catMatch = pathname.match(/^\/shop\/([^/]+)\/?$/);
  if (catMatch) {
    const c = CATEGORIES.find((x) => x.slug === catMatch[1]);
    if (c) return { title: `${c.name} | ${SITE}`, desc: c.tagline, image: c.cover };
  }

  const page = PAGES[pathname.replace(/\/$/, '') || '/'];
  if (page) return page;
  if (PRIVATE.some((p) => pathname.startsWith(p))) return { title: SITE, desc: DEFAULT_DESC, noindex: true };
  return { title: `Not found | ${SITE}`, desc: DEFAULT_DESC, noindex: true, status: 404 };
}

function headTags(m, url, base) {
  const image = absolute(m.image ?? DEFAULT_IMAGE, base);
  const tags = [
    `<title>${esc(m.title)}</title>`,
    `<meta name="description" content="${esc(m.desc)}" />`,
    m.noindex ? '<meta name="robots" content="noindex" />' : `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:site_name" content="${SITE}" />`,
    `<meta property="og:type" content="${m.type === 'product' ? 'product' : 'website'}" />`,
    `<meta property="og:title" content="${esc(m.title)}" />`,
    `<meta property="og:description" content="${esc(m.desc)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    '<meta property="og:locale" content="en_IN" />',
    '<meta name="twitter:card" content="summary_large_image" />',
  ];
  if (m.price) {
    tags.push(`<meta property="product:price:amount" content="${m.price}" />`, '<meta property="product:price:currency" content="INR" />');
  }
  if (m.jsonLd) tags.push(`<script type="application/ld+json">${JSON.stringify(m.jsonLd).replace(/</g, '\\u003c')}</script>`);
  return tags.join('\n    ');
}

let template = null;
/** Serve the built index.html with this page's meta tags filled in. */
export async function renderIndex(req, res, indexPath) {
  template ??= fs.readFileSync(indexPath, 'utf8');
  const base = siteUrl(req);
  let m;
  try {
    m = await metaFor(req.path, base);
  } catch (err) {
    console.error('[seo]', err.message);
    m = { title: `${SITE}: Crafted for Comfort`, desc: DEFAULT_DESC };
  }
  const html = template
    .replace(/<title>[\s\S]*?<\/title>\s*/, '')
    .replace(/<meta name="description"[^>]*>\s*/, '')
    .replace('</head>', `  ${headTags(m, `${base}${req.path === '/' ? '' : req.path}`, base)}\n  </head>`);
  res.status(m.status ?? 200).set('Cache-Control', 'no-cache').type('html').send(html);
}

/** sitemap.xml: every public page, category and live product, so Google can find them all. */
export async function sitemap(req, res) {
  const base = siteUrl(req);
  const products = await db.all('SELECT id, updated_at FROM products WHERE active = 1 ORDER BY sort');
  const urls = [
    ...Object.entries(PAGES)
      .filter(([, p]) => !p.noindex)
      .map(([path]) => ({ loc: `${base}${path === '/' ? '' : path}` })),
    ...CATEGORIES.map((c) => ({ loc: `${base}/shop/${c.slug}` })),
    ...products.map((p) => ({ loc: `${base}/product/${encodeURIComponent(p.id)}`, lastmod: p.updated_at?.slice(0, 10) })),
  ];
  const body = urls.map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n');
  res
    .type('application/xml')
    .set('Cache-Control', 'public, max-age=3600')
    .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`);
}

export function robots(req, res) {
  res.type('text/plain').send(
    `User-agent: *
Allow: /
Disallow: /admin
Disallow: /account
Disallow: /checkout
Disallow: /print/
Disallow: /reset-password
Disallow: /api/

Sitemap: ${siteUrl(req)}/sitemap.xml
`,
  );
}
