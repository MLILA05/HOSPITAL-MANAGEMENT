import { writeAudit } from './audit.js';

export class ReservationConflict extends Error {}

export const reservationType = 'medicine_reservation';
const holdDuration = 30 * 60 * 1000;

export async function reserveMedicine(db, session, { key, visit, prescription, quantity, actor, date }) {
  const { appointments, stockMovements, medicineBatches, auditLogs } = db;
  const identity = { _id: key, type: reservationType, visitId: visit._id, prescriptionId: prescription._id, quantity };
  const previous = await stockMovements.findOne(identity, { session, projection: { status: 1 } });
  if (previous?.status === 'held') return;
  if (previous) throw new ReservationConflict('This reservation was already completed or released. Open a new reservation form.');
  if (prescription.status !== 'issued' || prescription.reservationId ||
      quantity > prescription.quantity - prescription.dispensedQuantity) {
    throw new ReservationConflict('Enter a quantity within the remaining prescription and complete or release any existing reservation first.');
  }
  const now = new Date();
  const batches = medicineBatches.find({
    medicineId: prescription.medicineId, expiresOn: { $gte: date }, quantity: { $gt: 0 },
  }, { session }).sort({ expiresOn: 1, batchKey: 1 });
  let needed = quantity;
  const allocations = [];
  try {
    for await (const batch of batches) {
      const take = Math.min(needed, batch.quantity);
      const saved = await medicineBatches.updateOne({ _id: batch._id, quantity: { $gte: take } }, {
        $inc: { quantity: -take }, $set: { updatedAt: now },
      }, { session });
      if (!saved.modifiedCount) throw new ReservationConflict('Stock changed. Review the available quantity and try again.');
      allocations.push({
        batchId: batch._id, batchNumber: batch.batchNumber, batchKey: batch.batchKey, expiresOn: batch.expiresOn, quantity: take,
      });
      needed -= take;
      if (!needed) break;
    }
  } finally {
    await batches.close();
  }
  if (needed) throw new ReservationConflict('There is insufficient unexpired stock. Confirm a smaller quantity if the patient agrees.');
  const firstExpiry = new Date(allocations[0].expiresOn + 'T00:00:00+03:00').valueOf() + 86400000;
  const updated = await appointments.updateOne({
    _id: visit._id, 'visit.prescriptions': { $elemMatch: {
      _id: prescription._id, status: 'issued', reservationId: { $exists: false },
    } },
  }, { $set: { 'visit.prescriptions.$.reservationId': key } }, { session });
  if (!updated.modifiedCount) throw new ReservationConflict('The prescription changed. Refresh it and try again.');
  await stockMovements.insertOne({
    ...identity, medicineId: prescription.medicineId, medicineName: prescription.medicineName, strength: prescription.strength,
    unitPriceMinor: prescription.priceMinor, status: 'held', allocations, createdAt: now,
    expiresAt: new Date(Math.min(now.valueOf() + holdDuration, firstExpiry)), recordedBy: actor._id,
  }, { session });
  await writeAudit(auditLogs, actor, 'pharmacy.reserved', key, session);
}

export async function releaseReservation(db, session, filter, actor, { expiredOnly = false } = {}) {
  const { stockMovements, invoices, medicineBatches, appointments, auditLogs } = db;
  const now = new Date();
  const hold = await stockMovements.findOne({
    ...filter, type: reservationType, status: 'held', ...(expiredOnly ? { expiresAt: { $lte: now } } : {}),
  }, { session });
  if (!hold) return false;
  const invoice = await invoices.findOne({ _id: hold._id, medicineReservationId: hold._id }, { session });
  if (invoice && (invoice.status !== 'unpaid' || invoice.paidMinor !== 0)) return false;
  if (invoice) {
    await invoices.updateOne({ _id: invoice._id }, { $set: { status: 'cancelled', updatedAt: now } }, { session });
  }
  await stockMovements.updateOne({ _id: hold._id }, {
    $set: { status: 'released', releasedAt: now, releaseReason: expiredOnly ? 'expired' : 'cancelled' },
  }, { session });
  for (const batch of hold.allocations) {
    const restored = await medicineBatches.updateOne({ _id: batch.batchId, medicineId: hold.medicineId }, {
      $inc: { quantity: batch.quantity }, $set: { updatedAt: now },
    }, { session });
    if (!restored.modifiedCount) throw new ReservationConflict('A reserved batch is missing. Ask Pharmacy to review the stock record.');
  }
  await appointments.updateOne({ _id: hold.visitId, 'visit.prescriptions': {
    $elemMatch: { _id: hold.prescriptionId, reservationId: hold._id },
  } }, { $unset: { 'visit.prescriptions.$.reservationId': '' } }, { session });
  await writeAudit(auditLogs, actor, 'pharmacy.released', hold._id, session);
  return true;
}

export async function releaseExpiredReservations(db, filter) {
  const due = await db.stockMovements.aggregate([
    { $match: { ...filter, type: reservationType, status: 'held', expiresAt: { $lte: new Date() } } },
    { $lookup: { from: 'invoices', localField: '_id', foreignField: '_id', as: 'invoice' } },
    { $match: { 'invoice.status': { $ne: 'paid' } } },
    { $project: { _id: 1 } },
  ]).toArray();
  for (const { _id } of due) {
    await db.client.withSession(session => session.withTransaction(() =>
      releaseReservation(db, session, { _id }, null, { expiredOnly: true })));
  }
}

export async function handOverReservation(db, session, { key, visit, prescription, actor, date }) {
  const { stockMovements, invoices, appointments, auditLogs } = db;
  const hold = await stockMovements.findOne({
    _id: key, type: reservationType, visitId: visit._id, prescriptionId: prescription._id,
  }, { session });
  if (hold?.status === 'dispensed') return;
  if (!hold || hold.status !== 'held' || !prescription.reservationId?.equals(key)) {
    throw new ReservationConflict('This medicine reservation is no longer available.');
  }
  const invoice = await invoices.findOne({ _id: key, medicineReservationId: key, status: 'paid' }, { session });
  if (!invoice) throw new ReservationConflict('Billing must settle the reservation invoice before handover.');
  if (hold.allocations.some(batch => batch.expiresOn < date)) {
    throw new ReservationConflict('A paid reserved batch has expired. Keep the payment on record and refer this to Pharmacy and Billing for resolution.');
  }
  const now = new Date();
  const total = prescription.dispensedQuantity + hold.quantity;
  const saved = await appointments.updateOne({
    _id: visit._id, 'visit.prescriptions': { $elemMatch: { _id: prescription._id, reservationId: key, status: 'issued' } },
  }, {
    $set: { 'visit.prescriptions.$.dispensedQuantity': total, 'visit.prescriptions.$.lastDispensedAt': now,
      'visit.prescriptions.$.status': total === prescription.quantity ? 'dispensed' : 'issued' },
    $unset: { 'visit.prescriptions.$.reservationId': '' },
  }, { session });
  if (!saved.modifiedCount) throw new ReservationConflict('The prescription changed. Refresh it and try again.');
  for (const batch of hold.allocations) {
    await stockMovements.insertOne({
      ...batch, type: 'dispense', visitId: visit._id, prescriptionId: prescription._id, reservationId: key,
      medicineId: hold.medicineId, unitPriceMinor: hold.unitPriceMinor, recordedBy: actor._id, staffName: actor.name, createdAt: now,
    }, { session });
  }
  await stockMovements.updateOne({ _id: key }, { $set: { status: 'dispensed', dispensedAt: now } }, { session });
  await writeAudit(auditLogs, actor, 'pharmacy.dispense', key, session);
}
