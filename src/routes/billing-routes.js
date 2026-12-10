import { ObjectId } from 'mongodb';
import { writeAudit } from '../lib/audit.js';
import { effectiveLabPrice as effectiveServicePrice, parsePrice } from '../lib/laboratory.js';
import { invoiceLabels, paymentMethods, visitCharges } from '../lib/billing.js';
import { patientRecordSearch } from '../lib/patients.js';
import { releaseExpiredReservations, reservationType } from '../lib/medicine-reservations.js';
import { billingInvoicePage, billingListPage, billingVisitPage, errorPage, receiptPage, serviceCataloguePage } from '../views/index.js';

const id = value => /^[a-f\d]{24}$/i.test(value) ? ObjectId.createFromHexString(value) : null;
const visitStatus = { $in: ['waiting','in_consultation','closed'] };
const pageSize = 20;
const billableVisit = {
  patientId: 1, patientNumber: 1, legacyPatientNumber: 1, patientName: 1, doctorName: 1, date: 1, kind: 1,
  'visit.status': 1, 'visit.openedAt': 1, 'visit.billedChargeKeys': 1, 'visit.consultationFee': 1,
  'visit.labOrders._id': 1, 'visit.labOrders.testName': 1, 'visit.labOrders.priceMinor': 1,
  'visit.prescriptions._id': 1, 'visit.prescriptions.medicineName': 1, 'visit.prescriptions.strength': 1,
  'visit.prescriptions.priceMinor': 1, 'visit.prescriptions.quantity': 1,
};

class BillingConflict extends Error {}

function pageNumber(value) {
  const number = typeof value === 'string' ? Number(value) : 1;
  return Number.isSafeInteger(number) && number >= 1 && number <= 100000 ? number : 1;
}

