// Opens Razorpay Checkout (UPI, cards, netbanking, wallets). The script is loaded only when someone pays.

let loading = null;
function loadScript() {
  if (window.Razorpay) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = resolve;
    s.onerror = () => {
      loading = null;
      reject(new Error("Couldn't load the payment window. Check your connection and try again."));
    };
    document.body.appendChild(s);
  });
  return loading;
}

/**
 * Resolves with Razorpay's { razorpay_order_id, razorpay_payment_id, razorpay_signature } when the payment succeeds.
 * Rejects with { dismissed: true } if the shopper closes the window, or an Error if the payment fails.
 */
export async function payWithRazorpay(opts, { method } = {}) {
  await loadScript();
  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay({
      key: opts.keyId,
      order_id: opts.orderId,
      amount: opts.amount,
      currency: opts.currency,
      name: "Gany's Furniture",
      description: opts.description,
      prefill: { name: opts.name, email: opts.email, contact: opts.phone, ...(method && { method }) },
      theme: { color: '#b5562f' },
      handler: resolve,
      modal: { ondismiss: () => reject(Object.assign(new Error('Payment window closed'), { dismissed: true })), confirm_close: true },
    });
    rzp.on('payment.failed', (r) => {
      // Razorpay lets the shopper retry inside the same window, so this only logs; closing it triggers ondismiss.
      console.warn('[pay] attempt failed:', r.error?.description);
    });
    rzp.open();
  });
}
