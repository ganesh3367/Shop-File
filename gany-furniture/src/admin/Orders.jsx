import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, FileText, Lock, PackageCheck, Pencil, Search, Truck, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatPrice, sized } from '../data/products';
import { useScrollLock } from '../hooks/useLenis';
import { STATUSES, downloadCSV, fmtDate, fmtDateTime } from './lib';
import { PageHead } from './Dashboard';
import { ReturnBadge } from './Returns';
import { useAdmin } from './data';
import { Empty, StatusBadge } from './ui';
import { paymentLabel } from '../lib/orders';

const SORTS = {
  newest: (a, b) => b.date.localeCompare(a.date),
  oldest: (a, b) => a.date.localeCompare(b.date),
  high: (a, b) => b.total - a.total,
  low: (a, b) => a.total - b.total,
};

export default function Orders() {
  const { orders, bulkStatus } = useAdmin();
  const { toast } = useStore();
  const [picked, setPicked] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const { id } = useParams();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('All');
  const [sort, setSort] = useState('newest');

  const list = useMemo(() => {
    const query = q.trim().toLowerCase();
    return orders
      .filter((o) => status === 'All' || o.status === status)
      .filter((o) => !query || `${o.id} ${o.customer.name} ${o.customer.email} ${o.customer.city}`.toLowerCase().includes(query))
      .sort(SORTS[sort]);
  }, [orders, q, status, sort]);

  const visibleIds = list.map((o) => o.id);
  const allPicked = visibleIds.length > 0 && visibleIds.every((x) => picked.has(x));
  const toggle = (oid) =>
    setPicked((p) => {
      const n = new Set(p);
      n.has(oid) ? n.delete(oid) : n.add(oid);
      return n;
    });
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(visibleIds));

  const applyBulk = async (next) => {
    const ids = [...picked];
    if (next === 'Cancelled' && !window.confirm(`Cancel ${ids.length} order${ids.length > 1 ? 's' : ''}? Their stock goes back on the shelf.`)) return;
    setBulkBusy(true);
    try {
      const failed = await bulkStatus(ids, next);
      const ok = ids.length - failed.length;
      toast(
        failed.length
          ? `${ok} marked ${next.toLowerCase()}. ${failed.length} couldn't be changed: ${failed.map((f) => `${f.id} (${f.error})`).join(', ')}`
          : `${ok} order${ok > 1 ? 's' : ''} marked ${next.toLowerCase()}`,
        { duration: failed.length ? 8000 : 4000 },
      );
      setPicked(new Set(failed.map((f) => f.id)));
    } catch (err) {
      toast(err.message);
    } finally {
      setBulkBusy(false);
    }
  };

  const counts = Object.fromEntries(STATUSES.map((s) => [s, orders.filter((o) => o.status === s).length]));
  const selected = orders.find((o) => o.id === id);

  const exportCSV = () =>
    downloadCSV(`gany-orders-${new Date().toISOString().slice(0, 10)}.csv`, [
      [
        'Order',
        'Date',
        'Status',
        'Customer',
        'Email',
        'Phone',
        'City',
        'Items',
        'Shipping method',
        'Payment',
        'Subtotal',
        'Shipping',
        'GST',
        'Total',
      ],
      ...list.map((o) => [
        o.id,
        o.date,
        o.status,
        o.customer.name,
        o.customer.email,
        o.customer.phone,
        o.customer.city,
        o.items.map((it) => `${it.qty}× ${it.name}`).join('; '),
        o.method,
        paymentLabel(o),
        o.subtotal,
        o.shipping,
        o.gst,
        o.total,
      ]),
    ]);

  return (
    <>
      <PageHead title="Orders">
        <button className="btn btn--ghost btn--sm" onClick={exportCSV} disabled={!list.length}>
          <Download size={15} /> Export CSV
        </button>
      </PageHead>

      <div className="filters-row">
        <label className="admin-search">
          <Search size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search order, name, email…" />
        </label>
        <div className="chips">
          {['All', ...STATUSES].map((s) => (
            <button key={s} className={`chip ${status === s ? 'is-active' : ''}`} onClick={() => setStatus(s)}>
              {s}
              <sup>{s === 'All' ? orders.length : counts[s]}</sup>
            </button>
          ))}
        </div>
        <select className="admin-select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort orders">
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="high">Highest total</option>
          <option value="low">Lowest total</option>
        </select>
      </div>

      {orders.length === 0 ? (
        <Empty title="No orders yet">
          <p className="muted">Orders placed through checkout will show up here.</p>
        </Empty>
      ) : (
        <div className="panel panel--flush">
          <div className="table-wrap">
            <table className="table table--rows">
              <thead>
                <tr>
                  <th className="cell-check">
                    <input type="checkbox" checked={allPicked} onChange={toggleAll} aria-label="Select all shown orders" />
                  </th>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Date</th>
                  <th>Items</th>
                  <th>Payment</th>
                  <th>Status</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {list.map((o) => (
                  <tr
                    key={o.id}
                    onClick={() => navigate(`/admin/orders/${o.id}`)}
                    className={`${o.id === id ? 'is-selected' : ''} ${picked.has(o.id) ? 'is-picked' : ''}`}
                  >
                    <td className="cell-check" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={picked.has(o.id)} onChange={() => toggle(o.id)} aria-label={`Select ${o.id}`} />
                    </td>
                    <td className="cell-id">
                      <strong>{o.id}</strong>
                      {o.demo && <span className="pill-mini">sample</span>}
                      {o.tracking && <Truck size={13} className="cell-icon" aria-label="Has tracking" />}
                      {o.adminNotes && <Lock size={12} className="cell-icon" aria-label="Has private notes" />}
                    </td>
                    <td>
                      <span className="cell-stack">
                        {o.customer.name}
                        <small className="muted">{o.customer.email}</small>
                      </span>
                    </td>
                    <td className="muted">{fmtDate(o.date)}</td>
                    <td>{o.items.reduce((s, it) => s + it.qty, 0)}</td>
                    <td className={o.paymentStatus === 'awaiting' || o.paymentStatus === 'failed' ? 'warn-text' : 'muted'}>{paymentLabel(o)}</td>
                    <td>
                      <StatusBadge status={o.status} />
                    </td>
                    <td className="num">
                      <strong>{formatPrice(o.total)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length === 0 && <p className="muted center pad">No orders match these filters.</p>}
          </div>
        </div>
      )}

      <AnimatePresence>
        {picked.size > 0 && (
          <motion.div
            className="bulk-bar"
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            <strong>{picked.size} selected</strong>
            <span className="bulk-bar__label">Mark as</span>
            {STATUSES.filter((st) => st !== 'Pending').map((st) => (
              <button key={st} className="btn btn--ghost btn--sm" disabled={bulkBusy} onClick={() => applyBulk(st)}>
                {st}
              </button>
            ))}
            <button className="icon-btn" onClick={() => setPicked(new Set())} aria-label="Clear selection" disabled={bulkBusy}>
              {bulkBusy ? <span className="spinner" /> : <X size={16} />}
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {selected && <OrderPanel key={selected.id} order={selected} onClose={() => navigate('/admin/orders')} />}
      </AnimatePresence>
    </>
  );
}

function OrderPanel({ order, onClose }) {
  const { toast } = useStore();
  const { setOrderStatus } = useAdmin();
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');
  useScrollLock(true);
  const c = order.customer;

  const change = async (s) => {
    if (s === order.status || saving) return;
    setSaving(true);
    try {
      await setOrderStatus(order.id, s, note || undefined);
      toast(`${order.id} marked ${s.toLowerCase()}`);
      setNote('');
    } catch (err) {
      toast(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.aside
        className="drawer order-panel"
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        data-lenis-prevent
        role="dialog"
        aria-label={`Order ${order.id}`}
      >
        <header className="drawer__head">
          <div>
            <h3>{order.id}</h3>
            <span className="muted small">Placed {fmtDateTime(order.date)}</span>
          </div>
          <div className="row-actions">
            <a
              href={`/print/invoice/${order.id}?admin=1`}
              target="_blank"
              rel="noreferrer"
              className="btn btn--ghost btn--sm"
              title="Invoice (PDF)"
            >
              <FileText size={15} /> <span className="btn-label">Invoice</span>
            </a>
            <a
              href={`/print/slip/${order.id}?admin=1`}
              target="_blank"
              rel="noreferrer"
              className="btn btn--ghost btn--sm"
              title="Packing slip"
            >
              <PackageCheck size={15} /> <span className="btn-label">Slip</span>
            </a>
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={20} />
            </button>
          </div>
        </header>
        <div className="drawer__body order-panel__body">
          <section>
            <h4>Status</h4>
            <label className="field field--compact">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder=" " maxLength={200} />
              <span className="field__label">Note with the next update (optional, customer sees it)</span>
            </label>
            <div className="status-picker">
              {STATUSES.map((s) => (
                <button key={s} className={order.status === s ? 'is-active' : ''} onClick={() => change(s)}>
                  <StatusBadge status={s} />
                </button>
              ))}
            </div>
          </section>

          {order.status !== 'Cancelled' && <TrackingEditor order={order} />}

          <section>
            <h4>Items</h4>
            <ul className="mini-list">
              {order.items.map((it, i) => (
                <li key={i}>
                  <img src={sized(it.image, 120)} alt="" />
                  <span>
                    <Link to={`/product/${it.id}`} target="_blank">
                      <strong>{it.name}</strong>
                    </Link>
                    <small className="muted">
                      {it.qty} × {formatPrice(it.price)} · {it.color} · {it.material}
                    </small>
                  </span>
                  <strong>{formatPrice(it.price * it.qty)}</strong>
                </li>
              ))}
            </ul>
            <dl className="totals">
              <div>
                <dt>Subtotal</dt>
                <dd>{formatPrice(order.subtotal)}</dd>
              </div>
              {order.discount > 0 && (
                <div>
                  <dt>Discount ({order.couponCode})</dt>
                  <dd>−{formatPrice(order.discount)}</dd>
                </div>
              )}
              <div>
                <dt>Shipping ({order.method})</dt>
                <dd>{order.shipping ? formatPrice(order.shipping) : 'Free'}</dd>
              </div>
              <div>
                <dt>GST</dt>
                <dd>{formatPrice(order.gst)}</dd>
              </div>
              <div className="totals__grand">
                <dt>Total · {paymentLabel(order)}</dt>
                <dd>{formatPrice(order.total)}</dd>
              </div>
            </dl>
          </section>

          {order.return && (
            <section>
              <h4>Return</h4>
              <p>
                <ReturnBadge status={order.return.status} /> <strong>{order.return.reason}</strong>
              </p>
              {order.return.details && <p className="note">“{order.return.details}”</p>}
              <Link to="/admin/returns" className="link-btn">
                Manage in Returns →
              </Link>
            </section>
          )}

          <CustomerEditor order={order} />

          <NotesEditor order={order} />

          <section>
            <h4>Timeline</h4>
            <ol className="timeline-mini">
              {[...(order.history ?? [])].reverse().map((h, i) => (
                <li key={i}>
                  <span className="timeline-mini__main">
                    <StatusBadge status={h.status} />
                    {h.note && <span className="muted small">“{h.note}”</span>}
                  </span>
                  <span className="muted small">{fmtDateTime(h.date)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </motion.aside>
    </>
  );
}

// Courier tracking pages. {n} is replaced by the tracking number; the link stays editable in case a courier changes it.
const CARRIERS = {
  Delhivery: 'https://www.delhivery.com/track-v2/package/{n}',
  'Blue Dart': 'https://www.bluedart.com/web/guest/trackdartresult?trackFor=0&trackNo={n}',
  Shiprocket: 'https://shiprocket.co/tracking/{n}',
  Ekart: 'https://ekartlogistics.com/shipmenttrack/{n}',
  DTDC: '',
  'India Post': '',
  'Our delivery team': '',
  Other: '',
};
const trackingUrl = (carrier, number) => (CARRIERS[carrier] && number ? CARRIERS[carrier].replace('{n}', encodeURIComponent(number)) : '');

/** Courier + tracking number. The customer sees it on their order page and in the "shipped" email. */
function TrackingEditor({ order }) {
  const { updateOrder, setOrderStatus } = useAdmin();
  const { toast } = useStore();
  const initial = { carrier: order.tracking?.carrier ?? '', number: order.tracking?.number ?? '', url: order.tracking?.url ?? '' };
  const [t, setT] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [urlTouched, setUrlTouched] = useState(!!order.tracking?.url);
  const dirty = JSON.stringify(t) !== JSON.stringify(initial);

  const update = (k, v) =>
    setT((prev) => {
      const next = { ...prev, [k]: v };
      if (k !== 'url' && !urlTouched) next.url = trackingUrl(next.carrier, next.number);
      return next;
    });

  const save = async (andShip) => {
    setBusy(true);
    try {
      await updateOrder(order.id, { tracking: t });
      if (andShip) await setOrderStatus(order.id, 'Shipped');
      toast(andShip ? `${order.id} marked shipped. The customer has been told.` : 'Tracking saved');
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  };

  const canShip = ['Pending', 'Processing'].includes(order.status) && t.carrier;
  return (
    <section>
      <h4>Shipping & tracking</h4>
      <div className="edit-grid">
        <label className="field field--compact">
          <select className="field__select" value={t.carrier} onChange={(e) => update('carrier', e.target.value)}>
            <option value="">Choose courier…</option>
            {Object.keys(CARRIERS).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <span className="field__label field__label--fixed">Courier</span>
        </label>
        <label className="field field--compact">
          <input value={t.number} onChange={(e) => update('number', e.target.value)} placeholder=" " maxLength={80} />
          <span className="field__label">Tracking / AWB number</span>
        </label>
        <label className="field field--compact field--wide">
          <input
            value={t.url}
            onChange={(e) => {
              setUrlTouched(true);
              update('url', e.target.value);
            }}
            placeholder=" "
            maxLength={400}
          />
          <span className="field__label">Tracking link (customer clicks this)</span>
        </label>
      </div>
      <div className="edit-actions">
        {t.url && (
          <a href={t.url} target="_blank" rel="noreferrer" className="link-btn">
            Test link ↗
          </a>
        )}
        {dirty && (
          <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => save(false)}>
            Save tracking
          </button>
        )}
        {canShip && (
          <button className="btn btn--dark btn--sm" disabled={busy} onClick={() => save(true)}>
            {busy ? <span className="spinner" /> : (
              <>
                <Truck size={14} /> Save & mark shipped
              </>
            )}
          </button>
        )}
      </div>
    </section>
  );
}

const CUSTOMER_FIELDS = [
  ['name', 'Name'],
  ['phone', 'Phone'],
  ['email', 'Email', true],
  ['address', 'Address', true],
  ['city', 'City'],
  ['state', 'State'],
  ['zip', 'PIN code'],
  ['country', 'Country'],
];

/** Customer contact and delivery address, editable for fixing typos or a changed address. */
function CustomerEditor({ order }) {
  const { updateOrder } = useAdmin();
  const { toast } = useStore();
  const c = order.customer;
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(c);
  const [error, setError] = useState({ field: '', message: '' });
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setError({ field: '', message: '' });
    try {
      await updateOrder(order.id, { customer: form });
      toast('Customer details updated');
      setEditing(false);
    } catch (err) {
      setError({ field: err.field?.replace('customer.', '') ?? '', message: err.message });
    } finally {
      setBusy(false);
    }
  };

  if (!editing) {
    return (
      <section>
        <h4 className="h4-row">
          Customer
          <button className="link-btn" onClick={() => (setForm(c), setEditing(true))}>
            <Pencil size={12} /> Edit
          </button>
        </h4>
        <p>
          <Link to={`/admin/customers/${encodeURIComponent(c.email)}`} className="table__link">
            <strong>{c.name}</strong>
          </Link>
          <br />
          <a href={`mailto:${c.email}`}>{c.email}</a>
          <br />
          <a href={`tel:${c.phone}`}>{c.phone}</a>
        </p>
        <p className="muted">
          {c.address}, {c.city}, {c.state} {c.zip}, {c.country}
        </p>
        {c.notes && <p className="note">“{c.notes}”</p>}
      </section>
    );
  }

  return (
    <section>
      <h4>Edit customer</h4>
      <div className="edit-grid">
        {CUSTOMER_FIELDS.map(([k, label, wide]) => (
          <label key={k} className={`field field--compact ${wide ? 'field--wide' : ''} ${error.field === k ? 'has-error' : ''}`}>
            <input value={form[k] ?? ''} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} placeholder=" " />
            <span className="field__label">{label}</span>
            {error.field === k && <small className="field__error">{error.message}</small>}
          </label>
        ))}
      </div>
      {error.message && !error.field && <p className="form-error small">{error.message}</p>}
      <div className="edit-actions">
        <button className="btn btn--ghost btn--sm" onClick={() => setEditing(false)} disabled={busy}>
          Cancel
        </button>
        <button className="btn btn--dark btn--sm" onClick={save} disabled={busy}>
          {busy ? <span className="spinner" /> : 'Save details'}
        </button>
      </div>
    </section>
  );
}

/** Notes only the shop team sees: "customer wants delivery after 6pm", "refund issued on 12 Dec"… */
function NotesEditor({ order }) {
  const { updateOrder } = useAdmin();
  const { toast } = useStore();
  const [text, setText] = useState(order.adminNotes ?? '');
  const [busy, setBusy] = useState(false);
  const dirty = text.trim() !== (order.adminNotes ?? '');

  const save = async () => {
    setBusy(true);
    try {
      await updateOrder(order.id, { adminNotes: text.trim() });
      toast('Note saved');
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h4 className="h4-row">
        <span>
          <Lock size={12} /> Private notes
        </span>
        <small className="muted">Only admins see these</small>
      </h4>
      <textarea
        className="notes-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={2000}
        placeholder="e.g. Customer asked for delivery after 6 pm"
      />
      {dirty && (
        <div className="edit-actions">
          <button className="btn btn--dark btn--sm" onClick={save} disabled={busy}>
            {busy ? <span className="spinner" /> : 'Save note'}
          </button>
        </div>
      )}
    </section>
  );
}
