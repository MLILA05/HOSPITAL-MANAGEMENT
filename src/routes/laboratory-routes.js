import { ObjectId } from 'mongodb';
import { can } from '../lib/roles.js';
import { laboratoryPaymentBlock } from './billing-rules.js';
import { effectiveLabPrice, labLabels, parsePrice } from '../lib/laboratory.js';
import { patientId } from '../lib/patients.js';
import { errorPage, labCataloguePage, labDetailPage, labQueuePage } from '../views/index.js';

const statuses = Object.keys(labLabels);
const pageSize = 20;
const identifier = value => /^[a-f\d]{24}$/i.test(value) ? ObjectId.createFromHexString(value) : null;
const openVisit = { $in: ['waiting','in_consultation'] };

function pageNumber(value) {
  const number = typeof value === 'string' ? Number(value) : 1;
  return Number.isSafeInteger(number) && number >= 1 && number <= 100000 ? number : 1;
}

export function registerLaboratoryRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, field, validDate, today }) {
  const catalogue = requirePermission('laboratory.catalog');
  const orderTest = requirePermission('laboratory.order');
  const workQueue = requirePermission('laboratory.process');

  const unavailable = (req, res) => res.status(404).send(errorPage(req.context,
    'Laboratory record unavailable', 'This laboratory record is unavailable to your account.'));
  const conflict = (req, res) => res.status(409).send(errorPage(req.context,
    'Laboratory record changed', 'Open the record again to review the latest status.'));

  async function renderCatalogue(req, res, { editing, values = {}, error, status = 200 } = {}) {
    const { labTests } = await getDatabase();
    const q = field(req.query.q).slice(0, 120);
    const page = pageNumber(req.query.page);
    const pattern = q ? new RegExp(RegExp.escape(q), 'i') : null;
    const criteria = pattern ? { $or: [{ name: pattern }, { code: pattern }, { category: pattern }] } : {};
    const active = ['active', 'inactive'].includes(req.query.status) ? req.query.status : '';
    if (active) criteria.active = active === 'active';
    const rows = await labTests.find(criteria).sort({ name: 1, _id: 1 }).skip((page - 1) * pageSize)
      .limit(pageSize + 1).toArray();
    res.status(status).send(labCataloguePage(req.context, {
      rows: rows.slice(0, pageSize).map(test => ({ ...test, currentPrice: effectiveLabPrice(test, today()) })),
      q, active, today: today(), page, hasNext: rows.length > pageSize && page < 100000,
      editing, values, error, notice: req.query.notice === 'saved' ? 'Laboratory test saved.' : '',
    }));
  }

  app.get('/lab-tests', signedIn, catalogue, (req, res) => renderCatalogue(req, res));
  app.get('/lab-tests/:id/edit', signedIn, catalogue, async (req, res) => {
    const _id = identifier(req.params.id);
    const { labTests } = await getDatabase();
    const test = _id && await labTests.findOne({ _id });
    if (!test) return unavailable(req, res);
    return renderCatalogue(req, res, { editing: _id, values: { ...test, currentPrice: effectiveLabPrice(test, today()) } });
  });

  async function saveTest(req, res) {
    const editing = req.params.id ? identifier(req.params.id) : null;
    if (req.params.id && !editing) return unavailable(req, res);
    const { labTests } = await getDatabase();
    const revision = field(req.body.revision, 15);
    const values = {
      code: field(req.body.code, 24).toUpperCase(), name: field(req.body.name, 120),
      price: field(req.body.price, 13), active: editing ? req.body.active === 'yes' : true,
      revision, effectiveOn: field(req.body.effectiveOn, 10) || today(),
      category: field(req.body.category, 100), sampleType: field(req.body.sampleType, 80),
      description: field(req.body.description, 600), measurementUnit: field(req.body.measurementUnit, 60),
      referenceRange: field(req.body.referenceRange, 200), turnaroundMinutes: field(req.body.turnaroundMinutes, 6),
    };
    const priceMinor = parsePrice(values.price);
    const fail = (error, status = 400) => renderCatalogue(req, res, { editing, values, error, status });
    if (!validDate(values.effectiveOn) || values.effectiveOn < today() ||
        values.category.length > 100 || values.sampleType.length > 80 || values.description.length > 600 ||
        values.measurementUnit.length > 60 || values.referenceRange.length > 200 ||
        (values.turnaroundMinutes && !/^[1-9]\d{0,5}$/.test(values.turnaroundMinutes))) {
      return fail('Check the effective date, turnaround time and test details.');
    }
    if (!/^[A-Z0-9_-]{2,24}$/.test(values.code) || !values.name || values.name.length > 120 || priceMinor === null) {
      return fail('Enter a test name, a code of 2 to 24 letters, digits, hyphens or underscores, and a valid price in TZS.');
    }
    const actor = req.context.user._id;
    const { code, name, active, category, sampleType, description, measurementUnit, referenceRange, turnaroundMinutes } = values;
    const data = { code, name, nameKey: name.toLowerCase(), active, category, sampleType, description,
      measurementUnit, referenceRange, turnaroundMinutes, updatedAt: new Date(), updatedBy: actor };
    const entry = { priceMinor, effectiveOn: values.effectiveOn, actorId: actor,
      actorName: req.context.user.name, recordedAt: data.updatedAt };
    try {
      if (!editing) {
        await labTests.insertOne({ ...data, priceHistory: [entry], revision: 0, createdAt: data.updatedAt, createdBy: actor });
      } else {
        if (!/^\d{1,15}$/.test(revision)) return conflict(req, res);
        const previous = await labTests.findOne({ _id: editing, revision: Number(revision) });
        if (!previous) return conflict(req, res);
        const prior = effectiveLabPrice(previous, values.effectiveOn);
        if (prior !== priceMinor) {
          data.priceHistory = [...(previous.priceHistory || [{
            priceMinor: previous.priceMinor, effectiveOn: previous.createdAt?.toISOString().slice(0, 10) || '1900-01-01',
            actorName: 'Legacy catalogue', recordedAt: previous.createdAt,
          }]), { ...entry, previousPriceMinor: prior }];
        }
        const saved = await labTests.updateOne({ _id: editing, revision: Number(revision) },
          { $set: data, $inc: { revision: 1 } });
        if (!saved.modifiedCount) return conflict(req, res);
      }
    } catch (error) {
      if (error.code !== 11000) throw error;
      return fail('The laboratory test code or name is already in use.', 409);
    }
    await req.audit('lab.catalogue', editing || values.code);
    res.redirect(303, '/lab-tests?notice=saved');
  }

  app.post('/lab-tests', signedIn, catalogue, checkCsrf, saveTest);
  app.post('/lab-tests/:id', signedIn, catalogue, checkCsrf, saveTest);

  app.post('/visits/:id/lab-orders', signedIn, orderTest, checkCsrf, async (req, res) => {
    const _id = identifier(req.params.id);
    const orderId = identifier(field(req.body.orderId, 24));
    const supplied = Array.isArray(req.body.testId) ? req.body.testId : [req.body.testId];
    const testIds = [...new Set(supplied)].map(value => identifier(field(value, 24)));
    if (!_id || !orderId || !testIds.length || testIds.some(id => !id)) return res.status(400).send(errorPage(req.context,
      'Test not selected', 'Open the consultation and select at least one active laboratory test.'));
    const doctorId = req.context.user._id;
    const { appointments, labTests } = await getDatabase();
    const target = { _id, doctorId };
    const sameGroup = async () => {
      const found = await appointments.findOne(target, { projection: { 'visit.labOrders': 1 } });
      const existing = found?.visit?.labOrders?.filter(row => (row.groupId || row._id).equals(orderId)) || [];
      return existing.length === testIds.length && testIds.every(id => existing.some(row => row.testId.equals(id)));
    };
    const visit = await appointments.findOne({ ...target, 'visit.status': openVisit }, { projection: { _id: 1 } });
    if (!visit) return unavailable(req, res);
    const tests = await labTests.find({ _id: { $in: testIds }, active: true }).toArray();
    const date = today();
    if (tests.length !== testIds.length || tests.some(test => effectiveLabPrice(test, date) === null)) {
      if (await sameGroup()) return res.redirect(303, '/visits/' + _id + '/consultation?notice=lab-ordered');
      return res.status(400).send(errorPage(req.context, 'Test unavailable', 'Select active tests with a current price.'));
    }
    const now = new Date();
    const orders = tests.map((test, index) => ({
      _id: index === 0 ? orderId : new ObjectId(), groupId: orderId, testId: test._id,
      testName: test.name, testCode: test.code, priceMinor: effectiveLabPrice(test, date),
      sampleType: test.sampleType, measurementUnit: test.measurementUnit, referenceRange: test.referenceRange,
      status: 'requested', revision: 0, orderedAt: now, orderedBy: doctorId, results: [],
    }));
    const saved = await appointments.updateOne({
      ...target, 'visit.status': openVisit, 'visit.labOrders._id': { $ne: orderId },
    }, { $push: { 'visit.labOrders': { $each: orders } } });
    if (!saved.modifiedCount && !await sameGroup()) return conflict(req, res);
    if (saved.modifiedCount) await req.audit('lab.ordered', orderId);
    res.redirect(303, '/visits/' + _id + '/consultation?notice=lab-ordered');
  });

  app.get('/laboratory', signedIn, workQueue, async (req, res) => {
    const { appointments } = await getDatabase();
    const q = field(req.query.q).slice(0, 120);
    const page = pageNumber(req.query.page);
    const status = statuses.includes(req.query.status) ? req.query.status : '';
    const marker = status || { $in: statuses };
    const match = { 'visit.labOrders.status': marker };
    const patient = patientId(q);
    if (patient) match.patientId = patient;
    else if (q) match.patientName = new RegExp(RegExp.escape(q), 'i');
    const entries = await appointments.aggregate([
      { $match: match },
      { $project: { patientId: 1, patientName: 1, orders: { $map: {
        input: '$visit.labOrders', as: 'order', in: {
          _id: '$$order._id', status: '$$order.status', testName: '$$order.testName', orderedAt: '$$order.orderedAt',
        },
      } } } },
      { $unwind: '$orders' },
      { $match: { 'orders.status': marker } },
      { $sort: { 'orders.orderedAt': -1, 'orders._id': -1 } },
      { $skip: (page - 1) * pageSize },
      { $limit: pageSize + 1 },
    ]).toArray();
    res.send(labQueuePage(req.context, {
      rows: entries.slice(0, pageSize), status, q, page, hasNext: entries.length > pageSize && page < 100000,
    }));
  });

  async function findOrder(req) {
    const _id = identifier(req.params.visitId);
    const orderId = identifier(req.params.orderId);
    if (!_id || !orderId) return null;
    const { appointments } = await getDatabase();
    const visit = await appointments.findOne({ _id, 'visit.labOrders._id': orderId },
      { projection: { patientId: 1, patientName: 1, doctorName: 1, 'visit.labOrders': 1 } });
    const order = visit?.visit.labOrders.find(item => item._id.equals(orderId));
    return order && { visit, order, appointments };
  }

  app.get('/laboratory/:visitId/:orderId', signedIn, workQueue, async (req, res) => {
    const found = await findOrder(req);
    if (!found) return unavailable(req, res);
    const messages = new Map([['accepted','Order accepted.'], ['collected','Specimen recorded.'],
      ['entered','Result revision saved.'], ['verified','Result verified.'], ['published','Result published for the doctor.']]);
    const paymentBlock = ['requested','accepted','collected'].includes(found.order.status)
      ? await laboratoryPaymentBlock(await getDatabase(), found.visit._id, found.order) : '';
    res.send(labDetailPage(req.context, found, { notice: messages.get(req.query.notice), paymentBlock }));
  });

  app.post('/laboratory/:visitId/:orderId', signedIn, workQueue, checkCsrf, async (req, res) => {
    const action = req.body.action;
    if ((action === 'verify' || action === 'publish') && !can(req.context.user, 'laboratory.' + action)) {
      return res.status(403).send(errorPage(req.context, 'Access denied', 'Your account does not have this laboratory permission.'));
    }
    const found = await findOrder(req);
    if (!found) return unavailable(req, res);
    const { visit, order, appointments } = found;
    if (field(req.body.revision, 15) !== String(order.revision)) return conflict(req, res);
    const actor = { staffId: req.context.user._id, name: req.context.user.name };
    const now = new Date();
    const changes = { ...order, revision: order.revision + 1 };
    const fail = (error, values) => res.status(400).send(labDetailPage(req.context, found, { error, values }));
    if ((action === 'accept' && order.status === 'requested') ||
        (action === 'collect' && order.status === 'accepted') || (action === 'enter' && order.status === 'collected')) {
      const paymentBlock = await laboratoryPaymentBlock(await getDatabase(), visit._id, order);
      if (paymentBlock) return res.status(409).send(labDetailPage(req.context, found, { paymentBlock }));
    }
    if (action === 'accept' && order.status === 'requested') {
      Object.assign(changes, { status: 'accepted', acceptedAt: now, acceptedBy: actor });
    } else if (action === 'collect' && order.status === 'accepted') {
      const type = field(req.body.specimenType, 80);
      const reference = field(req.body.specimenReference, 80);
      if (!type || type.length > 80 || reference.length > 80) {
        return fail('Enter the specimen type and check the length of the reference.', { specimenType: type, specimenReference: reference });
      }
      Object.assign(changes, { status: 'collected', specimen: { type, reference, recordedAt: now, recordedBy: actor } });
    } else if (action === 'enter' && ['collected','entered','verified','published'].includes(order.status)) {
      const values = {
        resultText: field(req.body.resultText, 3000), unit: field(req.body.unit, 60),
        referenceRange: field(req.body.referenceRange, 200), correctionReason: field(req.body.correctionReason, 300),
      };
      if (!values.resultText || values.resultText.length > 3000 || values.unit.length > 60 ||
          values.referenceRange.length > 200 || values.correctionReason.length > 300 ||
          (order.results.length && !values.correctionReason)) {
        return fail('Enter a result and a correction reason when adding a revision. Check the length of your entries.', values);
      }
      changes.status = 'entered';
      changes.results = [...order.results, { ...values, number: order.results.length + 1, enteredAt: now, enteredBy: actor }];
    } else if ((action === 'verify' && order.status === 'entered') || (action === 'publish' && order.status === 'verified')) {
      const latest = order.results.at(-1);
      if (action === 'publish' && !latest.verifiedAt) return conflict(req, res);
      const stamp = action === 'verify' ? { verifiedAt: now, verifiedBy: actor } : { publishedAt: now, publishedBy: actor };
      changes.status = action === 'verify' ? 'verified' : 'published';
      changes.results = [...order.results.slice(0, -1), { ...latest, ...stamp }];
    } else {
      return conflict(req, res);
    }
    const saved = await appointments.updateOne({
      _id: visit._id, 'visit.labOrders': { $elemMatch: { _id: order._id, revision: order.revision } },
    }, { $set: { 'visit.labOrders.$': changes } });
    if (!saved.modifiedCount) return conflict(req, res);
    await req.audit('lab.' + changes.status, order._id);
    res.redirect(303, '/laboratory/' + visit._id + '/' + order._id + '?notice=' + changes.status);
  });
}
