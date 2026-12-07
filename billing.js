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
  cancelled: 'Cancelled',
});

export const invoiceNumber = id => 'INV-' + id.toString().toUpperCase();
export const receiptNumber = id => 'RCT-' + id.toString().toUpperCase();

export function visitCharges(visit, services, dispensations = []) {
  const billed = new Set(visit.visit.billedChargeKeys || []);
  const mapItem = (prefix, id, description, unitPriceMinor, quantity = 1) => ({
    key: prefix + ':' + id, description, unitPriceMinor, quantity,
    amountMinor: unitPriceMinor * quantity,
  });
  const prescriptions = new Map((visit.visit.prescriptions || []).map(rx => [rx._id.toString(), rx]));
  const medicineCharges = dispensations.flatMap(entry => {
    if (entry.reservationId) return [];
    const rx = prescriptions.get(entry.prescriptionId.toString());
    // Earlier releases may already have billed the full prescription.
    if (!rx || billed.has('medicine:' + rx._id)) return [];
    return [mapItem('dispense', entry._id, rx.medicineName + ' · ' + rx.strength,
      entry.unitPriceMinor ?? rx.priceMinor, entry.quantity)];
  });
  const fee = visit.visit.consultationFee;
  return [
    ...(fee ? [mapItem('consultation', visit._id, fee.name, fee.priceMinor)] : []),
    ...services.filter(service => !fee || !/^consultations?$/i.test(service.category)).map(service =>
      mapItem('service', service._id, service.name, service.priceMinor)),
    ...(visit.visit.labOrders || []).map(test => mapItem('lab', test._id, test.testName, test.priceMinor)),
    ...medicineCharges,
  ].filter(item => !billed.has(item.key));
}
