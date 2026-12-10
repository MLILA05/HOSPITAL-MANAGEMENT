import { MongoClient } from 'mongodb';
import { migratePatientNumbers } from './lib/patients.js';

export { roles } from './lib/roles.js';

export async function connectDatabase() {
  const client = new MongoClient(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017', {
    serverSelectionTimeoutMS: 5000,
  });
  try {
    await client.connect();
    const database = client.db(process.env.MONGODB_DATABASE || 'hospital_management');
    const auditLogs = database.collection('audit_logs');
    const signInLimits = database.collection('signin_limits');
    const staff = database.collection('staff');
    const departments = database.collection('departments');
    const sessions = database.collection('sessions');
    const patients = database.collection('patients');
    const consultationFees = database.collection('consultation_fees');
    const settings = database.collection('system_settings');
    const billingServices = database.collection('billing_services');
    const invoices = database.collection('invoices');
    const payments = database.collection('payments');
    const medicines = database.collection('medicines');
    const medicineBatches = database.collection('medicine_batches');
    const stockMovements = database.collection('stock_movements');
    const labTests = database.collection('lab_tests');
    const appointments = database.collection('appointments');

    await Promise.all([
      medicines.createIndex({ code: 1 }, { unique: true }),
      medicineBatches.createIndex({ medicineId: 1, batchKey: 1 }, { unique: true }),
      medicineBatches.createIndex({ medicineId: 1, expiresOn: 1, batchKey: 1 }),
      stockMovements.createIndex({ medicineId: 1, createdAt: -1, _id: -1 }),
      stockMovements.createIndex({ prescriptionId: 1, createdAt: -1 }),
      stockMovements.createIndex({ visitId: 1, type: 1, createdAt: 1 }),
      stockMovements.createIndex({ type: 1, status: 1, expiresAt: 1 }),
      appointments.createIndex({ 'visit.prescriptions.status': 1 }, { sparse: true }),
      labTests.createIndex({ code: 1 }, { unique: true }),
      labTests.createIndex({ nameKey: 1 }, { unique: true }),
      appointments.createIndex({ 'visit.labOrders.status': 1 }, { sparse: true }),
      consultationFees.createIndex({ departmentId: 1, nameKey: 1 }, { unique: true }),
      billingServices.createIndex({ code: 1 }, { unique: true }),
      invoices.createIndex({ visitId: 1, createdAt: -1 }),
      invoices.createIndex({ status: 1, createdAt: -1, _id: -1 }),
      invoices.createIndex({ patientId: 1, createdAt: -1 }),
      payments.createIndex({ invoiceId: 1, createdAt: -1, _id: -1 }),
      payments.createIndex({ createdAt: -1 }),
      payments.createIndex({ method: 1, referenceKey: 1 }, { unique: true, partialFilterExpression: { referenceKey: { $type: 'string' } } }),
      signInLimits.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      auditLogs.createIndex({ createdAt: -1, _id: -1 }),
      auditLogs.createIndex({ action: 1, createdAt: -1, _id: -1 }),
      staff.createIndex({ username: 1 }, { unique: true }),
      patients.createIndex({ patientNumber: 1 }, { unique: true, partialFilterExpression: { patientNumber: { $type: 'string' } } }),
      departments.createIndex({ code: 1 }, { unique: true }),
      departments.createIndex({ nameKey: 1 }, { unique: true }),
      sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      appointments.createIndex({ doctorId: 1, date: 1, time: 1 }, {
        unique: true,
        partialFilterExpression: { status: 'approved' },
        name: 'approved_doctor_slot',
      }),
      appointments.createIndex({ date: -1, time: -1, _id: -1 }),
      appointments.createIndex({ doctorId: 1, date: -1, time: -1, _id: -1 }),
      appointments.createIndex({ patientId: 1, date: -1, time: -1, _id: -1 }),
      appointments.createIndex({ patientId: 1, doctorId: 1, status: 1 }),
      appointments.createIndex({ 'visit.nurse.staffId': 1, 'visit.openedAt': -1, _id: -1 },
        { partialFilterExpression: { 'visit.nurse.staffId': { $exists: true } } }),
      appointments.createIndex({ 'visit.openedAt': -1, _id: -1 }, { partialFilterExpression: { 'visit.openedAt': { $exists: true } } }),
      appointments.createIndex({ doctorId: 1, 'visit.openedAt': -1, _id: -1 }, { partialFilterExpression: { 'visit.openedAt': { $exists: true } } }),
    ]);
    await migratePatientNumbers({ client, patients, appointments, invoices, settings });
    return { client, staff, departments, sessions, patients, appointments, labTests, medicines, medicineBatches, stockMovements, consultationFees, settings, billingServices, invoices, payments, auditLogs, signInLimits };
  } catch (error) {
    await client.close();
    throw error;
  }
}
