import express from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ObjectId } from 'mongodb';
import { connectDatabase } from './database.js';
import { limitSignIn } from './lib/sign-in-limits.js';
import { auditNotice } from './lib/audit.js';
import { registerAuditRoutes } from './routes/audit-routes.js';
import { publicHospitalRoutes } from './routes/public-hospital.js';
import { acceptablePassword, hashPassword, token, verifyPassword } from './lib/auth.js';
import { availableDoctors, can, userRoles } from './lib/roles.js';
import { registerStaffRoutes } from './routes/staff-routes.js';
import { registerPatientRoutes } from './routes/patient-routes.js';
import { registerVisitRoutes } from './routes/visit-routes.js';
import { registerNursingRoutes } from './routes/nursing-routes.js';
import { registerLaboratoryRoutes } from './routes/laboratory-routes.js';
import { registerPharmacyRoutes } from './routes/pharmacy-routes.js';
import { registerBillingRoutes } from './routes/billing-routes.js';
import { registerBillingRules } from './routes/billing-rules.js';
import { registerPriceManagement } from './routes/price-management.js';
import { registerConsultationFees } from './routes/consultation-fees.js';
import { registerReportRoutes } from './routes/report-routes.js';
import { isShortPatientNumber, patientRecordSearch, patientSearch } from './lib/patients.js';
import { appointmentList, errorPage, loginPage, newAppointmentPage, passwordPage } from './views/index.js';


const statuses = ['pending', 'approved', 'cancelled'];
const slotTimes = Array.from({ length: 20 }, (_, index) =>
  String(8 + Math.floor(index / 2)).padStart(2, '0') + ':' + (index % 2 ? '30' : '00'));
const sessionDuration = 8 * 60 * 60 * 1000;

const field = (value, max = 120) => typeof value === 'string' ? value.trim().slice(0, max + 1) : '';
const id = value => /^[a-f0-9]{24}$/i.test(value) ? new ObjectId(value) : null;
const search = value => new RegExp(RegExp.escape(value), 'i');
const hash = value => createHash('sha256').update(value).digest('hex');
const tokenPattern = /^[a-f0-9]{64}$/;
const eatNow = () => new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
const today = () => eatNow().slice(0, 10);
const isFuture = (date, time) => date + 'T' + time > eatNow().slice(0, 16);

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(value + 'T00:00:00Z').toJSON()?.slice(0, 10) === value;
}

function cookie(req, name) {
  return req.get('cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(name + '='))?.slice(name.length + 1) || '';
}

function sameToken(left, right) {
  return tokenPattern.test(left) && tokenPattern.test(right) &&
    timingSafeEqual(Buffer.from(left), Buffer.from(right));
}

const cookieOptions = {
  httpOnly: true, sameSite: 'lax', secure: process.env.VERCEL === '1' || process.env.SECURE_COOKIES === 'true', path: '/',
};
const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  next();
});
app.use('/assets', express.static(fileURLToPath(new URL('../public/assets/', import.meta.url)), {
  index: false,
}));
app.use(publicHospitalRoutes(today));
app.use(express.urlencoded({ extended: false, limit: '128kb', parameterLimit: 1000 }));

let databasePromise;
let staff, sessions, patients, appointments;

function getDatabase() {
  databasePromise ??= connectDatabase().then(database => {
    ({ staff, sessions, patients, appointments } = database);
    return database;
  }).catch(error => {
    databasePromise = undefined;
    throw error;
  });
  return databasePromise;
}

app.use(async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  req.context = {};
  const { auditLogs } = await getDatabase();
  req.audit = (action, key, actor = req.context.user) => auditNotice(auditLogs, actor, action, key);
  const raw = cookie(req, 'hms_session');
  if (tokenPattern.test(raw)) {
    const session = await sessions.findOne({ _id: hash(raw), expiresAt: { $gt: new Date() } });
    if (session) {
      const user = await staff.findOne({ _id: session.staffId, active: { $ne: false } }, {
        projection: { name: 1, role: 1, roles: 1, authVersion: 1, mustChangePassword: 1, labAccess: 1 },
      });
      if (userRoles(user).length && (user.authVersion ?? 0) === (session.authVersion ?? 0)) req.context = { user, csrf: session.csrf, sessionId: session._id };
    }
  }
  next();
});

