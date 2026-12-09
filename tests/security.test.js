import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptablePassword, hashPassword, verifyPassword } from '../src/lib/auth.js';
import { can } from '../src/lib/roles.js';

test('new passwords are accepted within bcrypt byte limits and hashed', async () => {
  assert.equal(acceptablePassword('short'), false);
  assert.equal(acceptablePassword('é'.repeat(36)), true);
  assert.equal(acceptablePassword('é'.repeat(37)), false);
  const password = 'Sample-password-for-tests';
  const hash = await hashPassword(password);
  assert.match(hash, /^\$2[ab]\$/);
  assert.notEqual(hash, password);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword(password + '-wrong', hash), false);
});

test('audit and laboratory permissions remain distinct', () => {
  assert.equal(can({ role: 'admin' }, 'audit.view'), true);
  assert.equal(can({ roles: ['cashier', 'doctor'] }, 'audit.view'), false);
  assert.equal(can({ roles: ['admin'], labAccess: { verify: true } }, 'laboratory.verify'), false);
  const technician = { roles: ['lab_technician'], labAccess: { verify: true, publish: false } };
  assert.equal(can(technician, 'laboratory.verify'), true);
  assert.equal(can(technician, 'laboratory.publish'), false);
});

test('medicine charges use only recorded dispensing and respect legacy billed prescriptions', async () => {
  const { visitCharges } = await import('../src/lib/billing.js');
  const rx = { _id: 'rx', medicineName: 'Sample', strength: 'Sample strength', quantity: 10, priceMinor: 125 };
  const visit = { visit: { prescriptions: [rx] } };
  assert.deepEqual(visitCharges(visit, []), []);
  const movements = [{ _id: 'batch-entry', prescriptionId: 'rx', quantity: 3, unitPriceMinor: 125 }];
  const [charge] = visitCharges(visit, [], movements);
  assert.equal(charge.key, 'dispense:batch-entry');
  assert.equal(charge.amountMinor, 375);
  visit.visit.billedChargeKeys = ['medicine:rx'];
  assert.deepEqual(visitCharges(visit, [], movements), []);
});
