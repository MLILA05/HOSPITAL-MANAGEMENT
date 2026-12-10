import { ObjectId } from 'mongodb';
import { can } from '../lib/roles.js';
import { normalizePhone, patientId, patientSearch } from '../lib/patients.js';
import { errorPage, patientDirectory, patientPage, patientProfile } from '../views/index.js';

const pageSize = 20;

function requestedPage(value) {
  const page = typeof value === 'string' ? Number(value) : 1;
  return Number.isSafeInteger(page) && page >= 1 && page <= 100000 ? page : 1;
}

export function registerPatientRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, field, validDate, today }) {
  const canRegister = requirePermission('patients.register');
  const canReadDirectory = requirePermission('patients.directory');
  const canEdit = requirePermission('patients.update');
  const canReadProfile = requirePermission('patients.directory', 'patients.assigned');

  function readPatientForm(body) {
    return {
      name: field(body.name),
      dateOfBirth: field(body.dateOfBirth, 10),
      phone: field(body.phone, 25),
      sex: field(body.sex, 12),
      address: field(body.address, 200),
    };
  }

  function isValid(values) {
    return values.name.length >= 2 && values.name.length <= 120 &&
      validDate(values.dateOfBirth) && values.dateOfBirth >= '1900-01-01' && values.dateOfBirth <= today() &&
      values.phone.length <= 25 && /^\+?\d{7,15}$/.test(normalizePhone(values.phone)) &&
      ['', 'female', 'male', 'intersex', 'unknown'].includes(values.sex) && values.address.length <= 200;
  }

  function missing(req, res) {
    return res.status(404).send(errorPage(req.context, 'Patient not found', 'This patient record is unavailable to your account.'));
  }

  app.get('/patients', signedIn, canReadDirectory, async (req, res) => {
    const { patients } = await getDatabase();
    const q = field(req.query.q).slice(0, 120);
    const page = requestedPage(req.query.page);
    const rows = await patients.find(patientSearch(q), {
      projection: { name: 1, dateOfBirth: 1, phone: 1, patientNumber: 1 },
    }).sort({ _id: -1 }).skip((page - 1) * pageSize).limit(pageSize + 1).toArray();
    res.send(patientDirectory(req.context, {
      q, page, rows: rows.slice(0, pageSize), hasNext: rows.length > pageSize && page < 100000,
    }));
  });

  app.get('/patients/new', signedIn, canRegister, (req, res) => {
    res.send(patientPage(req.context, { today: today() }));
  });

  app.post('/patients', signedIn, canRegister, checkCsrf, async (req, res) => {
    const { patients, settings } = await getDatabase();
    const values = readPatientForm(req.body);
    if (!isValid(values)) {
      return res.status(400).send(patientPage(req.context, {
        values, today: today(), error: 'Check the name, date of birth, telephone number and optional demographic details.',
      }));
    }
    const sequence = await settings.findOneAndUpdate({ _id: 'patient-number-sequence' }, [
      { $set: { next: { $add: [{ $ifNull: ['$next', 99999] }, 1] } } },
    ], { upsert: true, returnDocument: 'after' });
    if (sequence.next > 999999) {
      return res.status(503).send(patientPage(req.context, {
        values, today: today(), error: 'No patient numbers remain. Contact the system administrator.',
      }));
    }
    const _id = new ObjectId();
    await patients.insertOne({
      _id, ...values, patientNumber: String(sequence.next), phone: normalizePhone(values.phone), recordVersion: 0,
      createdAt: new Date(), registeredBy: req.context.user._id,
    });
    await req.audit('patient.registered', _id);
    res.redirect(303, '/patients/' + _id + '?notice=created');
  });

  app.get('/patients/:id', signedIn, canReadProfile, async (req, res) => {
    const _id = patientId(req.params.id);
    if (!_id) return missing(req, res);
    const { user } = req.context;
    const { patients, appointments } = await getDatabase();
    const viewDirectory = can(user, 'patients.directory');
    const assigned = can(user, 'patients.assigned');
    const assignment = { patientId: _id, doctorId: user._id, status: { $in: ['approved','walk_in'] } };
    const authorized = assigned && await appointments.findOne(assignment, { projection: { _id: 1 } });
    if (!viewDirectory && !authorized) return missing(req, res);

    const page = requestedPage(req.query.page);
    const criteria = viewDirectory ? { patientId: _id } : { patientId: _id, doctorId: user._id };
    const projection = { date: 1, time: 1, doctorName: 1, doctorId: 1, status: 1, kind: 1,
      'visit.status': 1, ...(authorized ? { reason: 1 } : {}) };
    const [patient, history] = await Promise.all([
      patients.findOne({ _id }, { projection: { name: 1, dateOfBirth: 1, sex: 1, phone: 1, address: 1, patientNumber: 1, registeredBy: 1 } }),
      appointments.find(criteria, { projection }).sort({ date: -1, time: -1, _id: -1 })
        .skip((page - 1) * pageSize).limit(pageSize + 1).toArray(),
    ]);
    if (!patient) return missing(req, res);
    for (const item of history) {
      if (!item.doctorId?.equals(user._id)) delete item.reason;
    }
    const registered = req.query.notice === 'created' && patient.registeredBy?.equals(user._id);
    const notice = registered ? 'Patient registered.' :
      req.query.notice === 'saved' ? 'Patient details saved.' : '';
    res.send(patientProfile(req.context, {
      patient, page, notice, registered, history: history.slice(0, pageSize), hasNext: history.length > pageSize && page < 100000,
    }));
  });

  app.get('/patients/:id/edit', signedIn, canEdit, async (req, res) => {
    const _id = patientId(req.params.id);
    const { patients } = await getDatabase();
    const patient = _id && await patients.findOne({ _id });
    if (!patient) return missing(req, res);
    res.send(patientPage(req.context, { values: patient, editing: _id, today: today() }));
  });

  app.post('/patients/:id/edit', signedIn, canEdit, checkCsrf, async (req, res) => {
    const _id = patientId(req.params.id);
    const { patients } = await getDatabase();
    const patient = _id && await patients.findOne({ _id }, { projection: { recordVersion: 1 } });
    if (!patient) return missing(req, res);
    const values = readPatientForm(req.body);
    const revision = field(req.body.revision, 15);
    const conflict = () => res.status(409).send(errorPage(req.context, 'Patient record changed',
      'Another staff member saved this record first. Open the patient profile again to review the latest details.'));
    if (revision !== String(patient.recordVersion ?? 0)) return conflict();
    if (!isValid(values)) {
      return res.status(400).send(patientPage(req.context, {
        values: { ...values, recordVersion: patient.recordVersion }, editing: _id, today: today(),
        error: 'Check the name, date of birth, telephone number and optional demographic details.',
      }));
    }
    const result = await patients.updateOne({ _id, recordVersion: patient.recordVersion ?? { $exists: false } }, {
      $set: { ...values, phone: normalizePhone(values.phone), updatedAt: new Date(), updatedBy: req.context.user._id },
      $inc: { recordVersion: 1 },
    });
    if (!result.modifiedCount) return conflict();
    await req.audit('patient.updated', _id);
    res.redirect(303, '/patients/' + _id + '?notice=saved');
  });
}
