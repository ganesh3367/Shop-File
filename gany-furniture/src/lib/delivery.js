// Formatting for delivery estimates from /api/delivery/:pin.

const parts = (iso) => {
  const d = new Date(`${iso}T12:00:00`);
  return {
    wd: d.toLocaleDateString('en-IN', { weekday: 'short' }),
    day: d.getDate(),
    mon: d.toLocaleDateString('en-IN', { month: 'short' }),
  };
};

/** "Wed 3 Dec", "Wed 3 – Fri 5 Dec" or "Mon 29 Dec – Fri 2 Jan" */
export function arrivalRange({ from, to }) {
  const a = parts(from);
  if (from === to) return `${a.wd} ${a.day} ${a.mon}`;
  const b = parts(to);
  return `${a.wd} ${a.day}${a.mon === b.mon ? '' : ` ${a.mon}`} – ${b.wd} ${b.day} ${b.mon}`;
}
