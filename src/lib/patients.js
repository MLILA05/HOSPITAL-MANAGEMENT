import { ObjectId } from 'mongodb';

export const patientNumber = value => 'HMS-' + value.toString().toUpperCase();

export function patientId(value) {
  const match = /^(?:HMS-)?([a-f\d]{24})$/i.exec(value);
  return match ? ObjectId.createFromHexString(match[1]) : null;
}

export const normalizePhone = value => value.replace(/[\s()-]/g, '');

export function patientSearch(query) {
  if (!query) return {};
  const number = patientId(query);
  if (number) return { _id: number };
  return { $or: [
    { name: new RegExp(RegExp.escape(query), 'i') },
    { phone: new RegExp(RegExp.escape(normalizePhone(query) || query)) },
  ] };
}
