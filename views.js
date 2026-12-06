import { can, roleNames, roles, userRoles } from './roles.js';
import { patientNumber } from './patients.js';
import { vitalFields } from './nursing.js';
import { formatPrice, labLabels, publishedResult } from './laboratory.js';

const escape = (value = '') => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

const csrfField = csrf => '<input type="hidden" name="csrf" value="' + escape(csrf) + '">';
const roleLabel = user => userRoles(user).map(role => roleNames[role]).join(', ');
const flash = (message, error) => error || message
  ? '<p class="notice ' + (error ? 'error" role="alert">' : 'success" role="status">') + escape(error || message) + '</p>'
  : '';

function navLink(path, label, active) {
  return '<a href="' + path + '"' + (active === path ? ' aria-current="page"' : '') + '>' + label + '</a>';
}

function layout({ title, active, user, csrf, content }) {
  const nav = user ? `
    ${user.mustChangePassword ? '' : `<nav aria-label="Main navigation">
      ${navLink('/dashboard', 'Dashboard', active)}
      ${can(user, 'appointments.manage') || can(user, 'appointments.assigned') ? navLink('/appointments', 'Appointments', active) : ''}
      ${can(user, 'visits.register') || can(user, 'consultations.record') ? navLink('/visits', 'Visits', active) : ''}
      ${can(user, 'nursing.record') ? navLink('/nursing', 'Nursing', active) : ''}
      ${can(user, 'laboratory.process') ? navLink('/laboratory', 'Laboratory', active) : ''}
      ${can(user, 'laboratory.catalog') ? navLink('/lab-tests', 'Lab tests', active) : ''}
      ${can(user, 'patients.directory') ? navLink('/patients', 'Patients', active) : ''}
      ${can(user, 'staff.manage') ? navLink('/staff', 'Staff', active) : ''}
      ${can(user, 'departments.manage') ? navLink('/departments', 'Departments', active) : ''}
      ${navLink('/account/password', 'Password', active)}
    </nav>`}
    <div class="account"><div><strong>${escape(user.name)}</strong><span>${escape(roleLabel(user))}</span></div>
      <form method="post" action="/logout">${csrfField(csrf)}<button class="button secondary">Sign out</button></form>
    </div>` : '';
  return `<!doctype html>
  <html lang="en-TZ"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escape(title)} | Hospital Management System</title><link rel="stylesheet" href="/assets/style.css">
    <script defer src="/assets/app.js"></script>
  </head><body class="${user ? 'staff-page' : 'login-page'}">
    <header class="site-header"><div class="shell header-inner">
      <a class="brand" href="/"><span class="brand-icon" aria-hidden="true">+</span><span>Hospital Management System</span></a>
      ${nav}
    </div></header>
    <main class="shell ${user ? '' : 'login-main'}">${content}</main>
  </body></html>`;
}

const titleBlock = (title, description, action = '') => `
  <div class="page-heading"><div><h1>${title}</h1><p>${description}</p></div>${action}</div>`;

export function loginPage({ username = '', error, csrf, message }) {
  return layout({ title: 'Staff sign in', content: `
    <section class="panel login-panel">
      <h1>Staff sign in</h1><p>Sign in with your individual hospital staff account.</p>
      ${flash(message, error)}
      <form class="stack" method="post" action="/login">
        ${csrfField(csrf)}
        <label>Username<input name="username" value="${escape(username)}" autocomplete="username" required maxlength="40"></label>
        <label>Password<input type="password" name="password" autocomplete="current-password" maxlength="128" required></label>
        <button class="button primary">Sign in</button>
      </form>
    </section>` });
}

export function passwordPage(context, error) {
  return layout({ ...context, title: 'Change password', active: '/account/password', content: `
    ${titleBlock('Change password', context.user.mustChangePassword
      ? 'Choose your own password before opening your dashboard.'
      : 'After changing your password, sign in again with the new one.')}
    <section class="panel form-panel">
      ${flash(null, error)}
      <form method="post" action="/account/password" class="stack">
        ${csrfField(context.csrf)}
        <label>Current password<input type="password" name="currentPassword" autocomplete="current-password" maxlength="128" required></label>
        <label>New password<input type="password" name="newPassword" autocomplete="new-password" minlength="12" maxlength="72" required>
          <span class="field-help">Use at least 12 characters and at most 72 UTF-8 bytes.</span></label>
        <label>Confirm new password<input type="password" name="confirmPassword" autocomplete="new-password" minlength="12" maxlength="72" required></label>
        <div><button class="button primary">Save password</button></div>
      </form>
    </section>` });
}

const sexes = { female: 'Female', male: 'Male', intersex: 'Intersex', unknown: 'Unknown' };

