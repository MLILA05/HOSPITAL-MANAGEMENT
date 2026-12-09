import { ObjectId } from 'mongodb';
import { writeAudit } from '../lib/audit.js';
import { can } from '../lib/roles.js';
import { pharmacyPaymentBlock } from './billing-rules.js';
import { effectiveLabPrice as effectiveMedicinePrice, parsePrice } from '../lib/laboratory.js';
import { handOverReservation, releaseExpiredReservations, releaseReservation, reserveMedicine, ReservationConflict, reservationType } from '../lib/medicine-reservations.js';
import { patientId } from '../lib/patients.js';
import { errorPage, medicinePage, pharmacyQueuePage, prescriptionPage, stockPage } from '../views/index.js';

const oid = value => /^[a-f\d]{24}$/i.test(value) ? ObjectId.createFromHexString(value) : null;
const integer = value => /^\d{1,7}$/.test(value) ? Number(value) : null;
const open = { $in: ['waiting','in_consultation'] };
const pageSize = 20;

class StockConflict extends Error {}

function pageNumber(value) {
  const number = typeof value === 'string' ? Number(value) : 1;
  return Number.isSafeInteger(number) && number >= 1 && number <= 100000 ? number : 1;
}

export function registerPharmacyRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, field, validDate, today }) {
  const manage = requirePermission('medicines.manage');
  const inventory = requirePermission('pharmacy.inventory');
  const dispense = requirePermission('pharmacy.dispense');
  const prescribe = requirePermission('prescriptions.issue');
  const seeCatalogue = requirePermission('medicines.manage', 'pharmacy.inventory');
  const missing = (req, res) => res.status(404).send(errorPage(req.context, 'Record unavailable',
    'This pharmacy record is unavailable to your account.'));
  const conflict = (req, res, message = 'Open the record again to check the latest details.') =>
    res.status(409).send(errorPage(req.context, 'Pharmacy record changed', message));

  async function showMedicines(req, res, { editing, values = {}, error, status = 200 } = {}) {
    const db = await getDatabase();
    const { medicines, medicineBatches } = db;
    const q = field(req.query.q).slice(0, 120);
    const page = pageNumber(req.query.page);
    const search = q ? new RegExp(RegExp.escape(q), 'i') : null;
    const filter = search ? { $or: [{ name: search }, { code: search }, { genericName: search }, { brandName: search }, { category: search }] } : {};
    const results = await medicines.find(filter).sort({ name: 1, _id: 1 }).skip((page - 1) * pageSize).limit(pageSize + 1).toArray();
    const rows = results.slice(0, pageSize);
    await releaseExpiredReservations(db, { medicineId: { $in: rows.map(row => row._id) } });
    const stock = await medicineBatches.aggregate([
      { $match: { medicineId: { $in: rows.map(row => row._id) }, quantity: { $gt: 0 } } },
      { $group: { _id: '$medicineId',
        available: { $sum: { $cond: [{ $gte: ['$expiresOn', today()] }, '$quantity', 0] } },
        expired: { $sum: { $cond: [{ $lt: ['$expiresOn', today()] }, '$quantity', 0] } },
      } },
    ]).toArray();
    res.status(status).send(medicinePage(req.context, {
      rows: rows.map(item => ({ ...item, currentPrice: effectiveMedicinePrice(item, today()) })), stock, q, page, editing, today: today(), values, error, hasNext: results.length > pageSize && page < 100000,
      notice: req.query.notice === 'saved' ? 'Medicine saved.' : '',
    }));
  }

  app.get('/medicines', signedIn, seeCatalogue, (req, res) => showMedicines(req, res));
  app.get('/medicines/:id/edit', signedIn, manage, async (req, res) => {
    const _id = oid(req.params.id);
    const { medicines } = await getDatabase();
    const medicine = _id && await medicines.findOne({ _id });
    if (!medicine) return missing(req, res);
    return showMedicines(req, res, { editing: _id, values: { ...medicine, currentPrice: effectiveMedicinePrice(medicine, today()) } });
  });

  async function saveMedicine(req, res) {
    const editing = req.params.id ? oid(req.params.id) : null;
    if (req.params.id && !editing) return missing(req, res);
    const values = {
      code: field(req.body.code, 24).toUpperCase(), name: field(req.body.name, 120),
      strength: field(req.body.strength, 60), dosageForm: field(req.body.dosageForm, 60),
      stockUnit: field(req.body.stockUnit, 30), price: field(req.body.price, 13),
      reorder: field(req.body.reorder, 7), active: editing ? req.body.active === 'yes' : true,
      revision: field(req.body.revision, 15), effectiveOn: field(req.body.effectiveOn, 10) || today(),
      genericName: field(req.body.genericName, 120), brandName: field(req.body.brandName, 120),
      category: field(req.body.category, 100), description: field(req.body.description, 600),
    };
    const priceMinor = parsePrice(values.price);
    const reorderLevel = integer(values.reorder);
    const fail = (error, status = 400) => showMedicines(req, res, { editing, values, error, status });
    if (!/^[A-Z0-9_-]{2,24}$/.test(values.code) || !values.name || values.name.length > 120 || !values.strength ||
        values.strength.length > 60 || !values.dosageForm || values.dosageForm.length > 60 || !values.stockUnit ||
        values.stockUnit.length > 30 || priceMinor === null || reorderLevel === null ||
        !validDate(values.effectiveOn) || values.effectiveOn < today() || values.genericName.length > 120 ||
        values.brandName.length > 120 || values.category.length > 100 || values.description.length > 600) {
      return fail('Enter the medicine details, a valid TZS price and a whole-number low-stock threshold.');
    }
    const { medicines } = await getDatabase();
    if (editing) {
      const prior = await medicines.findOne({ _id: editing }, { projection: { stockUnit: 1 } });
      if (!prior) return missing(req, res);
      if (prior.stockUnit !== values.stockUnit) {
        return fail('The stock unit is fixed once the medicine is registered. Use a separate medicine code for a different unit.');
      }
    }
    const data = { code: values.code, name: values.name, strength: values.strength, dosageForm: values.dosageForm,
      stockUnit: values.stockUnit, reorderLevel, active: values.active, updatedAt: new Date(),
      genericName: values.genericName, brandName: values.brandName, category: values.category, description: values.description,
      updatedBy: req.context.user._id };
    const entry = { priceMinor, effectiveOn: values.effectiveOn, actorId: data.updatedBy,
      actorName: req.context.user.name, recordedAt: data.updatedAt };
    try {
      if (!editing) await medicines.insertOne({ ...data, priceHistory: [entry], revision: 0, createdAt: data.updatedAt, createdBy: data.updatedBy });
      else {
        if (!/^\d{1,15}$/.test(values.revision)) return conflict(req, res);
        const previous = await medicines.findOne({ _id: editing, revision: Number(values.revision) });
        if (!previous) return conflict(req, res);
        const prior = effectiveMedicinePrice(previous, values.effectiveOn);
        if (prior !== priceMinor) {
          data.priceHistory = [...(previous.priceHistory || [{
            priceMinor: previous.priceMinor, effectiveOn: '1900-01-01', actorName: 'Legacy catalogue',
            recordedAt: previous.createdAt,
          }]), { ...entry, previousPriceMinor: prior }];
        }
        const saved = await medicines.updateOne({ _id: editing, revision: Number(values.revision) },
          { $set: data, $inc: { revision: 1 } });
        if (!saved.modifiedCount) return conflict(req, res);
      }
    } catch (error) {
      if (error.code !== 11000) throw error;
      return fail('This medicine code is already in use.', 409);
    }
    await req.audit('medicine.catalogue', editing || values.code);
    res.redirect(303, '/medicines?notice=saved');
  }

  app.post('/medicines', signedIn, manage, checkCsrf, saveMedicine);
  app.post('/medicines/:id', signedIn, manage, checkCsrf, saveMedicine);

  async function showStock(req, res, medicine, { values = {}, error, status = 200 } = {}) {
    const db = await getDatabase();
    const { medicineBatches, stockMovements } = db;
    await releaseExpiredReservations(db, { medicineId: medicine._id });
    const page = pageNumber(req.query.page);
    const [batches, movements] = await Promise.all([
      medicineBatches.find({ medicineId: medicine._id }).sort({ expiresOn: 1, batchKey: 1 })
        .skip((page - 1) * pageSize).limit(pageSize + 1).toArray(),
      stockMovements.find({ medicineId: medicine._id, type: { $in: ['receipt', 'dispense'] } })
        .sort({ createdAt: -1, _id: -1 }).limit(20).toArray(),
    ]);
    const receipts = await stockMovements.aggregate([
      { $match: { medicineId: medicine._id, type: 'receipt', batchId: { $in: batches.map(batch => batch._id) } } },
      { $group: { _id: '$batchId', quantity: { $sum: '$quantity' } } },
    ]).toArray();
    const received = new Map(receipts.map(row => [row._id.toString(), row.quantity]));
    res.status(status).send(stockPage(req.context, {
      medicine, batches: batches.slice(0, pageSize).map(batch => ({
        ...batch, quantityReceived: received.get(batch._id.toString()),
      })), movements, page, today: today(),
      hasNext: batches.length > pageSize && page < 100000,
      values, error, receiptId: values.receiptId || new ObjectId().toString(),
      notice: req.query.notice === 'received' ? 'Stock receipt recorded.' : '',
    }));
  }

  app.get('/medicines/:id/stock', signedIn, inventory, async (req, res) => {
    const _id = oid(req.params.id);
    const { medicines } = await getDatabase();
    const medicine = _id && await medicines.findOne({ _id });
    if (!medicine) return missing(req, res);
    return showStock(req, res, medicine);
  });

  app.post('/medicines/:id/stock', signedIn, inventory, checkCsrf, async (req, res) => {
    const _id = oid(req.params.id);
    const { client, medicines, medicineBatches, stockMovements, auditLogs } = await getDatabase();
    const medicine = _id && await medicines.findOne({ _id });
    if (!medicine) return missing(req, res);
    const values = {
      receiptId: field(req.body.receiptId, 24), batchNumber: field(req.body.batchNumber, 80),
      expiresOn: field(req.body.expiresOn, 10), quantity: field(req.body.quantity, 7), reference: field(req.body.reference, 120),
      supplier: field(req.body.supplier, 120), purchasePrice: field(req.body.purchasePrice, 13),
    };
    const receiptId = oid(values.receiptId);
    const quantity = integer(values.quantity);
    const purchasePriceMinor = values.purchasePrice ? parsePrice(values.purchasePrice) : null;
    const expiresOn = values.expiresOn;
    const date = today();
    const fail = (error, status = 400) => showStock(req, res, medicine, {
      values: { ...values, receiptId: receiptId?.toString() }, error, status,
    });
    if (!receiptId || !values.batchNumber || values.batchNumber.length > 80 || !validDate(expiresOn) ||
        expiresOn < date || !quantity || values.reference.length > 120 || values.supplier.length > 120 ||
        (values.purchasePrice && purchasePriceMinor === null)) {
      return fail('Enter the batch number, an unexpired date and a positive whole-number quantity.');
    }
    const actor = req.context.user;
    const batchKey = values.batchNumber.toUpperCase();
    const movementAction = 'pharmacy.receipt';
    const movementKey = receiptId;
    const exactReceipt = {
      _id: receiptId, type: 'receipt', medicineId: _id, quantity, batchKey, expiresOn,
      reference: values.reference, supplier: values.supplier, purchasePriceMinor, recordedBy: actor._id,
    };
    const repeat = () => stockMovements.findOne(exactReceipt, { projection: { _id: 1 } });
    const redirect = () => res.redirect(303, '/medicines/' + _id + '/stock?notice=received');
    try {
      await client.withSession(session => session.withTransaction(async () => {
        if (await stockMovements.findOne(exactReceipt, { session, projection: { _id: 1 } })) return;
        if (!await medicines.findOne({ _id, active: true }, { session, projection: { _id: 1 } })) {
          throw new StockConflict('Stock can only be received for active medicines.');
        }
        const now = new Date();
        const batch = await medicineBatches.findOneAndUpdate({ medicineId: _id, batchKey, expiresOn }, {
          $inc: { quantity }, $set: { updatedAt: now },
          $setOnInsert: { batchNumber: values.batchNumber, createdAt: now },
        }, { upsert: true, returnDocument: 'after', session });
        await stockMovements.insertOne({
          ...exactReceipt, batchId: batch._id, batchNumber: batch.batchNumber,
          staffName: actor.name, createdAt: now,
        }, { session });
        await writeAudit(auditLogs, actor, movementAction, movementKey, session);
      }));
    } catch (error) {
      if (error instanceof StockConflict) return fail(error.message, 409);
      if (error.code !== 11000) throw error;
      if (await repeat()) return redirect();
      return fail('This receipt was already submitted, or the batch number exists with a different expiry date. Review the stock record before trying again.', 409);
    }
    redirect();
  });

  app.post('/visits/:id/prescriptions', signedIn, prescribe, checkCsrf, async (req, res) => {
    const _id = oid(req.params.id);
    const prescriptionId = oid(field(req.body.prescriptionId, 24));
    const medicineId = oid(field(req.body.medicineId, 24));
    const quantity = integer(field(req.body.quantity, 7));
    const directions = {
      dosage: field(req.body.dosage, 100), frequency: field(req.body.frequency, 100),
      duration: field(req.body.duration, 100), instructions: field(req.body.instructions, 500),
    };
    if (!_id || !prescriptionId || !medicineId || !quantity ||
        [directions.dosage, directions.frequency, directions.duration].some(value => !value || value.length > 100) ||
        directions.instructions.length > 500) {
      return res.status(400).send(errorPage(req.context, 'Prescription details incomplete',
        'Return to the consultation and select a medicine, then enter dosage, frequency, duration and quantity.'));
    }
    const { appointments, medicines } = await getDatabase();
    const doctorId = req.context.user._id;
    const target = { _id, doctorId };
    const visit = await appointments.findOne({ ...target, 'visit.status': open }, { projection: { _id: 1 } });
    if (!visit) return missing(req, res);
    const medicine = await medicines.findOne({ _id: medicineId, active: true });
    const priceMinor = medicine ? effectiveMedicinePrice(medicine, today()) : null;
    if (priceMinor === null || !Number.isSafeInteger(priceMinor * quantity)) {
      return res.status(400).send(errorPage(req.context, 'Medicine unavailable',
        'Select an active medicine with a current price and check the quantity.'));
    }
    const saved = await appointments.updateOne({
      ...target, 'visit.status': open, 'visit.prescriptions._id': { $ne: prescriptionId },
    }, { $push: { 'visit.prescriptions': {
      _id: prescriptionId, medicineId, medicineName: medicine.name, medicineCode: medicine.code,
      strength: medicine.strength, dosageForm: medicine.dosageForm, stockUnit: medicine.stockUnit,
      priceMinor, ...directions, quantity, dispensedQuantity: 0, stockConfirmation: true,
      status: 'issued', createdAt: new Date(), createdBy: doctorId,
    } } });
    if (!saved.modifiedCount) {
      const previous = await appointments.findOne({ ...target, 'visit.prescriptions': {
        $elemMatch: { _id: prescriptionId, medicineId, quantity, ...directions },
      } }, { projection: { _id: 1 } });
      if (!previous) return conflict(req, res);
    }
    if (saved.modifiedCount) await req.audit('pharmacy.prescribed', prescriptionId);
    res.redirect(303, '/visits/' + _id + '/consultation?notice=prescribed');
  });

  app.get('/pharmacy', signedIn, dispense, async (req, res) => {
    const { appointments } = await getDatabase();
    const q = field(req.query.q).slice(0, 120);
    const page = pageNumber(req.query.page);
    const status = ['issued','dispensed'].includes(req.query.status) ? req.query.status : 'issued';
    const patient = patientId(q);
    const criteria = { 'visit.prescriptions.status': status };
    if (patient) criteria.patientId = patient;
    else if (q) criteria.patientName = new RegExp(RegExp.escape(q), 'i');
    const rows = await appointments.aggregate([
      { $match: criteria },
      { $project: { patientId: 1, patientName: 1, doctorName: 1, prescriptions: { $map: {
        input: '$visit.prescriptions', as: 'item', in: {
          _id: '$$item._id', medicineName: '$$item.medicineName', strength: '$$item.strength',
          stockUnit: '$$item.stockUnit', quantity: '$$item.quantity', dispensedQuantity: '$$item.dispensedQuantity',
          status: '$$item.status', createdAt: '$$item.createdAt',
        },
      } } } },
      { $unwind: '$prescriptions' },
      { $match: { 'prescriptions.status': status } },
      { $sort: { 'prescriptions.createdAt': -1, 'prescriptions._id': -1 } },
      { $skip: (page - 1) * pageSize }, { $limit: pageSize + 1 },
    ]).toArray();
    res.send(pharmacyQueuePage(req.context, {
      rows: rows.slice(0, pageSize), q, page, status, hasNext: rows.length > pageSize && page < 100000,
    }));
  });

  async function loadPrescription(req, session) {
    const _id = oid(req.params.visitId);
    const prescriptionId = oid(req.params.prescriptionId);
    if (!_id || !prescriptionId) return null;
    const { appointments } = await getDatabase();
    const visit = await appointments.findOne({ _id, 'visit.prescriptions._id': prescriptionId },
      { session, projection: { patientId: 1, patientName: 1, doctorName: 1, 'visit.prescriptions': 1 } });
    const prescription = visit?.visit.prescriptions.find(item => item._id.equals(prescriptionId));
    return prescription && { visit, prescription };
  }

  async function showPrescription(req, res, found, { values = {}, error, status = 200 } = {}) {
    const db = await getDatabase();
    const { medicineBatches, stockMovements, invoices } = db;
    await releaseExpiredReservations(db, { medicineId: found.prescription.medicineId });
    const { prescription, visit } = await loadPrescription(req) || found;
    const [batches, movements, reservation, invoice] = await Promise.all([
      medicineBatches.find({ medicineId: prescription.medicineId, expiresOn: { $gte: today() }, quantity: { $gt: 0 } })
        .sort({ expiresOn: 1, batchKey: 1 }).toArray(),
      stockMovements.find({ prescriptionId: prescription._id, type: 'dispense' }).sort({ createdAt: -1, _id: -1 }).toArray(),
      prescription.reservationId && stockMovements.findOne({ _id: prescription.reservationId, type: reservationType }),
      prescription.reservationId && invoices.findOne({ _id: prescription.reservationId, medicineReservationId: prescription.reservationId }),
    ]);
    const paymentBlock = prescription.status === 'issued' ? await pharmacyPaymentBlock(db, visit._id) : '';
    res.status(status).send(prescriptionPage(req.context, { visit, prescription }, { paymentBlock,
      batches, movements, values, error, reservation, invoice, batchDate: today(),
      dispenseId: values.dispenseId || new ObjectId().toString(),
      notice: ({ dispensed: 'Dispensing recorded.', reserved: 'Stock reserved. Billing can now issue the medicine invoice.',
        released: 'Reservation released and unpaid invoice cancelled, if one was issued.' })[req.query.notice],
    }));
  }

  app.get('/pharmacy/:visitId/:prescriptionId', signedIn, dispense, async (req, res) => {
    const found = await loadPrescription(req);
    if (!found) return missing(req, res);
    return showPrescription(req, res, found);
  });

  app.post('/pharmacy/:visitId/:prescriptionId/reservation', signedIn, dispense, checkCsrf, async (req, res) => {
    const found = await loadPrescription(req);
    if (!found?.prescription.stockConfirmation) return missing(req, res);
    const db = await getDatabase();
    const key = oid(field(req.body.reservationId, 24));
    const quantity = integer(field(req.body.quantity, 7));
    const { action } = req.body;
    const actor = req.context.user;
    const redirect = notice => res.redirect(303, '/pharmacy/' + found.visit._id + '/' + found.prescription._id + '?notice=' + notice);
    const fail = (error, status) => showPrescription(req, res, found, { error, status });
    if (!key || !['reserve', 'release', 'hand-over'].includes(action) || (action === 'reserve' && !quantity)) {
      return fail('Select a valid action and enter a positive whole-number quantity for a new reservation.', 400);
    }
    await releaseExpiredReservations(db, { medicineId: found.prescription.medicineId });
    try {
      await db.client.withSession(session => session.withTransaction(async () => {
        const { prescription, visit } = await loadPrescription(req, session) || {};
        if (!prescription?.stockConfirmation) throw new ReservationConflict('The prescription is unavailable.');
        if (action === 'reserve') return reserveMedicine(db, session, { key, visit, prescription, quantity, actor, date: today() });
        if (action === 'hand-over') {
          const blocked = await pharmacyPaymentBlock(db, visit._id, session);
          if (blocked) throw new ReservationConflict(blocked);
          return handOverReservation(db, session, { key, visit, prescription, actor, date: today() });
        }
        const filter = { _id: key, visitId: visit._id, prescriptionId: prescription._id };
        if (await db.stockMovements.findOne({ ...filter, type: reservationType, status: 'released' }, { session })) return;
        if (!await releaseReservation(db, session, filter, actor)) {
          throw new ReservationConflict('Only an unpaid reservation can be released.');
        }
      }));
    } catch (error) {
      if (error instanceof ReservationConflict) return fail(error.message, 409);
      if (error.code === 11000) return fail('This form was already used. Refresh the prescription and try again.', 409);
      throw error;
    }
    return redirect({ reserve: 'reserved', release: 'released', 'hand-over': 'dispensed' }[action]);
  });

  app.post('/pharmacy/:visitId/:prescriptionId', signedIn, dispense, checkCsrf, async (req, res) => {
    const found = await loadPrescription(req);
    if (!found) return missing(req, res);
    const { visit, prescription } = found;
    if (prescription.stockConfirmation) return showPrescription(req, res, found, {
      error: 'Reserve the stock and settle the medicine invoice before recording handover.', status: 409,
    });
    const values = {
      dispenseId: field(req.body.dispenseId, 24), batchId: field(req.body.batchId, 24), quantity: field(req.body.quantity, 7),
    };
    const dispenseId = oid(values.dispenseId);
    const batchId = oid(values.batchId);
    const quantity = integer(values.quantity);
    const fail = async (error, status = 400) => {
      const latest = await loadPrescription(req);
      if (!latest) return missing(req, res);
      return showPrescription(req, res, latest, {
        values: { ...values, dispenseId: dispenseId?.toString() }, error, status,
      });
    };
    if (!dispenseId || !batchId || !quantity) return fail('Select an unexpired batch and enter a positive whole-number quantity.');
    const db = await getDatabase();
    const { client, appointments, medicineBatches, stockMovements, auditLogs } = db;
    const actor = req.context.user;
    const movementAction = 'pharmacy.dispense';
    const movementKey = dispenseId;
    const movement = { _id: dispenseId, type: 'dispense', visitId: visit._id,
      prescriptionId: prescription._id, medicineId: prescription.medicineId, batchId, quantity, recordedBy: actor._id };
    const redirect = () => res.redirect(303, '/pharmacy/' + visit._id + '/' + prescription._id + '?notice=dispensed');
    try {
      await client.withSession(session => session.withTransaction(async () => {
        if (await stockMovements.findOne(movement, { session, projection: { _id: 1 } })) return;
        const blocked = await pharmacyPaymentBlock(db, visit._id, session);
        if (blocked) throw new StockConflict(blocked);
        const latest = (await loadPrescription(req, session))?.prescription;
        if (!latest || latest.status !== 'issued' || quantity > latest.quantity - latest.dispensedQuantity) {
          throw new StockConflict('The quantity exceeds the amount remaining on this prescription.');
        }
        const now = new Date();
        const batch = await medicineBatches.findOneAndUpdate({
          _id: batchId, medicineId: prescription.medicineId, expiresOn: { $gte: today() }, quantity: { $gte: quantity },
        }, { $inc: { quantity: -quantity }, $set: { updatedAt: now } }, { session, returnDocument: 'after' });
        if (!batch) throw new StockConflict('The selected batch has expired or has insufficient stock.');
        const total = latest.dispensedQuantity + quantity;
        const saved = await appointments.updateOne({
          _id: visit._id, 'visit.prescriptions': { $elemMatch: {
            _id: prescription._id, status: 'issued', dispensedQuantity: latest.dispensedQuantity,
          } },
        }, { $set: { 'visit.prescriptions.$.dispensedQuantity': total, 'visit.prescriptions.$.lastDispensedAt': now,
          'visit.prescriptions.$.status': total === latest.quantity ? 'dispensed' : 'issued' } }, { session });
        if (!saved.modifiedCount) throw new StockConflict('This prescription changed. Review the remaining quantity.');
        await stockMovements.insertOne({
          ...movement, unitPriceMinor: latest.priceMinor, batchNumber: batch.batchNumber, batchKey: batch.batchKey, expiresOn: batch.expiresOn,
          staffName: actor.name, createdAt: now,
        }, { session });
        await writeAudit(auditLogs, actor, movementAction, movementKey, session);
      }));
    } catch (error) {
      if (error instanceof StockConflict) return fail(error.message, 409);
      if (error.code !== 11000) throw error;
      if (await stockMovements.findOne(movement, { projection: { _id: 1 } })) return redirect();
      return fail('This form was already used. Open the prescription again before recording more stock.', 409);
    }
    redirect();
  });
}
