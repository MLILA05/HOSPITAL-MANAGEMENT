import { invoiceNumber, paymentMethods, receiptNumber } from './billing.js';
import { formatPrice } from './laboratory.js';

const zone = 'Africa/Dar_es_Salaam';
const day = value => ({ $dateToString: { date: value, format: '%Y-%m-%d', timezone: zone } });
const timestamp = value => ({ $dateToString: { date: value, format: '%Y-%m-%d %H:%M', timezone: zone } });
const sumMoney = key => ({ $sum: { $toDecimal: key } });
const count = value => ({ $sum: { $cond: [value, 1, 0] } });
const between = (field, range) => ({ $and: [{ $gte: [field, range.$gte] }, { $lt: [field, range.$lt] }] });
const column = (title, type = 'text', width = 20) => ({ title, type, width });
const money = (title, width) => column(title + ' (TZS)', 'money', width);
const number = (title, width) => column(title, 'number', width);

function periods(key, monthly, range, amount) {
  const date = { $dateToString: { date: '$' + key, format: monthly ? '%Y-%m' : '%Y-%m-%d', timezone: zone } };
  return [
    { $match: { [key]: range } },
    { $group: { _id: date, count: { $sum: 1 }, ...(amount ? { amount: sumMoney(amount) } : {}) } },
    { $sort: { _id: -1 } },
  ];
}

function activityEvents(range) {
  const event = (who, at, label) => ({ who, at, action: { $literal: label } });
  const entry = (array, who, at, label) => ({
    $map: { input: { $ifNull: [array, []] }, as: 'entry', in: event('$$entry.' + who, '$$entry.' + at, label) },
  });
  const direct = (actor, date, label) => [
    { $match: { [date]: range } },
    { $project: event('$' + actor, '$' + date, label) },
  ];
  return [
    ...direct('registeredBy', 'createdAt', 'Patient registration'),
    { $unionWith: { coll: 'appointments', pipeline: [
      { $project: { events: { $concatArrays: [
        [event('$createdBy', '$createdAt', 'Appointment or walk-in registration'),
          event('$doctorId', '$visit.closedAt', 'Consultation closed')],
        entry('$visit.assessments', 'nurseId', 'recordedAt', 'Nursing assessment'),
        entry('$visit.labOrders', 'orderedBy', 'orderedAt', 'Laboratory order'),
        entry('$visit.prescriptions', 'createdBy', 'createdAt', 'Prescription issued'),
        { $reduce: { input: { $ifNull: ['$visit.labOrders', []] }, initialValue: [],
          in: { $concatArrays: ['$$value', { $reduce: {
            input: '$$this.results', initialValue: [], in: { $concatArrays: ['$$value', [
              event('$$this.enteredBy.staffId', '$$this.enteredAt', 'Laboratory result entered'),
              event('$$this.verifiedBy.staffId', '$$this.verifiedAt', 'Laboratory result verified'),
              event('$$this.publishedBy.staffId', '$$this.publishedAt', 'Laboratory result published'),
            ]] },
          } }] },
        } },
      ] } } },
      { $unwind: '$events' },
      { $replaceWith: '$events' },
      { $match: { at: range } },
    ] } },
    { $unionWith: { coll: 'invoices', pipeline: direct('createdBy', 'createdAt', 'Invoice issued') } },
    { $unionWith: { coll: 'payments', pipeline: direct('receivedBy', 'createdAt', 'Payment received') } },
    { $unionWith: { coll: 'stock_movements', pipeline: [
      { $match: { createdAt: range } },
      { $project: { who: '$recordedBy', at: '$createdAt',
        action: { $cond: [{ $eq: ['$type','receipt'] }, 'Stock received', 'Medicine dispensed'] } } },
    ] } },
    { $match: { who: { $type: 'objectId' } } },
    { $group: { _id: { staff: '$who', action: '$action' }, count: { $sum: 1 }, latest: { $max: '$at' } } },
    { $lookup: { from: 'staff', localField: '_id.staff', foreignField: '_id', as: 'staff' } },
    { $project: { name: { $ifNull: [{ $first: '$staff.name' }, 'Former staff'] },
      username: { $ifNull: [{ $first: '$staff.username' }, ''] },
      action: '$_id.action', count: 1, latest: day('$latest'),
    } },
    { $sort: { name: 1, username: 1, action: 1, '_id.staff': 1 } },
  ];
}

