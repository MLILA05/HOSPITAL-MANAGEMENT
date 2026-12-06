export const roleNames = Object.freeze({
  admin: 'System Administrator',
  receptionist: 'Receptionist',
  doctor: 'Doctor',
  nurse: 'Nurse',
  lab_technician: 'Laboratory Technician',
  pharmacist: 'Pharmacist',
  cashier: 'Cashier',
});

export const roles = Object.keys(roleNames);

const grants = {
  admin: ['staff.manage', 'departments.manage', 'operations.summary', 'laboratory.catalog', 'medicines.manage', 'services.manage', 'reports.operations', 'reports.finance', 'audit.view'],
  receptionist: ['patients.register', 'patients.directory', 'patients.update', 'appointments.manage', 'visits.register', 'nursing.assign'],
  doctor: ['appointments.assigned', 'patients.assigned', 'consultations.record', 'laboratory.order', 'prescriptions.issue'],
  nurse: ['nursing.record'],
  lab_technician: ['laboratory.process'],
  pharmacist: ['pharmacy.inventory', 'pharmacy.dispense'],
  cashier: ['billing.manage', 'payments.receive', 'reports.finance'],
};

export function userRoles(user) {
  const assigned = Array.isArray(user?.roles) ? user.roles : [user?.role];
  return assigned.filter(role => roles.includes(role));
}

export function can(user, permission) {
  const assigned = userRoles(user);
  if (permission === 'laboratory.verify' || permission === 'laboratory.publish') {
    const action = permission.split('.')[1];
    return assigned.includes('lab_technician') && user.labAccess?.[action] === true;
  }
  return assigned.some(role => grants[role].includes(permission));
}

export function availableDoctors() {
  return { active: { $ne: false }, $or: [
    { roles: 'doctor' }, { roles: { $exists: false }, role: 'doctor' },
  ] };
}
