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

export const formatPrice = value => (value / 100).toFixed(2);

export function publishedResult(order) {
  return order.results.findLast(result => result.publishedAt);
}
