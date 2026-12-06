import assert from 'node:assert/strict';
import { randomUUID, scryptSync } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { hashPassword } from '../auth.js';

const initialPassword = 'Test-initial-password';
const newPassword = 'Test-personal-password';

test('staff management, sign-in and role-based access', async () => {
  process.env.MONGODB_URI = process.env.HMS_TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017';
  process.env.MONGODB_DATABASE = 'hms_test_' + randomUUID().replaceAll('-', '');
  process.env.SECURE_COOKIES = 'false';
  const { default: app, getDatabase } = await import('../server.js');
  const { client, staff, departments } = await getDatabase();
  const listener = app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const base = 'http://127.0.0.1:' + listener.address().port;
  try {
    const legacySalt = 'a'.repeat(32);
    const legacyHash = legacySalt + '$' + scryptSync(initialPassword, legacySalt, 64).toString('hex');
    const { insertedId: doctorId } = await staff.insertOne({
      name: 'Existing Doctor', username: 'legacydoctor', role: 'doctor', passwordHash: legacyHash,
    });
    const { insertedId: adminId } = await staff.insertOne({
      name: 'Administrator', username: 'testadmin', role: 'admin', passwordHash: await hashPassword(initialPassword),
    });

    function browser() {
      const cookies = new Map();
      let csrf;
      async function request(path, values) {
        const response = await fetch(base + path, {
          method: values ? 'POST' : 'GET', redirect: 'manual',
          headers: {
            'Cookie': [...cookies.values()].join('; '),
            ...(values ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
          },
          ...(values ? { body: new URLSearchParams([['csrf', csrf ?? ''], ...Object.entries(values).flatMap(
            ([key, value]) => Array.isArray(value) ? value.map(entry => [key, entry]) : [[key, value]],
          )]) } : {}),
        });
        for (const line of response.headers.getSetCookie()) {
          const pair = line.split(';')[0];
          const [key, value] = pair.split('=');
          if (value) cookies.set(key, pair);
          else cookies.delete(key);
        }
        const body = await response.text();
        csrf = body.match(/name="csrf" value="([a-f0-9]{64})"/)?.[1] || csrf;
        return { status: response.status, location: response.headers.get('location'), body };
      }
      return {
        request,
        async login(username, password = initialPassword) {
          await request('/login');
          return request('/login', { username, password });
        },
      };
    }

    const admin = browser();
    assert.equal((await admin.login('testadmin')).location, '/dashboard');
    assert.match((await admin.request('/dashboard')).body, /Active staff/);
    assert.equal((await admin.request('/patients/new')).status, 403);
    assert.equal((await admin.request('/appointments')).status, 403);
    assert.equal((await admin.request('/staff/' + adminId + '/edit')).status, 404);
    assert.equal((await browser().request('/departments')).location, '/login');

    assert.equal((await admin.request('/departments', { name: 'Outpatient', code: 'OPD' })).location, '/departments?notice=saved');
    assert.equal((await admin.request('/departments', { name: 'outpatient', code: 'OTHER' })).status, 409);
    const departmentId = (await departments.findOne({ code: 'OPD' }))._id.toString();
    const employee = { name: 'Test Employee', username: 'qaemployee', password: initialPassword,
      roles: ['receptionist', 'doctor'], departmentId };
    assert.equal((await admin.request('/staff', { ...employee, roles: ['admin'] })).status, 400);
    assert.equal((await admin.request('/staff', employee)).location, '/staff?notice=created');
    assert.equal((await admin.request('/staff', employee)).status, 400);
    const employeeId = (await staff.findOne({ username: employee.username }))._id.toString();
    const staffSearch = await admin.request('/staff?q=qaemployee');
    assert.match(staffSearch.body, /Test Employee/);
    assert.doesNotMatch(staffSearch.body, /argon2|\$2b\$|Test-initial-password/);

    const employeeBrowser = browser();
    assert.equal((await employeeBrowser.login(employee.username)).location, '/account/password');
    assert.equal((await employeeBrowser.request('/dashboard')).location, '/account/password');
    assert.equal((await employeeBrowser.request('/account/password')).status, 200);
    assert.equal((await employeeBrowser.request('/account/password', {
      currentPassword: 'wrong-password', newPassword, confirmPassword: newPassword,
    })).status, 400);
    assert.equal((await employeeBrowser.request('/account/password', {
      currentPassword: initialPassword, newPassword, confirmPassword: newPassword,
    })).location, '/login?password=changed');
    assert.equal((await employeeBrowser.login(employee.username)).status, 401);
    assert.equal((await employeeBrowser.login(employee.username, newPassword)).location, '/dashboard');
    assert.match((await employeeBrowser.request('/dashboard')).body, /Receptionist, Doctor/);
    assert.equal((await employeeBrowser.request('/staff')).status, 403);
    assert.equal((await employeeBrowser.request('/patients/new')).status, 200);
    const legacyDoctor = browser();
    assert.equal((await legacyDoctor.login('legacydoctor')).location, '/dashboard');
    assert.equal((await legacyDoctor.request('/appointments')).status, 200);
    assert.equal((await legacyDoctor.request('/patients/new')).status, 403);
    assert.equal((await legacyDoctor.request('/departments')).status, 403);

    assert.equal((await employeeBrowser.request('/patients', {
      name: 'Sample Patient', dateOfBirth: '1990-01-01', phone: '0712 345 678',
    })).status, 303);
    const form = await employeeBrowser.request('/appointments/new');
    assert.match(form.body, /Sample Patient/);
    assert.match(form.body, new RegExp('value="' + doctorId + '">Existing Doctor'));
    const patientId = form.body.match(/<option value="([a-f\d]{24})">Sample Patient/)[1];
    const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    assert.equal((await employeeBrowser.request('/appointments', {
      patientId, doctorId, date, time: '09:00', reason: 'Test Appointment',
    })).location, '/appointments?notice=submitted');
    assert.match((await legacyDoctor.request('/appointments')).body, /Test Appointment/);
    assert.doesNotMatch((await legacyDoctor.request('/appointments')).body, />Approve</);

    assert.equal((await admin.request('/staff/' + employeeId, {
      ...employee, revision: '0', roles: ['receptionist'],
    })).location, '/staff?notice=updated');
    assert.equal((await employeeBrowser.request('/dashboard')).location, '/login');
    assert.equal((await employeeBrowser.login(employee.username, newPassword)).status, 401);
    assert.equal((await admin.request('/staff/' + employeeId, { ...employee, revision: '0', active: 'yes' })).status, 409);
    assert.equal((await admin.request('/staff/' + employeeId, {
      ...employee, revision: '1', roles: ['nurse'], active: 'yes',
    })).location, '/staff?notice=updated');
    assert.equal((await employeeBrowser.login(employee.username, newPassword)).location, '/dashboard');
    assert.match((await employeeBrowser.request('/dashboard')).body, /Nursing and vital signs/);
    assert.equal((await employeeBrowser.request('/appointments')).status, 403);

    assert.equal((await admin.request('/departments/' + departmentId, { name: 'Outpatient', code: 'OPD' })).location,
      '/departments?notice=saved');
    assert.equal((await admin.request('/staff', { ...employee, username: 'differentuser' })).status, 400);
    assert.equal((await employeeBrowser.request('/logout', {})).location, '/login');
    assert.equal((await employeeBrowser.request('/dashboard')).location, '/login');
  } finally {
    await new Promise(resolve => listener.close(resolve));
    try {
      await client.db(process.env.MONGODB_DATABASE).dropDatabase();
    } finally {
      await client.close();
    }
  }
});