function timedReport(title, description, monthly, collection, amount) {
  return {
    title, description, collection, monthly, dated: true,
    permission: amount ? 'reports.finance' : 'reports.operations',
    columns: [column(monthly ? 'Month (EAT)' : 'Date (EAT)'), number(amount ? 'Payments' : 'Registered patients'),
      ...(amount ? [money('Revenue received')] : [])],
    pipeline: ({ range }) => periods('createdAt', monthly, range, amount),
    row: item => [item._id, item.count, ...(amount ? [item.amount] : [])],
  };
}

export const reports = Object.freeze({
  'daily-patients': timedReport('Daily patient registrations', 'New patient records grouped by registration date.', false, 'patients'),
  'monthly-patients': timedReport('Monthly patient statistics', 'New patient records grouped by registration month.', true, 'patients'),
  consultations: {
    title: 'Doctor consultations', description: 'Consultations started or closed during the period, grouped by doctor.',
    collection: 'appointments', permission: 'reports.operations', dated: true,
    columns: [column('Doctor', 'text', 34), number('Started'), number('Closed')],
    pipeline: ({ range }) => [
      { $match: { $or: [{ 'visit.startedAt': range }, { 'visit.closedAt': range }] } },
      { $sort: { 'visit.openedAt': -1, _id: -1 } },
      { $group: { _id: '$doctorId', doctor: { $first: '$doctorName' },
        started: count(between('$visit.startedAt', range)), closed: count(between('$visit.closedAt', range)),
      } },
      { $sort: { doctor: 1, _id: 1 } },
    ],
    row: item => [item.doctor, item.started, item.closed],
  },
  laboratory: {
    title: 'Laboratory tests', description: 'Orders placed during the period, grouped by test code. Publication counts include orders with a published result.',
    collection: 'appointments', permission: 'reports.operations', dated: true,
    columns: [column('Test code'), column('Test name', 'text', 34), number('Ordered', 13), number('Published', 13), number('Unpublished', 15)],
    pipeline: ({ range }) => [
      { $match: { 'visit.labOrders.orderedAt': range } },
      { $unwind: '$visit.labOrders' },
      { $match: { 'visit.labOrders.orderedAt': range } },
      { $sort: { 'visit.labOrders.orderedAt': -1, 'visit.labOrders._id': -1 } },
      { $group: { _id: '$visit.labOrders.testCode', name: { $first: '$visit.labOrders.testName' }, orders: { $sum: 1 },
        published: count({ $anyElementTrue: [{ $map: {
          input: '$visit.labOrders.results', as: 'result', in: { $ne: [{ $ifNull: ['$$result.publishedAt', null] }, null] },
        } }] }),
      } },
      { $sort: { name: 1, _id: 1 } },
    ],
    row: item => [item._id, item.name, item.orders, item.published, item.orders - item.published],
  },
  stock: {
    title: 'Medicine stock', description: 'Current batch quantities and configured low-stock thresholds. Expired stock is excluded from available stock.',
    collection: 'medicines', permission: 'reports.operations',
    columns: [column('Code', 'text', 14), column('Medicine', 'text', 35), column('Unit', 'text', 12), number('Available', 14),
      number('Expired', 12), number('Threshold', 14), column('Stock status', 'text', 15)],
    pipeline: ({ today }) => [
      { $lookup: { from: 'medicine_batches', localField: '_id', foreignField: 'medicineId', as: 'batches' } },
      { $set: {
        usable: { $sum: { $map: { input: '$batches', as: 'batch',
          in: { $cond: [{ $gte: ['$$batch.expiresOn', today] }, '$$batch.quantity', 0] } } } },
        expired: { $sum: { $map: { input: '$batches', as: 'batch',
          in: { $cond: [{ $lt: ['$$batch.expiresOn', today] }, '$$batch.quantity', 0] } } } },
      } },
      { $project: { code: 1, name: 1, stockUnit: 1, usable: 1, expired: 1, reorderLevel: 1, active: 1 } },
      { $sort: { name: 1, code: 1 } },
    ],
    row: m => [m.code, m.name, m.stockUnit, m.usable, m.expired, m.reorderLevel,
      m.active === false ? 'Inactive' : m.usable <= m.reorderLevel ? 'Low stock' : 'Available'],
  },
  expired: {
    title: 'Expired medicines', description: 'Expired batches that still have stock on hand.',
    collection: 'medicineBatches', permission: 'reports.operations',
    columns: [column('Medicine', 'text', 32), column('Batch'), column('Expiry date'), number('Quantity'), column('Unit', 'text', 14)],
    pipeline: ({ today }) => [
      { $match: { expiresOn: { $lt: today }, quantity: { $gt: 0 } } },
      { $lookup: { from: 'medicines', localField: 'medicineId', foreignField: '_id', as: 'medicine' } },
      { $project: { medicine: { $first: '$medicine.name' }, unit: { $first: '$medicine.stockUnit' },
        batchNumber: 1, expiresOn: 1, quantity: 1 } },
      { $sort: { expiresOn: 1, medicine: 1, batchNumber: 1, _id: 1 } },
    ],
    row: item => [item.medicine, item.batchNumber, item.expiresOn, item.quantity, item.unit],
  },
  'daily-revenue': timedReport('Daily revenue', 'Payments received, grouped by date in East Africa Time.', false, 'payments', '$amountMinor'),
  'monthly-revenue': timedReport('Monthly revenue', 'Payments received, grouped by month in East Africa Time.', true, 'payments', '$amountMinor'),
  outstanding: {
    title: 'Outstanding invoices', description: 'Current unpaid and partly paid invoices, including balances from earlier periods.',
    collection: 'invoices', permission: 'reports.finance',
    columns: [column('Invoice number', 'text', 34), column('Issued (EAT)'), money('Invoice total'), money('Paid'), money('Outstanding')],
    pipeline: () => [
      { $match: { status: { $in: ['unpaid','partial'] } } },
      { $project: { issued: day('$createdAt'), totalMinor: 1, paidMinor: 1, createdAt: 1 } },
      { $sort: { createdAt: -1, _id: -1 } },
    ],
    row: item => [invoiceNumber(item._id), item.issued, item.totalMinor, item.paidMinor, item.totalMinor - item.paidMinor],
  },
  payments: {
    title: 'Payment history', description: 'Recorded payments and their invoice and receipt numbers.',
    collection: 'payments', permission: 'reports.finance', dated: true,
    columns: [column('Receipt number', 'text', 34), column('Invoice number', 'text', 34), column('Received (EAT)', 'text', 20),
      column('Method', 'text', 17), money('Amount', 16)],
    pipeline: ({ range }) => [
      { $match: { createdAt: range } },
      { $project: { createdAt: 1, received: timestamp('$createdAt'), invoiceId: 1, method: 1, amountMinor: 1 } },
      { $sort: { createdAt: -1, _id: -1 } },
    ],
    row: item => [receiptNumber(item._id), invoiceNumber(item.invoiceId), item.received, paymentMethods[item.method], item.amountMinor],
  },
  'staff-activity': {
    title: 'Staff activity', description: 'Counts of recorded workflow actions by staff member and activity during the period.',
    collection: 'patients', permission: 'reports.operations', dated: true,
    columns: [column('Staff member', 'text', 30), column('Username'), column('Activity', 'text', 35), number('Actions', 13), column('Latest date (EAT)')],
    pipeline: ({ range }) => activityEvents(range),
    row: item => [item.name, item.username, item.action, item.count, item.latest],
  },
});

export function reportCell(value, type) {
  if (value === undefined || value === null) return '';
  return type === 'money' ? formatPrice(value.toString()) : String(value);
}
