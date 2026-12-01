import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Building2, CreditCard, Database, Globe, Mail, Megaphone, PauseCircle, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatPrice } from '../data/products';
import { PageHead } from './Dashboard';
import { useAdmin } from './data';

/** Admin → Settings: everything about the shop that used to need a code change. */
export default function Settings() {
  const { getSettings, saveSettings } = useAdmin();
  const { toast } = useStore();
  const [saved, setSaved] = useState(null); // last saved settings
  const [form, setForm] = useState(null);
  const [integrations, setIntegrations] = useState(null);
  const [error, setError] = useState({ field: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    getSettings()
      .then(({ settings, integrations }) => {
        setSaved(settings);
        setForm(settings);
        setIntegrations(integrations);
      })
      .catch((err) => setLoadError(err.message));
  }, [getSettings]);

  const dirty = useMemo(() => form && saved && JSON.stringify(form) !== JSON.stringify(saved), [form, saved]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (loadError) return <p className="form-error">{loadError}</p>;
  if (!form) {
    return (
      <div className="admin-spinner">
        <span className="spinner" />
      </div>
    );
  }

  const set = (section, key) => (e) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((f) => (key ? { ...f, [section]: { ...f[section], [key]: v } } : { ...f, [section]: v }));
    if (error.field === (key ? `${section}.${key}` : section)) setError({ field: '', message: '' });
  };

  const save = async (e) => {
    e?.preventDefault();
    setBusy(true);
    setError({ field: '', message: '' });
    try {
      const res = await saveSettings(form);
      setSaved(res.settings);
      setForm(res.settings);
      setIntegrations(res.integrations);
      toast('Settings saved. The store is updated.');
    } catch (err) {
      setError({ field: err.field ?? '', message: err.message });
      toast(err.message);
      // Bring the field with the problem into view.
      if (err.field) document.querySelector(`[name="${err.field}"]`)?.focus();
    } finally {
      setBusy(false);
    }
  };

  const field = (section, key, label, props = {}) => {
    const name = key ? `${section}.${key}` : section;
    const value = key ? form[section][key] : form[section];
    return (
      <label className={`field ${error.field === name ? 'has-error' : ''} ${props.wide ? 'field--wide' : ''}`}>
        <input name={name} value={value ?? ''} onChange={set(section, key)} placeholder=" " {...props} wide={undefined} />
        <span className="field__label">{label}</span>
        {error.field === name && <small className="field__error">{error.message}</small>}
      </label>
    );
  };
  const rupees = { inputMode: 'numeric', pattern: '[0-9]*' };

  return (
    <form onSubmit={save} className="settings" noValidate>
      <PageHead title="Settings" />

      <Integrations info={integrations} />

      <div className="settings__grid">
        <section className={`panel settings__card ${form.orders.paused ? 'is-alert' : ''}`}>
          <h3 className="panel__title">
            <PauseCircle size={16} /> Taking orders
          </h3>
          <Switch
            name="orders.paused"
            checked={!form.orders.paused}
            onChange={(on) => setForm((f) => ({ ...f, orders: { ...f.orders, paused: !on } }))}
            label={form.orders.paused ? 'Orders are paused' : 'The store is open for orders'}
            hint={
              form.orders.paused
                ? 'Shoppers can browse and fill their bag, but checkout is closed.'
                : 'Turn off for holidays or stock-taking. Browsing still works.'
            }
          />
          {form.orders.paused && field('orders', 'message', 'Message shown at checkout', { maxLength: 300 })}
        </section>

        <section className="panel settings__card">
          <h3 className="panel__title">
            <Megaphone size={16} /> Announcement bar
          </h3>
          <Switch
            name="announcement.enabled"
            checked={form.announcement.enabled}
            onChange={(on) => setForm((f) => ({ ...f, announcement: { ...f.announcement, enabled: on } }))}
            label={form.announcement.enabled ? 'Showing across the top of the store' : 'Hidden'}
            hint="Sales, festive offers, delivery delays…"
          />
          {field('announcement', 'text', 'Message (e.g. Diwali sale: 15% off with DIWALI15)', { maxLength: 160 })}
          {field('announcement', 'link', 'Link when clicked (optional, e.g. /shop/seating)', { maxLength: 300 })}
          {form.announcement.text.trim() && (
            <div className={`announce-preview ${form.announcement.enabled ? '' : 'is-off'}`} aria-label="Preview">
              <span>{form.announcement.text}</span>
              {form.announcement.link && <ArrowRight size={13} />}
            </div>
          )}
        </section>

        <section className="panel settings__card">
          <h3 className="panel__title">
            <Truck size={16} /> Shipping & payment rules
          </h3>
          <div className="settings__fields">
            {field('shipping', 'freeShippingAt', 'Free Ground delivery over (₹)', rupees)}
            {field('shipping', 'air', 'Air delivery price (₹)', rupees)}
            {field('shipping', 'express', 'Express delivery price (₹)', rupees)}
            {field('codLimit', null, 'Pay on delivery up to (₹)', rupees)}
          </div>
          <p className="muted small">
            Now: Ground is free over {formatPrice(Number(form.shipping.freeShippingAt) || 0)}, Air costs{' '}
            {formatPrice(Number(form.shipping.air) || 0)}, Express {formatPrice(Number(form.shipping.express) || 0)}. Pay on delivery
            for orders up to {formatPrice(Number(form.codLimit) || 0)}. GST stays at 18%.
          </p>
        </section>

        <section className="panel settings__card">
          <h3 className="panel__title">
            <Building2 size={16} /> Business details
          </h3>
          <p className="muted small settings__hint">Printed on invoices and shown in customer emails.</p>
          <div className="settings__fields">
            {field('business', 'name', 'Registered business name', { wide: true, maxLength: 120 })}
            {field('business', 'phone', 'Phone', { type: 'tel', maxLength: 30 })}
            {field('business', 'email', 'Email', { type: 'email', maxLength: 160 })}
            {field('business', 'address', 'Address', { wide: true, maxLength: 300 })}
            {field('business', 'state', 'State (sets CGST/SGST or IGST)', { maxLength: 60 })}
            {field('business', 'gstin', 'GSTIN (optional)', { maxLength: 15, style: { textTransform: 'uppercase' } })}
          </div>
        </section>
      </div>

      <AnimatePresence>
        {dirty && (
          <motion.div
            className="save-bar"
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            <span>You have unsaved changes</span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => (setForm(saved), setError({ field: '', message: '' }))}>
              Discard
            </button>
            <button className="btn btn--accent btn--sm" disabled={busy}>
              {busy ? <span className="spinner" /> : 'Save changes'}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </form>
  );
}

function Switch({ name, checked, onChange, label, hint }) {
  return (
    <label className="switch">
      <input type="checkbox" name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch__track" aria-hidden />
      <span className="switch__text">
        <strong>{label}</strong>
        {hint && <small className="muted">{hint}</small>}
      </span>
    </label>
  );
}

/** Which outside services are on. Secrets live in Render → Environment, so this only reports and explains. */
function Integrations({ info }) {
  if (!info) return null;
  const { email, payments, database, siteUrl } = info;
  const cards = [
    {
      icon: Mail,
      title: 'Email',
      on: email.on,
      status: email.on ? `Sending from ${email.from}` : 'Off: no confirmations or reset emails are sent',
      help: email.on ? null : 'Add RESEND_API_KEY and MAIL_FROM in Render → Environment.',
    },
    {
      icon: CreditCard,
      title: 'Online payments',
      on: payments.on,
      warn: payments.on && payments.mode === 'test',
      status: !payments.on
        ? 'Off: UPI/Card orders are recorded but not charged'
        : `Razorpay ${payments.mode === 'live' ? 'live mode: real money' : 'test mode: no real money'}${payments.webhook ? ' · webhook on' : ' · no webhook'}`,
      help: payments.on ? null : 'Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Render → Environment.',
    },
    { icon: Database, title: 'Database', on: database === 'Turso', status: database === 'Turso' ? 'Turso (hosted, kept safe)' : 'Local file' },
    { icon: Globe, title: 'Site address', on: !!siteUrl, status: siteUrl ?? 'Detected from each visit' },
  ];
  return (
    <div className="integrations">
      {cards.map(({ icon: Icon, title, on, warn, status, help }) => (
        <div key={title} className={`integration ${on ? (warn ? 'is-warn' : 'is-on') : 'is-off'}`}>
          <Icon size={18} />
          <span>
            <strong>
              {title} <em>{on ? (warn ? 'Test' : 'On') : 'Off'}</em>
            </strong>
            <small>{status}</small>
            {help && <small className="muted">{help}</small>}
          </span>
        </div>
      ))}
    </div>
  );
}
