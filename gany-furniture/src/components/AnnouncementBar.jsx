import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, X } from 'lucide-react';
import { useSiteConfig } from '../lib/siteConfig';

// A slim message across the top of the store, written in Admin → Settings (e.g. "Diwali sale: 15% off with DIWALI15").
// Visitors can dismiss it; a new message shows again.
const KEY = 'gany-announce-dismissed';

export default function AnnouncementBar() {
  const { announcement: a } = useSiteConfig();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(KEY);
    } catch {
      return null;
    }
  });
  const show = a.enabled && a.text.trim() && dismissed !== a.text;

  // Pushes the floating navbar and page content down while the bar is visible.
  useEffect(() => {
    document.documentElement.classList.toggle('has-announce', !!show);
    return () => document.documentElement.classList.remove('has-announce');
  }, [show]);

  if (!show) return null;
  const dismiss = () => {
    setDismissed(a.text);
    try {
      sessionStorage.setItem(KEY, a.text);
    } catch {
      /* ignore */
    }
  };
  const external = /^https?:\/\//.test(a.link);
  const body = (
    <>
      <span>{a.text}</span>
      {a.link && <ArrowRight size={14} />}
    </>
  );

  return (
    <div className="announce" role="region" aria-label="Announcement">
      {a.link ? (
        external ? (
          <a href={a.link} target="_blank" rel="noreferrer" className="announce__msg">
            {body}
          </a>
        ) : (
          <Link to={a.link} className="announce__msg">
            {body}
          </Link>
        )
      ) : (
        <span className="announce__msg">{body}</span>
      )}
      <button className="announce__close" onClick={dismiss} aria-label="Dismiss announcement">
        <X size={14} />
      </button>
    </div>
  );
}
