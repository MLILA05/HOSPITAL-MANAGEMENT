import { ObjectId } from 'mongodb';

export const patientNumber = (value, shortNumber) => shortNumber || 'HMS-' + value.toString().toUpperCase();
const legacyShortNumber = value => /^\d{6}$/.test(value);
const sequenceId = 'hms-patient-number-sequence';
export const isShortPatientNumber = value => /^HMS-[1-9]\d{0,15}$/i.test(value) || legacyShortNumber(value);

function patientNumberFilter(query) {
  return legacyShortNumber(query)
    ? { $or: [{ patientNumber: query }, { legacyPatientNumber: query }] }
    : { patientNumber: query.toUpperCase() };
}

export async function nextPatientNumber(settings, session) {
  const sequence = await settings.findOneAndUpdate({ _id: sequenceId }, {
    $inc: { next: 1 },
  }, { session, upsert: true, returnDocument: 'after' });
  return 'HMS-' + sequence.next;
}

export async function migratePatientNumbers({ client, patients, appointments, invoices, settings }) {
  await settings.updateOne({ _id: sequenceId }, { $setOnInsert: { next: 0 } }, { upsert: true });
  const criteria = { patientNumber: { $not: /^HMS-[1-9]\d*$/ } };
  while (await patients.findOne(criteria, { projection: { _id: 1 } })) {
    await client.withSession(session => session.withTransaction(async () => {
      const patient = await patients.findOne(criteria, {
        session, sort: { _id: 1 }, projection: { patientNumber: 1 },
      });
      if (!patient) return;
      const number = await nextPatientNumber(settings, session);
      const fields = { patientNumber: number, ...(legacyShortNumber(patient.patientNumber)
        ? { legacyPatientNumber: patient.patientNumber } : {}) };
      await patients.updateOne({ _id: patient._id }, { $set: fields }, { session });
      await appointments.updateMany({ patientId: patient._id }, { $set: fields }, { session });
      await invoices.updateMany({ patientId: patient._id }, { $set: fields }, { session });
    }));
  }
}

export function patientId(value) {
  const match = /^(?:HMS-)?([a-f\d]{24})$/i.exec(value);
  return match ? ObjectId.createFromHexString(match[1]) : null;
}

export const normalizePhone = value => value.replace(/[\s()-]/g, '');

export function patientSearch(query) {
  if (!query) return {};
  const number = patientId(query);
  if (number) return { _id: number };
  if (isShortPatientNumber(query)) return patientNumberFilter(query);
  return { $or: [
    { name: new RegExp(RegExp.escape(query), 'i') },
    { phone: new RegExp(RegExp.escape(normalizePhone(query) || query)) },
  ] };
}

export function patientRecordSearch(query) {
  const id = patientId(query);
  if (id) return { patientId: id };
  if (isShortPatientNumber(query)) return patientNumberFilter(query);
  return query ? { patientName: new RegExp(RegExp.escape(query), 'i') } : {};
}
