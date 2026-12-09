import { ObjectId } from 'mongodb';
import { effectiveLabPrice as effectiveFee, parsePrice } from '../lib/laboratory.js';
import { consultationFeesPage, errorPage } from '../views/index.js';

const oid = value => /^[a-f\d]{24}$/i.test(value) ? ObjectId.createFromHexString(value) : null;

export async function availableConsultationFees(db, doctorId, date) {
  const doctor = await db.staff.findOne({ _id: doctorId }, { projection: { departmentId: 1 } });
  if (!doctor?.departmentId) return [];
  const department = await db.departments.findOne({ _id: doctor.departmentId, active: { $ne: false } }, { projection: { name: 1 } });
  if (!department) return [];
  const fees = await db.consultationFees.find({ departmentId: department._id, active: true })
    .sort({ name: 1, _id: 1 }).toArray();
  return fees.map(fee => ({
    _id: fee._id, name: fee.name, departmentId: department._id, departmentName: department.name,
    priceMinor: effectiveFee(fee, date),
  })).filter(fee => fee.priceMinor !== null);
}

export function registerConsultationFees(app, { getDatabase, signedIn, requirePermission, checkCsrf, field, validDate, today }) {
  const admin = requirePermission('services.manage');
  const base = '/consultation-fees';
  const missing = (req, res) => res.status(404).send(errorPage(req.context, 'Consultation fee unavailable',
    'Open the fee list and choose an existing entry.'));

  async function render(req, res, { editing, values = {}, status = 200, error } = {}) {
    const { departments, consultationFees } = await getDatabase();
    const q = field(req.query.q).slice(0, 120);
    const pattern = q ? new RegExp(RegExp.escape(q), 'i') : null;
    const filter = pattern ? { name: pattern } : {};
    const page = Number(req.query.page);
    const number = Number.isSafeInteger(page) && page > 0 && page <= 100000 ? page : 1;
    const [units, rows] = await Promise.all([
      departments.find({}, { projection: { name: 1, active: 1 } }).sort({ name: 1 }).toArray(),
      consultationFees.find(filter).sort({ name: 1, _id: 1 }).skip((number - 1) * 20).limit(21).toArray(),
    ]);
    res.status(status).send(consultationFeesPage(req.context, {
      rows: rows.slice(0, 20).map(fee => ({ ...fee, currentPrice: effectiveFee(fee, today()) })),
      q, page: number, hasNext: rows.length > 20 && number < 100000, units, editing, values,
      today: today(), error, message: req.query.notice === 'saved' ? 'Consultation fee saved.' : '',
    }));
  }

  app.get(base, signedIn, admin, (req, res) => render(req, res));
  app.get(base + '/:id/edit', signedIn, admin, async (req, res) => {
    const id = oid(req.params.id);
    const { consultationFees } = await getDatabase();
    const fee = id && await consultationFees.findOne({ _id: id });
    if (!fee) return missing(req, res);
    return render(req, res, { editing: id, values: {
      ...fee, price: effectiveFee(fee, today()), departmentId: fee.departmentId.toString(),
    } });
  });

  async function save(req, res) {
    const id = req.params.id ? oid(req.params.id) : null;
    if (req.params.id && !id) return missing(req, res);
    const { consultationFees, departments } = await getDatabase();
    const values = {
      name: field(req.body.name, 120), departmentId: field(req.body.departmentId, 24),
      description: field(req.body.description, 600), priceInput: field(req.body.price, 13),
      effectiveOn: field(req.body.effectiveOn, 10), active: id ? req.body.active === 'yes' : true,
      revision: field(req.body.revision, 15),
    };
    const priceMinor = parsePrice(values.priceInput);
    const departmentId = oid(values.departmentId);
    const error = (message, status = 400) => render(req, res, { editing: id, values, status, error: message });
    if (!values.name || values.name.length > 120 || values.description.length > 600 || priceMinor === null ||
        !departmentId || !validDate(values.effectiveOn) || values.effectiveOn < today()) {
      return error('Enter a consultation type, department, TZS fee and an effective date on or after today.');
    }
    const prior = id && await consultationFees.findOne({ _id: id });
    if (id && (!prior || values.revision !== String(prior.revision))) {
      return error('This fee has changed. Open the latest entry before editing.', 409);
    }
    if (!departmentId.equals(prior?.departmentId) && !await departments.findOne({ _id: departmentId, active: { $ne: false } })) {
      return error('Choose an active department.');
    }
    const actor = req.context.user;
    const now = new Date();
    const data = { name: values.name, nameKey: values.name.toLowerCase(), departmentId,
      description: values.description, active: values.active, updatedAt: now };
    const previousPriceMinor = prior ? effectiveFee(prior, values.effectiveOn) : null;
    const price = { priceMinor, previousPriceMinor, effectiveOn: values.effectiveOn,
      actorId: actor._id, actorName: actor.name, recordedAt: now };
    let savedId = id;
    try {
      if (prior) {
        if (previousPriceMinor !== priceMinor) data.priceHistory = [...prior.priceHistory, price];
        const result = await consultationFees.updateOne({ _id: id, revision: prior.revision }, {
          $set: data, $inc: { revision: 1 },
        });
        if (!result.modifiedCount) return error('This fee has changed. Open the latest entry before editing.', 409);
      } else {
        savedId = (await consultationFees.insertOne({ ...data, revision: 0, priceHistory: [price], createdAt: now })).insertedId;
      }
    } catch (e) {
      if (e.code !== 11000) throw e;
      return error('This consultation type already exists for that department.', 409);
    }
    await req.audit('billing.consultation_fee', savedId);
    res.redirect(303, base + '?notice=saved');
  }

  app.post(base, signedIn, admin, checkCsrf, save);
  app.post(base + '/:id', signedIn, admin, checkCsrf, save);
}
