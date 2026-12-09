import { auditActions } from '../lib/audit.js';
import { auditPage } from '../views/index.js';

const pageSize = 25;

export function registerAuditRoutes(app, { getDatabase, signedIn, requirePermission }) {
  const allowed = requirePermission('audit.view');
  app.get('/audit', signedIn, allowed, async (req, res) => {
    const { auditLogs } = await getDatabase();
    const action = typeof req.query.action === 'string' && Object.hasOwn(auditActions, req.query.action)
      ? req.query.action : '';
    const requested = typeof req.query.page === 'string' ? Number(req.query.page) : 1;
    const page = Number.isSafeInteger(requested) && requested >= 1 && requested <= 100000 ? requested : 1;
    const rows = await auditLogs.find(action ? { action } : {})
      .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize + 1).toArray();
    res.send(auditPage(req.context, {
      rows: rows.slice(0, pageSize), action, page, hasNext: rows.length > pageSize && page < 100000,
    }));
  });
}
