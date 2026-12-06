export const paymentMethods = Object.freeze({
  cash: 'Cash',
  mobile_money: 'Mobile money',
  card: 'Card',
  bank_transfer: 'Bank transfer',
});

export const invoiceLabels = Object.freeze({
  unpaid: 'Unpaid',
  partial: 'Partly paid',
  paid: 'Paid',
});

export const invoiceNumber = id => 'INV-' + id.toString().toUpperCase();
export const receiptNumber = id => 'RCT-' + id.toString().toUpperCase();

export function visitCharges(visit, services) {
  const billed = new Set(visit.visit.billedChargeKeys || []);
  const mapItem = (prefix, id, description, unitPriceMinor, quantity = 1) => ({
    key: prefix + ':' + id, description, unitPriceMinor, quantity,
    amountMinor: unitPriceMinor * quantity,
  });
  return [
    ...services.map(service => mapItem('service', service._id, service.name, service.priceMinor)),
    ...(visit.visit.labOrders || []).map(test => mapItem('lab', test._id, test.testName, test.priceMinor)),
    ...(visit.visit.prescriptions || []).map(rx =>
      mapItem('medicine', rx._id, rx.medicineName + ' · ' + rx.strength, rx.priceMinor, rx.quantity)),
  ].filter(item => !billed.has(item.key));
}
