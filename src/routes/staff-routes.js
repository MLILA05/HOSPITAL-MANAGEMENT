import { ObjectId } from 'mongodb';
import { acceptablePassword, hashPassword, verifyPassword } from '../lib/auth.js';
import { writeAudit } from '../lib/audit.js';
import { can, roles, userRoles } from '../lib/roles.js';
import { formatPrice } from '../lib/laboratory.js';
import { dashboardPage, departmentsPage, errorPage, hospitalConfigurationPage, staffPage, staffPasswordPage } from '../views/index.js';

const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max + 1) : '';
const objectId = value => /^[a-f0-9]{24}$/i.test(value) ? ObjectId.createFromHexString(value) : null;
const active = { $ne: false };
const managed = { role: { $ne: 'admin' }, roles: { $ne: 'admin' } };

const laboratoryAccess = (roles, body) => ({
  verify: roles.includes('lab_technician') && body.labVerify === 'yes',
  publish: roles.includes('lab_technician') && body.labPublish === 'yes',
});

function selectedRoles(raw) {
  const selected = typeof raw === 'string' ? [raw] : Array.isArray(raw) ? raw : [];
  return [...new Set(selected)];
}

function pageOptions(raw) {
  const page = Number(raw);
  return Number.isSafeInteger(page) && page >= 1 && page <= 100000 ? page : 1;
}

const pageSize = 20;

