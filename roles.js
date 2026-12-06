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
  admin: ['staff.manage', 'departments.manage', 'operations.summary'],
  receptionist: ['patients.register', 'patients.directory', 'patients.update', 'appointments.manage', 'visits.register', 'nursing.assign'],
  doctor: ['appointments.assigned', 'patients.assigned', 'consultations.record'],
  nurse: ['nursing.record'],
  lab_technician: [],
  pharmacist: [],
  cashier: [],
};

export function userRoles(user) {
  const assigned = Array.isArray(user?.roles) ? user.roles : [user?.role];
  return assigned.filter(role => roles.includes(role));
}

export function can(user, permission) {
  return userRoles(user).some(role => grants[role].includes(permission));
}

export function availableDoctors() {
  return { active: { $ne: false }, $or: [
    { roles: 'doctor' }, { roles: { $exists: false }, role: 'doctor' },
  ] };
}
