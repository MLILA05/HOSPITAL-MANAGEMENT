export const labLabels = Object.freeze({
  requested: 'Requested',
  accepted: 'Accepted',
  collected: 'Specimen recorded',
  entered: 'Awaiting verification',
  verified: 'Verified',
  published: 'Published',
});

export function parsePrice(value) {
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, decimals = ''] = value.split('.');
  return Number(whole) * 100 + Number(decimals.padEnd(2, '0'));
}

export function formatPrice(value) {
  const minor = BigInt(value);
  return (minor / 100n).toString() + '.' + (minor % 100n).toString().padStart(2, '0');
}

export function publishedResult(order) {
  return order.results.findLast(result => result.publishedAt);
}

export function effectiveLabPrice(test, date) {
  const prices = test.priceHistory || [];
  let current = null;
  for (const price of prices) {
    if (price.effectiveOn <= date && (!current || price.effectiveOn >= current.effectiveOn)) current = price;
  }
  return current?.priceMinor ?? (prices.length ? null : test.priceMinor);
}