export function registerBillingRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, field, validDate, today }) {
  const manageServices = requirePermission('services.manage');
  const billing = requirePermission('billing.manage');
  const receive = requirePermission('payments.receive');
  const unavailable = (req, res) => res.status(404).send(errorPage(req.context, 'Billing record unavailable',
    'This billing record could not be found.'));
  const conflict = (req, res, message = 'Open the record again to review its current details.') =>
    res.status(409).send(errorPage(req.context, 'Billing record changed', message));

  async function showServices(req, res, { editing, values = {}, error, status = 200 } = {}) {
    const { billingServices, departments } = await getDatabase();
    const q = field(req.query.q).slice(0, 120);
    const page = pageNumber(req.query.page);
    const pattern = q ? new RegExp(RegExp.escape(q), 'i') : null;
    const criteria = pattern ? { $or: [{ code: pattern }, { name: pattern }, { category: pattern }] } : {};
    const results = await billingServices.find(criteria).sort({ category: 1, name: 1, _id: 1 })
      .skip((page - 1) * pageSize).limit(pageSize + 1).toArray();
    res.status(status).send(serviceCataloguePage(req.context, {
      editing, values, error, q, page, today: today(),
      units: await departments.find({}, { projection: { name: 1, active: 1 } }).sort({ name: 1 }).toArray(),
      rows: results.slice(0, pageSize).map(item => ({ ...item, currentPrice: effectiveServicePrice(item, today()) })),
      hasNext: results.length > pageSize && page < 100000,
      notice: req.query.notice === 'saved' ? 'Service saved.' : '',
    }));
  }

  app.get('/services', signedIn, manageServices, (req, res) => showServices(req, res));
  app.get('/services/:id/edit', signedIn, manageServices, async (req, res) => {
    const _id = id(req.params.id);
    const { billingServices } = await getDatabase();
    const service = _id && await billingServices.findOne({ _id });
    if (!service) return unavailable(req, res);
    return showServices(req, res, { editing: _id, values: { ...service, departmentId: service.departmentId?.toString(), currentPrice: effectiveServicePrice(service, today()) } });
  });

  async function saveService(req, res) {
    const editing = req.params.id ? id(req.params.id) : null;
    if (req.params.id && !editing) return unavailable(req, res);
    const values = {
      name: field(req.body.name, 120), code: field(req.body.code, 24).toUpperCase(),
      category: field(req.body.category, 80), price: field(req.body.price, 13),
      description: field(req.body.description, 600), departmentId: field(req.body.departmentId, 24),
      effectiveOn: field(req.body.effectiveOn, 10) || today(),
      revision: field(req.body.revision, 15), active: editing ? req.body.active === 'yes' : true,
    };
    const priceMinor = parsePrice(values.price);
    const fail = (error, status = 400) => showServices(req, res, { editing, values, error, status });
    if (!values.name || values.name.length > 120 || !/^[A-Z0-9_-]{2,24}$/.test(values.code) ||
        !values.category || values.category.length > 80 || priceMinor === null || values.description.length > 600 ||
        !validDate(values.effectiveOn) || values.effectiveOn < today() || (values.departmentId && !id(values.departmentId))) {
      return fail('Enter a service name, code, category and valid price in TZS.');
    }
    const { billingServices, departments } = await getDatabase();
    const prior = editing && await billingServices.findOne({ _id: editing, revision: Number(values.revision) });
    if (editing && (!/^\d{1,15}$/.test(values.revision) || !prior)) return conflict(req, res);
    const departmentId = id(values.departmentId);
    if (departmentId && !departmentId.equals(prior?.departmentId) &&
        !await departments.findOne({ _id: departmentId, active: { $ne: false } })) {
      return fail('Choose an active department.');
    }
    const now = new Date();
    const actor = req.context.user;
    const row = { name: values.name, code: values.code, category: values.category, description: values.description,
      departmentId, active: values.active, updatedAt: now, updatedBy: actor._id };
    const previousPriceMinor = prior ? effectiveServicePrice(prior, values.effectiveOn) : null;
    const entry = { priceMinor, previousPriceMinor, effectiveOn: values.effectiveOn,
      actorId: actor._id, actorName: actor.name, recordedAt: now };
    try {
      if (!editing) await billingServices.insertOne({ ...row, priceHistory: [entry], revision: 0, createdAt: now, createdBy: actor._id });
      else {
        if (previousPriceMinor !== priceMinor) row.priceHistory = [...(prior.priceHistory || [{
          priceMinor: prior.priceMinor, actorName: 'Legacy catalogue', effectiveOn: '1900-01-01',
        }]), entry];
        const result = await billingServices.updateOne({ _id: editing, revision: prior.revision },
          { $set: row, $inc: { revision: 1 } });
        if (!result.modifiedCount) return conflict(req, res);
      }
    } catch (error) {
      if (error.code !== 11000) throw error;
      return fail('This service code is already in use.', 409);
    }
    await req.audit('billing.service', editing || values.code);
    res.redirect(303, '/services?notice=saved');
  }

  app.post('/services', signedIn, manageServices, checkCsrf, saveService);
  app.post('/services/:id', signedIn, manageServices, checkCsrf, saveService);

  app.get('/billing', signedIn, billing, async (req, res) => {
    const db = await getDatabase();
    const { appointments, invoices } = db;
    const q = field(req.query.q).slice(0, 120);
    const status = Object.hasOwn(invoiceLabels, req.query.status) ? req.query.status : '';
    const page = pageNumber(req.query.page);
    const mode = req.query.mode === 'visits' ? 'visits' : 'invoices';
    if (mode === 'invoices') await releaseExpiredReservations(db, { invoiceIssuedAt: { $exists: true } });
    const invoiceMatch = /^INV-([a-f\d]{24})$/i.exec(q);
    const filter = invoiceMatch && mode === 'invoices' ? { _id: id(invoiceMatch[1]) } : patientRecordSearch(q);
    const rows = mode === 'visits'
      ? await appointments.find({ ...filter, 'visit.status': visitStatus }, {
        projection: { patientId: 1, patientNumber: 1, legacyPatientNumber: 1, patientName: 1, doctorName: 1, 'visit.openedAt': 1, 'visit.status': 1 },
      }).sort({ 'visit.openedAt': -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize + 1).toArray()
      : await invoices.find({ ...filter, ...(status ? { status } : {}) }, { projection: { items: 0, chargeKeys: 0 } })
        .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize + 1).toArray();
    res.send(billingListPage(req.context, {
      rows: rows.slice(0, pageSize), q, status, page, mode, hasNext: rows.length > pageSize && page < 100000,
    }));
  });

  function pricedServices(items) {
    const date = today();
    return items.map(item => ({ ...item, priceMinor: effectiveServicePrice(item, date) }))
      .filter(item => item.priceMinor !== null);
  }

  async function showVisit(req, res, _id, { invoiceId, error, status = 200 } = {}) {
    const db = await getDatabase();
    const { appointments, invoices, billingServices, stockMovements } = db;
    const visit = _id && await appointments.findOne({ _id, 'visit.status': visitStatus }, { projection: billableVisit });
    if (!visit) return unavailable(req, res);
    await releaseExpiredReservations(db, { visitId: _id });
    const [services, issued, dispensations, reservations] = await Promise.all([
      billingServices.find({ active: true }).sort({ category: 1, name: 1 }).toArray(),
      invoices.find({ visitId: _id }, { projection: { items: 0, chargeKeys: 0 } }).sort({ createdAt: -1, _id: -1 }).toArray(),
      stockMovements.find({ visitId: _id, type: 'dispense' }).sort({ createdAt: 1, _id: 1 }).toArray(),
      stockMovements.find({ visitId: _id, type: reservationType, status: 'held', invoiceIssuedAt: { $exists: false } })
        .sort({ expiresAt: 1, _id: 1 }).toArray(),
    ]);
    res.status(status).send(billingVisitPage(req.context, {
      visit, charges: visitCharges(visit, pricedServices(services), dispensations), issued, reservations, error,
      invoiceId: invoiceId || new ObjectId().toString(),
    }));
  }

  app.get('/billing/visits/:id', signedIn, billing, (req, res) => showVisit(req, res, id(req.params.id)));

  app.post('/billing/visits/:id/medicine/:reservationId', signedIn, billing, checkCsrf, async (req, res) => {
    const visitId = id(req.params.id);
    const key = id(req.params.reservationId);
    if (!visitId || !key) return unavailable(req, res);
    const db = await getDatabase();
    const { client, appointments, invoices, stockMovements, auditLogs } = db;
    const actor = req.context.user;
    try {
      await client.withSession(session => session.withTransaction(async () => {
        if (await invoices.findOne({ _id: key, visitId, medicineReservationId: key, status: { $ne: 'cancelled' } }, { session })) return;
        const now = new Date();
        const hold = await stockMovements.findOneAndUpdate({
          _id: key, visitId, type: reservationType, status: 'held', expiresAt: { $gt: now }, invoiceIssuedAt: { $exists: false },
        }, { $set: { invoiceIssuedAt: now } }, { session });
        const visit = hold && await appointments.findOne({ _id: visitId, 'visit.status': visitStatus,
          'visit.prescriptions': { $elemMatch: { _id: hold.prescriptionId, reservationId: key } },
        }, { session, projection: { patientId: 1, patientNumber: 1, legacyPatientNumber: 1, patientName: 1 } });
        if (!visit) throw new BillingConflict('This reservation has expired or is unavailable. Ask Pharmacy to confirm the stock again.');
        const totalMinor = hold.quantity * hold.unitPriceMinor;
        if (!Number.isSafeInteger(totalMinor) || totalMinor < 0 || totalMinor > 999999999999) {
          throw new BillingConflict('The medicine charge is too large. Ask Pharmacy to release it and confirm a smaller quantity.');
        }
        const item = { key: 'reservation:' + key, description: hold.medicineName + ' · ' + hold.strength,
          unitPriceMinor: hold.unitPriceMinor, quantity: hold.quantity, amountMinor: totalMinor };
        await invoices.insertOne({
          _id: key, visitId, medicineReservationId: key, reservationExpiresAt: hold.expiresAt,
          patientId: visit.patientId, patientNumber: visit.patientNumber, legacyPatientNumber: visit.legacyPatientNumber, patientName: visit.patientName, chargeKeys: [item.key], items: [item],
          totalMinor, paidMinor: 0, status: totalMinor ? 'unpaid' : 'paid',
          createdAt: now, createdBy: actor._id, createdByName: actor.name,
        }, { session });
        await writeAudit(auditLogs, actor, 'billing.invoice', key, session);
      }));
    } catch (error) {
      if (!(error instanceof BillingConflict)) throw error;
      return showVisit(req, res, visitId, { error: error.message, status: 409 });
    }
    return res.redirect(303, '/billing/invoices/' + key + '?notice=issued');
  });

  app.post('/billing/visits/:id', signedIn, billing, checkCsrf, async (req, res) => {
    const _id = id(req.params.id);
    if (!_id) return unavailable(req, res);
    const invoiceId = id(field(req.body.invoiceId, 24));
    const supplied = typeof req.body.charges === 'string' ? [req.body.charges] : req.body.charges;
    const requestedChargeKeys = Array.isArray(supplied) ? [...new Set(supplied)].sort() : [];
    const fail = (error, status = 400) => showVisit(req, res, _id, { invoiceId: invoiceId?.toString(), error, status });
    if (!invoiceId || requestedChargeKeys.some(key => !/^(service|lab|dispense):[a-f\d]{24}$/.test(key))) {
      return fail('Select at least one available charge.');
    }
    const { client, appointments, invoices, billingServices, stockMovements, auditLogs } = await getDatabase();
    const actor = req.context.user;
    const automatic = req.body.mode === 'automatic';
    const invoiceKey = { _id: invoiceId, visitId: _id, createdBy: actor._id, requestedChargeKeys, automatic };
    const redirect = () => res.redirect(303, '/billing/invoices/' + invoiceId + '?notice=issued');
    try {
      await client.withSession(session => session.withTransaction(async () => {
        if (await invoices.findOne(invoiceKey, { session, projection: { _id: 1 } })) return;
        const visit = await appointments.findOne({ _id, 'visit.status': visitStatus }, { session, projection: billableVisit });
        if (!visit) throw new BillingConflict('The visit is unavailable for billing.');
        const serviceIds = requestedChargeKeys.filter(key => key.startsWith('service:')).map(key => id(key.slice(8)));
        const services = await billingServices.find({ _id: { $in: serviceIds }, active: true }, { session }).toArray();
        const dispenseIds = requestedChargeKeys.filter(key => key.startsWith('dispense:')).map(key => id(key.slice(9)));
        const dispensations = await stockMovements.find({
          ...(automatic ? {} : { _id: { $in: dispenseIds } }), visitId: _id, type: 'dispense',
        }, { session }).sort({ createdAt: 1, _id: 1 }).toArray();
        const selected = new Set(requestedChargeKeys);
        const available = visitCharges(visit, pricedServices(services), dispensations);
        const items = available.filter(item => selected.has(item.key));
        if (items.length !== requestedChargeKeys.length) {
          throw new BillingConflict('One or more charges were already invoiced or are no longer available.');
        }
        const included = new Set(items.map(item => item.key));
        for (const item of available) {
          if (!included.has(item.key) && (item.key.startsWith('consultation:') ||
              (automatic && /^(lab|dispense):/.test(item.key)))) items.push(item);
        }
        if (!items.length) throw new BillingConflict('There are no available charges to invoice.');
        const chargeKeys = items.map(item => item.key).sort();
        const totalMinor = items.reduce((sum, item) => sum + item.amountMinor, 0);
        if (!Number.isSafeInteger(totalMinor) || totalMinor < 0) {
          throw new BillingConflict('The total is too large. Select fewer charges and try again.');
        }
        const claimed = await appointments.updateOne({
          _id, 'visit.status': visitStatus, 'visit.billedChargeKeys': { $nin: chargeKeys },
        }, { $addToSet: { 'visit.billedChargeKeys': { $each: chargeKeys } } }, { session });
        if (!claimed.modifiedCount) throw new BillingConflict('These charges have already been invoiced.');
        await invoices.insertOne({
          ...invoiceKey, chargeKeys, patientId: visit.patientId, patientNumber: visit.patientNumber, legacyPatientNumber: visit.legacyPatientNumber, patientName: visit.patientName, items, totalMinor, paidMinor: 0,
          status: totalMinor === 0 ? 'paid' : 'unpaid', createdAt: new Date(), createdByName: actor.name,
        }, { session });
        await writeAudit(auditLogs, actor, 'billing.invoice', invoiceId, session);
      }));
    } catch (error) {
      if (error instanceof BillingConflict) return fail(error.message, 409);
      if (error.code !== 11000) throw error;
      if (!await invoices.findOne(invoiceKey, { projection: { _id: 1 } })) {
        return fail('This invoice form was already used. Open the visit and select the remaining charges.', 409);
      }
    }
    redirect();
  });

  async function showInvoice(req, res, _id, { error, values = {}, status = 200 } = {}) {
    const db = await getDatabase();
    const { invoices, payments } = db;
    if (_id) await releaseExpiredReservations(db, { _id });
    const invoice = _id && await invoices.findOne({ _id });
    if (!invoice) return unavailable(req, res);
    const recorded = await payments.find({ invoiceId: _id }).sort({ createdAt: -1, _id: -1 }).toArray();
    res.status(status).send(billingInvoicePage(req.context, {
      invoice, recorded, error, values, paymentId: values.paymentId || new ObjectId().toString(),
      notice: req.query.notice === 'issued' ? 'Invoice issued.' : '',
    }));
  }

  app.get('/billing/invoices/:id', signedIn, billing, (req, res) => showInvoice(req, res, id(req.params.id)));

  app.post('/billing/invoices/:id/payments', signedIn, receive, checkCsrf, async (req, res) => {
    const invoiceId = id(req.params.id);
    if (!invoiceId) return unavailable(req, res);
    const values = {
      paymentId: field(req.body.paymentId, 24), amount: field(req.body.amount, 13),
      method: field(req.body.method, 20), reference: field(req.body.reference, 120),
    };
    const _id = id(values.paymentId);
    const amountMinor = parsePrice(values.amount);
    const fail = (error, status = 400) => showInvoice(req, res, invoiceId, {
      error, status, values: { ...values, paymentId: _id?.toString() },
    });
    if (!_id || !amountMinor || !Object.hasOwn(paymentMethods, values.method) ||
        values.reference.length > 120 || (values.method !== 'cash' && !values.reference)) {
      return fail('Enter a positive amount, select the payment method and provide a transaction reference for non-cash payments.');
    }
    const { client, invoices, payments, auditLogs, stockMovements } = await getDatabase();
    const actor = req.context.user;
    const paymentKey = { _id, invoiceId, amountMinor, method: values.method, reference: values.reference, receivedBy: actor._id };
    const redirect = () => res.redirect(303, '/billing/receipts/' + _id);
    try {
      await client.withSession(session => session.withTransaction(async () => {
        if (await payments.findOne(paymentKey, { session, projection: { _id: 1 } })) return;
        const invoice = await invoices.findOne({ _id: invoiceId }, { session });
        if (!invoice || !['unpaid', 'partial'].includes(invoice.status) || invoice.totalMinor - invoice.paidMinor < amountMinor) {
          throw new BillingConflict('Payment exceeds the outstanding balance.');
        }
        if (invoice.medicineReservationId) {
          const hold = await stockMovements.findOne({
            _id: invoice.medicineReservationId, type: reservationType, status: 'held', expiresAt: { $gt: new Date() },
          }, { session, projection: { _id: 1 } });
          if (!hold) throw new BillingConflict('The medicine reservation has expired. Ask Pharmacy to confirm the stock again.');
          if (amountMinor !== invoice.totalMinor - invoice.paidMinor) {
            throw new BillingConflict('Pay the medicine reservation in full so the stock can be held for collection.');
          }
        }
        const paidMinor = invoice.paidMinor + amountMinor;
        const saved = await invoices.updateOne({ _id: invoiceId, paidMinor: invoice.paidMinor }, {
          $set: { paidMinor, status: paidMinor === invoice.totalMinor ? 'paid' : 'partial', updatedAt: new Date() },
        }, { session });
        if (!saved.modifiedCount) throw new BillingConflict('The balance changed before this payment was recorded.');
        await payments.insertOne({
          ...paymentKey, ...(values.method === 'cash' ? {} : { referenceKey: values.reference.toUpperCase() }),
          paidAfterMinor: paidMinor, balanceAfterMinor: invoice.totalMinor - paidMinor,
          receivedByName: actor.name, createdAt: new Date(),
        }, { session });
        await writeAudit(auditLogs, actor, 'billing.payment', _id, session);
      }));
    } catch (error) {
      if (error instanceof BillingConflict) return fail(error.message, 409);
      if (error.code !== 11000) throw error;
      if (!await payments.findOne(paymentKey, { projection: { _id: 1 } })) {
        return fail('That payment reference or form has already been used. Review the payment history.', 409);
      }
    }
    redirect();
  });

  app.get('/billing/receipts/:id', signedIn, billing, async (req, res) => {
    const _id = id(req.params.id);
    const { invoices, payments } = await getDatabase();
    const payment = _id && await payments.findOne({ _id });
    if (!payment) return unavailable(req, res);
    const invoice = await invoices.findOne({ _id: payment.invoiceId }, { projection: { patientId: 1, patientNumber: 1, legacyPatientNumber: 1, patientName: 1 } });
    if (!invoice) return unavailable(req, res);
    res.send(receiptPage(req.context, invoice, payment));
  });
}
