import { ObjectId } from 'mongodb';
import { patientId } from '../lib/patients.js';
import { parseVitals, vitalFields } from '../lib/nursing.js';
import { errorPage, nursingAssessmentPage, nursingAssignmentPage, nursingQueuePage } from '../views/index.js';

const openStatuses = ['waiting', 'in_consultation'];
const visitStatuses = [...openStatuses, 'closed'];
const recordId = value => /^[a-f\d]{24}$/i.test(value) ? ObjectId.createFromHexString(value) : null;
const nurseFilter = {
  active: { $ne: false },
  $or: [{ roles: 'nurse' }, { roles: { $exists: false }, role: 'nurse' }],
};
const pageSize = 20;
const baseProjection = {
  patientId: 1, patientName: 1, doctorName: 1,
  'visit.nurse': 1, 'visit.status': 1, 'visit.openedAt': 1,
};

export function registerNursingRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, field }) {
  const canAssign = requirePermission('nursing.assign');
  const canRecord = requirePermission('nursing.record');
  const assignedTo = (req, _id) => ({ _id, 'visit.nurse.staffId': req.context.user._id });
  const unavailable = (req, res) => res.status(404).send(errorPage(req.context,
    'Visit unavailable', 'This visit is unavailable to your account.'));
  const conflict = (req, res) => res.status(409).send(errorPage(req.context,
    'Visit changed', 'Open the visit again to check its status and nurse assignment.'));

  app.get('/nursing', signedIn, canRecord, async (req, res) => {
    const { appointments } = await getDatabase();
    const pageNumber = typeof req.query.page === 'string' ? Number(req.query.page) : 1;
    const page = Number.isSafeInteger(pageNumber) && pageNumber >= 1 && pageNumber <= 100000 ? pageNumber : 1;
    const status = visitStatuses.includes(req.query.status) ? req.query.status : '';
    const query = field(req.query.q).slice(0, 120);
    const criteria = {
      'visit.nurse.staffId': req.context.user._id,
      'visit.status': status || { $in: visitStatuses },
    };
    const patient = patientId(query);
    if (patient) criteria.patientId = patient;
    else if (query) criteria.patientName = new RegExp(RegExp.escape(query), 'i');
    const rows = await appointments.find(criteria, { projection: baseProjection })
      .sort({ 'visit.openedAt': -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize + 1).toArray();
    res.send(nursingQueuePage(req.context, {
      rows: rows.slice(0, pageSize), status, query, page, hasNext: rows.length > pageSize && page < 100000,
    }));
  });

  async function renderAssignment(req, res, visit, { error, status = 200, selected } = {}) {
    const { staff } = await getDatabase();
    const nurses = await staff.find(nurseFilter, { projection: { name: 1 } }).sort({ name: 1, _id: 1 }).toArray();
    res.status(status).send(nursingAssignmentPage(req.context, visit, { nurses, error, selected }));
  }

  app.get('/visits/:id/nurse', signedIn, canAssign, async (req, res) => {
    const _id = recordId(req.params.id);
    const { appointments } = await getDatabase();
    const visit = _id && await appointments.findOne({ _id, 'visit.status': { $in: openStatuses } },
      { projection: baseProjection });
    if (!visit) return unavailable(req, res);
    return renderAssignment(req, res, visit);
  });

  app.post('/visits/:id/nurse', signedIn, canAssign, checkCsrf, async (req, res) => {
    const _id = recordId(req.params.id);
    const nurseId = recordId(field(req.body.nurseId, 24));
    const { appointments, staff } = await getDatabase();
    const visit = _id && await appointments.findOne({ _id, 'visit.status': { $in: openStatuses } },
      { projection: baseProjection });
    if (!visit) return unavailable(req, res);
    const current = visit.visit.nurse;
    if (field(req.body.revision, 15) !== String(current?.revision ?? 0)) return conflict(req, res);
    const nurse = nurseId && await staff.findOne({ _id: nurseId, ...nurseFilter }, { projection: { name: 1 } });
    if (!nurse) return renderAssignment(req, res, visit, {
      status: 400, error: 'Select an active nurse.', selected: nurseId?.toString(),
    });
    if (current?.staffId.equals(nurseId)) return res.redirect(303, '/visits?notice=nurse-assigned');
    const result = await appointments.updateOne({
      _id, 'visit.status': { $in: openStatuses },
      'visit.nurse.revision': current?.revision ?? { $exists: false },
    }, {
      $set: { 'visit.nurse': {
        staffId: nurse._id, name: nurse.name, assignedAt: new Date(), assignedBy: req.context.user._id,
        revision: (current?.revision ?? 0) + 1,
      } },
    });
    if (!result.modifiedCount) return conflict(req, res);
    await req.audit('nursing.assigned', _id);
    res.redirect(303, '/visits?notice=nurse-assigned');
  });

  async function findAssessment(req, _id, appointments) {
    return _id && appointments.findOne(assignedTo(req, _id), {
      projection: { ...baseProjection, 'visit.assessments': 1 },
    });
  }

  app.get('/nursing/:id', signedIn, canRecord, async (req, res) => {
    const { appointments } = await getDatabase();
    const visit = await findAssessment(req, recordId(req.params.id), appointments);
    if (!visit) return unavailable(req, res);
    res.send(nursingAssessmentPage(req.context, visit, {
      entryKey: new ObjectId().toString(), notice: req.query.notice === 'saved' ? 'Assessment saved.' : '',
    }));
  });

  app.post('/nursing/:id', signedIn, canRecord, checkCsrf, async (req, res) => {
    const _id = recordId(req.params.id);
    const entry = recordId(field(req.body.entryKey, 24));
    const { appointments } = await getDatabase();
    const visit = await findAssessment(req, _id, appointments);
    if (!visit) return unavailable(req, res);
    const current = visit.visit.nurse.revision;
    if (!openStatuses.includes(visit.visit.status) || String(current) !== field(req.body.revision, 15)) {
      return conflict(req, res);
    }
    const values = Object.fromEntries(vitalFields.map(({ key }) => [key, field(req.body[key], 10)]));
    values.observations = field(req.body.observations, 2000);
    const previous = visit.visit.assessments?.find(item => entry?.equals(item._id));
    const { vitals, error } = parseVitals(values);
    const fail = message => res.status(400).send(nursingAssessmentPage(req.context, visit, {
      values, entryKey: entry?.toString() || new ObjectId().toString(), error: message,
    }));
    if (!entry || error || values.observations.length > 2000) {
      return fail(error || 'Check the length of the observations and submit the form again.');
    }
    if (!Object.keys(vitals).length && !values.observations) {
      return fail('Enter at least one vital sign or a nursing observation.');
    }
    const resultUrl = '/nursing/' + _id + '?notice=saved';
    if (previous) {
      if (previous.nurseId.equals(req.context.user._id) &&
          JSON.stringify(previous.vitals) === JSON.stringify(vitals) && previous.observations === values.observations) {
        return res.redirect(303, resultUrl);
      }
      return conflict(req, res);
    }
    const result = await appointments.updateOne({
      ...assignedTo(req, _id), 'visit.status': { $in: openStatuses },
      'visit.nurse.revision': current, 'visit.assessments._id': { $ne: entry },
    }, {
      $push: { 'visit.assessments': {
        _id: entry, vitals, observations: values.observations, nurseId: req.context.user._id,
        nurseName: req.context.user.name, recordedAt: new Date(),
      } },
    });
    if (!result.modifiedCount) {
      const saved = await appointments.findOne({ ...assignedTo(req, _id), 'visit.assessments': {
        $elemMatch: { _id: entry, nurseId: req.context.user._id, vitals, observations: values.observations },
      } }, { projection: { _id: 1 } });
      if (!saved) return conflict(req, res);
    }
    if (result.modifiedCount) await req.audit('nursing.assessed', _id);
    res.redirect(303, resultUrl);
  });
}