function reject(res, context, status, title, description) {
  return res.status(status).send(errorPage(context, title, description));
}

function signedIn(req, res, next) {
  if (!req.context.user) return res.redirect(303, '/login');
  if (req.context.user.mustChangePassword && !['/account/password', '/logout'].includes(req.path)) {
    return res.redirect(303, '/account/password');
  }
  next();
}

function requirePermission(...permissions) {
  return (req, res, next) => {
    if (!permissions.some(permission => can(req.context.user, permission))) {
      return reject(res, req.context, 403, 'Access denied', 'Your account does not have access to this page or action.');
    }
    next();
  };
}

const canManage = requirePermission('appointments.manage');

function checkCsrf(req, res, next) {
  if (!sameToken(field(req.body?.csrf, 64), req.context.csrf || '')) {
    return reject(res, req.context, 403, 'Request could not be verified', 'Return to the form and try again.');
  }
  next();
}

app.get('/login', (req, res) => {
  if (req.context.user) return res.redirect(303, '/dashboard');
  const csrf = token();
  res.cookie('hms_login', csrf, { ...cookieOptions, maxAge: sessionDuration });
  res.send(loginPage({ csrf, message: req.query.password === 'changed' ? 'Password changed. Sign in with your new password.' : '' }));
});

app.post('/login', async (req, res) => {
  const csrf = cookie(req, 'hms_login');
  if (!sameToken(field(req.body?.csrf, 64), csrf)) {
    return reject(res, req.context, 403, 'Request could not be verified', 'Open the sign-in page and try again.');
  }
  const username = field(req.body.username, 40).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const now = Date.now();
  const { signInLimits } = await getDatabase();
  const wait = await limitSignIn(signInLimits, req, username, now);
  if (wait) {
    res.set('Retry-After', String(wait));
    return res.status(429).send(loginPage({ csrf, username, error: 'Too many sign-in attempts. Try again later.' }));
  }
  if (!/^[a-z0-9._-]{3,40}$/.test(username) || !password || password.length > 128) {
    return res.status(400).send(loginPage({ csrf, username, error: 'Enter a valid username and password.' }));
  }
  const user = await staff.findOne({ username });
  if (!await verifyPassword(password, user?.passwordHash) || user?.active === false || !userRoles(user).length) {
    return res.status(401).send(loginPage({ csrf, username, error: 'The username or password is incorrect.' }));
  }
  const raw = token();
  await sessions.insertOne({ _id: hash(raw), staffId: user._id, authVersion: user.authVersion ?? 0, csrf: token(), expiresAt: new Date(now + sessionDuration) });
  if (req.context.sessionId) await sessions.deleteOne({ _id: req.context.sessionId });
  res.clearCookie('hms_login', cookieOptions);
  res.cookie('hms_session', raw, { ...cookieOptions, maxAge: sessionDuration });
  await req.audit('auth.login', user._id, user);
  res.redirect(303, user.mustChangePassword ? '/account/password' : '/dashboard');
});

app.post('/logout', signedIn, checkCsrf, async (req, res) => {
  await sessions.deleteOne({ _id: req.context.sessionId });
  res.clearCookie('hms_session', cookieOptions);
  await req.audit('auth.logout', req.context.user._id);
  res.redirect(303, '/login');
});

app.get('/account/password', signedIn, (req, res) => res.send(passwordPage(req.context)));

