import { ObjectId } from 'mongodb';
import { availableDoctors, can } from '../lib/roles.js';
import { effectiveLabPrice } from '../lib/laboratory.js';
import { availableConsultationFees } from './consultation-fees.js';
import { releaseExpiredReservations } from '../lib/medicine-reservations.js';
import { patientRecordSearch, patientSearch } from '../lib/patients.js';
import { consultationPage, errorPage, visitListPage, walkInPage } from '../views/index.js';

const visitStates = ['waiting', 'in_consultation', 'closed'];
const pageSize = 20;
const id = value => /^[a-f\d]{24}$/i.test(value) ? ObjectId.createFromHexString(value) : null;
const queueProjection = {
  patientId: 1, patientNumber: 1, legacyPatientNumber: 1, patientName: 1, doctorName: 1, date: 1, time: 1, kind: 1,
  'visit.status': 1, 'visit.openedAt': 1, 'visit.closedAt': 1, 'visit.nurse.name': 1,
};

export function registerVisitRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, field, eatNow }) {
  const canRegister = requirePermission('visits.register');
  const canRead = requirePermission('visits.register', 'consultations.record');
  const canConsult = requirePermission('consultations.record');
  const assigned = (req, _id) => ({
    _id, doctorId: req.context.user._id, 'visit.status': { $in: visitStates },
  });

  function notFound(req, res) {
    return res.status(404).send(errorPage(req.context, 'Visit unavailable', 'This visit is unavailable to your account.'));
  }

  app.get('/visits', signedIn, canRead, async (req, res) => {
    const { appointments } = await getDatabase();
    const status = visitStates.includes(req.query.status) ? req.query.status : '';
    const query = field(req.query.q).slice(0, 120);
    const requestedPage = typeof req.query.page === 'string' ? Number(req.query.page) : 1;
    const page = Number.isSafeInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100000 ? requestedPage : 1;
    const clinical = can(req.context.user, 'consultations.record');
    const reception = can(req.context.user, 'visits.register');
    const criteria = { 'visit.status': status || { $in: visitStates }, 'visit.openedAt': { $exists: true } };
    if (!reception) criteria.doctorId = req.context.user._id;
    Object.assign(criteria, patientRecordSearch(query));
    const rows = await appointments.find(criteria, { projection: { ...queueProjection, doctorId: 1 } })
      .sort({ 'visit.openedAt': -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize + 1).toArray();
    const notices = new Map([
      ['checked-in', 'Patient checked in.'], ['nurse-assigned', 'Nurse assigned to the visit.'], ['walk-in', 'Walk-in visit registered.'],
      ['already-checked-in', 'This appointment already has a visit.'],
      ['unavailable', 'Only an approved appointment for today can be checked in.'],
    ]);
    res.send(visitListPage(req.context, {
      rows: rows.slice(0, pageSize), clinical, reception, status, query, page,
      hasNext: rows.length > pageSize && page < 100000, notice: notices.get(req.query.notice),
      error: req.query.notice === 'unavailable',
    }));
  });

  app.post('/visits/check-in/:id', signedIn, canRegister, checkCsrf, async (req, res) => {
    const _id = id(req.params.id);
    if (!_id) return notFound(req, res);
    const { appointments, staff } = await getDatabase();
    const date = eatNow().slice(0, 10);
    const appointment = await appointments.findOne({ _id, kind: { $ne: 'walk_in' } });
    if (!appointment) return notFound(req, res);
    if (appointment.visit) return res.redirect(303, '/visits?notice=already-checked-in');
    if (appointment.status !== 'approved' || appointment.date !== date ||
        !await staff.findOne({ _id: appointment.doctorId, ...availableDoctors() }, { projection: { _id: 1 } })) {
      return res.redirect(303, '/visits?notice=unavailable');
    }
    const result = await appointments.updateOne({
      _id, date, status: 'approved', visit: { $exists: false },
    }, {
      $set: { visit: { status: 'waiting', openedAt: new Date(), openedBy: req.context.user._id, revision: 0 } },
    });
    if (result.modifiedCount) {
      await req.audit('visit.checked_in', _id);
      return res.redirect(303, '/visits?notice=checked-in');
    }
    const current = await appointments.findOne({ _id }, { projection: { visit: 1 } });
    res.redirect(303, '/visits?notice=' + (current?.visit ? 'already-checked-in' : 'unavailable'));
  });

  async function renderWalkIn(req, res, { values = {}, error, status = 200 } = {}) {
    const { patients, staff } = await getDatabase();
    const query = field(req.query.q).slice(0, 120);
    const selected = id(values.patientId || '');
    const projection = { name: 1, phone: 1, patientNumber: 1, legacyPatientNumber: 1 };
    const [matches, pinned, doctors] = await Promise.all([
      patients.find(patientSearch(query), { projection }).sort({ _id: -1 }).limit(30).toArray(),
      selected ? patients.findOne({ _id: selected }, { projection }) : null,
      staff.find(availableDoctors(), { projection: { name: 1 } }).sort({ name: 1 }).toArray(),
    ]);
    if (pinned && !matches.some(patient => patient._id.equals(pinned._id))) matches.unshift(pinned);
    res.status(status).send(walkInPage(req.context, {
      values, query, error, patients: matches, doctors, intake: values.intake || new ObjectId().toString(),
    }));
  }

  app.get('/visits/new', signedIn, canRegister, (req, res) => {
    const patient = id(field(req.query.patient, 24));
    return renderWalkIn(req, res, { values: patient ? { patientId: patient.toString() } : {} });
  });

  app.post('/visits', signedIn, canRegister, checkCsrf, async (req, res) => {
    const values = {
      patientId: field(req.body.patientId, 24), doctorId: field(req.body.doctorId, 24),
      reason: field(req.body.reason, 500), intake: field(req.body.intake, 24),
    };
    const patientKey = id(values.patientId);
    const doctorKey = id(values.doctorId);
    const intake = id(values.intake);
    const fail = (error, status = 400) => renderWalkIn(req, res, {
      values: { ...values, intake: intake?.toString() }, error, status,
    });
    if (!patientKey || !doctorKey || !intake || !values.reason || values.reason.length > 500) {
      return fail('Select a patient and doctor, and enter the reason for the visit.');
    }
    const { patients, staff, appointments } = await getDatabase();
    const [patient, doctor] = await Promise.all([
      patients.findOne({ _id: patientKey }, { projection: { name: 1, patientNumber: 1, legacyPatientNumber: 1 } }),
      staff.findOne({ _id: doctorKey, ...availableDoctors() }, { projection: { name: 1 } }),
    ]);
    if (!patient || !doctor) return fail('Select a registered patient and an active doctor.');
    const localTime = eatNow();
    const openedAt = new Date();
    try {
      await appointments.insertOne({
        _id: intake, kind: 'walk_in', status: 'walk_in', patientId: patientKey, doctorId: doctorKey,
        patientName: patient.name, patientNumber: patient.patientNumber, legacyPatientNumber: patient.legacyPatientNumber, doctorName: doctor.name, date: localTime.slice(0, 10), time: localTime.slice(11, 16),
        reason: values.reason, createdAt: openedAt, createdBy: req.context.user._id,
        visit: { status: 'waiting', openedAt, openedBy: req.context.user._id, revision: 0 },
      });
      await req.audit('visit.walk_in', intake);
    } catch (error) {
      if (error.code !== 11000) throw error;
      const prior = await appointments.findOne({
        _id: intake, kind: 'walk_in', createdBy: req.context.user._id, patientId: patientKey, doctorId: doctorKey,
        reason: values.reason,
      }, { projection: { _id: 1 } });
      if (!prior) return fail('This form has already been submitted. Open a new walk-in form.', 409);
    }
    res.redirect(303, '/visits?notice=walk-in');
  });

  async function feesForVisit(record, date) {
    if (record.visit.status !== 'waiting') return [];
    const db = await getDatabase();
    const legacyIds = (record.visit.billedChargeKeys || []).filter(key => key.startsWith('service:'))
      .map(key => id(key.slice(8))).filter(Boolean);
    const legacy = legacyIds.length && await db.billingServices.findOne({
      _id: { $in: legacyIds }, category: /^consultations?$/i,
    }, { projection: { _id: 1 } });
    return legacy ? [] : availableConsultationFees(db, record.doctorId, date);
  }

  async function renderConsultation(req, res, record, { status = 200, ...options } = {}) {
    const db = await getDatabase();
    const { labTests, medicines, medicineBatches } = db;
    const active = { active: true };
    const [tests, products] = record.visit.status === 'closed' ? [[], []] : await Promise.all([
      labTests.find(active, { projection: { code: 1, name: 1, priceMinor: 1, priceHistory: 1 } }).sort({ name: 1, _id: 1 }).toArray(),
      medicines.find(active, { projection: { code: 1, name: 1, strength: 1, dosageForm: 1, stockUnit: 1, genericName: 1, brandName: 1, priceMinor: 1, priceHistory: 1 } })
        .sort({ name: 1, _id: 1 }).toArray(),
    ]);
    const date = eatNow().slice(0, 10);
    const medicineIds = products.map(item => item._id);
    if (medicineIds.length) await releaseExpiredReservations(db, { medicineId: { $in: medicineIds } });
    const availability = await medicineBatches.aggregate([
      { $match: { medicineId: { $in: medicineIds }, expiresOn: { $gte: date }, quantity: { $gt: 0 } } },
      { $group: { _id: '$medicineId', quantity: { $sum: '$quantity' } } },
    ]).toArray();
    const stock = new Map(availability.map(batch => [batch._id.toString(), batch.quantity]));
    const priced = items => items.map(item => ({ ...item, priceMinor: effectiveLabPrice(item, date) }))
      .filter(item => item.priceMinor !== null);
    const fees = await feesForVisit(record, date);
    res.status(status).send(consultationPage(req.context, record, {
      ...options, fees, tests: priced(tests),
      products: priced(products).map(item => ({ ...item, available: stock.get(item._id.toString()) ?? 0 })),
      orderId: new ObjectId().toString(),
      prescriptionId: new ObjectId().toString(),
    }));
  }

  app.get('/visits/:id/consultation', signedIn, canConsult, async (req, res) => {
    const _id = id(req.params.id);
    const { appointments } = await getDatabase();
    const record = _id && await appointments.findOne(assigned(req, _id));
    if (!record) return notFound(req, res);
    const notice = new Map([['saved', 'Consultation saved.'], ['closed', 'Consultation closed.'],
      ['lab-ordered', 'Laboratory test ordered.'], ['prescribed', 'Prescription issued.']]).get(req.query.notice);
    return renderConsultation(req, res, record, { notice });
  });

  app.post('/visits/:id/consultation', signedIn, canConsult, checkCsrf, async (req, res) => {
    const _id = id(req.params.id);
    const { appointments } = await getDatabase();
    const record = _id && await appointments.findOne(assigned(req, _id));
    if (!record) return notFound(req, res);
    const conflict = () => res.status(409).send(errorPage(req.context, 'Consultation changed',
      'Open the visit again to review its current status and notes.'));
    const revision = field(req.body.revision, 15);
    if (record.visit.status === 'closed' || revision !== String(record.visit.revision)) return conflict();
    const action = req.body.action;
    const values = {
      symptoms: field(req.body.symptoms, 3000), findings: field(req.body.findings, 3000),
      diagnosis: field(req.body.diagnosis, 1500), treatmentPlan: field(req.body.treatmentPlan, 3000),
    };
    const fail = error => renderConsultation(req, res, record, { status: 400, values, error });
    if (!['save','close'].includes(action) || values.diagnosis.length > 1500 ||
        [values.symptoms, values.findings, values.treatmentPlan].some(value => value.length > 3000)) {
      return fail('Check the consultation action and the length of the notes.');
    }
    if (action === 'close' && (!values.symptoms || !values.diagnosis || !values.treatmentPlan)) {
      return fail('Record the symptoms, diagnosis and treatment plan before closing the consultation.');
    }
    const preserveBillingState = record.visit.status === 'waiting';
    let feeSnapshot;
    if (preserveBillingState) {
      const date = eatNow().slice(0, 10);
      const fees = await feesForVisit(record, date);
      if (fees.length) {
        const chosen = fees.find(fee => fee._id.toString() === req.body.feeId);
        if (!chosen) return fail('Select the applicable consultation type.');
        feeSnapshot = { ...chosen, pricedOn: date };
      }
    }
    const now = new Date();
    const changes = {
      'visit.status': action === 'close' ? 'closed' : 'in_consultation',
      'visit.startedAt': record.visit.startedAt || now,
      'visit.consultation': { ...values, recordedBy: req.context.user._id, updatedAt: now },
      ...(feeSnapshot ? { 'visit.consultationFee': feeSnapshot } : {}),
      ...(action === 'close' ? { 'visit.closedAt': now, 'visit.closedBy': req.context.user._id } : {}),
    };
    const result = await appointments.updateOne({
      ...assigned(req, _id), 'visit.status': { $in: ['waiting','in_consultation'] }, 'visit.revision': record.visit.revision,
      ...(preserveBillingState ? { 'visit.billedChargeKeys': record.visit.billedChargeKeys ?? { $exists: false } } : {}),
    }, { $set: changes, $inc: { 'visit.revision': 1 } });
    if (!result.modifiedCount) return conflict();
    await req.audit(action === 'close' ? 'consultation.closed' : 'consultation.saved', _id);
    res.redirect(303, '/visits/' + _id + '/consultation?notice=' + (action === 'close' ? 'closed' : 'saved'));
  });
}