export function patientPage(context, { values = {}, error, today, editing } = {}) {
  const title = editing ? 'Edit patient details' : 'Register patient';
  return layout({ ...context, title, active: '/patients', content: `
    ${titleBlock(title, editing ? escape(patientNumber(editing)) : 'Create a record for a new patient.')}
    <section class="panel form-panel">
      ${flash(null, error)}
      <form method="post" action="/patients${editing ? '/' + editing + '/edit' : ''}" class="form-grid">
        ${csrfField(context.csrf)}
        ${editing ? `<input type="hidden" name="revision" value="${escape(values.recordVersion ?? 0)}">` : ''}
        <label class="wide">Full name<input name="name" value="${escape(values.name)}" maxlength="120" required></label>
        <label>Date of birth<input type="date" name="dateOfBirth" value="${escape(values.dateOfBirth)}" min="1900-01-01" max="${today}" required></label>
        <label>Telephone number<input name="phone" type="tel" value="${escape(values.phone)}" maxlength="25" placeholder="e.g. 0712 345 678" required></label>
        <label>Sex<select name="sex"><option value="">Not recorded</option>${Object.entries(sexes).map(([value, label]) =>
          `<option value="${value}"${values.sex === value ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
        <label class="wide">Address (optional)<input name="address" value="${escape(values.address)}" maxlength="200"></label>
        <div class="form-actions wide"><button class="button primary">${editing ? 'Save changes' : 'Save patient'}</button>
          <a class="button secondary" href="/patients${editing ? '/' + editing : ''}">Cancel</a></div>
      </form>
    </section>` });
}

function options(items, selected, label) {
  return items.map(item => {
    const id = item._id.toString();
    return '<option value="' + escape(id) + '"' + (id === selected ? ' selected' : '') + '>' + escape(label(item)) + '</option>';
  }).join('');
}

export function newAppointmentPage(context, { patients, doctors, values = {}, query = '', error, message, today, slots }) {
  return layout({ ...context, title: 'New appointment', active: '/appointments', content: `
    ${titleBlock('New appointment', 'Submit an appointment request for a registered patient.')}
    <section class="panel form-panel">
      ${flash(message, error)}
      <form class="search-form patient-search" method="get" action="/appointments/new">
        <label>Find a patient<input type="search" name="patientSearch" value="${escape(query)}" placeholder="Patient number, name or telephone" maxlength="120"></label>
        <button class="button secondary">Search</button>
      </form>
      <form method="post" action="/appointments" class="form-grid">
        ${csrfField(context.csrf)}
        <label class="wide">Patient<select name="patientId" required><option value="">${patients.length ? 'Select a patient' : 'No patients found'}</option>${options(patients, values.patientId, item => item.name + ' · ' + item.phone)}</select></label>
        <label class="wide">Doctor<select name="doctorId" required><option value="">${doctors.length ? 'Select a doctor' : 'No doctor accounts available'}</option>${options(doctors, values.doctorId, item => item.name)}</select></label>
        <label>Appointment date<input type="date" name="date" min="${today}" value="${escape(values.date)}" required></label>
        <label>Time (EAT)<select name="time" required><option value="">Select a time</option>${slots.map(time => '<option' + (time === values.time ? ' selected' : '') + '>' + time + '</option>').join('')}</select></label>
        <label class="wide">Reason for the visit<textarea name="reason" maxlength="500" rows="3" required>${escape(values.reason)}</textarea></label>
        <div class="form-actions wide"><button class="button primary" ${!patients.length || !doctors.length ? 'disabled' : ''}>Submit request</button><a class="button secondary" href="/appointments">Cancel</a></div>
      </form>
    </section>` });
}

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
});

function appointmentActions(item, context, today) {
  if (!can(context.user, 'appointments.manage') || item.status === 'cancelled') return '';
  if (item.visit) return `<a class="button compact secondary" href="/visits?q=${patientNumber(item.patientId)}">View visits</a>`;
  return `<div class="row-actions">
    ${item.status === 'approved' && item.date === today ? `
      <form action="/visits/check-in/${item._id}" method="post">
        ${csrfField(context.csrf)}<button class="button compact primary">Check in</button>
      </form>` : ''}
    <form class="row-actions" action="/appointments/${item._id}/status" method="post">
    ${csrfField(context.csrf)}
    ${item.status === 'pending' ? '<button class="button compact secondary" name="status" value="approved">Approve</button>' : ''}
    <button class="button compact text-button" name="status" value="cancelled" data-confirm="Cancel this appointment?">Cancel</button>
  </form></div>`;
}

export function appointmentList(context, { items, query, status, page, hasNext, notice, error, today }) {
  const pageUrl = target => '/appointments?' + new URLSearchParams({ q: query, status, page: target });
  const labels = { pending: 'Pending', approved: 'Approved', cancelled: 'Cancelled' };
  const editable = can(context.user, 'appointments.manage');
  const rows = items.map(item => `<tr>
    <td><strong>${item.patientId && (editable || item.status === 'approved')
      ? `<a href="/patients/${item.patientId}">${escape(item.patientName)}</a>` : escape(item.patientName)}</strong></td>
    <td>${escape(item.doctorName)}</td>
    <td><strong>${dateFormat.format(new Date(item.date + 'T00:00:00Z'))}</strong><span class="cell-meta">${escape(item.time)} EAT</span></td>
    <td class="reason">${escape(item.reason)}</td>
    <td>${item.visit ? visitBadge(item.visit.status) : `<span class="badge ${item.status}">${labels[item.status]}</span>`}</td>
    ${editable ? '<td>' + appointmentActions(item, context, today) + '</td>' : ''}
  </tr>`).join('');
  return layout({ ...context, title: 'Appointments', active: '/appointments', content: `
    ${titleBlock('Appointments', editable ? 'Review and manage patient appointment requests.' : 'View your scheduled appointments and requests.',
    editable ? '<a class="button primary" href="/appointments/new">New appointment</a>' : '')}
    ${flash(notice, error)}
    <section class="panel list-panel">
      <form action="/appointments" method="get" class="search-form list-search">
        <label>Search appointments<input name="q" type="search" value="${escape(query)}" maxlength="120" placeholder="Patient, doctor or date"></label>
        <label>Status<select name="status"><option value="">All statuses</option>${Object.entries(labels).map(([value, label]) => '<option value="' + value + '"' + (status === value ? ' selected' : '') + '>' + label + '</option>').join('')}</select></label>
        <button class="button secondary">Search</button>
      </form>
      ${items.length ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Appointment results"><table>
        <thead><tr><th scope="col">Patient</th><th scope="col">Doctor</th><th scope="col">Date and time</th><th scope="col">Reason</th><th scope="col">Status</th>${editable ? '<th scope="col">Actions</th>' : ''}</tr></thead>
        <tbody>${rows}</tbody></table></div>` : '<div class="empty"><strong>No appointments found</strong><p>' + (query || status ? 'Try a different search or status.' : 'Appointments will appear here when requests are submitted.') + '</p></div>'}
      ${page > 1 || hasNext ? `<nav class="pagination" aria-label="Appointment pages">
        ${page > 1 ? '<a class="button secondary" href="' + escape(pageUrl(page - 1)) + '">Previous</a>' : ''}
        <span>Page ${page}</span>
        ${hasNext ? '<a class="button secondary" href="' + escape(pageUrl(page + 1)) + '">Next</a>' : ''}
      </nav>` : ''}
    </section>` });
}

export function errorPage(context, title, description) {
  return layout({ ...context, title, content: `<section class="panel form-panel error-panel">
    <h1>${escape(title)}</h1><p>${escape(description)}</p><a class="button secondary" href="/">Return to the system</a>
  </section>` });
}

export function dashboardPage(context, metrics) {
  const { user } = context;
  const actions = [
    ['staff.manage', '/staff', 'Manage staff'],
    ['departments.manage', '/departments', 'Manage departments'],
    ['patients.register', '/patients/new', 'Register patient'],
    ['patients.directory', '/patients', 'Find a patient'],
    ['appointments.manage', '/appointments/new', 'New appointment'],
    ['nursing.record', '/nursing', 'View assigned patients'],
    ['laboratory.process', '/laboratory', 'Open laboratory queue'],
    ['laboratory.catalog', '/lab-tests', 'Manage lab tests'],
  ].filter(([permission]) => can(user, permission));
  if (can(user, 'appointments.manage') || can(user, 'appointments.assigned')) {
    actions.push(['', '/appointments', 'View appointments']);
  }
  if (can(user, 'visits.register') || can(user, 'consultations.record')) {
    actions.push(['', '/visits', 'View visits']);
  }
  const upcoming = {
    pharmacist: 'Prescriptions and pharmacy stock',
    cashier: 'Invoices and payments',
  };
  const pending = userRoles(user).map(role => upcoming[role]).filter(Boolean);
  return layout({ ...context, title: 'Dashboard', active: '/dashboard', content: `
    ${titleBlock(roleLabel(user), 'Signed in as ' + escape(user.name) + '.')}
    ${metrics.length ? `<dl class="metrics" aria-label="Dashboard totals">
      ${metrics.map(([label, value]) => `<div class="panel metric"><dt>${escape(label)}</dt><dd>${value}</dd></div>`).join('')}
    </dl>` : ''}
    <section class="panel form-panel">
      ${actions.length ? `<h2>Available actions</h2><div class="dashboard-actions">${actions.map(([, url, label]) =>
        `<a class="button secondary" href="${url}">${label}</a>`).join('')}</div>` : ''}
      ${pending.length ? `<p>${pending.join(', ')} ${pending.length === 1 ? 'will be available in a later release.' : 'will be available in later releases.'}</p>` : ''}
    </section>` });
}

function pageLinks(path, page, hasNext, query = '') {
  if (page === 1 && !hasNext) return '';
  const to = number => escape(path + '?' + new URLSearchParams({ page: number, ...(query ? { q: query } : {}) }));
  return `<nav class="pagination" aria-label="Result pages">
    ${page > 1 ? `<a class="button secondary" href="${to(page - 1)}">Previous</a>` : ''}
    <span>Page ${page}</span>
    ${hasNext ? `<a class="button secondary" href="${to(page + 1)}">Next</a>` : ''}
  </nav>`;
}

const accountStatus = active => active === false
  ? '<span class="badge cancelled">Inactive</span>' : '<span class="badge approved">Active</span>';

export function staffPage(context, { rows, units, page, hasNext, q, values, error, message, editing }) {
  const selected = new Set(values.roles ?? []);
  const unitNames = new Map(units.map(unit => [unit._id.toString(), unit.name]));
  const eligible = units.filter(unit => unit.active !== false || unit._id.toString() === values.departmentId);
  const staffRows = rows.map(user => `<tr>
    <td><strong>${escape(user.name)}</strong><span class="cell-meta">${escape(user.username)}</span></td>
    <td>${escape(roleLabel(user))}</td>
    <td>${escape(unitNames.get(user.departmentId?.toString()) || 'Unassigned')}</td>
    <td>${accountStatus(user.active)}</td>
    <td>${userRoles(user).includes('admin') ? 'Operator managed' :
      `<a class="button secondary compact" href="/staff/${user._id}/edit" aria-label="Edit ${escape(user.name)}">Edit</a>`}</td>
  </tr>`).join('');

  return layout({ ...context, title: 'Staff', active: '/staff', content: `
    ${titleBlock('Staff', 'Create individual accounts and manage each staff member’s access.')}
    ${flash(message, error)}
    <div class="management-grid">
      <section class="panel form-panel">
        <h2>${editing ? 'Edit staff account' : 'Create staff account'}</h2>
        ${!editing && !eligible.length ? '<p>Create an active department before adding staff.</p>' : ''}
        <form class="stack" action="/staff${editing ? '/' + editing : ''}" method="post">
          ${csrfField(context.csrf)}
          ${editing ? `<input type="hidden" name="revision" value="${escape(values.recordVersion ?? 0)}">` : ''}
          <label>Full name<input name="name" value="${escape(values.name)}" maxlength="100" required></label>
          <label>Username<input ${editing ? 'readonly' : 'name="username" required'} value="${escape(values.username)}" autocomplete="off" minlength="3" maxlength="40"></label>
          ${editing ? '' : '<label>Initial password<input name="password" type="password" autocomplete="new-password" required minlength="12" maxlength="72"><span class="field-help">Use at least 12 characters and at most 72 UTF-8 bytes.</span></label>'}
          <label>Department<select name="departmentId" ${(!editing || values.departmentId) ? 'required' : ''}>
            <option value="">${editing && !values.departmentId ? 'Unassigned' : 'Select a department'}</option>
            ${options(eligible, values.departmentId, unit => unit.name + (unit.active === false ? ' (inactive)' : ''))}
          </select></label>
          <fieldset><legend>Roles</legend><div class="choices">
            ${roles.filter(role => role !== 'admin').map(role => `<label><input type="checkbox" name="roles" value="${role}" ${selected.has(role) ? 'checked' : ''}>${roleNames[role]}</label>`).join('')}
          </div></fieldset>
          <fieldset><legend>Laboratory permissions for technician accounts</legend><div class="choices">
            <label><input type="checkbox" name="labVerify" value="yes" ${values.labAccess?.verify ? 'checked' : ''}>Verify results</label>
            <label><input type="checkbox" name="labPublish" value="yes" ${values.labAccess?.publish ? 'checked' : ''}>Publish verified results</label>
          </div></fieldset>
          ${editing ? `<label class="checkbox"><input type="checkbox" name="active" value="yes" ${values.active !== false ? 'checked' : ''}> Account active</label>` : ''}
          <div class="form-actions"><button class="button primary" ${!editing && !eligible.length ? 'disabled' : ''}>${editing ? 'Save changes' : 'Create account'}</button>
            ${editing ? '<a class="button secondary" href="/staff">Cancel</a>' : ''}</div>
        </form>
      </section>
      <section class="panel list-panel">
        <form class="search-form list-search" action="/staff" method="get">
          <label>Find staff<input type="search" name="q" value="${escape(q)}" placeholder="Name or username" maxlength="100"></label>
          <button class="button secondary">Search</button>
        </form>
        ${staffRows ? `<div class="table-scroll manage-table" role="region" aria-label="Staff accounts" tabindex="0"><table>
          <thead><tr><th scope="col">Staff member</th><th scope="col">Roles</th><th scope="col">Department</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
          <tbody>${staffRows}</tbody></table></div>` : '<p class="empty">No staff accounts found.</p>'}
        ${pageLinks('/staff', page, hasNext, q)}
      </section>
    </div>` });
}

export function departmentsPage(context, { rows, page, hasNext, values, error, message, editing }) {
  const departmentRows = rows.map(unit => `<tr>
    <td><strong>${escape(unit.name)}</strong></td><td>${escape(unit.code)}</td><td>${accountStatus(unit.active)}</td>
    <td><a class="button secondary compact" href="/departments/${unit._id}/edit" aria-label="Edit ${escape(unit.name)}">Edit</a></td>
  </tr>`).join('');
  return layout({ ...context, title: 'Departments', active: '/departments', content: `
    ${titleBlock('Departments', 'Maintain the departments available for staff assignment.')}
    ${flash(message, error)}
    <div class="management-grid">
      <section class="panel form-panel">
        <h2>${editing ? 'Edit department' : 'Add department'}</h2>
        <form action="/departments${editing ? '/' + editing : ''}" method="post" class="stack">
          ${csrfField(context.csrf)}
          <label>Department name<input name="name" value="${escape(values.name)}" maxlength="100" required></label>
          <label>Department code<input name="code" value="${escape(values.code)}" maxlength="20" minlength="2" required></label>
          ${editing ? `<label class="checkbox"><input type="checkbox" name="active" value="yes" ${values.active !== false ? 'checked' : ''}> Department active</label>` : ''}
          <div class="form-actions"><button class="button primary">${editing ? 'Save changes' : 'Add department'}</button>
            ${editing ? '<a class="button secondary" href="/departments">Cancel</a>' : ''}</div>
        </form>
      </section>
      <section class="panel list-panel">
        ${departmentRows ? `<div class="table-scroll manage-table" role="region" aria-label="Department list" tabindex="0"><table>
          <thead><tr><th scope="col">Department</th><th scope="col">Code</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
          <tbody>${departmentRows}</tbody></table></div>` : '<p class="empty">No departments have been added.</p>'}
        ${pageLinks('/departments', page, hasNext)}
      </section>
    </div>` });
}

function formatDate(date) {
  const value = new Date(date + 'T00:00:00Z');
  return Number.isNaN(value.valueOf()) ? 'Not recorded' : dateFormat.format(value);
}

export function patientDirectory(context, { rows, q, page, hasNext }) {
  const results = rows.map(patient => `<tr>
    <td><strong><a href="/patients/${patient._id}">${escape(patient.name)}</a></strong></td>
    <td><span class="patient-number">${patientNumber(patient._id)}</span></td>
    <td>${formatDate(patient.dateOfBirth)}</td>
    <td>${escape(patient.phone || 'Not recorded')}</td>
  </tr>`).join('');
  return layout({ ...context, title: 'Patients', active: '/patients', content: `
    ${titleBlock('Patients', 'Find a registered patient or create a new record.',
      '<a class="button primary" href="/patients/new">Register patient</a>')}
    <section class="panel list-panel">
      <form class="search-form list-search" method="get" action="/patients">
        <label>Search patients<input type="search" name="q" value="${escape(q)}" maxlength="120" placeholder="Patient number, name or telephone"></label>
        <button class="button secondary">Search</button>
        ${q ? '<a class="button secondary" href="/patients">Clear</a>' : ''}
      </form>
      ${results ? `<div class="table-scroll manage-table" role="region" aria-label="Patient results" tabindex="0"><table>
        <thead><tr><th scope="col">Full name</th><th scope="col">Patient number</th><th scope="col">Date of birth</th><th scope="col">Telephone</th></tr></thead>
        <tbody>${results}</tbody></table></div>` : '<div class="empty"><strong>No patients found</strong><p>' +
        (q ? 'Try another name, number or telephone.' : 'New patient records will appear here.') + '</p></div>'}
      ${pageLinks('/patients', page, hasNext, q)}
    </section>` });
}

export function patientProfile(context, { patient, history, page, hasNext, notice }) {
  const profilePath = '/patients/' + patient._id;
  const canEdit = can(context.user, 'patients.update');
  const canBook = can(context.user, 'appointments.manage');
  const canRegisterVisit = can(context.user, 'visits.register');
  const canConsult = can(context.user, 'consultations.record');
  const canSeeReasons = history.some(item => typeof item.reason === 'string');
  const labels = { pending: 'Pending', approved: 'Approved', cancelled: 'Cancelled' };
  const actions = canEdit || canBook ? `<div class="form-actions">
    ${canEdit ? `<a class="button secondary" href="${profilePath}/edit">Edit details</a>` : ''}
    ${canBook ? `<a class="button primary" href="/appointments/new?patient=${patient._id}">New appointment</a>` : ''}
    ${canRegisterVisit ? `<a class="button secondary" href="/visits/new?patient=${patient._id}">Register walk-in</a>` : ''}
  </div>` : '';
  const rows = history.map(item => `<tr>
    <td>${formatDate(item.date)}<span class="cell-meta">${escape(item.time)} EAT</span></td>
    <td>${escape(item.doctorName)}</td>
    <td>${item.kind === 'walk_in' ? 'Walk-in' : 'Appointment'}</td>
    <td>${item.visit ? visitBadge(item.visit.status) : `<span class="badge ${escape(item.status)}">${escape(labels[item.status] || item.status)}</span>`}</td>
    ${canSeeReasons ? `<td class="reason">${escape(item.reason || '')}</td>` : ''}
    ${canConsult ? `<td>${item.visit && item.doctorId?.equals(context.user._id)
      ? `<a href="/visits/${item._id}/consultation">Consultation</a>` : ''}</td>` : ''}
  </tr>`).join('');
  return layout({ ...context, title: patient.name, active: canEdit ? '/patients' : '/appointments', content: `
    ${titleBlock(escape(patient.name), '<span class="patient-number">' + patientNumber(patient._id) + '</span>', actions)}
    ${flash(notice)}
    <section class="panel patient-details">
      <h2>Patient details</h2>
      <dl class="demographics">
        <div><dt>Date of birth</dt><dd>${formatDate(patient.dateOfBirth)}</dd></div>
        <div><dt>Sex</dt><dd>${escape(sexes[patient.sex] || 'Not recorded')}</dd></div>
        <div><dt>Telephone</dt><dd>${escape(patient.phone || 'Not recorded')}</dd></div>
        <div><dt>Address</dt><dd>${escape(patient.address || 'Not recorded')}</dd></div>
      </dl>
    </section>
    <section class="panel list-panel patient-history">
      <h2>Appointments and visits</h2>
      ${rows ? `<div class="table-scroll manage-table" role="region" aria-label="Appointments and visits" tabindex="0"><table>
        <thead><tr><th scope="col">Date and time</th><th scope="col">Doctor</th><th scope="col">Type</th><th scope="col">Status</th>${canSeeReasons ? '<th scope="col">Reason</th>' : ''}${canConsult ? '<th scope="col">Notes</th>' : ''}</tr></thead>
        <tbody>${rows}</tbody></table></div>` : '<p class="empty">No appointments or visits to display.</p>'}
      ${pageLinks(profilePath, page, hasNext)}
    </section>` });
}

const visitLabels = { waiting: 'Waiting', in_consultation: 'In consultation', closed: 'Closed' };
const visitBadge = status => '<span class="badge visit-' + escape(status) + '">' + escape(visitLabels[status]) + '</span>';
const visitDateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Dar_es_Salaam', day: 'numeric', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function visitListPage(context, { rows, clinical, reception, status, query, page, hasNext, notice, error }) {
  const items = rows.map(record => `<tr>
    <td><strong><a href="/patients/${record.patientId}">${escape(record.patientName)}</a></strong>
      <span class="cell-meta patient-number">${patientNumber(record.patientId)}</span></td>
    <td>${escape(record.doctorName)}</td>
    ${reception ? `<td>${escape(record.visit.nurse?.name || 'Unassigned')}
      ${record.visit.status !== 'closed' ? `<a class="cell-meta" href="/visits/${record._id}/nurse">${record.visit.nurse ? 'Change nurse' : 'Assign nurse'}</a>` : ''}</td>` : ''}
    <td>${record.kind === 'walk_in' ? 'Walk-in' : 'Appointment'}</td>
    <td>${visitDateTime.format(new Date(record.visit.openedAt))} EAT</td>
    <td>${visitBadge(record.visit.status)}</td>
    ${clinical ? `<td>${record.doctorId.equals(context.user._id)
      ? `<a class="button compact secondary" href="/visits/${record._id}/consultation">${record.visit.status === 'closed' ? 'Read notes' : 'Open consultation'}</a>` : ''}</td>` : ''}
  </tr>`).join('');
  const pageUrl = value => escape('/visits?' + new URLSearchParams({ q: query, status, page: value }));
  return layout({ ...context, title: 'Visits', active: '/visits', content: `
    ${titleBlock('Visits', reception ? 'Track patients from arrival through consultation.' : 'Open a visit assigned to you.',
      reception ? '<a class="button primary" href="/visits/new">Register walk-in</a>' : '')}
    ${flash(error ? null : notice, error ? notice : null)}
    <section class="panel list-panel">
      <form class="search-form list-search" method="get" action="/visits">
        <label>Find a patient<input type="search" name="q" value="${escape(query)}" placeholder="Name or patient number" maxlength="120"></label>
        <label>Status<select name="status"><option value="">All statuses</option>
          ${Object.entries(visitLabels).map(([value, label]) => `<option value="${value}" ${value === status ? 'selected' : ''}>${label}</option>`).join('')}
        </select></label>
        <button class="button secondary">Search</button>
      </form>
      ${items ? `<div class="table-scroll" role="region" aria-label="Visit list" tabindex="0"><table>
        <thead><tr><th scope="col">Patient</th><th scope="col">Doctor</th>${reception ? '<th scope="col">Nurse</th>' : ''}<th scope="col">Type</th>
          <th scope="col">Checked in</th><th scope="col">Status</th>${clinical ? '<th scope="col">Consultation</th>' : ''}</tr></thead>
        <tbody>${items}</tbody></table></div>` : '<p class="empty">No visits found.</p>'}
      ${page > 1 || hasNext ? `<nav class="pagination" aria-label="Visit pages">
        ${page > 1 ? `<a class="button secondary" href="${pageUrl(page - 1)}">Previous</a>` : ''}
        <span>Page ${page}</span>
        ${hasNext ? `<a class="button secondary" href="${pageUrl(page + 1)}">Next</a>` : ''}
      </nav>` : ''}
    </section>` });
}

export function walkInPage(context, { values, query, error, patients, doctors, intake }) {
  return layout({ ...context, title: 'Register walk-in', active: '/visits', content: `
    ${titleBlock('Register walk-in', 'Add a registered patient to the visit queue without an appointment.')}
    <section class="panel form-panel">
      ${flash(null, error)}
      <form class="search-form patient-search" action="/visits/new" method="get">
        <label>Find a patient<input type="search" name="q" value="${escape(query)}" placeholder="Name, telephone or patient number" maxlength="120"></label>
        <button class="button secondary">Search</button>
      </form>
      <form method="post" action="/visits" class="form-grid">
        ${csrfField(context.csrf)}
        <input type="hidden" name="intake" value="${escape(intake)}">
        <label class="wide">Patient<select name="patientId" required>
          <option value="">${patients.length ? 'Select a patient' : 'No patients found'}</option>
          ${options(patients, values.patientId, item => item.name + ' · ' + patientNumber(item._id))}
        </select></label>
        <label class="wide">Doctor<select name="doctorId" required>
          <option value="">${doctors.length ? 'Select a doctor' : 'No active doctors found'}</option>
          ${options(doctors, values.doctorId, item => item.name)}
        </select></label>
        <label class="wide">Reason for the visit<textarea name="reason" maxlength="500" rows="3" required>${escape(values.reason)}</textarea></label>
        <div class="form-actions wide">
          <button class="button primary" ${!patients.length || !doctors.length ? 'disabled' : ''}>Check in patient</button>
          <a class="button secondary" href="/visits">Cancel</a>
        </div>
      </form>
    </section>` });
}

const consultationFields = [
  ['symptoms', 'Symptoms', 3000], ['findings', 'Clinical findings', 3000],
  ['diagnosis', 'Diagnosis', 1500], ['treatmentPlan', 'Treatment plan', 3000],
];

export function consultationPage(context, record, { values = record.visit.consultation || {}, notice, error, tests = [], orderId } = {}) {
  const closed = record.visit.status === 'closed';
  return layout({ ...context, title: 'Consultation', active: '/visits', content: `
    ${titleBlock('Consultation', escape(record.patientName) + ' · ' + patientNumber(record.patientId),
      '<a class="button secondary" href="/visits">Back to visits</a>')}
    <section class="panel form-panel">
      ${flash(notice, error)}
      <div class="consultation-meta">
        ${visitBadge(record.visit.status)}
        <a href="/patients/${record.patientId}">Open patient profile</a>
      </div>
      <p><strong>Reason for the visit.</strong> ${escape(record.reason)}</p>
      ${closed ? `<dl class="consultation-notes">
        ${consultationFields.map(([key, label]) => `<dt>${label}</dt><dd>${escape(values[key] || 'Not recorded')}</dd>`).join('')}
      </dl><p>Closed on ${visitDateTime.format(new Date(record.visit.closedAt))} EAT.</p>` :
      `<form action="/visits/${record._id}/consultation" method="post" class="stack">
        ${csrfField(context.csrf)}
        <input type="hidden" name="revision" value="${record.visit.revision}">
        ${consultationFields.map(([key, label, max]) => `<label>${label}<textarea name="${key}" rows="3" maxlength="${max}">${escape(values[key])}</textarea></label>`).join('')}
        <div class="form-actions">
          <button class="button secondary" name="action" value="save">Save notes</button>
          <button class="button primary" name="action" value="close" data-confirm="Close this consultation and make its notes read-only?">Close consultation</button>
        </div>
      </form>`}
    </section>
    <section class="panel form-panel nursing-history">
      <h2>Nursing assessments</h2>
      ${assessmentHistory(record.visit.assessments)}
    </section>
    ${consultationLaboratory(context, record, tests, orderId)}` });
}

function assessmentHistory(assessments = []) {
  if (!assessments.length) return '<p>No nursing assessments recorded.</p>';
  return `<ol class="assessment-history">${[...assessments].reverse().map(entry => `
    <li>
      <h3>${escape(entry.nurseName)} <span class="cell-meta">${visitDateTime.format(new Date(entry.recordedAt))} EAT</span></h3>
      ${Object.keys(entry.vitals).length ? `<dl class="demographics">
        ${vitalFields.filter(({ key }) => entry.vitals[key] !== undefined).map(({ key, label, unit }) =>
          `<div><dt>${label}</dt><dd>${escape(entry.vitals[key])} ${unit}</dd></div>`).join('')}
      </dl>` : ''}
      ${entry.observations ? `<p class="assessment-observations"><strong>Observations.</strong> ${escape(entry.observations)}</p>` : ''}
    </li>`).join('')}</ol>`;
}

export function nursingAssignmentPage(context, record, { nurses, error, selected }) {
  const title = record.visit.nurse ? 'Change nurse' : 'Assign nurse';
  return layout({ ...context, title, active: '/visits', content: `
    ${titleBlock(title, escape(record.patientName) + ' · ' + patientNumber(record.patientId))}
    <section class="panel form-panel">
      ${flash(null, error)}
      ${record.visit.nurse ? `<p>Currently assigned to <strong>${escape(record.visit.nurse.name)}</strong>.</p>` : ''}
      <form method="post" action="/visits/${record._id}/nurse" class="stack">
        ${csrfField(context.csrf)}
        <input type="hidden" name="revision" value="${record.visit.nurse?.revision ?? 0}">
        <label>Nurse<select name="nurseId" required>
          <option value="">${nurses.length ? 'Select a nurse' : 'No active nurses found'}</option>
          ${options(nurses, selected ?? record.visit.nurse?.staffId.toString(), nurse => nurse.name)}
        </select></label>
        <div class="form-actions">
          <button class="button primary" ${nurses.length ? '' : 'disabled'}>Save assignment</button>
          <a class="button secondary" href="/visits">Cancel</a>
        </div>
      </form>
    </section>` });
}

export function nursingQueuePage(context, { rows, query, status, page, hasNext }) {
  const pageUrl = value => escape('/nursing?' + new URLSearchParams({ q: query, status, page: value }));
  return layout({ ...context, title: 'Nursing', active: '/nursing', content: `
    ${titleBlock('Nursing', 'Review your assigned visits and record assessments.')}
    <section class="panel list-panel">
      <form class="search-form list-search" action="/nursing" method="get">
        <label>Find an assigned patient<input name="q" type="search" value="${escape(query)}" placeholder="Name or patient number" maxlength="120"></label>
        <label>Status<select name="status"><option value="">All statuses</option>
          ${Object.entries(visitLabels).map(([value, label]) => `<option value="${value}" ${status === value ? 'selected' : ''}>${label}</option>`).join('')}
        </select></label>
        <button class="button secondary">Search</button>
      </form>
      ${rows.length ? `<div class="table-scroll manage-table" role="region" aria-label="Assigned visits" tabindex="0"><table>
        <thead><tr><th scope="col">Patient</th><th scope="col">Doctor</th><th scope="col">Checked in</th><th scope="col">Status</th>
          <th scope="col">Assessment</th></tr></thead>
        <tbody>${rows.map(record => `<tr>
          <td><strong>${escape(record.patientName)}</strong><span class="cell-meta patient-number">${patientNumber(record.patientId)}</span></td>
          <td>${escape(record.doctorName)}</td><td>${visitDateTime.format(new Date(record.visit.openedAt))} EAT</td>
          <td>${visitBadge(record.visit.status)}</td>
          <td><a class="button compact secondary" href="/nursing/${record._id}">${record.visit.status === 'closed' ? 'View record' : 'Open assessment'}</a></td>
        </tr>`).join('')}</tbody></table></div>` : '<p class="empty">No assigned visits found.</p>'}
      ${page > 1 || hasNext ? `<nav class="pagination" aria-label="Nursing pages">
        ${page > 1 ? `<a class="button secondary" href="${pageUrl(page - 1)}">Previous</a>` : ''}
        <span>Page ${page}</span>
        ${hasNext ? `<a class="button secondary" href="${pageUrl(page + 1)}">Next</a>` : ''}
      </nav>` : ''}
    </section>` });
}

export function nursingAssessmentPage(context, record, { entryKey, notice, error, values = {} }) {
  const closed = record.visit.status === 'closed';
  return layout({ ...context, title: 'Nursing assessment', active: '/nursing', content: `
    ${titleBlock('Nursing assessment', escape(record.patientName) + ' · ' + patientNumber(record.patientId),
      '<a class="button secondary" href="/nursing">Back to nursing</a>')}
    <section class="panel form-panel">
      ${flash(notice, error)}
      <div class="consultation-meta">${visitBadge(record.visit.status)}<span>Doctor: ${escape(record.doctorName)}</span></div>
      ${closed ? '<p>This visit is closed. Recorded assessments are available below.</p>' : `
        <form class="form-grid" method="post" action="/nursing/${record._id}">
          ${csrfField(context.csrf)}
          <input type="hidden" name="entryKey" value="${escape(entryKey)}">
          <input type="hidden" name="revision" value="${record.visit.nurse.revision}">
          ${vitalFields.map(({ key, label, unit, whole }) =>
            `<label>${label} (${unit})<input inputmode="${whole ? 'numeric' : 'decimal'}" type="text"
              name="${key}" maxlength="10" value="${escape(values[key])}"></label>`).join('')}
          <label class="wide">Nursing observations<textarea name="observations" rows="4" maxlength="2000">${escape(values.observations)}</textarea></label>
          <p class="wide field-help">Enter the measurements taken or add an observation.</p>
          <div class="form-actions wide"><button class="button primary">Save assessment</button></div>
        </form>`}
    </section>
    <section class="panel form-panel nursing-history">
      <h2>Recorded assessments</h2>
      ${assessmentHistory(record.visit.assessments)}
    </section>` });
}

const labBadge = status => '<span class="badge lab-' + escape(status) + '">' + escape(labLabels[status]) + '</span>';

function labValues(result) {
  return `<dl class="consultation-notes">
    <dt>Result</dt><dd>${escape(result.resultText)}</dd>
    ${result.unit ? `<dt>Unit</dt><dd>${escape(result.unit)}</dd>` : ''}
    ${result.referenceRange ? `<dt>Reference range</dt><dd>${escape(result.referenceRange)}</dd>` : ''}
  </dl>`;
}

function consultationLaboratory(context, record, tests, orderId) {
  const history = record.visit.labOrders ?? [];
  const closed = record.visit.status === 'closed';
  return `<section class="panel form-panel nursing-history">
    <h2>Laboratory</h2>
    ${closed || !can(context.user, 'laboratory.order') ? '' : `<form method="post" action="/visits/${record._id}/lab-orders" class="search-form lab-order-form">
      ${csrfField(context.csrf)}
      <input type="hidden" name="orderId" value="${escape(orderId)}">
      <label>Test<select name="testId" required>
        <option value="">${tests.length ? 'Select an active test' : 'No active lab tests available'}</option>
        ${options(tests, '', item => item.name + ' · ' + item.code)}
      </select></label>
      <button class="button primary" ${tests.length ? '' : 'disabled'}>Order test</button>
    </form>`}
    ${history.length ? `<ol class="assessment-history">${[...history].reverse().map(order => {
      const result = publishedResult(order);
      return `<li>
        <h3>${escape(order.testName)} <span class="cell-meta">${escape(order.testCode)}</span></h3>
        ${labBadge(order.status)}
        ${result ? `<p>Published result · Revision ${result.number}</p>${labValues(result)}` : '<p>No published result yet.</p>'}
      </li>`;
    }).join('')}</ol>` : '<p>No laboratory tests ordered.</p>'}
  </section>`;
}

export function labCataloguePage(context, { rows, q, page, hasNext, editing, values, error, notice }) {
  const price = values.price ?? (values.priceMinor === undefined ? '' : formatPrice(values.priceMinor));
  const items = rows.map(test => `<tr>
    <td><strong>${escape(test.name)}</strong></td><td>${escape(test.code)}</td>
    <td>${formatPrice(test.priceMinor)}</td><td>${accountStatus(test.active)}</td>
    <td><a class="button compact secondary" href="/lab-tests/${test._id}/edit" aria-label="Edit ${escape(test.name)}">Edit</a></td>
  </tr>`).join('');
  return layout({ ...context, title: 'Lab tests', active: '/lab-tests', content: `
    ${titleBlock('Lab tests', 'Manage the tests doctors can order and their prices.')}
    ${flash(notice, error)}
    <div class="management-grid">
      <section class="panel form-panel">
        <h2>${editing ? 'Edit laboratory test' : 'Add laboratory test'}</h2>
        <form class="stack" method="post" action="/lab-tests${editing ? '/' + editing : ''}">
          ${csrfField(context.csrf)}
          ${editing ? `<input type="hidden" name="revision" value="${escape(values.revision)}">` : ''}
          <label>Test name<input name="name" value="${escape(values.name)}" maxlength="120" required></label>
          <label>Test code<input name="code" value="${escape(values.code)}" minlength="2" maxlength="24" required></label>
          <label>Price (TZS)<input name="price" inputmode="decimal" value="${escape(price)}" maxlength="13" required></label>
          ${editing ? `<label class="checkbox"><input name="active" type="checkbox" value="yes" ${values.active !== false ? 'checked' : ''}>Test active</label>` : ''}
          <div class="form-actions"><button class="button primary">Save test</button>
            ${editing ? '<a class="button secondary" href="/lab-tests">Cancel</a>' : ''}</div>
        </form>
      </section>
      <section class="panel list-panel">
        <form class="search-form list-search" action="/lab-tests" method="get">
          <label>Find a test<input name="q" type="search" maxlength="120" value="${escape(q)}" placeholder="Test name or code"></label>
          <button class="button secondary">Search</button>
        </form>
        ${items ? `<div class="table-scroll manage-table" tabindex="0" role="region" aria-label="Laboratory tests"><table>
          <thead><tr><th scope="col">Test</th><th scope="col">Code</th><th scope="col">Price (TZS)</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
          <tbody>${items}</tbody></table></div>` : '<p class="empty">No laboratory tests found.</p>'}
        ${pageLinks('/lab-tests', page, hasNext, q)}
      </section>
    </div>` });
}

export function labQueuePage(context, { rows, status, q, page, hasNext }) {
  const queueUrl = number => escape('/laboratory?' + new URLSearchParams({ q, status, page: number }));
  const items = rows.map(record => `<tr>
    <td><strong>${escape(record.patientName)}</strong><span class="cell-meta patient-number">${patientNumber(record.patientId)}</span></td>
    <td>${escape(record.orders.testName)}</td>
    <td>${visitDateTime.format(new Date(record.orders.orderedAt))} EAT</td>
    <td>${labBadge(record.orders.status)}</td>
    <td><a class="button compact secondary" href="/laboratory/${record._id}/${record.orders._id}">Open order</a></td>
  </tr>`).join('');
  return layout({ ...context, title: 'Laboratory', active: '/laboratory', content: `
    ${titleBlock('Laboratory', 'Review test orders, specimen records and results.')}
    <section class="panel list-panel">
      <form class="search-form list-search" action="/laboratory" method="get">
        <label>Find a patient<input type="search" name="q" maxlength="120" value="${escape(q)}" placeholder="Name or patient number"></label>
        <label>Status<select name="status"><option value="">All statuses</option>
          ${Object.entries(labLabels).map(([value, label]) => `<option value="${value}" ${value === status ? 'selected' : ''}>${label}</option>`).join('')}
        </select></label>
        <button class="button secondary">Search</button>
      </form>
      ${items ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Laboratory queue"><table>
        <thead><tr><th scope="col">Patient</th><th scope="col">Test</th><th scope="col">Ordered</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
        <tbody>${items}</tbody></table></div>` : '<p class="empty">No laboratory orders found.</p>'}
      ${page > 1 || hasNext ? `<nav class="pagination" aria-label="Laboratory pages">
        ${page > 1 ? `<a class="button secondary" href="${queueUrl(page - 1)}">Previous</a>` : ''}
        <span>Page ${page}</span>
        ${hasNext ? `<a class="button secondary" href="${queueUrl(page + 1)}">Next</a>` : ''}
      </nav>` : ''}
    </section>` });
}

export function labDetailPage(context, { visit, order }, { notice, error, values = {} } = {}) {
  const path = '/laboratory/' + visit._id + '/' + order._id;
  const fields = csrfField(context.csrf) + '<input type="hidden" name="revision" value="' + order.revision + '">';
  const form = (action, contents, label, secondary = false) => `<form class="stack" method="post" action="${path}">
    ${fields}
    ${contents}<div><button class="button ${secondary ? 'secondary' : 'primary'}" name="action" value="${action}">${label}</button></div>
  </form>`;
  const verify = order.status === 'entered' && can(context.user, 'laboratory.verify');
  const publish = order.status === 'verified' && can(context.user, 'laboratory.publish');
  const amend = order.results.length > 0;
  return layout({ ...context, title: 'Laboratory order', active: '/laboratory', content: `
    ${titleBlock(escape(order.testName), escape(visit.patientName) + ' · ' + patientNumber(visit.patientId),
      '<a class="button secondary" href="/laboratory">Back to laboratory</a>')}
    ${flash(notice, error)}
    <section class="panel form-panel">
      <div class="consultation-meta">${labBadge(order.status)}<span>Ordered by ${escape(visit.doctorName)}</span></div>
      ${order.specimen ? `<p><strong>Specimen.</strong> ${escape(order.specimen.type)}
        ${order.specimen.reference ? ' · ' + escape(order.specimen.reference) : ''}</p>
        <p class="field-help">Recorded by ${escape(order.specimen.recordedBy.name)} on
          ${visitDateTime.format(new Date(order.specimen.recordedAt))} EAT.</p>` : ''}
      ${order.status === 'requested' ? form('accept', '', 'Accept order') : ''}
      ${order.status === 'accepted' ? form('collect', `
        <label>Specimen type<input name="specimenType" maxlength="80" value="${escape(values.specimenType)}" required></label>
        <label>Specimen reference (optional)<input name="specimenReference" maxlength="80" value="${escape(values.specimenReference)}"></label>`,
        'Record specimen') : ''}
      ${verify ? form('verify', '', 'Verify latest result') : ''}
      ${publish ? form('publish', '', 'Publish verified result') : ''}
      ${order.specimen ? `<details class="lab-result-form" ${!amend || values.resultText !== undefined ? 'open' : ''}>
        <summary>${amend ? 'Add result revision' : 'Enter result'}</summary>
        ${form('enter', `<label>Result<textarea name="resultText" maxlength="3000" rows="4" required>${escape(values.resultText)}</textarea></label>
          <label>Unit (optional)<input name="unit" maxlength="60" value="${escape(values.unit)}"></label>
          <label>Reference range (optional)<input name="referenceRange" maxlength="200" value="${escape(values.referenceRange)}"></label>
          ${amend ? `<label>Reason for correction<input name="correctionReason" maxlength="300" value="${escape(values.correctionReason)}" required></label>` : ''}`,
        amend ? 'Save new revision' : 'Save result', amend)}
      </details>` : ''}
    </section>
    <section class="panel form-panel nursing-history">
      <h2>Result history</h2>
      ${order.results.length ? `<ol class="assessment-history">${[...order.results].reverse().map(result => `<li>
        <h3>Revision ${result.number} ${labBadge(result.publishedAt ? 'published' : result.verifiedAt ? 'verified' : 'entered')}</h3>
        <p class="field-help">Entered by ${escape(result.enteredBy.name)} · ${visitDateTime.format(new Date(result.enteredAt))} EAT</p>
        ${result.verifiedBy ? `<p class="field-help">Verified by ${escape(result.verifiedBy.name)} · ${visitDateTime.format(new Date(result.verifiedAt))} EAT</p>` : ''}
        ${result.publishedBy ? `<p class="field-help">Published by ${escape(result.publishedBy.name)} · ${visitDateTime.format(new Date(result.publishedAt))} EAT</p>` : ''}
        ${result.correctionReason ? `<p><strong>Correction.</strong> ${escape(result.correctionReason)}</p>` : ''}
        ${labValues(result)}
      </li>`).join('')}</ol>` : '<p>No results entered.</p>'}
    </section>` });
}