app.post('/account/password', signedIn, checkCsrf, async (req, res) => {
  const fail = error => res.status(400).send(passwordPage(req.context, error));
  const current = req.body.currentPassword;
  const password = req.body.newPassword;
  if (typeof current !== 'string' || current.length > 128 || !acceptablePassword(password) ||
      password !== req.body.confirmPassword || password === current) {
    return fail('Enter your current password and a different new password. Confirm the new password before continuing.');
  }
  const employee = await staff.findOne({ _id: req.context.user._id });
  if (!employee || !await verifyPassword(current, employee.passwordHash)) return fail('The current password is incorrect.');
  const result = await staff.updateOne({
    _id: employee._id, active: { $ne: false }, passwordHash: employee.passwordHash,
    authVersion: employee.authVersion ?? { $exists: false },
  }, {
    $set: { passwordHash: await hashPassword(password), mustChangePassword: false, updatedAt: new Date() },
    $inc: { authVersion: 1 },
  });
  if (!result.modifiedCount) return fail('Your account changed. Sign in and try again.');
  await sessions.deleteOne({ _id: req.context.sessionId });
  res.clearCookie('hms_session', cookieOptions);
  await req.audit('auth.password_changed', req.context.user._id);
  res.redirect(303, '/login?password=changed');
});

registerStaffRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, today });

registerPatientRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, field, validDate, today });
registerVisitRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, field, eatNow });
registerNursingRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, field });
registerLaboratoryRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, field, validDate, today });
registerPharmacyRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, field, validDate, today });
registerBillingRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, field, validDate, today });
registerPriceManagement(app, { getDatabase, signedIn, requirePermission, field, today });
registerBillingRules(app, { getDatabase, signedIn, requirePermission, checkCsrf, field });
registerConsultationFees(app, { getDatabase, signedIn, requirePermission, checkCsrf, field, validDate, today });
registerReportRoutes(app, { getDatabase, signedIn, requirePermission, field, validDate, today });
registerAuditRoutes(app, { getDatabase, signedIn, requirePermission });

async function renderAppointmentForm(req, res, { values = {}, error, message, status = 200 } = {}) {
  const query = field(req.query.patientSearch).slice(0, 120);
  const selectedId = id(values.patientId || '');
  const criteria = patientSearch(query);
  const [matches, selected, doctors] = await Promise.all([
    patients.find(criteria).sort({ _id: -1 }).limit(30).toArray(),
    selectedId ? patients.findOne({ _id: selectedId }) : null,
    staff.find(availableDoctors(), { projection: { name: 1 } }).sort({ name: 1 }).toArray(),
  ]);
  if (selected && !matches.some(patient => patient._id.equals(selected._id))) matches.unshift(selected);
  res.status(status).send(newAppointmentPage(req.context, {
    patients: matches, doctors, values, query, error, message, today: today(), slots: slotTimes,
  }));
}

app.get('/appointments/new', signedIn, canManage, (req, res) => {
  const selected = id(field(req.query.patient, 24));
  const registered = id(field(req.query.registered, 24));
  if (selected) return renderAppointmentForm(req, res, { values: { patientId: selected.toString() } });
  return renderAppointmentForm(req, res, registered
    ? { values: { patientId: registered.toString() }, message: 'Patient record saved.' } : {});
});

app.post('/appointments', signedIn, canManage, checkCsrf, async (req, res) => {
  const values = {
    patientId: field(req.body.patientId, 24), doctorId: field(req.body.doctorId, 24),
    date: field(req.body.date, 10), time: field(req.body.time, 5), reason: field(req.body.reason, 500),
  };
  const patientId = id(values.patientId);
  const doctorId = id(values.doctorId);
  const fail = error => renderAppointmentForm(req, res, { values, error, status: 400 });
  if (!patientId || !doctorId || !validDate(values.date) || !slotTimes.includes(values.time) ||
      !isFuture(values.date, values.time) || !values.reason || values.reason.length > 500) {
    return fail('Select a patient, a doctor and a future appointment time, then enter the reason for the visit.');
  }
  const [patient, doctor] = await Promise.all([
    patients.findOne({ _id: patientId }), staff.findOne({ _id: doctorId, ...availableDoctors() }),
  ]);
  if (!patient || !doctor) return fail('Select a registered patient and an available doctor account.');
  const created = await appointments.insertOne({
    ...values, patientId, doctorId, patientName: patient.name, patientNumber: patient.patientNumber, legacyPatientNumber: patient.legacyPatientNumber, doctorName: doctor.name,
    status: 'pending', createdAt: new Date(), createdBy: req.context.user._id,
  });
  await req.audit('appointment.requested', created.insertedId);
  res.redirect(303, '/appointments?notice=submitted');
});

