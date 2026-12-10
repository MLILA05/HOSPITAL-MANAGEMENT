import assert from 'node:assert/strict';
import { randomUUID, scryptSync } from 'node:crypto';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import { migratePatientNumbers } from '../src/lib/patients.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { hashPassword } from '../src/lib/auth.js';

const initialPassword = 'Test-initial-password';
const newPassword = 'Test-personal-password';

test('hospital workflows enforce role-based access through reporting and exports', async () => {
  process.env.MONGODB_URI = process.env.HMS_TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017';
  process.env.MONGODB_DATABASE = 'hms_test_' + randomUUID().replaceAll('-', '');
  process.env.SECURE_COOKIES = 'false';
  const { default: app, getDatabase } = await import('../src/app.js');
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
    const { insertedIds: nurseIds } = await staff.insertMany([
      { name: 'First Nurse', username: 'testnurse', roles: ['nurse'], passwordHash: legacyHash },
      { name: 'Second Nurse', username: 'secondnurse', roles: ['nurse'], passwordHash: legacyHash },
    ]);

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
        return { status: response.status, location: response.headers.get('location'), body, headers: response.headers };
      }
      return {
        request,
        async download(path) {
          const response = await fetch(base + path, {
            redirect: 'manual', headers: { Cookie: [...cookies.values()].join('; ') },
          });
          return {
            status: response.status, type: response.headers.get('content-type'),
            disposition: response.headers.get('content-disposition'), data: Buffer.from(await response.arrayBuffer()),
          };
        },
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
    assert.equal((await admin.request('/patients')).status, 403);
    assert.equal((await admin.request('/appointments')).status, 403);
    assert.equal((await admin.request('/staff/' + adminId + '/edit')).status, 404);
    assert.equal((await browser().request('/departments')).location, '/login');
    assert.equal((await browser().request('/configuration')).location, '/login');
    const configuration = await admin.request('/configuration');
    assert.equal(configuration.status, 200);
    assert.match(configuration.body, /<h1>Hospital configuration<\/h1>/);
    for (const path of ['/lab-tests', '/medicines', '/services', '/consultation-fees', '/billing-rules', '/price-management', '/departments']) {
      assert.ok(configuration.body.includes('class="panel configuration-link" href="' + path + '"'), path);
      assert.equal((await admin.request(path)).status, 200);
    }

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

    const sample = { name: 'Sample Patient', dateOfBirth: '1990-01-01', phone: '0712 345 678', sex: 'female', address: 'Dar es Salaam' };
    const registration = await employeeBrowser.request('/patients', sample);
    assert.equal(registration.status, 303);
    const profilePath = registration.location.split('?')[0];
    const patientId = profilePath.split('/').at(-1);
    const profile = await employeeBrowser.request(registration.location);
    const patientNumber = profile.body.match(/value="(HMS-\d+)" readonly data-registered-number/)?.[1];
    assert.equal(patientNumber, 'HMS-1');
    assert.match(profile.body, /data-copy-patient-number/);
    assert.doesNotMatch((await employeeBrowser.request(profilePath)).body, /data-patient-registered/);
    assert.match(profile.body, new RegExp(patientNumber));
    assert.match(profile.body, /Dar es Salaam/);
    assert.match(profile.body, /No appointments or visits to display/);
    for (const q of [patientNumber, 'HMS-' + patientId.toUpperCase(), 'Sample', '0712 345']) {
      assert.match((await employeeBrowser.request('/patients?' + new URLSearchParams({ q }))).body, /Sample Patient/);
    }
    assert.equal((await admin.request(profilePath)).status, 403);
    assert.equal((await legacyDoctor.request('/patients')).status, 403);
    assert.equal((await legacyDoctor.request(profilePath)).status, 404);
    const demographicFields = { ...sample, name: 'Sample Patient Updated', revision: '0', address: 'Arusha' };
    assert.equal((await employeeBrowser.request(profilePath + '/edit', demographicFields)).status, 303);
    assert.equal((await employeeBrowser.request(profilePath + '/edit', { ...demographicFields, address: 'Stale change' })).status, 409);
    const amended = await employeeBrowser.request(profilePath);
    assert.match(amended.body, /Arusha/);
    assert.match(amended.body, new RegExp(patientNumber));
    assert.doesNotMatch(amended.body, /Stale change/);
    const patientDatabase = await getDatabase();
    const { patients } = patientDatabase;
    const { insertedId: oldPatient } = await patients.insertOne({
      name: 'Existing Patient', dateOfBirth: '1989-01-01', phone: '0712001111',
    });
    assert.match((await employeeBrowser.request('/patients/' + oldPatient)).body,
      new RegExp('HMS-' + oldPatient.toString().toUpperCase()));
    const { insertedId: sixDigitPatient } = await patients.insertOne({
      name: 'Six Digit Patient', patientNumber: '100005', dateOfBirth: '1985-01-01', phone: '0712001112',
    });
    await migratePatientNumbers(patientDatabase);
    await migratePatientNumbers(patientDatabase);
    assert.equal((await patients.findOne({ _id: oldPatient })).patientNumber, 'HMS-2');
    assert.equal((await patients.findOne({ _id: sixDigitPatient })).patientNumber, 'HMS-3');
    assert.match((await employeeBrowser.request('/patients?q=100005')).body, /Six Digit Patient/);
    assert.equal((await employeeBrowser.request('/patients/' + oldPatient + '/edit', {
      ...sample, name: 'Existing Patient Updated', revision: '0',
    })).status, 303);

    const form = await employeeBrowser.request('/appointments/new?patient=' + patientId);
    assert.match(form.body, new RegExp('value="' + patientId + '" selected>Sample Patient Updated'));
    assert.match(form.body, new RegExp('value="' + doctorId + '">Existing Doctor'));
    const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    assert.equal((await employeeBrowser.request('/appointments', {
      patientId, doctorId, date, time: '09:00', reason: 'Test Appointment',
    })).location, '/appointments?notice=submitted');
    assert.match((await legacyDoctor.request('/appointments')).body, /Test Appointment/);
    assert.doesNotMatch((await legacyDoctor.request('/appointments')).body, />Approve</);
    assert.equal((await legacyDoctor.request(profilePath)).status, 404);
    const list = await employeeBrowser.request('/appointments');
    const statusPath = list.body.match(/action="(\/appointments\/[a-f\d]{24}\/status)"/)[1];
    assert.equal((await employeeBrowser.request(statusPath, { status: 'approved' })).location,
      '/appointments?notice=approved');
    const authorizedProfile = await legacyDoctor.request(profilePath);
    assert.equal(authorizedProfile.status, 200);
    assert.match(authorizedProfile.body, /Test Appointment/);
    assert.equal((await legacyDoctor.request(profilePath + '/edit')).status, 403);
    assert.doesNotMatch((await employeeBrowser.request(profilePath)).body, /Test Appointment/);
    assert.equal((await employeeBrowser.request(statusPath, { status: 'cancelled' })).location,
      '/appointments?notice=cancelled');
    assert.equal((await legacyDoctor.request(profilePath)).status, 404);
    const walkIn = await employeeBrowser.request('/visits/new?patient=' + patientId);
    const intake = walkIn.body.match(/name="intake" value="([a-f\d]{24})"/)[1];
    const walkInData = { patientId, doctorId, intake, reason: 'Sample walk-in reason' };
    assert.equal((await legacyDoctor.request('/visits', walkInData)).status, 403);
    assert.equal((await admin.request('/visits')).status, 403);
    const repeats = await Promise.all([
      employeeBrowser.request('/visits', walkInData), employeeBrowser.request('/visits', walkInData),
    ]);
    assert.ok(repeats.every(response => response.location === '/visits?notice=walk-in'));
    const { appointments } = await getDatabase();
    assert.equal(await appointments.countDocuments({ kind: 'walk_in' }), 1);
    assert.doesNotMatch((await employeeBrowser.request('/appointments')).body, /Sample walk-in reason/);
    assert.match((await legacyDoctor.request('/visits?status=waiting')).body, /Open consultation/);
    assert.match((await legacyDoctor.request(profilePath)).body, /Walk-in/);
    const consultPath = '/visits/' + intake + '/consultation';
    const assignmentPath = '/visits/' + intake + '/nurse';
    const nursingPath = '/nursing/' + intake;
    const nurse = browser();
    const secondNurse = browser();
    assert.equal((await nurse.login('testnurse')).location, '/dashboard');
    assert.equal((await secondNurse.login('secondnurse')).location, '/dashboard');
    assert.match((await nurse.request('/nursing')).body, /No assigned visits found/);
    assert.equal((await nurse.request(nursingPath)).status, 404);
    assert.equal((await nurse.request(assignmentPath)).status, 403);
    assert.equal((await admin.request('/nursing')).status, 403);
    assert.equal((await employeeBrowser.request(nursingPath)).status, 403);
    assert.match((await employeeBrowser.request(assignmentPath)).body, /First Nurse/);
    assert.equal((await employeeBrowser.request(assignmentPath, { nurseId: doctorId, revision: '0' })).status, 400);
    assert.equal((await employeeBrowser.request(assignmentPath, { nurseId: nurseIds[0], revision: '0' })).location,
      '/visits?notice=nurse-assigned');
    assert.match((await nurse.request('/nursing?q=' + patientNumber)).body, /Sample Patient Updated/);
    assert.equal((await secondNurse.request(nursingPath)).status, 404);
    const assessment = await nurse.request(nursingPath);
    assert.doesNotMatch(assessment.body, /Sample walk-in reason/);
    const entryKey = assessment.body.match(/name="entryKey" value="([a-f\d]{24})"/)[1];
    const values = { entryKey, revision: '1', systolic: '120', diastolic: '80', temperature: '36.75',
      pulse: '78', respiratoryRate: '16', oxygenSaturation: '98', weight: '64.6', height: '167', observations: 'Sample assessment <QA>' };
    assert.equal((await nurse.request(nursingPath, { ...values, diastolic: '' })).status, 400);
    assert.equal((await nurse.request(nursingPath, { ...values, oxygenSaturation: '101' })).status, 400);
    const submissions = await Promise.all([nurse.request(nursingPath, values), nurse.request(nursingPath, values)]);
    assert.ok(submissions.every(response => response.location === nursingPath + '?notice=saved'));
    assert.equal((await appointments.findOne({ _id: new ObjectId(intake) })).visit.assessments.length, 1);
    assert.equal((await nurse.request(nursingPath, { ...values, pulse: '80' })).status, 409);
    assert.match((await legacyDoctor.request(consultPath)).body, /Sample assessment &lt;QA&gt;/);
    assert.doesNotMatch((await employeeBrowser.request('/visits')).body, /Sample assessment/);
    assert.equal((await employeeBrowser.request(assignmentPath, { nurseId: nurseIds[1], revision: '0' })).status, 409);
    assert.equal((await employeeBrowser.request(assignmentPath, { nurseId: nurseIds[1], revision: '1' })).location,
      '/visits?notice=nurse-assigned');
    assert.equal((await nurse.request(nursingPath)).status, 404);
    const reassigned = await secondNurse.request(nursingPath);
    assert.match(reassigned.body, /First Nurse/);
    const nextEntry = reassigned.body.match(/name="entryKey" value="([a-f\d]{24})"/)[1];
    assert.equal((await secondNurse.request(nursingPath, {
      entryKey: nextEntry, revision: '2', observations: 'Second nursing observation',
    })).location, nursingPath + '?notice=saved');
    assert.equal((await employeeBrowser.request(consultPath)).status, 404);
    assert.equal((await legacyDoctor.request(consultPath)).status, 200);
    assert.equal((await legacyDoctor.request(consultPath, { action: 'close', revision: '0' })).status, 400);
    const { labTests } = await getDatabase();
    const { insertedIds: labUsers } = await staff.insertMany([
      { name: 'Lab Technician', username: 'testlab', roles: ['lab_technician'], passwordHash: legacyHash, departmentId: new ObjectId(departmentId) },
      { name: 'Lab Reviewer', username: 'labreview', roles: ['lab_technician'], passwordHash: legacyHash, departmentId: new ObjectId(departmentId) },
    ]);
    const technician = browser();
    const reviewer = browser();
    assert.equal((await technician.login('testlab')).location, '/dashboard');
    assert.equal((await reviewer.login('labreview')).location, '/dashboard');
    await reviewer.request('/laboratory');
    assert.match((await technician.request('/laboratory')).body, /No laboratory orders found/);
    assert.equal((await technician.request('/lab-tests')).status, 403);
    assert.equal((await admin.request('/laboratory')).status, 403);
    assert.equal((await admin.request('/lab-tests', { code: 'TEST1', name: 'Sample Laboratory Test', price: '2500.75' })).location,
      '/lab-tests?notice=saved');
    assert.equal((await admin.request('/lab-tests', { code: 'TEST1', name: 'Duplicate', price: '200' })).status, 409);
    const labTestId = (await labTests.findOne({ code: 'TEST1' }))._id.toString();
    const orderForm = await legacyDoctor.request(consultPath);
    const orderId = orderForm.body.match(/name="orderId" value="([a-f\d]{24})"/)[1];
    assert.match(orderForm.body, /Sample Laboratory Test/);
    const orderUrl = '/visits/' + intake + '/lab-orders';
    const detailUrl = '/laboratory/' + intake + '/' + orderId;
    assert.equal((await employeeBrowser.request(orderUrl, { testId: labTestId, orderId })).status, 404);
    assert.equal((await legacyDoctor.request(orderUrl, { testId: labTestId, orderId })).location, consultPath + '?notice=lab-ordered');
    assert.equal((await legacyDoctor.request(orderUrl, { testId: labTestId, orderId })).location, consultPath + '?notice=lab-ordered');
    const queue = await technician.request('/laboratory?q=' + patientNumber + '&status=requested');
    assert.match(queue.body, /Sample Laboratory Test/);
    assert.equal((queue.body.match(/Open order/g) || []).length, 1);
    assert.equal((await legacyDoctor.request(detailUrl)).status, 403);
    assert.equal((await technician.request(detailUrl, { action: 'accept', revision: '0' })).location, detailUrl + '?notice=accepted');
    assert.equal((await technician.request(detailUrl, { action: 'collect', revision: '1', specimenType: 'Sample type', specimenReference: 'QA-ref' })).location,
      detailUrl + '?notice=collected');
    assert.equal((await technician.request(detailUrl, { action: 'enter', revision: '2', resultText: 'Recorded result <QA>', unit: 'Unit', referenceRange: 'Reference' })).location,
      detailUrl + '?notice=entered');
    assert.doesNotMatch((await legacyDoctor.request(consultPath)).body, /Recorded result/);
    assert.equal((await technician.request(detailUrl, { action: 'verify', revision: '3' })).status, 403);
    assert.equal((await reviewer.request(detailUrl, { action: 'publish', revision: '3' })).status, 403);
    const reviewerFields = { name: 'Lab Reviewer', roles: ['lab_technician'], departmentId, active: 'yes' };
    assert.equal((await admin.request('/staff/' + labUsers[1], { ...reviewerFields, revision: '0', labVerify: 'yes' })).location,
      '/staff?notice=updated');
    assert.equal((await reviewer.request(detailUrl)).location, '/login');
    assert.equal((await reviewer.login('labreview')).location, '/dashboard');
    await reviewer.request('/laboratory');
    assert.equal((await reviewer.request(detailUrl, { action: 'verify', revision: '3' })).location, detailUrl + '?notice=verified');
    assert.equal((await reviewer.request(detailUrl, { action: 'publish', revision: '4' })).status, 403);
    assert.equal((await admin.request('/staff/' + labUsers[1], {
      ...reviewerFields, revision: '1', labVerify: 'yes', labPublish: 'yes',
    })).location, '/staff?notice=updated');
    assert.equal((await reviewer.login('labreview')).location, '/dashboard');
    await reviewer.request('/laboratory');
    assert.equal((await reviewer.request(detailUrl, { action: 'publish', revision: '4' })).location, detailUrl + '?notice=published');
    assert.match((await legacyDoctor.request(consultPath)).body, /Recorded result &lt;QA&gt;/);
    assert.equal((await technician.request(detailUrl, { action: 'enter', revision: '5', resultText: 'Corrected result' })).status, 400);
    assert.equal((await technician.request(detailUrl, {
      action: 'enter', revision: '5', resultText: 'Corrected result', correctionReason: 'Sample correction',
    })).location, detailUrl + '?notice=entered');
    const unamended = await legacyDoctor.request(consultPath);
    assert.match(unamended.body, /Recorded result/);
    assert.doesNotMatch(unamended.body, /Corrected result/);
    assert.equal((await reviewer.request(detailUrl, { action: 'publish', revision: '6' })).status, 409);
    assert.equal((await reviewer.request(detailUrl, { action: 'verify', revision: '6' })).status, 303);
    assert.equal((await reviewer.request(detailUrl, { action: 'publish', revision: '7' })).status, 303);
    assert.match((await legacyDoctor.request(consultPath)).body, /Corrected result/);
    assert.match((await technician.request(detailUrl)).body, /Recorded result &lt;QA&gt;/);
    assert.equal((await admin.request('/lab-tests/' + labTestId, {
      code: 'TEST1', name: 'Renamed Test', price: '3000', revision: '0',
    })).location, '/lab-tests?notice=saved');
    const storedOrder = (await appointments.findOne({ _id: new ObjectId(intake) })).visit.labOrders[0];
    assert.equal(storedOrder.priceMinor, 250075);
    assert.equal(storedOrder.testName, 'Sample Laboratory Test');
    assert.doesNotMatch((await employeeBrowser.request('/visits')).body, /Corrected result/);
    await staff.insertOne({ name: 'Test Pharmacist', username: 'testpharmacy', roles: ['pharmacist'], passwordHash: legacyHash });
    const pharmacist = browser();
    assert.equal((await pharmacist.login('testpharmacy')).location, '/dashboard');
    await pharmacist.request('/pharmacy');
    assert.equal((await admin.request('/pharmacy')).status, 403);
    const product = {
      name: 'Sample Medicine', code: 'QA-MED', strength: 'QA strength', dosageForm: 'Tablet',
      stockUnit: 'tablet', price: '150.25', reorder: '2',
    };
    assert.equal((await pharmacist.request('/medicines', product)).status, 403);
    assert.equal((await admin.request('/medicines', product)).location, '/medicines?notice=saved');
    assert.equal((await admin.request('/medicines', product)).status, 409);
    const { medicines, medicineBatches, stockMovements } = await getDatabase();
    const medicineId = (await medicines.findOne({ code: 'QA-MED' }))._id;
    const stockUrl = '/medicines/' + medicineId + '/stock';
    assert.equal((await admin.request(stockUrl)).status, 403);
    const stockForm = await pharmacist.request(stockUrl);
    const receiptId = stockForm.body.match(/name="receiptId" value="([a-f\d]{24})"/)[1];
    const expiresOn = new Date(Date.now() + 100 * 86400000).toISOString().slice(0, 10);
    const receipt = { receiptId, batchNumber: 'QA-A', expiresOn, quantity: '3', reference: 'Sample receipt' };
    const stockRepeats = await Promise.all([pharmacist.request(stockUrl, receipt), pharmacist.request(stockUrl, receipt)]);
    assert.ok(stockRepeats.every(response => response.location === stockUrl + '?notice=received'));
    assert.equal(await stockMovements.countDocuments({ medicineId, type: 'receipt' }), 1);
    assert.equal((await pharmacist.request(stockUrl, {
      ...receipt, receiptId: new ObjectId().toString(), expiresOn: '2000-01-01',
    })).status, 400);
    assert.equal((await pharmacist.request(stockUrl, {
      ...receipt, receiptId: new ObjectId().toString(), batchNumber: 'QA-B', quantity: '2',
    })).location, stockUrl + '?notice=received');
    assert.equal((await pharmacist.request(stockUrl, {
      ...receipt, receiptId: new ObjectId().toString(), expiresOn: '2099-01-01',
    })).status, 409);
    const batchA = await medicineBatches.findOne({ medicineId, batchKey: 'QA-A' });
    const batchB = await medicineBatches.findOne({ medicineId, batchKey: 'QA-B' });
    const { insertedId: expiredId } = await medicineBatches.insertOne({
      medicineId, batchKey: 'QA-OLD', batchNumber: 'QA-OLD', expiresOn: '2000-01-01', quantity: 10,
    });
    const doctorPrescription = await legacyDoctor.request(consultPath);
    assert.match(doctorPrescription.body, /data-available="5"/);
    const prescriptionId = doctorPrescription.body.match(/name="prescriptionId" value="([a-f\d]{24})"/)[1];
    const rxUrl = '/visits/' + intake + '/prescriptions';
    const pharmacyUrl = '/pharmacy/' + intake + '/' + prescriptionId;
    const directions = { prescriptionId, medicineId, dosage: 'Sample dosage', frequency: 'Sample frequency',
      duration: 'Sample duration', quantity: '5', instructions: 'Sample instructions' };
    assert.equal((await employeeBrowser.request(rxUrl, directions)).status, 404);
    assert.equal((await legacyDoctor.request(rxUrl, directions)).location, consultPath + '?notice=prescribed');
    assert.equal((await legacyDoctor.request(rxUrl, directions)).location, consultPath + '?notice=prescribed');
    assert.equal((await appointments.findOne({ _id: new ObjectId(intake) })).visit.prescriptions.length, 1);
    // Exercise the direct dispensing path for a prescription created before stock confirmation was introduced.
    await appointments.updateOne({ _id: new ObjectId(intake), 'visit.prescriptions._id': new ObjectId(prescriptionId) },
      { $unset: { 'visit.prescriptions.$.stockConfirmation': '' } });
    assert.equal((await employeeBrowser.request(pharmacyUrl)).status, 403);
    assert.match((await pharmacist.request('/pharmacy?q=' + patientNumber)).body, /Sample Medicine/);
    assert.equal((await admin.request('/medicines/' + medicineId, { ...product, price: '200.50', revision: '0', active: 'yes' })).status, 303);
    assert.match((await legacyDoctor.request(consultPath)).body, /TZS 200\.50/);
    const pendingRx = await pharmacist.request(pharmacyUrl);
    assert.match(pendingRx.body, /TZS 150\.25/);
    assert.doesNotMatch(pendingRx.body, /QA-OLD|Sample nursing observation/);
    const dispenseId = pendingRx.body.match(/name="dispenseId" value="([a-f\d]{24})"/)[1];
    const dispensing = { dispenseId, batchId: batchA._id, quantity: '3' };
    assert.equal((await pharmacist.request(pharmacyUrl, { ...dispensing, batchId: expiredId, quantity: '1' })).status, 409);
    assert.equal((await pharmacist.request(pharmacyUrl, { ...dispensing, quantity: '4' })).status, 409);
    assert.equal((await medicineBatches.findOne({ _id: batchA._id })).quantity, 3);
    const dispenseRepeats = await Promise.all([
      pharmacist.request(pharmacyUrl, dispensing), pharmacist.request(pharmacyUrl, dispensing),
    ]);
    assert.ok(dispenseRepeats.every(response => response.location === pharmacyUrl + '?notice=dispensed'));
    assert.equal(await stockMovements.countDocuments({ prescriptionId: new ObjectId(prescriptionId) }), 1);
    assert.equal((await medicineBatches.findOne({ _id: batchA._id })).quantity, 0);
    assert.match((await pharmacist.request(pharmacyUrl)).body, /Partially dispensed/);
    assert.match((await pharmacist.request('/medicines')).body, /Low stock/);
    assert.match((await pharmacist.request(stockUrl)).body, /Expired/);
    const secondDispense = { dispenseId: new ObjectId().toString(), batchId: batchB._id, quantity: '2' };
    const notes = { symptoms: 'Sample symptoms', findings: 'Sample findings', diagnosis: 'Sample diagnosis', treatmentPlan: 'Example plan' };
    assert.equal((await legacyDoctor.request(consultPath, { ...notes, action: 'save', revision: '0' })).location,
      consultPath + '?notice=saved');
    assert.match((await legacyDoctor.request('/visits?status=in_consultation')).body, /In consultation/);
    assert.equal((await legacyDoctor.request(consultPath, { ...notes, action: 'save', revision: '0' })).status, 409);
    assert.equal((await legacyDoctor.request(consultPath, { ...notes, action: 'close', revision: '1' })).location,
      consultPath + '?notice=closed');
    const competing = await Promise.all([
      pharmacist.request(pharmacyUrl, secondDispense),
      pharmacist.request(pharmacyUrl, { ...secondDispense, dispenseId: new ObjectId().toString() }),
    ]);
    assert.deepEqual(competing.map(response => response.status).sort(), [303, 409]);
    assert.equal((await medicineBatches.findOne({ _id: batchB._id })).quantity, 0);
    assert.match((await pharmacist.request('/pharmacy?status=dispensed')).body, /Sample Medicine/);
    const closed = await legacyDoctor.request(consultPath);
    assert.match(closed.body, /5 of 5 tablet/);
    assert.match(closed.body, /Sample diagnosis/);
    assert.match(closed.body, /Second nursing observation/);
    assert.doesNotMatch((await secondNurse.request(nursingPath)).body, /Sample diagnosis/);
    assert.equal((await secondNurse.request(nursingPath, {
      entryKey: nextEntry, revision: '2', observations: 'Second nursing observation',
    })).status, 409);
    assert.doesNotMatch(closed.body, /name="diagnosis"/);
    assert.equal((await legacyDoctor.request(consultPath, { ...notes, action: 'save', revision: '2' })).status, 409);
    assert.doesNotMatch((await employeeBrowser.request('/visits?status=closed')).body, /Sample diagnosis/);
    assert.doesNotMatch((await employeeBrowser.request(profilePath)).body, /Sample diagnosis/);

    await staff.insertOne({ name: 'Test Cashier', username: 'testcashier', roles: ['cashier'], passwordHash: legacyHash });
    const cashier = browser();
    assert.equal((await cashier.login('testcashier')).location, '/dashboard');
    assert.match((await cashier.request('/dashboard')).body, /Outstanding invoices/);
    assert.equal((await admin.request('/billing')).status, 403);
    assert.equal((await cashier.request('/services')).status, 403);
    const service = { code: 'CONSULT', name: 'Sample Consultation Fee', category: 'Consultation', price: '5000.00' };
    assert.equal((await admin.request('/services', service)).location, '/services?notice=saved');
    assert.equal((await admin.request('/services', service)).status, 409);
    assert.equal((await cashier.request('/services', service)).status, 403);
    const { billingServices, invoices, payments } = await getDatabase();
    const serviceId = (await billingServices.findOne({ code: 'CONSULT' }))._id;
    const chargesPath = '/billing/visits/' + intake;
    assert.match((await cashier.request('/billing?mode=visits&q=' + patientNumber)).body, /View charges/);
    const chargesPage = await cashier.request(chargesPath);
    assert.match(chargesPage.body, /Sample Consultation Fee/);
    assert.match(chargesPage.body, /Sample Laboratory Test/);
    assert.match(chargesPage.body, /Sample Medicine/);
    assert.doesNotMatch(chargesPage.body, /Sample diagnosis|Corrected result|Sample instructions/);
    assert.equal((await legacyDoctor.request(chargesPath)).status, 403);
    const invoiceId = chargesPage.body.match(/name="invoiceId" value="([a-f\d]{24})"/)[1];
    const dispensed = await stockMovements.find({ prescriptionId: new ObjectId(prescriptionId), type: 'dispense' }).toArray();
    assert.equal(dispensed.length, 2);
    assert.ok(dispensed.every(line => line.unitPriceMinor === 15025));
    const billFields = { invoiceId, charges: ['service:' + serviceId, 'lab:' + orderId,
      ...dispensed.map(line => 'dispense:' + line._id)] };
    const invoicePath = '/billing/invoices/' + invoiceId;
    const duplicateBills = await Promise.all([cashier.request(chargesPath, billFields), cashier.request(chargesPath, billFields)]);
    assert.ok(duplicateBills.every(response => response.location === invoicePath + '?notice=issued'));
    assert.equal(await invoices.countDocuments({ visitId: new ObjectId(intake) }), 1);
    const storedInvoice = await invoices.findOne({ _id: new ObjectId(invoiceId) });
    assert.equal(storedInvoice.totalMinor, 825200);
    assert.equal((await cashier.request(chargesPath, { ...billFields, invoiceId: new ObjectId().toString() })).status, 409);
    assert.equal((await admin.request('/services/' + serviceId, {
      ...service, price: '6000', revision: '0', active: 'yes',
    })).location, '/services?notice=saved');
    assert.match((await cashier.request('/billing?q=INV-' + invoiceId.toUpperCase())).body, /8252\.00/);
    const originalBill = await cashier.request(invoicePath);
    assert.match(originalBill.body, /5000\.00/);
    assert.doesNotMatch(originalBill.body, /6000\.00/);
    const paymentId = originalBill.body.match(/name="paymentId" value="([a-f\d]{24})"/)[1];
    const payUrl = invoicePath + '/payments';
    const pay = { paymentId, method: 'mobile_money', amount: '2500.50', reference: 'SAMPLE-MOBILE-REF' };
    assert.equal((await cashier.request(payUrl, { ...pay, reference: '' })).status, 400);
    assert.equal((await cashier.request(payUrl, { ...pay, amount: '10000' })).status, 409);
    const paymentRepeats = await Promise.all([cashier.request(payUrl, pay), cashier.request(payUrl, pay)]);
    const receiptPath = '/billing/receipts/' + paymentId;
    assert.ok(paymentRepeats.every(response => response.location === receiptPath));
    assert.equal(await payments.countDocuments({ invoiceId: new ObjectId(invoiceId) }), 1);
    assert.equal((await cashier.request(payUrl, { ...pay, paymentId: new ObjectId().toString(), reference: 'sample-mobile-ref' })).status, 409);
    const partial = await cashier.request(invoicePath);
    assert.match(partial.body, /Partly paid/);
    assert.match(partial.body, /5751\.50/);
    const paymentReceipt = await cashier.request(receiptPath);
    assert.match(paymentReceipt.body, /Print receipt/);
    assert.match(paymentReceipt.body, /SAMPLE-MOBILE-REF/);
    assert.match(paymentReceipt.body, /5751\.50/);
    assert.equal((await admin.request(receiptPath)).status, 403);
    const finalPayment = { method: 'cash', amount: '5751.50' };
    const race = await Promise.all([
      cashier.request(payUrl, { ...finalPayment, paymentId: new ObjectId().toString() }),
      cashier.request(payUrl, { ...finalPayment, paymentId: new ObjectId().toString() }),
    ]);
    assert.deepEqual(race.map(response => response.status).sort(), [303, 409]);
    const paid = await invoices.findOne({ _id: new ObjectId(invoiceId) });
    assert.equal(paid.status, 'paid');
    assert.equal(paid.paidMinor, paid.totalMinor);
    assert.equal(await payments.countDocuments({ invoiceId: paid._id }), 2);
    assert.match((await cashier.request(receiptPath)).body, /5751\.50/);
    assert.match((await cashier.request('/dashboard')).body, /TZS 8252\.00/);

    assert.equal((await employeeBrowser.request('/reports')).status, 403);
    assert.equal((await cashier.request('/reports')).location, '/reports/daily-revenue');
    assert.equal((await cashier.request('/reports/laboratory')).status, 403);
    assert.equal((await cashier.request('/reports/daily-patients/export/xlsx')).status, 403);
    assert.equal((await admin.request('/reports')).location, '/reports/daily-patients');
    const reportDate = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const period = '?' + new URLSearchParams({ from: reportDate, to: reportDate });
    const reportExpectations = {
      'daily-patients': /Registered patients/,
      'monthly-patients': /Month \(EAT\)/,
      consultations: /Existing Doctor/,
      laboratory: /Sample Laboratory Test/,
      stock: /Sample Medicine/,
      expired: /QA-OLD/,
      'daily-revenue': /8252\.00/,
      'monthly-revenue': /8252\.00/,
      outstanding: /No records for this report/,
      payments: /RCT-/,
      'staff-activity': /Payment received/,
    };
    for (const [key, expected] of Object.entries(reportExpectations)) {
      const report = await admin.request('/reports/' + key + period);
      assert.equal(report.status, 200, 'Report failed: ' + key + '\n' + report.body.slice(0, 400));
      assert.match(report.body, expected);
      assert.doesNotMatch(report.body, /Sample diagnosis|Corrected result|SAMPLE-MOBILE-REF/);
    }
    assert.equal((await admin.request('/reports/payments?from=2099-01-01&to=2020-01-01')).status, 400);
    assert.equal((await admin.request('/reports/unknown')).status, 404);
    const paymentExports = await cashier.download('/reports/daily-revenue/export/xlsx' + period);
    assert.equal(paymentExports.status, 200);
    assert.match(paymentExports.type, /spreadsheetml/);
    assert.match(paymentExports.disposition, /hospital-daily-revenue/);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(paymentExports.data);
    const sheet = workbook.getWorksheet('Report');
    assert.equal(sheet.getCell('B2').value, 'Daily revenue');
    assert.equal(sheet.getCell('C7').value, 2);
    assert.equal(sheet.getCell('D7').value, 8252);
    const pdf = await cashier.download('/reports/daily-revenue/export/pdf' + period);
    assert.equal(pdf.status, 200);
    assert.match(pdf.type, /application\/pdf/);
    assert.equal(pdf.data.subarray(0, 5).toString(), '%PDF-');
    assert.equal((pdf.data.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 1);
    if (process.env.HMS_REPORT_TEST_OUTPUT) {
      const target = process.env.HMS_REPORT_TEST_OUTPUT;
      await mkdir(target, { recursive: true });
      await writeFile(join(target, 'daily-revenue.xlsx'), paymentExports.data);
      await writeFile(join(target, 'daily-revenue.pdf'), pdf.data);
    }

    const original = await appointments.findOne({ reason: 'Test Appointment' });
    const today = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const booked = {
      patientId: original.patientId, doctorId, patientName: original.patientName,
      doctorName: original.doctorName, status: 'approved',
    };
    const { insertedId: bookedToday } = await appointments.insertOne({ ...booked, date: today, time: '08:00', reason: 'Today appointment' });
    const { insertedId: bookedLater } = await appointments.insertOne({ ...booked, date, time: '11:00', reason: 'Future appointment' });
    assert.match((await employeeBrowser.request('/appointments')).body, /Check in/);
    assert.equal((await employeeBrowser.request('/visits/check-in/' + bookedLater, {})).location, '/visits?notice=unavailable');
    assert.equal((await legacyDoctor.request('/visits/check-in/' + bookedToday, {})).status, 403);
    assert.equal((await employeeBrowser.request('/visits/check-in/' + bookedToday, {})).location, '/visits?notice=checked-in');
    assert.equal((await employeeBrowser.request('/visits/check-in/' + bookedToday, {})).location, '/visits?notice=already-checked-in');
    assert.equal((await employeeBrowser.request('/appointments/' + bookedToday + '/status', { status: 'cancelled' })).location,
      '/appointments?notice=checked-in');
    assert.equal((await legacyDoctor.request('/visits/' + bookedToday + '/consultation')).status, 200);
    const newConsultation = '/visits/' + bookedToday + '/consultation';
    assert.equal((await admin.request('/lab-tests/' + labTestId, {
      code: 'TEST1', name: 'Renamed Test', price: '3000', revision: '1', active: 'yes',
    })).status, 303);
    assert.equal((await admin.request('/lab-tests', { code: 'TEST2', name: 'Second Sample Test', price: '750' })).status, 303);
    const secondTestId = (await labTests.findOne({ code: 'TEST2' }))._id.toString();
    const formWithPrices = await legacyDoctor.request(newConsultation);
    assert.match(formWithPrices.body, /TZS 3000\.00/);
    assert.match(formWithPrices.body, /TZS 750\.00/);
    const groupId = formWithPrices.body.match(/name="orderId" value="([a-f\d]{24})"/)[1];
    const orderFields = { orderId: groupId, testId: [labTestId, secondTestId] };
    const newOrderUrl = '/visits/' + bookedToday + '/lab-orders';
    assert.equal((await legacyDoctor.request(newOrderUrl, orderFields)).status, 303);
    assert.equal((await legacyDoctor.request(newOrderUrl, orderFields)).status, 303);
    const newOrders = (await appointments.findOne({ _id: bookedToday })).visit.labOrders;
    assert.equal(newOrders.length, 2);
    assert.equal(newOrders.reduce((sum, item) => sum + item.priceMinor, 0), 375000);
    await staff.updateOne({ _id: doctorId }, { $set: { departmentId: new ObjectId(departmentId) } });
    const dateFields = { name: 'General Consultation', departmentId, price: '1200.25', effectiveOn: today };
    assert.equal((await cashier.request('/consultation-fees')).status, 403);
    assert.equal((await admin.request('/consultation-fees', dateFields)).location, '/consultation-fees?notice=saved');
    assert.equal((await admin.request('/consultation-fees', dateFields)).status, 409);
    const { consultationFees } = await getDatabase();
    const feeId = (await consultationFees.findOne({ name: 'General Consultation' }))._id.toString();
    assert.match((await legacyDoctor.request(newConsultation)).body, /General Consultation.*TZS 1200\.25/);
    assert.equal((await legacyDoctor.request(newConsultation, { ...notes, action: 'save', revision: '0' })).status, 400);
    assert.equal((await legacyDoctor.request(newConsultation, { ...notes, action: 'save', revision: '0', feeId })).status, 303);
    assert.equal((await admin.request('/consultation-fees/' + feeId, {
      ...dateFields, price: '1500.00', revision: '0', active: 'yes',
    })).status, 303);
    const feeVisit = '/billing/visits/' + bookedToday;
    const feeCharges = await cashier.request(feeVisit);
    assert.match(feeCharges.body, /Automatically included:.*General Consultation.*1200\.25/);
    assert.doesNotMatch(feeCharges.body, /Sample Consultation Fee/);
    const feeInvoiceId = feeCharges.body.match(/name="invoiceId" value="([a-f\d]{24})"/)[1];
    const feeInputs = { invoiceId: feeInvoiceId };
    const issuedFee = await cashier.request(feeVisit, feeInputs);
    assert.equal(issuedFee.location, '/billing/invoices/' + feeInvoiceId + '?notice=issued');
    assert.equal((await cashier.request(feeVisit, feeInputs)).location, issuedFee.location);
    const recordedFee = await invoices.findOne({ _id: new ObjectId(feeInvoiceId) });
    assert.equal(recordedFee.totalMinor, 120025);
    assert.deepEqual(recordedFee.chargeKeys, ['consultation:' + bookedToday]);
    assert.doesNotMatch((await cashier.request(feeVisit)).body, /Automatically included:/);
    assert.equal((await cashier.request('/billing-rules')).status, 403);
    assert.equal((await admin.request('/billing-rules', { revision: '0', laboratory: 'yes', pharmacy: 'yes' })).location,
      '/billing-rules?notice=saved');
    assert.equal((await admin.request('/billing-rules', { revision: '0' })).status, 409);
    const gatedOrder = '/laboratory/' + bookedToday + '/' + newOrders[0]._id;
    assert.match((await technician.request(gatedOrder)).body, /confirm full payment/);
    assert.equal((await technician.request(gatedOrder, { action: 'accept', revision: '0' })).status, 409);
    const labInvoiceId = new ObjectId().toString();
    const autoForm = { invoiceId: labInvoiceId, mode: 'automatic' };
    const labInvoiceUrl = '/billing/invoices/' + labInvoiceId;
    const auto = await cashier.request(feeVisit, autoForm);
    assert.equal(auto.location, labInvoiceUrl + '?notice=issued');
    assert.equal((await cashier.request(feeVisit, autoForm)).location, auto.location);
    const automated = await invoices.findOne({ _id: new ObjectId(labInvoiceId) });
    assert.equal(automated.totalMinor, 375000);
    assert.ok(automated.chargeKeys.every(key => key.startsWith('lab:')));
    async function recordCash(path, amount) {
      const result = await cashier.request(path + '/payments', { paymentId: new ObjectId().toString(), method: 'cash', amount });
      assert.equal(result.status, 303);
    }
    await recordCash(labInvoiceUrl, '1000');
    assert.equal((await technician.request(gatedOrder, { action: 'accept', revision: '0' })).status, 409);
    await recordCash(labInvoiceUrl, '2750');
    assert.equal((await technician.request(gatedOrder, { action: 'accept', revision: '0' })).status, 303);
    const gatedRxForm = await legacyDoctor.request(newConsultation);
    const newRxId = gatedRxForm.body.match(/name="prescriptionId" value="([a-f\d]{24})"/)[1];
    assert.equal((await legacyDoctor.request('/visits/' + bookedToday + '/prescriptions', {
      ...directions, prescriptionId: newRxId, quantity: '3',
    })).status, 303);
    const gatePharmacyUrl = '/pharmacy/' + bookedToday + '/' + newRxId;
    assert.equal((await pharmacist.request(stockUrl, {
      ...receipt, receiptId: new ObjectId().toString(), batchNumber: 'QA-C', quantity: '1',
    })).status, 303);
    const batchC = await medicineBatches.findOne({ medicineId, batchKey: 'QA-C' });
    const holdPath = gatePharmacyUrl + '/reservation';
    const reservation = new ObjectId();
    const holdFields = { reservationId: reservation, action: 'reserve', quantity: '1' };
    const medicineInvoiceRoute = key => feeVisit + '/medicine/' + key;
    assert.match((await pharmacist.request(gatePharmacyUrl)).body, /Confirm a smaller quantity/);
    assert.equal((await cashier.request(medicineInvoiceRoute(reservation), {})).status, 409);
    assert.equal((await pharmacist.request(holdPath, { ...holdFields, quantity: '2' })).status, 409);
    assert.equal((await medicineBatches.findOne({ _id: batchC._id })).quantity, 1);
    const reserveResults = await Promise.all([pharmacist.request(holdPath, holdFields), pharmacist.request(holdPath, holdFields)]);
    assert.ok(reserveResults.every(result => result.location === gatePharmacyUrl + '?notice=reserved'));
    assert.equal((await medicineBatches.findOne({ _id: batchC._id })).quantity, 0);
    assert.match((await legacyDoctor.request(newConsultation)).body, /data-available="0"/);
    assert.match((await cashier.request(feeVisit)).body, /Medicines confirmed by Pharmacy/);
    const issue = await cashier.request(medicineInvoiceRoute(reservation), {});
    const expiredInvoice = '/billing/invoices/' + reservation;
    assert.equal(issue.location, expiredInvoice + '?notice=issued');
    await stockMovements.updateOne({ _id: reservation }, { $set: { expiresAt: new Date(0) } });
    assert.equal((await cashier.request(expiredInvoice + '/payments', {
      paymentId: new ObjectId().toString(), method: 'cash', amount: '200.50',
    })).status, 409);
    assert.equal((await invoices.findOne({ _id: reservation })).status, 'cancelled');
    assert.equal((await medicineBatches.findOne({ _id: batchC._id })).quantity, 1);
    const { insertedId: batchD } = await medicineBatches.insertOne({
      medicineId, batchKey: 'QA-D', batchNumber: 'QA-D', expiresOn: '2099-01-01', quantity: 1,
    });
    const paidReservation = new ObjectId();
    assert.equal((await pharmacist.request(holdPath, { ...holdFields, quantity: '2', reservationId: paidReservation })).status, 303);
    const heldAcrossBatches = await stockMovements.findOne({ _id: paidReservation });
    assert.deepEqual(heldAcrossBatches.allocations.map(line => line.batchId.toString()), [batchC._id.toString(), batchD.toString()]);
    const medicineInvoice = '/billing/invoices/' + paidReservation;
    assert.equal((await cashier.request(medicineInvoiceRoute(paidReservation), {})).location, medicineInvoice + '?notice=issued');
    assert.equal((await cashier.request(medicineInvoiceRoute(paidReservation), {})).location, medicineInvoice + '?notice=issued');
    assert.equal((await cashier.request(medicineInvoice + '/payments', {
      paymentId: new ObjectId().toString(), method: 'cash', amount: '100',
    })).status, 409);
    const handover = { reservationId: paidReservation, action: 'hand-over' };
    assert.equal((await pharmacist.request(holdPath, handover)).status, 409);
    await recordCash(medicineInvoice, '401.00');
    assert.equal((await pharmacist.request(holdPath, { ...handover, action: 'release' })).status, 409);
    assert.match((await pharmacist.request(gatePharmacyUrl)).body, /clear any other outstanding visit invoices/);
    assert.equal((await pharmacist.request(holdPath, handover)).status, 409);
    await recordCash('/billing/invoices/' + feeInvoiceId, '1200.25');
    assert.equal((await pharmacist.request(holdPath, handover)).status, 303);
    assert.equal((await pharmacist.request(holdPath, handover)).status, 303);
    assert.equal((await medicineBatches.findOne({ _id: batchC._id })).quantity, 0);
    assert.equal((await medicineBatches.findOne({ _id: batchD })).quantity, 0);
    assert.equal(await stockMovements.countDocuments({ reservationId: paidReservation, type: 'dispense' }), 2);
    assert.equal((await cashier.request(feeVisit, { invoiceId: new ObjectId().toString(), mode: 'automatic' })).status, 409);
    const finalMedicineInvoice = await invoices.findOne({ _id: paidReservation });
    assert.equal(finalMedicineInvoice.totalMinor, 40100);
    assert.deepEqual(finalMedicineInvoice.chargeKeys, ['reservation:' + paidReservation]);
    assert.equal((await admin.request('/billing-rules', { revision: '1' })).status, 303);
    assert.equal((await cashier.request('/price-management')).status, 403);
    const fullHistory = await admin.request('/price-management');
    assert.equal(fullHistory.status, 200);
    for (const token of ['Sample Medicine', 'Renamed Test', 'General Consultation', 'Sample Consultation Fee']) {
      assert.ok(fullHistory.body.includes(token), token);
    }
    const future = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    const futureFields = { code: 'QA-FUTURE', name: 'Future Sample Service', category: 'Procedure',
      departmentId, description: 'Sample service details', price: '45.25', effectiveOn: future };
    assert.equal((await admin.request('/services', futureFields)).status, 303);
    const { billingServices: serviceCatalogue } = await getDatabase();
    const futureService = await serviceCatalogue.findOne({ code: 'QA-FUTURE' });
    assert.doesNotMatch((await cashier.request(feeVisit)).body, /Future Sample Service/);
    const serviceHistory = await admin.request('/price-management?kind=services&q=QA-FUTURE');
    assert.match(serviceHistory.body, /Future Sample Service/);
    assert.match(serviceHistory.body, /45\.25/);
    assert.match(serviceHistory.body, /Scheduled/);
    assert.doesNotMatch(serviceHistory.body, /Sample Medicine/);
    assert.equal((await admin.request('/services/' + futureService._id, {
      ...futureFields, effectiveOn: today, price: '40.00', active: 'yes', revision: '0',
    })).status, 303);
    assert.match((await cashier.request(feeVisit)).body, /Future Sample Service/);
    assert.equal((await invoices.findOne({ _id: new ObjectId(invoiceId) })).totalMinor, 825200);
    assert.equal((await appointments.findOne({ _id: new ObjectId(intake) })).visit.labOrders[0].priceMinor, 250075);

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
    assert.match((await employeeBrowser.request('/dashboard')).body, /View assigned patients/);
    assert.equal((await employeeBrowser.request('/appointments')).status, 403);

    assert.equal((await admin.request('/departments/' + departmentId, { name: 'Outpatient', code: 'OPD' })).location,
      '/departments?notice=saved');
    assert.equal((await admin.request('/staff', { ...employee, username: 'differentuser' })).status, 400);
    const { auditLogs } = await getDatabase();
    assert.equal((await employeeBrowser.request('/audit')).status, 403);
    assert.equal((await browser().request('/audit')).location, '/login');
    const audit = await admin.request('/audit?action=billing.payment');
    assert.equal(audit.status, 200);
    assert.match(audit.body, /Payment recorded/);
    assert.doesNotMatch(audit.body, /SAMPLE-MOBILE-REF|Sample diagnosis|Test-personal-password/);
    assert.equal(await auditLogs.countDocuments({ action: 'billing.payment' }), 6);
    assert.equal(await auditLogs.countDocuments({ action: 'billing.invoice', target: invoiceId }), 1);
    assert.equal(await auditLogs.countDocuments({ action: 'billing.invoice', target: feeInvoiceId }), 1);
    assert.equal(await auditLogs.countDocuments({ action: 'pharmacy.receipt' }), 3);
    assert.equal(await auditLogs.countDocuments({ action: 'pharmacy.dispense' }), 3);
    assert.ok(await auditLogs.countDocuments({ action: 'report.exported' }) >= 2);

    const reset = spawn(process.execPath, ['scripts/reset-staff.js', 'legacydoctor'], {
      cwd: process.cwd(), env: process.env, stdio: ['pipe','pipe','pipe'],
    });
    let resetLog = '';
    reset.stdout.on('data', chunk => { resetLog += chunk; });
    reset.stderr.on('data', chunk => { resetLog += chunk; });
    reset.stdin.end('Test-reset-password\n');
    const [resetExit] = await once(reset, 'close');
    assert.equal(resetExit, 0, resetLog);
    assert.equal((await legacyDoctor.request('/dashboard')).location, '/login');
    assert.equal((await legacyDoctor.login('legacydoctor', initialPassword)).status, 401);
    assert.equal((await legacyDoctor.login('legacydoctor', 'Test-reset-password')).location, '/account/password');
    assert.equal(await auditLogs.countDocuments({ action: 'auth.password_reset', target: doctorId.toString() }), 1);

    const resetPath = '/staff/' + employeeId + '/password';
    const temporaryPassword = 'Test-admin-reset-password';
    const resetFields = { password: temporaryPassword, confirmPassword: temporaryPassword };
    assert.equal((await employeeBrowser.request('/configuration')).status, 403);
    assert.equal((await employeeBrowser.request(resetPath)).status, 403);
    assert.equal((await employeeBrowser.request(resetPath, resetFields)).status, 403);
    assert.equal((await admin.request('/staff/' + adminId + '/password', resetFields)).status, 404);
    const staffReset = await admin.request(resetPath);
    assert.equal(staffReset.status, 200);
    assert.match(staffReset.body, /Test Employee/);
    assert.match((await admin.request('/staff?q=qaemployee')).body, /Reset password for Test Employee/);
    assert.equal((await admin.request(resetPath, { ...resetFields, csrf: 'invalid' })).status, 403);
    assert.equal((await admin.request(resetPath, { ...resetFields, confirmPassword: 'mismatch' })).status, 400);
    assert.equal((await admin.request(resetPath, { password: newPassword, confirmPassword: newPassword })).status, 400);
    assert.equal((await admin.request(resetPath, resetFields)).location, '/staff?notice=password_reset');
    assert.equal((await employeeBrowser.request('/dashboard')).location, '/login');
    assert.equal((await employeeBrowser.login(employee.username, newPassword)).status, 401);
    assert.equal((await employeeBrowser.login(employee.username, temporaryPassword)).location, '/account/password');
    assert.equal((await employeeBrowser.request('/dashboard')).location, '/account/password');
    assert.equal((await employeeBrowser.request('/account/password')).status, 200);
    assert.equal((await employeeBrowser.request('/account/password', {
      currentPassword: temporaryPassword, newPassword, confirmPassword: newPassword,
    })).location, '/login?password=changed');
    assert.equal((await employeeBrowser.login(employee.username, newPassword)).location, '/dashboard');
    assert.equal((await employeeBrowser.request('/dashboard')).status, 200);
    const resetAudit = await auditLogs.findOne({ action: 'staff.password_reset', target: employeeId });
    assert.equal(resetAudit.actorId.toString(), adminId.toString());
    assert.doesNotMatch(JSON.stringify(resetAudit), /Test-admin-reset-password/);

    const throttleBrowser = browser();
    await throttleBrowser.request('/login');
    for (let n = 0; n < 16; n++) {
      assert.equal((await throttleBrowser.request('/login', {
        username: 'throttlecheck', password: 'Wrong-test-password',
      })).status, 401);
    }
    const blocked = await browser().login('throttlecheck', 'Wrong-test-password');
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    assert.match(blocked.headers.get('cache-control'), /no-store/);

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
