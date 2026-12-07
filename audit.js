const actions = Object.freeze({
  'auth.login': 'Staff sign-in', 'auth.logout': 'Staff sign-out',
  'auth.password_changed': 'Password changed', 'auth.password_reset': 'Operator password reset',
  'staff.created': 'Staff account created', 'staff.updated': 'Staff account updated',
  'staff.password_reset': 'Staff password reset by administrator',
  'department.updated': 'Department saved', 'patient.registered': 'Patient registered', 'patient.updated': 'Patient details changed',
  'appointment.requested': 'Appointment requested', 'appointment.approved': 'Appointment approved',
  'appointment.cancelled': 'Appointment cancelled', 'visit.checked_in': 'Appointment checked in',
  'visit.walk_in': 'Walk-in registered', 'consultation.saved': 'Consultation saved',
  'consultation.closed': 'Consultation closed', 'nursing.assigned': 'Nurse assigned', 'nursing.assessed': 'Nursing assessment recorded',
  'lab.catalogue': 'Laboratory test saved', 'lab.ordered': 'Laboratory test ordered',
  'lab.accepted': 'Laboratory order accepted', 'lab.collected': 'Laboratory specimen recorded',
  'lab.entered': 'Laboratory revision entered', 'lab.verified': 'Laboratory result verified',
  'lab.published': 'Laboratory result published', 'medicine.catalogue': 'Medicine saved',
  'pharmacy.prescribed': 'Prescription issued', 'pharmacy.receipt': 'Medicine stock received', 'pharmacy.dispense': 'Medicine dispensed',
  'pharmacy.reserved': 'Medicine stock reserved', 'pharmacy.released': 'Medicine reservation released',
  'billing.service': 'Service price saved', 'billing.rules': 'Billing rules updated', 'billing.consultation_fee': 'Consultation fee saved', 'billing.invoice': 'Invoice issued', 'billing.payment': 'Payment recorded',
  'report.exported': 'Report exported',
});

export const auditActions = actions;

export function writeAudit(collection, actor, action, key, session) {
  return collection.insertOne({
    actorId: actor?._id || null, actorName: actor?.name || 'Database operator',
    action, target: key?.toString() || '', createdAt: new Date(),
  }, { session });
}

export async function auditNotice(collection, actor, action, key) {
  try {
    await writeAudit(collection, actor, action, key);
  } catch (error) {
    console.error('Audit write failed', action, error.name, error.code || '');
  }
}