app.get('/appointments', signedIn, requirePermission('appointments.manage', 'appointments.assigned'), async (req, res) => {
  const query = field(req.query.q).slice(0, 120);
  const status = statuses.includes(req.query.status) ? req.query.status : '';
  const requestedPage = Number(field(req.query.page, 8));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100000 ? requestedPage : 1;
  const criteria = { kind: { $ne: 'walk_in' } };
  if (!can(req.context.user, 'appointments.manage')) criteria.doctorId = req.context.user._id;
  if (status) criteria.status = status;
  if (isShortPatientNumber(query)) Object.assign(criteria, patientRecordSearch(query));
  else if (query) criteria.$or = [{ patientName: search(query) }, { doctorName: search(query) }, { date: search(query) }];
  const items = await appointments.find(criteria, { projection: { patientId: 1, patientNumber: 1, legacyPatientNumber: 1, patientName: 1, doctorName: 1, date: 1, time: 1, reason: 1, status: 1, 'visit.status': 1 } }).sort({ date: -1, time: -1, _id: -1 })
    .skip((page - 1) * 20).limit(21).toArray();
  const notices = new Map([
    ['submitted', 'Appointment request submitted.'], ['approved', 'Appointment approved.'],
    ['cancelled', 'Appointment cancelled.'], ['conflict', 'This doctor already has an approved appointment at that time.'],
    ['past', 'That appointment time has passed. Cancel the request and submit a new one if needed.'],
    ['stale', 'The appointment status changed. Review the current status and try again if needed.'],
    ['checked-in', 'A checked-in appointment is managed from Visits.'],
  ]);
  const code = req.query.notice;
  const notice = notices.get(code);
  res.send(appointmentList(req.context, {
    items: items.slice(0, 20), query, status, page, today: today(), hasNext: items.length > 20 && page < 100000,
    ...(['conflict', 'past', 'stale', 'checked-in'].includes(code) ? { error: notice } : { notice }),
  }));
});

app.post('/appointments/:id/status', signedIn, canManage, checkCsrf, async (req, res) => {
  const appointmentId = id(req.params.id);
  const status = req.body.status;
  if (!appointmentId || !['approved', 'cancelled'].includes(status)) {
    return reject(res, req.context, 400, 'Invalid request', 'Select a valid appointment and status.');
  }
  const appointment = await appointments.findOne({ _id: appointmentId, kind: { $ne: 'walk_in' } });
  if (!appointment) return reject(res, req.context, 404, 'Appointment not found', 'Open the appointment list and try again.');
  if (appointment.visit) return res.redirect(303, '/appointments?notice=checked-in');
  if (status === 'approved' && !isFuture(appointment.date, appointment.time)) {
    return res.redirect(303, '/appointments?notice=past');
  }
  const allowed = status === 'approved' ? ['pending'] : ['pending', 'approved'];
  try {
    const result = await appointments.updateOne({ _id: appointmentId, status: { $in: allowed }, visit: { $exists: false } }, {
      $set: { status, updatedAt: new Date(), updatedBy: req.context.user._id },
    });
    if (result.modifiedCount) await req.audit('appointment.' + status, appointmentId);
    res.redirect(303, '/appointments?notice=' + (result.modifiedCount ? status : 'stale'));
  } catch (error) {
    if (error.code !== 11000) throw error;
    res.redirect(303, '/appointments?notice=conflict');
  }
});

app.use((req, res) => reject(res, req.context, 404, 'Page not found', 'Check the address or return to the system.'));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.status === 400 || error.status === 413) {
    return reject(res, req.context, error.status, 'Invalid request', 'Return to the form and check the information you entered.');
  }
  console.error(error.name, error.code || '');
  reject(res, req.context, 500, 'Something went wrong', 'Please try again.');
});

export { getDatabase };
export default app;
