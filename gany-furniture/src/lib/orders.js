/** Human label for how an order is (or isn't) paid. */
export function paymentLabel(o) {
  switch (o.paymentStatus) {
    case 'paid':
      return `${o.payment} · Paid`;
    case 'awaiting':
      return 'Awaiting payment';
    case 'failed':
      return 'Payment not completed';
    case 'cod':
      return 'Pay on delivery';
    default:
      return `${o.payment} · Not collected`;
  }
}