export function registerStaffRoutes(app, { getDatabase, signedIn, requirePermission, checkCsrf, today }) {
  const manageStaff = requirePermission('staff.manage');
  const manageDepartments = requirePermission('departments.manage');

  app.get('/configuration', signedIn, requirePermission('services.manage'), (req, res) =>
    res.send(hospitalConfigurationPage(req.context)));

  app.get('/dashboard', signedIn, async (req, res) => {
    const { staff, departments, patients, appointments, medicines, medicineBatches, invoices, payments } = await getDatabase();
    const { user } = req.context;
    const date = today();
    const metrics = [];
    if (can(user, 'operations.summary')) {
      metrics.push(
        ['Registered patients', patients.countDocuments()],
        ['Active staff', staff.countDocuments({ active })],
        ['Active departments', departments.countDocuments({ active })],
        ['Appointments today', appointments.countDocuments({ date, status: { $in: ['pending','approved'] } })],
        ['Patients waiting', appointments.countDocuments({ 'visit.status': 'waiting' })],
        ['Active consultations', appointments.countDocuments({ 'visit.status': 'in_consultation' })],
        ['Visits with laboratory work pending', appointments.countDocuments({
          'visit.labOrders.status': { $in: ['requested','accepted','collected','entered','verified'] },
        })],
        ['Active medicines', medicines.countDocuments({ active: true })],
        ['Expired batches with stock', medicineBatches.countDocuments({ expiresOn: { $lt: date }, quantity: { $gt: 0 } })],
      );
    } else if (can(user, 'appointments.manage')) {
      metrics.push(
        ['Pending requests', appointments.countDocuments({ status: 'pending', date: { $gte: date } })],
        ['Approved today', appointments.countDocuments({ date, status: 'approved' })],
        ['Patients waiting', appointments.countDocuments({ 'visit.status': 'waiting' })],
      );
    } else if (can(user, 'appointments.assigned')) {
      metrics.push(
        ['My appointments today', appointments.countDocuments({ doctorId: user._id, date, status: 'approved' })],
        ['My upcoming appointments', appointments.countDocuments({ doctorId: user._id, date: { $gte: date }, status: 'approved' })],
        ['My waiting patients', appointments.countDocuments({ doctorId: user._id, 'visit.status': 'waiting' })],
      );
    } else if (can(user, 'nursing.record')) {
      const assigned = { 'visit.nurse.staffId': user._id };
      metrics.push(
        ['My assigned open visits', appointments.countDocuments({
          ...assigned, 'visit.status': { $in: ['waiting', 'in_consultation'] },
        })],
        ['My assigned patients waiting', appointments.countDocuments({ ...assigned, 'visit.status': 'waiting' })],
      );
    } else if (can(user, 'pharmacy.dispense')) {
      metrics.push(
        ['Visits with prescriptions awaiting dispensing', appointments.countDocuments({ 'visit.prescriptions.status': 'issued' })],
        ['Expired batches with stock', medicineBatches.countDocuments({ expiresOn: { $lt: date }, quantity: { $gt: 0 } })],
      );
    }
    if (can(user, 'operations.summary') || can(user, 'billing.manage')) {
      const starts = new Date(date + 'T00:00:00+03:00');
      const ends = new Date(starts.valueOf() + 86400000);
      const revenue = payments.aggregate([
        { $match: { createdAt: { $gte: starts, $lt: ends } } },
        { $group: { _id: null, total: { $sum: { $toDecimal: '$amountMinor' } } } },
      ]).next().then(row => 'TZS ' + formatPrice(row?.total.toString() || 0));
      metrics.push(
        ['Payments received today (EAT)', revenue],
        ['Outstanding invoices', invoices.countDocuments({ status: { $in: ['unpaid','partial'] } })],
      );
    }
    const figures = await Promise.all(metrics.map(async ([label, count]) => [label, await count]));
    res.send(dashboardPage(req.context, figures));
  });

  async function renderStaff(req, res, { values = {}, error, status = 200, editing } = {}) {
    const { staff, departments } = await getDatabase();
    const page = pageOptions(req.query.page);
    const q = text(req.query.q, 100).slice(0, 100);
    const regex = q ? new RegExp(RegExp.escape(q), 'i') : null;
    const criteria = regex ? { $or: [{ name: regex }, { username: regex }] } : {};
    const [rows, units] = await Promise.all([
      staff.find(criteria, { projection: { passwordHash: 0, authVersion: 0 } })
        .sort({ name: 1, _id: 1 }).skip((page - 1) * pageSize).limit(pageSize + 1).toArray(),
      departments.find({}, { projection: { name: 1, active: 1 } }).sort({ name: 1 }).toArray(),
    ]);
    const message = {
      created: 'Staff account created.', updated: 'Staff account updated.',
      password_reset: 'Password reset. The staff member must choose a new password at their next sign-in.',
    }[req.query.notice];
    res.status(status).send(staffPage(req.context, {
      rows: rows.slice(0, pageSize), units, message: typeof message === 'string' ? message : '',
      page, hasNext: rows.length > pageSize && page < 100000, q, values, error, editing,
    }));
  }

  app.get('/staff', signedIn, manageStaff, (req, res) => renderStaff(req, res));

  async function staffPassword(req, res) {
    const employeeId = objectId(req.params.id);
    const { client, staff, sessions, auditLogs } = await getDatabase();
    const criteria = { _id: employeeId, ...managed, active };
    const employee = employeeId && await staff.findOne(criteria, {
      projection: { name: 1, username: 1, ...(req.method === 'POST' ? { passwordHash: 1, authVersion: 1 } : {}) },
    });
    if (!employee) return res.status(404).send(errorPage(req.context, 'Staff account unavailable',
      'Open Staff and select an active staff account to reset its password.'));
    const render = (status, error) => res.status(status).send(staffPasswordPage(req.context, employee, error));
    if (req.method === 'GET') return render(200);

    const { password, confirmPassword } = req.body ?? {};
    if (!acceptablePassword(password) || password !== confirmPassword) {
      return render(400, 'Use at least 12 characters and at most 72 UTF-8 bytes. Enter the same password in both fields.');
    }
    if (await verifyPassword(password, employee.passwordHash)) {
      return render(400, 'Choose a temporary password that differs from the current password.');
    }
    const passwordHash = await hashPassword(password);
    const actor = req.context.user;
    const changed = await client.withSession(session => session.withTransaction(async () => {
      const result = await staff.updateOne({
        ...criteria, passwordHash: employee.passwordHash ?? { $exists: false },
        authVersion: employee.authVersion ?? { $exists: false },
      }, {
        $set: { passwordHash, mustChangePassword: true, updatedAt: new Date(), updatedBy: actor._id },
        $inc: { authVersion: 1 },
      }, { session });
      if (!result.modifiedCount) return false;
      await sessions.deleteMany({ staffId: employeeId }, { session });
      await writeAudit(auditLogs, actor, 'staff.password_reset', employeeId, session);
      return true;
    }));
    if (!changed) return render(409, 'The account changed while you were resetting its password. Open Staff and try again.');
    return res.redirect(303, '/staff?notice=password_reset');
  }

  app.get('/staff/:id/password', signedIn, manageStaff, staffPassword);
  app.post('/staff/:id/password', signedIn, manageStaff, checkCsrf, staffPassword);

  app.post('/staff', signedIn, manageStaff, checkCsrf, async (req, res) => {
    const { staff, departments } = await getDatabase();
    const values = {
      username: text(req.body.username, 40).toLowerCase(), name: text(req.body.name, 100),
      roles: selectedRoles(req.body.roles), departmentId: text(req.body.departmentId, 24),
    };
    const departmentId = objectId(values.departmentId);
    values.labAccess = laboratoryAccess(values.roles, req.body);
    const password = req.body.password;
    const fail = error => renderStaff(req, res, { values, error, status: 400 });
    if (!values.name || values.name.length > 100 || !/^[a-z0-9._-]{3,40}$/.test(values.username) ||
        !acceptablePassword(password) || !values.roles.length ||
        values.roles.some(role => role === 'admin' || !roles.includes(role))) {
      return fail('Enter a name, a valid username, at least one role and a password of at least 12 characters and at most 72 UTF-8 bytes.');
    }
    if (!departmentId || !await departments.findOne({ _id: departmentId, active })) {
      return fail('Select an active department.');
    }
    let createdId;
    try {
      const created = await staff.insertOne({
        ...values, departmentId, active: true, mustChangePassword: true, authVersion: 0, recordVersion: 0, createdAt: new Date(),
        createdBy: req.context.user._id, passwordHash: await hashPassword(password),
      });
      createdId = created.insertedId;
    } catch (error) {
      if (error.code !== 11000) throw error;
      return fail('That username is already in use.');
    }
    await req.audit('staff.created', createdId);
    res.redirect(303, '/staff?notice=created');
  });

  app.get('/staff/:id/edit', signedIn, manageStaff, async (req, res) => {
    const { staff } = await getDatabase();
    const employeeId = objectId(req.params.id);
    const employee = employeeId && await staff.findOne({ _id: employeeId, ...managed }, { projection: { passwordHash: 0 } });
    if (!employee) return renderStaff(req, res, { error: 'That staff account cannot be edited here.', status: 404 });
    return renderStaff(req, res, {
      editing: employeeId,
      values: { ...employee, roles: userRoles(employee), departmentId: employee.departmentId?.toString() },
    });
  });

  app.post('/staff/:id', signedIn, manageStaff, checkCsrf, async (req, res) => {
    const { staff, departments } = await getDatabase();
    const employeeId = objectId(req.params.id);
    const employee = employeeId && await staff.findOne({ _id: employeeId, ...managed });
    if (!employee) return renderStaff(req, res, { error: 'That staff account cannot be edited here.', status: 404 });
    const revision = text(req.body.revision, 15);
    const values = {
      name: text(req.body.name, 100), roles: selectedRoles(req.body.roles),
      departmentId: text(req.body.departmentId, 24), active: req.body.active === 'yes',
      recordVersion: employee.recordVersion, username: employee.username,
    };
    values.labAccess = laboratoryAccess(values.roles, req.body);
    const fail = (error, status = 400) => renderStaff(req, res, { values, editing: employeeId, error, status });
    if (revision !== String(employee.recordVersion ?? 0)) {
      return renderStaff(req, res, { error: 'This account changed. Open it again to review the latest details.', status: 409 });
    }
    const departmentId = objectId(values.departmentId);
    const existingDepartment = employee.departmentId?.toString();
    if ((!departmentId && (values.departmentId || existingDepartment)) ||
        (departmentId && values.departmentId !== existingDepartment &&
          !await departments.findOne({ _id: departmentId, active }))) {
      return fail('Select an active department.');
    }
    if (!values.name || values.name.length > 100 || !values.roles.length ||
        values.roles.some(role => role === 'admin' || !roles.includes(role))) {
      return fail('Enter a name and select at least one staff role.');
    }
    const accessChanged = values.active !== (employee.active !== false) ||
      values.labAccess.verify !== (employee.labAccess?.verify === true) ||
      values.labAccess.publish !== (employee.labAccess?.publish === true) ||
      [...values.roles].sort().join() !== userRoles(employee).sort().join();
    const result = await staff.updateOne({
      _id: employeeId, ...managed, recordVersion: employee.recordVersion ?? { $exists: false },
    }, {
      $set: { name: values.name, roles: values.roles, active: values.active, departmentId, labAccess: values.labAccess,
        updatedAt: new Date(), updatedBy: req.context.user._id },
      $unset: { role: '' },
      $inc: { recordVersion: 1, ...(accessChanged ? { authVersion: 1 } : {}) },
    });
    if (!result.modifiedCount) {
      return renderStaff(req, res, { error: 'This account changed. Open it again to review the latest details.', status: 409 });
    }
    await req.audit('staff.updated', employeeId);
    res.redirect(303, '/staff?notice=updated');
  });

  async function renderDepartments(req, res, { values = {}, editing, error, status = 200 } = {}) {
    const { departments } = await getDatabase();
    const page = pageOptions(req.query.page);
    const rows = await departments.find().sort({ name: 1, _id: 1 })
      .skip((page - 1) * pageSize).limit(pageSize + 1).toArray();
    res.status(status).send(departmentsPage(req.context, {
      rows: rows.slice(0, pageSize), page, hasNext: rows.length > pageSize && page < 100000,
      message: req.query.notice === 'saved' ? 'Department saved.' : '', values, editing, error,
    }));
  }

  app.get('/departments', signedIn, manageDepartments, (req, res) => renderDepartments(req, res));

  app.get('/departments/:id/edit', signedIn, manageDepartments, async (req, res) => {
    const { departments } = await getDatabase();
    const departmentId = objectId(req.params.id);
    const department = departmentId && await departments.findOne({ _id: departmentId });
    if (!department) return renderDepartments(req, res, { error: 'Department not found.', status: 404 });
    return renderDepartments(req, res, { values: department, editing: departmentId });
  });

  async function saveDepartment(req, res) {
    const { departments } = await getDatabase();
    const editing = req.params.id ? objectId(req.params.id) : null;
    if (req.params.id && !editing) return renderDepartments(req, res, { error: 'Department not found.', status: 404 });
    const values = {
      name: text(req.body.name, 100), code: text(req.body.code, 20).toUpperCase(),
      active: editing ? req.body.active === 'yes' : true,
    };
    if (!values.name || values.name.length > 100 || !/^[A-Z0-9_-]{2,20}$/.test(values.code)) {
      return renderDepartments(req, res, {
        values, editing, error: 'Enter a department name and a code of 2 to 20 letters, digits, hyphens or underscores.', status: 400,
      });
    }
    const data = { ...values, nameKey: values.name.toLowerCase(), updatedAt: new Date(), updatedBy: req.context.user._id };
    let departmentKey = editing;
    try {
      if (editing) {
        const result = await departments.updateOne({ _id: editing }, { $set: data });
        if (!result.matchedCount) return renderDepartments(req, res, { error: 'Department not found.', status: 404 });
      } else {
        departmentKey = (await departments.insertOne({ ...data, createdAt: data.updatedAt, createdBy: data.updatedBy })).insertedId;
      }
    } catch (error) {
      if (error.code !== 11000) throw error;
      return renderDepartments(req, res, { values, editing, error: 'The department code or name is already in use.', status: 409 });
    }
    await req.audit('department.updated', departmentKey);
    res.redirect(303, '/departments?notice=saved');
  }

  app.post('/departments', signedIn, manageDepartments, checkCsrf, saveDepartment);
  app.post('/departments/:id', signedIn, manageDepartments, checkCsrf, saveDepartment);
}
