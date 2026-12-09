import { billingRulesPage, errorPage } from '../views/index.js';

const id = 'billing';
const unpaid = { $in: ['unpaid', 'partial'] };

export async function billingRules(database, session) {
  return await database.settings.findOne({ _id: id }, { session }) ??
    { revision: 0, laboratoryPrepayment: false, pharmacyPrepayment: false };
}

export async function laboratoryPaymentBlock(database, visitId, order) {
  const rules = await billingRules(database);
  if (!rules.laboratoryPrepayment || order.priceMinor === 0) return '';
  const invoice = await database.invoices.findOne({
    visitId, chargeKeys: 'lab:' + order._id, status: 'paid',
  }, { projection: { _id: 1 } });
  return invoice ? '' : 'Billing must confirm full payment for the invoice containing this test before laboratory work begins.';
}

export async function pharmacyPaymentBlock(database, visitId, session) {
  const rules = await billingRules(database, session);
  if (!rules.pharmacyPrepayment) return '';
  // This optional rule covers the visit balance. Reservation invoices are always checked separately.
  const paid = await database.invoices.findOne({ visitId, status: 'paid' }, { session, projection: { _id: 1 } });
  const outstanding = await database.invoices.findOne({ visitId, status: unpaid, $or: [
    { reservationExpiresAt: { $exists: false } }, { reservationExpiresAt: { $gt: new Date() } },
  ] }, { session, projection: { _id: 1 } });
  return paid && !outstanding ? '' :
    'Before dispensing, Billing must issue and settle an invoice for this visit and clear any other outstanding visit invoices.';
}

export function registerBillingRules(app, { getDatabase, signedIn, requirePermission, checkCsrf, field }) {
  const canConfigure = requirePermission('services.manage');
  app.get('/billing-rules', signedIn, canConfigure, async (req, res) => {
    const current = await billingRules(await getDatabase());
    res.send(billingRulesPage(req.context, current, req.query.notice === 'saved'));
  });
  app.post('/billing-rules', signedIn, canConfigure, checkCsrf, async (req, res) => {
    const db = await getDatabase();
    const revision = field(req.body.revision, 15);
    if (!/^\d{1,15}$/.test(revision)) return res.status(400).send(errorPage(req.context,
      'Billing rules unavailable', 'Open the billing rules and try again.'));
    const expected = Number(revision);
    const actor = req.context.user;
    const conflict = () => res.status(409).send(errorPage(req.context,
      'Billing rules changed', 'Open the billing rules again to see the latest settings.'));
    try {
      const result = await db.settings.updateOne({ _id: id, revision: expected }, {
        $set: {
          laboratoryPrepayment: req.body.laboratory === 'yes', pharmacyPrepayment: req.body.pharmacy === 'yes',
          updatedBy: actor._id, updatedAt: new Date(),
        },
        $inc: { revision: 1 },
      }, { upsert: expected === 0 });
      if (!result.matchedCount && !result.upsertedCount) return conflict();
    } catch (error) {
      if (error.code !== 11000) throw error;
      return conflict();
    }
    await req.audit('billing.rules', id);
    res.redirect(303, '/billing-rules?notice=saved');
  });
}
