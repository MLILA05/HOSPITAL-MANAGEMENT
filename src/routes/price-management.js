import { priceManagementPage } from '../views/index.js';

const sources = {
  tests: { label: 'Laboratory tests', key: 'labTests', collection: 'lab_tests', path: '/lab-tests' },
  medicines: { label: 'Medicines', key: 'medicines', collection: 'medicines', path: '/medicines' },
  consultations: { label: 'Consultation fees', key: 'consultationFees', collection: 'consultation_fees', path: '/consultation-fees' },
  services: { label: 'Other services', key: 'billingServices', collection: 'billing_services', path: '/services' },
};

function historyPipeline(kind, pattern) {
  return [
    ...(pattern ? [{ $match: { $or: [{ name: pattern }, { code: pattern }] } }] : []),
    { $project: { name: 1, code: 1, kind: { $literal: kind }, entries: {
      $ifNull: ['$priceHistory', [{
        priceMinor: '$priceMinor', actorName: { $literal: 'Legacy catalogue' },
      }]],
    } } },
    { $unwind: { path: '$entries', includeArrayIndex: 'entryNumber' } },
    { $match: { 'entries.priceMinor': { $type: 'number' } } },
  ];
}

export function registerPriceManagement(app, { getDatabase, signedIn, requirePermission, field, today }) {
  app.get('/price-management', signedIn, requirePermission('services.manage'), async (req, res) => {
    const q = field(req.query.q).slice(0, 120);
    const kind = typeof req.query.kind === 'string' && Object.hasOwn(sources, req.query.kind) ? req.query.kind : '';
    const page = Number(req.query.page);
    const number = Number.isSafeInteger(page) && page > 0 && page <= 100000 ? page : 1;
    const pattern = q ? new RegExp(RegExp.escape(q), 'i') : null;
    const requested = kind ? [kind] : Object.keys(sources);
    const db = await getDatabase();
    const [first, ...others] = requested;
    const rows = await db[sources[first].key].aggregate([
      ...historyPipeline(first, pattern),
      ...others.map(key => ({ $unionWith: { coll: sources[key].collection, pipeline: historyPipeline(key, pattern) } })),
      { $sort: { 'entries.recordedAt': -1, kind: 1, _id: 1, entryNumber: -1 } },
      { $skip: (number - 1) * 25 }, { $limit: 26 },
    ]).toArray();
    res.send(priceManagementPage(req.context, {
      sources, rows: rows.slice(0, 25), q, kind, number, hasNext: rows.length > 25 && number < 100000,
      today: today(),
    }));
  });
}
