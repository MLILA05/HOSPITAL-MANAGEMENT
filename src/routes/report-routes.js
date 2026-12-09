import { can } from '../lib/roles.js';
import { reports } from '../lib/reports.js';
import { reportPdf, reportWorkbook } from '../lib/report-exports.js';
import { errorPage, reportsPage } from '../views/index.js';

const pageSize = 25;
const exportLimit = 5000;
const memoryLimit = 4 * 1024 * 1024;

function defaultFrom(today, monthly) {
  const start = new Date(today + 'T00:00:00Z');
  if (monthly) {
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - 11);
  } else {
    start.setUTCDate(start.getUTCDate() - 29);
  }
  return start.toISOString().slice(0, 10);
}

export function registerReportRoutes(app, { getDatabase, signedIn, requirePermission, field, validDate, today }) {
  const permission = requirePermission('reports.operations', 'reports.finance');
  app.get('/reports', signedIn, permission, (req, res) => {
    const first = Object.keys(reports).find(key => can(req.context.user, reports[key].permission));
    res.redirect(303, '/reports/' + first);
  });

  async function run(req, res) {
    const key = req.params.report;
    const definition = Object.hasOwn(reports, key) ? reports[key] : null;
    const reject = (status, title, message) => res.status(status).send(errorPage(req.context, title, message));
    if (!definition) return reject(404, 'Report not found', 'Select an available report.');
    if (!can(req.context.user, definition.permission)) {
      return reject(403, 'Access denied', 'Your account does not have access to this report.');
    }
    const format = req.params.format;
    if (format && !['pdf','xlsx'].includes(format)) {
      return reject(404, 'Export format unavailable', 'Choose PDF or Excel from the report page.');
    }
    const date = today();
    const from = definition.dated ? req.query.from === undefined ? defaultFrom(date, definition.monthly) : field(req.query.from, 10) : '';
    const to = definition.dated ? req.query.to === undefined ? date : field(req.query.to, 10) : '';
    const options = Object.entries(reports).filter(([, report]) => can(req.context.user, report.permission));
    const selected = typeof req.query.page === 'string' ? Number(req.query.page) : 1;
    const page = Number.isSafeInteger(selected) && selected > 0 && selected <= 100000 ? selected : 1;
    if (definition.dated && (!validDate(from) || !validDate(to) || from > to)) {
      if (format) return reject(400, 'Invalid report period', 'Choose a valid start and end date.');
      return res.status(400).send(reportsPage(req.context, {
        key, options, definition, from, to, rows: [], page: 1, hasNext: false,
        error: 'Enter valid dates. The end date must be on or after the start date.',
      }));
    }
    const range = definition.dated ? {
      $gte: new Date(from + 'T00:00:00+03:00'),
      $lt: new Date(new Date(to + 'T00:00:00+03:00').valueOf() + 86400000),
    } : undefined;
    const period = definition.dated ? from + ' to ' + to + ' (East Africa Time)' : 'As at ' + date + ' (East Africa Time)';
    const db = await getDatabase();
    const query = db[definition.collection].aggregate(definition.pipeline({ range, today: date }));
    if (!format) {
      const items = await query.skip((page - 1) * pageSize).limit(pageSize + 1).toArray();
      return res.send(reportsPage(req.context, {
        key, options, definition, from, to, period, rows: items.slice(0, pageSize).map(definition.row),
        page, hasNext: items.length > pageSize && page < 100000,
      }));
    }
    const items = await query.limit(exportLimit + 1).toArray();
    if (items.length > exportLimit) {
      return reject(413, 'Report export is too large', 'The download supports up to 5,000 rows. Narrow the date range where available.');
    }
    const rows = items.map(definition.row);
    const data = format === 'pdf' ? await reportPdf(definition, period, rows) : await reportWorkbook(definition, period, rows);
    if (data.length > memoryLimit) {
      return reject(413, 'Report export is too large', 'Narrow the report period where available and try again.');
    }
    await req.audit('report.exported', key + '/' + format);
    res.attachment('hospital-' + key + '-' + (to || date) + '.' + format).send(data);
  }

  app.get('/reports/:report', signedIn, permission, run);
  app.get('/reports/:report/export/:format', signedIn, permission, run);
}
