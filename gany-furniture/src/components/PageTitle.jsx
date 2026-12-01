import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useCatalog } from '../context/CatalogContext';
import { CATEGORIES } from '../data/products';

// Keeps the browser tab title in step with the page while people navigate inside the app.
// (The server writes the same titles into the HTML for search engines and link previews: server/seo.js.)
const SITE = "Gany's Furniture";
const TITLES = {
  '/': `${SITE}: Crafted for Comfort`,
  '/shop': 'Shop all furniture',
  '/checkout': 'Checkout',
  '/wishlist': 'Wishlist',
  '/about': 'About us',
  '/careers': 'Careers',
  '/contact': 'Contact us',
  '/help': 'Help & FAQ',
  '/returns': 'Returns',
  '/login': 'Sign in',
  '/account': 'Your account',
  '/forgot-password': 'Forgot password',
  '/reset-password': 'Reset password',
};

export default function PageTitle() {
  const { pathname } = useLocation();
  const { getProduct } = useCatalog();

  useEffect(() => {
    const product = pathname.match(/^\/product\/([^/]+)/);
    const category = pathname.match(/^\/shop\/([^/]+)/);
    let title = TITLES[pathname.replace(/(.)\/$/, '$1')];
    if (product) title = getProduct(decodeURIComponent(product[1]))?.name;
    else if (category) title = CATEGORIES.find((c) => c.slug === category[1])?.name;
    else if (pathname.startsWith('/account/orders/')) title = 'Track your order';
    title ??= 'Page not found';
    document.title = title.startsWith(SITE) ? title : `${title} | ${SITE}`;
  }, [pathname, getProduct]);

  return null;
}
