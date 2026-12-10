import { ObjectId } from 'mongodb';

export const patientNumber = (value, shortNumber) => shortNumber || 'HMS-' + value.toString().toUpperCase();
export const isShortPatientNumber = value => /^\d{6}$/.test(value);

export function patientId(value) {
  const match = /^(?:HMS-)?([a-f\d]{24})$/i.exec(value);
  return match ? ObjectId.createFromHexString(match[1]) : null;
}

export const normalizePhone = value => value.replace(/[\s()-]/g, '');

export function patientSearch(query) {
  if (!query) return {};
  const number = patientId(query);
  if (number) return { _id: number };
  if (isShortPatientNumber(query)) return { patientNumber: query };
  return { $or: [
    { name: new RegExp(RegExp.escape(query), 'i') },
    { phone: new RegExp(RegExp.escape(normalizePhone(query) || query)) },
  ] };
}

export function patientRecordSearch(query) {
  const id = patientId(query);
  if (id) return { patientId: id };
  if (isShortPatientNumber(query)) return { patientNumber: query };
  return query ? { patientName: new RegExp(RegExp.escape(query), 'i') } : {};
}
