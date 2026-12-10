import { can, roleNames, roles, userRoles } from '../lib/roles.js';
import { patientNumber } from '../lib/patients.js';
import { vitalFields } from '../lib/nursing.js';
import { formatPrice, labLabels, publishedResult } from '../lib/laboratory.js';
import { invoiceLabels, invoiceNumber, paymentMethods, receiptNumber } from '../lib/billing.js';
import { reportCell } from '../lib/reports.js';
import { auditActions } from '../lib/audit.js';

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

const iconPaths = {
  menu: 'M3 6h18M3 12h18M3 18h18',
  report: 'M4 3h16v18H4zM8 17v-4m4 4V8m4 9v-6',
  settings: 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4m-4 4v2',
  home: 'm3 10 9-7 9 7v10h-6v-6H9v6H3z',
  patients: 'M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M19 8v6m-3-3h6M13.5 7.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  staff: 'M3 21v-2a4 4 0 0 1 4-4h5a4 4 0 0 1 4 4v2m2-7a4 4 0 0 1 3 4v3M13.5 7.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM17 4a4 4 0 0 1 0 7',
  calendar: 'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  care: 'M4 5v5a5 5 0 0 0 10 0V5M3 5h3m6 0h3m-6 10v1a4 4 0 0 0 8 0v-2m4-2a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  lab: 'M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 14h8',
  payment: 'M3 6h18v12H3zM3 10h18M7 14h3',
  departments: 'M4 21V7h16v14M2 21h20M9 7V3h6v4m-5 6h4m-2-2v4',
  medicine: 'M9 20a5 5 0 0 1-5-8l7-7a5 5 0 0 1 7 7l-7 7a5 5 0 0 1-2 1Zm-1-12 7 7',
  add: 'M12 5v14M5 12h14',
  alert: 'M12 3 2 21h20L12 3Zm0 7v4m0 3v.5',
};

function uiIcon(name) {
  return `<svg class="ui-icon" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${iconPaths[name]}"></path></svg>`;
}

function staffNavigation(user, active) {
  if (!user || user.mustChangePassword) return '';
  const links = [
    ['Workspace', '/dashboard', 'Dashboard', 'home', true],
    ['Patient care', '/appointments', 'Appointments', 'calendar', can(user, 'appointments.manage') || can(user, 'appointments.assigned')],
    ['Patient care', '/visits', 'Visits', 'care', can(user, 'visits.register') || can(user, 'consultations.record')],
    ['Patient care', '/nursing', 'Nursing', 'care', can(user, 'nursing.record')],
    ['Patient care', '/laboratory', 'Laboratory', 'lab', can(user, 'laboratory.process')],
    ['Catalogue and billing', '/lab-tests', 'Lab tests', 'lab', can(user, 'laboratory.catalog')],
    ['Patient care', '/pharmacy', 'Pharmacy', 'medicine', can(user, 'pharmacy.dispense')],
    ['Catalogue and billing', '/medicines', 'Medicines', 'medicine', can(user, 'medicines.manage') || can(user, 'pharmacy.inventory')],
    ['Catalogue and billing', '/billing', 'Billing', 'payment', can(user, 'billing.manage')],
    ['Catalogue and billing', '/services', 'Service prices', 'payment', can(user, 'services.manage')],
    ['Catalogue and billing', '/consultation-fees', 'Consultation fees', 'payment', can(user, 'services.manage')],
    ['Catalogue and billing', '/billing-rules', 'Billing rules', 'payment', can(user, 'services.manage')],
    ['Catalogue and billing', '/price-management', 'Price management', 'clock', can(user, 'services.manage')],
    ['Administration', '/reports', 'Reports', 'report', can(user, 'reports.operations') || can(user, 'reports.finance')],
    ['Patient care', '/patients', 'Patients', 'patients', can(user, 'patients.directory')],
    ['Administration', '/staff', 'Staff', 'staff', can(user, 'staff.manage')],
    ['Administration', '/departments', 'Departments', 'departments', can(user, 'departments.manage')],
    ['Administration', '/audit', 'Audit log', 'report', can(user, 'audit.view')],
    ['Administration', '/configuration', 'Hospital configuration', 'settings', can(user, 'services.manage')],
    ['Account', '/account/password', 'Password', 'lock', true],
  ].filter(([, , , , allowed]) => allowed);
  const render = ([, path, label, icon]) => navLink(path, uiIcon(icon) + '<span>' + label + '</span>', active);
  const groups = ['Workspace', 'Patient care', 'Catalogue and billing', 'Administration', 'Account'];
  const content = groups.map(group => {
    const items = links.filter(([category]) => category === group);
    return items.length ? `<div class="staff-nav-group">
      ${group === 'Workspace' ? '' : `<p class="staff-nav-label">${group}</p>`}
      ${items.map(render).join('')}
    </div>` : '';
  }).join('');
  return `<nav id="main-navigation" aria-label="Main navigation" class="grouped-staff-nav">${content}</nav>`;
}

function layout({ title, active, user, csrf, content, staffLayout = '' }) {
  const dashboard = staffLayout === 'dashboard';
  const signIn = staffLayout === 'sign-in';
  const navigation = staffNavigation(user, active);
  const brand = `<a class="brand" href="${user ? '/dashboard' : '/'}"><img class="staff-logo"
    src="/assets/salvare-hospital.png" alt="" width="76" height="40"><span>Salvare Hospital</span></a>`;
  const role = roleLabel(user);
  const account = user ? `<div class="account"><div><strong>${escape(user.name)}</strong>${user.name === role ? '' : `<span>${escape(role)}</span>`}</div>
      <form method="post" action="/logout">${csrfField(csrf)}<button class="button secondary">Sign out</button></form>
    </div>` : '';
  return `<!doctype html>
  <html lang="en-TZ"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escape(title)} | Salvare Hospital</title><link rel="stylesheet" href="/assets/style.css">
    <script defer src="/assets/app.js"></script>
  </head><body class="${user ? 'staff-page compact-staff' : 'login-page'}${user && staffLayout ? ' ' + staffLayout + '-page' : ''}${signIn ? ' salvare-sign-in' : ''}">
    <header class="site-header"><div class="shell header-inner">
      ${signIn ? `<a class="brand" href="/"><img class="sign-in-logo" src="/assets/salvare-hospital.png" alt="Salvare Hospital" width="887" height="443"></a>
      <a class="sign-in-website" href="/"><span aria-hidden="true">←</span> Hospital website</a>`
      : user ? `${brand}
      <button type="button" class="button secondary staff-menu-trigger" aria-label="Open menu" aria-controls="staff-menu" aria-expanded="false">${uiIcon('menu')}</button>
      <dialog id="staff-menu" class="navigation-drawer staff-menu" aria-labelledby="staff-menu-title">
        <div class="drawer-heading"><h2 id="staff-menu-title">Menu</h2><form method="dialog"><button class="button secondary">Close</button></form></div>
        <div data-staff-drawer>${navigation}</div>${account}
      </dialog>`
      : brand}
    </div></header>
    ${navigation ? `<div class="shell dashboard-layout"><aside class="dashboard-sidebar" aria-label="Staff navigation"></aside>
      <main class="${dashboard ? 'dashboard-main' : 'staff-main'}">${content}</main></div>
      ${dashboard ? dashboardBottomNav(user) : ''}` : `<main class="shell ${user ? 'staff-main' : 'login-main'}">${content}</main>`}
  </body></html>`;
}

const titleBlock = (title, description, action = '') => `
  <div class="page-heading"><div><h1>${title}</h1><p>${description}</p></div>${action}</div>`;

export function loginPage({ username = '', error, csrf, message }) {
  return layout({ title: 'Staff sign in', staffLayout: 'sign-in', content: `
    <div class="sign-in-layout">
      <section class="sign-in-form-panel" aria-labelledby="sign-in-title">
        <div class="sign-in-content">
          <h1 id="sign-in-title">Staff sign in</h1>
          <p>Use your hospital staff account to open the dashboard.</p>
          ${flash(message, error)}
          <form class="stack sign-in-form" method="post" action="/login">
            ${csrfField(csrf)}
            <label>Username<input name="username" value="${escape(username)}" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="40"></label>
            <div class="sign-in-password">
              <label for="staff-password">Password</label>
              <div class="sign-in-password-field">
                <input id="staff-password" type="password" name="password" autocomplete="current-password" maxlength="128" required>
                <button class="sign-in-password-toggle" type="button" aria-controls="staff-password" hidden>Show</button>
              </div>
            </div>
            <button class="button primary sign-in-submit" type="submit">Sign in <span aria-hidden="true">→</span></button>
          </form>
          <p class="sign-in-help">Need help signing in? Contact your system administrator.</p>
        </div>
      </section>
      <figure class="sign-in-photo">
        <img src="/assets/hospital/team.webp" alt="A doctor and nurses speaking at a hospital reception desk" width="1100" height="733">
        <figcaption>Illustrative healthcare team photograph</figcaption>
      </figure>
    </div>` });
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
    ${titleBlock(title, editing ? escape(patientNumber(editing, values.patientNumber)) : 'Create a record for a new patient.')}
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
        <label class="wide">Patient<select name="patientId" required><option value="">${patients.length ? 'Select a patient' : 'No patients found'}</option>${options(patients, values.patientId, item => item.name + ' · ' + patientNumber(item._id, item.patientNumber) + ' · ' + item.phone)}</select></label>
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
  if (item.visit) return `<a class="button compact secondary" href="/visits?q=${patientNumber(item.patientId, item.patientNumber)}">View visits</a>`;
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
  const rows = items.map(item => `<tr role="row">
    <td role="cell" data-label="Patient"><strong>${item.patientId && (editable || item.status === 'approved')
      ? `<a href="/patients/${item.patientId}">${escape(item.patientName)}</a>` : escape(item.patientName)}</strong></td>
    <td role="cell" data-label="Doctor">${escape(item.doctorName)}</td>
    <td role="cell" data-label="Date and time"><strong>${dateFormat.format(new Date(item.date + 'T00:00:00Z'))}</strong><span class="cell-meta">${escape(item.time)} EAT</span></td>
    <td role="cell" data-label="Reason" class="reason">${escape(item.reason)}</td>
    <td role="cell" data-label="Status">${item.visit ? visitBadge(item.visit.status) : `<span class="badge ${item.status}">${labels[item.status]}</span>`}</td>
    ${editable ? '<td role="cell" data-label="Actions">' + appointmentActions(item, context, today) + '</td>' : ''}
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
      ${items.length ? `<div class="table-scroll queue-table" tabindex="0" role="region" aria-label="Appointment results"><table role="table">
        <thead role="rowgroup"><tr role="row"><th scope="col">Patient</th><th scope="col">Doctor</th><th scope="col">Date and time</th><th scope="col">Reason</th><th scope="col">Status</th>${editable ? '<th scope="col">Actions</th>' : ''}</tr></thead>
        <tbody role="rowgroup">${rows}</tbody></table></div>` : '<div class="empty"><strong>No appointments found</strong><p>' + (query || status ? 'Try a different search or status.' : 'Appointments will appear here when requests are submitted.') + '</p></div>'}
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

function dashboardBottomNav(user) {
  const pharmacy = can(user, 'pharmacy.dispense') ? '/pharmacy'
    : can(user, 'medicines.manage') || can(user, 'pharmacy.inventory') ? '/medicines' : '';
  return `<nav class="dashboard-bottom" aria-label="Dashboard shortcuts">
    <a href="/dashboard" aria-current="page">${uiIcon('home')}Home</a>
    ${can(user, 'patients.directory') ? `<a href="/patients">${uiIcon('patients')}Patients</a>` : ''}
    ${pharmacy ? `<a href="${pharmacy}">${uiIcon('medicine')}Pharmacy</a>` : ''}
    <button type="button" class="staff-menu-trigger" aria-controls="staff-menu" aria-expanded="false">${uiIcon('menu')}More</button>
  </nav>`;
}

const dashboardDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Dar_es_Salaam', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
});

function dashboardCards(id, title, cards, figures) {
  const visible = cards.filter(([key]) => figures.has(key));
  return visible.length ? `<section id="${id}" class="dashboard-section" aria-labelledby="${id}-title">
    <h2 id="${id}-title">${title}</h2>
    <dl class="dashboard-grid">${visible.map(([key, label, icon]) => {
      const value = figures.get(key);
      const urgent = icon === 'clock' && value > 0;
      return `<div class="dashboard-card${urgent ? ' dashboard-card-urgent' : ''}">
        <dt>${escape(label)}${uiIcon(icon)}</dt><dd>${escape(value)}</dd>
      </div>`;
    }).join('')}</dl>
  </section>` : '';
}

export function dashboardPage(context, metrics) {
  const { user } = context;
  const figures = new Map(metrics);
  const overview = [
    ['Registered patients', 'Registered patients', 'patients'],
    ['Active staff', 'Active staff', 'staff'],
    ['Active departments', 'Departments', 'departments'],
    ['Active medicines', 'Active medicines', 'medicine'],
  ];
  const activity = [
    ['Appointments today', 'Appointments', 'calendar'],
    ['Patients waiting', 'Waiting', 'clock'],
    ['Active consultations', 'Consultations', 'care'],
    ['Visits with laboratory work pending', 'Lab pending', 'lab'],
    ['Pending requests', 'Pending requests', 'calendar'],
    ['Approved today', 'Approved today', 'calendar'],
    ['My appointments today', 'My appointments', 'calendar'],
    ['My upcoming appointments', 'My upcoming', 'calendar'],
    ['My waiting patients', 'Waiting', 'clock'],
    ['My assigned open visits', 'Assigned visits', 'care'],
    ['My assigned patients waiting', 'Waiting', 'clock'],
    ['Visits with prescriptions awaiting dispensing', 'Dispensing queue', 'medicine'],
  ];
  const expired = figures.get('Expired batches with stock');
  const payments = figures.get('Payments received today (EAT)');
  const invoices = figures.get('Outstanding invoices');
  const waiting = figures.get('Patients waiting') ?? figures.get('My waiting patients') ?? figures.get('My assigned patients waiting');
  const attention = [
    waiting > 0 ? `${waiting} ${waiting === 1 ? 'patient' : 'patients'} waiting` : '',
    expired > 0 ? `${expired} expired ${expired === 1 ? 'batch' : 'batches'} with stock` : '',
  ].filter(Boolean);
  const waitingLink = can(user, 'visits.register') || can(user, 'consultations.record') ? '/visits?status=waiting'
    : can(user, 'nursing.record') ? '/nursing' : '#today-activity';
  const attentionLink = waiting > 0 ? waitingLink : '#dashboard-pharmacy';
  const quick = [
    ['patients.register', '/patients/new', 'Register patient', 'patients'],
    ['appointments.manage', '/appointments/new', 'Appointment', 'calendar'],
    ['medicines.manage', '/medicines#medicine-editor', 'Add medicine', 'medicine'],
    ['staff.manage', '/staff', 'Manage staff', 'staff'],
  ].filter(([permission]) => can(user, permission));
  const actions = [
    ['departments.manage', '/departments', 'Manage departments'],
    ['patients.directory', '/patients', 'Find a patient'],
    ['nursing.record', '/nursing', 'View assigned patients'],
    ['laboratory.process', '/laboratory', 'Open laboratory queue'],
    ['laboratory.catalog', '/lab-tests', 'Manage lab tests'],
    ['pharmacy.dispense', '/pharmacy', 'Open dispensing queue'],
    ['billing.manage', '/billing', 'Open billing'],
    ['services.manage', '/services', 'Manage service prices'],
  ].filter(([permission]) => can(user, permission));
  if (can(user, 'appointments.manage') || can(user, 'appointments.assigned')) {
    actions.push(['', '/appointments', 'View appointments']);
  }
  if (can(user, 'visits.register') || can(user, 'consultations.record')) {
    actions.push(['', '/visits', 'View visits']);
  }
  if (can(user, 'reports.operations') || can(user, 'reports.finance')) {
    actions.push(['', '/reports', 'View reports']);
  }
  return layout({ ...context, title: 'Dashboard', active: '/dashboard', staffLayout: 'dashboard', content: `
    <div class="dashboard-heading"><h1>${escape(roleLabel(user))}</h1><p>${dashboardDate.format(new Date())}</p></div>
    ${attention.length ? `<section class="dashboard-attention" aria-label="Needs attention">
      ${uiIcon('alert')}<ul>${attention.map(item => `<li>${escape(item)}</li>`).join('')}</ul>
      <a class="button secondary" href="${attentionLink}">View</a>
    </section>` : ''}
    ${dashboardCards('today-activity', "Today's activity", activity, figures)}
    ${payments != null ? `<section class="dashboard-card dashboard-payments" aria-label="Payments">
      <div><h2>Payments received today (EAT)</h2><strong>${escape(payments)}</strong>
        <p>Outstanding invoices <b>${escape(invoices)}</b></p></div>
      <span class="dashboard-payment-icon">${uiIcon('payment')}</span>
    </section>` : ''}
    ${dashboardCards('hospital-overview', 'Hospital overview', overview, figures)}
    ${expired != null ? `<section id="dashboard-pharmacy" class="dashboard-section" aria-labelledby="dashboard-pharmacy-title">
      <h2 id="dashboard-pharmacy-title">Pharmacy</h2>
      <div class="dashboard-card dashboard-pharmacy-row">
        <span>Expired batches with stock</span><span class="badge ${expired ? 'stock-warning' : 'approved'}">${expired ? escape(expired) : 'All clear'}</span>
      </div>
    </section>` : ''}
    ${quick.length || actions.length ? `<section class="dashboard-section" aria-labelledby="dashboard-actions-title">
      <h2 id="dashboard-actions-title">Quick actions</h2>
      ${quick.length ? `<div class="dashboard-grid dashboard-quick">${quick.map(([, url, label, icon]) =>
        `<a class="button secondary" href="${url}">${uiIcon(icon)}${label}</a>`).join('')}</div>` : ''}
      ${actions.length ? `<details class="dashboard-more"><summary>More actions</summary>
        <div class="dashboard-actions">${actions.map(([, url, label]) =>
          `<a class="button secondary" href="${url}">${label}</a>`).join('')}</div></details>` : ''}
    </section>` : ''}` });
}

function pageLinks(path, page, hasNext, query = '', filters = {}) {
  if (page === 1 && !hasNext) return '';
  const to = number => escape(path + '?' + new URLSearchParams({ ...filters, page: number, ...(query ? { q: query } : {}) }));
  return `<nav class="pagination" aria-label="Result pages">
    ${page > 1 ? `<a class="button secondary" href="${to(page - 1)}">Previous</a>` : ''}
    <span>Page ${page}</span>
    ${hasNext ? `<a class="button secondary" href="${to(page + 1)}">Next</a>` : ''}
  </nav>`;
}

const accountStatus = active => active === false
  ? '<span class="badge cancelled">Inactive</span>' : '<span class="badge approved">Active</span>';

export function hospitalConfigurationPage(context) {
  const sections = [
    ['laboratory.catalog', '/lab-tests', 'Lab tests', 'Manage tests, prices and effective dates.', 'lab'],
    ['medicines.manage', '/medicines', 'Medicines', 'Manage the medicine catalogue and selling prices.', 'medicine'],
    ['services.manage', '/services', 'Service prices', 'Set prices for other hospital services.', 'payment'],
    ['services.manage', '/consultation-fees', 'Consultation fees', 'Set fees by consultation type and department.', 'care'],
    ['services.manage', '/billing-rules', 'Billing rules', 'Choose when laboratory and pharmacy services require payment.', 'departments'],
    ['services.manage', '/price-management', 'Price history', 'Review current, previous and scheduled catalogue prices.', 'clock'],
    ['departments.manage', '/departments', 'Departments', 'Manage department names, codes and status.', 'staff'],
  ].filter(([permission]) => can(context.user, permission));
  return layout({ ...context, title: 'Hospital configuration', active: '/configuration', content: `
    ${titleBlock('Hospital configuration', 'Manage departments, catalogues, prices and billing rules.')}
    <nav class="configuration-grid" aria-label="Configuration sections">${sections.map(([, path, title, description, icon]) =>
      `<a class="panel configuration-link" href="${path}">${uiIcon(icon)}
        <strong>${title}</strong><span>${description}</span></a>`).join('')}</nav>` });
}

export function staffPasswordPage(context, employee, error) {
  return layout({ ...context, title: 'Reset staff password', active: '/staff', content: `
    ${titleBlock('Reset staff password', escape(employee.name) + ' · ' + escape(employee.username))}
    <section class="panel form-panel">
      <p>This signs the staff member out of existing sessions. They must choose a new password at their next sign-in.</p>
      ${flash(null, error)}
      <form class="stack" method="post" action="/staff/${employee._id}/password">
        ${csrfField(context.csrf)}
        <label>Temporary password<input name="password" type="password" autocomplete="new-password" required minlength="12" maxlength="72">
          <span class="field-help">Use at least 12 characters and at most 72 UTF-8 bytes.</span></label>
        <label>Confirm temporary password<input name="confirmPassword" type="password" autocomplete="new-password" required minlength="12" maxlength="72"></label>
        <div class="form-actions"><button class="button primary" type="submit">Reset password</button>
          <a class="button secondary" href="/staff">Cancel</a></div>
      </form>
    </section>` });
}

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
      `<div class="row-actions">
        <a class="button secondary compact" href="/staff/${user._id}/edit" aria-label="Edit ${escape(user.name)}">Edit</a>
        ${user.active !== false ? `<a class="button secondary compact" href="/staff/${user._id}/password"
          aria-label="Reset password for ${escape(user.name)}">Reset password</a>` : ''}
      </div>`}</td>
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
    <td><span class="patient-number">${patientNumber(patient._id, patient.patientNumber)}</span></td>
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

export function patientProfile(context, { patient, history, page, hasNext, notice, registered }) {
  const number = escape(patientNumber(patient._id, patient.patientNumber));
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
    ${titleBlock(escape(patient.name), '<span class="patient-number">' + number + '</span>', actions)}
    ${registered ? `<div data-registration-fallback>${flash(notice)}</div>
      <dialog class="patient-registered-dialog" aria-labelledby="registered-title" data-patient-registered>
        <span class="badge approved" aria-hidden="true">✓</span>
        <h2 id="registered-title">Patient registered</h2>
        <label>Patient number<input class="patient-number" value="${number}" readonly data-registered-number></label>
        <div class="registration-actions">
          <button type="button" class="button primary" data-copy-patient-number>Copy number</button>
          <form method="dialog"><button class="button secondary">Done</button></form>
        </div>
        <p class="copy-status" role="status"></p>
      </dialog>` : flash(notice)}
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
  const items = rows.map(record => `<tr role="row">
    <td role="cell" data-label="Patient"><strong><a href="/patients/${record.patientId}">${escape(record.patientName)}</a></strong>
      <span class="cell-meta patient-number">${patientNumber(record.patientId, record.patientNumber)}</span></td>
    <td role="cell" data-label="Doctor">${escape(record.doctorName)}</td>
    ${reception ? `<td role="cell" data-label="Nurse">${escape(record.visit.nurse?.name || 'Unassigned')}
      ${record.visit.status !== 'closed' ? `<a class="cell-meta" href="/visits/${record._id}/nurse">${record.visit.nurse ? 'Change nurse' : 'Assign nurse'}</a>` : ''}</td>` : ''}
    <td role="cell" data-label="Type">${record.kind === 'walk_in' ? 'Walk-in' : 'Appointment'}</td>
    <td role="cell" data-label="Checked in">${visitDateTime.format(new Date(record.visit.openedAt))} EAT</td>
    <td role="cell" data-label="Status">${visitBadge(record.visit.status)}</td>
    ${clinical ? `<td role="cell" data-label="Consultation">${record.doctorId.equals(context.user._id)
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
      ${items ? `<div class="table-scroll queue-table" role="region" aria-label="Visit list" tabindex="0"><table role="table">
        <thead role="rowgroup"><tr role="row"><th scope="col">Patient</th><th scope="col">Doctor</th>${reception ? '<th scope="col">Nurse</th>' : ''}<th scope="col">Type</th>
          <th scope="col">Checked in</th><th scope="col">Status</th>${clinical ? '<th scope="col">Consultation</th>' : ''}</tr></thead>
        <tbody role="rowgroup">${items}</tbody></table></div>` : '<p class="empty">No visits found.</p>'}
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
          ${options(patients, values.patientId, item => item.name + ' · ' + patientNumber(item._id, item.patientNumber))}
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

export function consultationPage(context, record, {
  values = record.visit.consultation || {}, notice, error, tests = [], orderId, products = [], prescriptionId, fees = [],
} = {}) {
  const closed = record.visit.status === 'closed';
  return layout({ ...context, title: 'Consultation', active: '/visits', content: `
    ${titleBlock('Consultation', escape(record.patientName) + ' · ' + patientNumber(record.patientId, record.patientNumber),
      '<a class="button secondary" href="/visits">Back to visits</a>')}
    <section class="panel form-panel">
      ${flash(notice, error)}
      <div class="consultation-meta">
        ${visitBadge(record.visit.status)}
        <a href="/patients/${record.patientId}">Open patient profile</a>
      </div>
      <p><strong>Reason for the visit.</strong> ${escape(record.reason)}</p>
      ${record.visit.consultationFee ? `<p><strong>Consultation fee.</strong> ${escape(record.visit.consultationFee.name)}
        · TZS ${formatPrice(record.visit.consultationFee.priceMinor)}</p>` : ''}
      ${closed ? `<dl class="consultation-notes">
        ${consultationFields.map(([key, label]) => `<dt>${label}</dt><dd>${escape(values[key] || 'Not recorded')}</dd>`).join('')}
      </dl><p>Closed on ${visitDateTime.format(new Date(record.visit.closedAt))} EAT.</p>` :
      `<form action="/visits/${record._id}/consultation" method="post" class="stack">
        ${csrfField(context.csrf)}
        <input type="hidden" name="revision" value="${record.visit.revision}">
        ${fees.length ? `<label>Consultation type<select name="feeId" required>
          <option value="">Select consultation type</option>
          ${options(fees, values.feeId, fee => fee.name + ' · ' + fee.departmentName + ' · TZS ' + formatPrice(fee.priceMinor))}
        </select></label>` : ''}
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
    ${consultationLaboratory(context, record, tests, orderId)}
    ${consultationPrescriptions(context, record, products, prescriptionId)}` });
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
    ${titleBlock(title, escape(record.patientName) + ' · ' + patientNumber(record.patientId, record.patientNumber))}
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
      ${rows.length ? `<div class="table-scroll queue-table" role="region" aria-label="Assigned visits" tabindex="0"><table role="table">
        <thead role="rowgroup"><tr role="row"><th scope="col">Patient</th><th scope="col">Doctor</th><th scope="col">Checked in</th><th scope="col">Status</th>
          <th scope="col">Assessment</th></tr></thead>
        <tbody role="rowgroup">${rows.map(record => `<tr role="row">
          <td role="cell" data-label="Patient"><strong>${escape(record.patientName)}</strong><span class="cell-meta patient-number">${patientNumber(record.patientId, record.patientNumber)}</span></td>
          <td role="cell" data-label="Doctor">${escape(record.doctorName)}</td><td role="cell" data-label="Checked in">${visitDateTime.format(new Date(record.visit.openedAt))} EAT</td>
          <td role="cell" data-label="Status">${visitBadge(record.visit.status)}</td>
          <td role="cell" data-label="Assessment"><a class="button compact secondary" href="/nursing/${record._id}">${record.visit.status === 'closed' ? 'View record' : 'Open assessment'}</a></td>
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
    ${titleBlock('Nursing assessment', escape(record.patientName) + ' · ' + patientNumber(record.patientId, record.patientNumber),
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
    ${closed || !can(context.user, 'laboratory.order') ? '' : `<form method="post" action="/visits/${record._id}/lab-orders" class="stack lab-order-form" data-lab-order>
      ${csrfField(context.csrf)}
      <input type="hidden" name="orderId" value="${escape(orderId)}">
      <fieldset><legend>Choose laboratory tests</legend>
        <label>Find a test<input type="search" data-test-filter placeholder="Test name or code"></label>
        <div class="choices lab-test-choices">
          ${tests.map(item => `<label data-test-choice><input type="checkbox" name="testId" value="${item._id}" data-price-minor="${item.priceMinor}">
            <span>${escape(item.name)} · ${escape(item.code)} · TZS ${formatPrice(item.priceMinor)}</span></label>`).join('')}
          ${tests.length ? '' : '<p>No active tests have a current price.</p>'}
        </div>
        <p>Selected total <output data-test-total aria-live="polite">TZS 0.00</output></p>
      </fieldset>
      <button class="button primary" ${tests.length ? '' : 'disabled'}>Order selected tests</button>
    </form>`}
    ${history.length ? `<ol class="assessment-history">${[...history].reverse().map(order => {
      const result = publishedResult(order);
      return `<li>
        <h3>${escape(order.testName)} <span class="cell-meta">${escape(order.testCode)}</span></h3>
        ${labBadge(order.status)} <span>TZS ${formatPrice(order.priceMinor)}</span>
        ${result ? `<p>Published result · Revision ${result.number}</p>${labValues(result)}` : '<p>No published result yet.</p>'}
      </li>`;
    }).join('')}</ol>` : '<p>No laboratory tests ordered.</p>'}
  </section>`;
}

export function labCataloguePage(context, { rows, q, active, today, page, hasNext, editing, values, error, notice }) {
  const price = values.price ?? (values.currentPrice == null ? '' : formatPrice(values.currentPrice));
  const items = rows.map(test => `<tr>
    <td><strong>${escape(test.name)}</strong></td><td>${escape(test.code)}</td>
    <td>${test.currentPrice == null ? 'Scheduled' : formatPrice(test.currentPrice)}</td><td>${accountStatus(test.active)}</td>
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
          <label>Category<input name="category" maxlength="100" value="${escape(values.category)}"></label>
          <label>Sample type<input name="sampleType" maxlength="80" value="${escape(values.sampleType)}"></label>
          <label>Measurement unit<input name="measurementUnit" maxlength="60" value="${escape(values.measurementUnit)}"></label>
          <label>Reference range<input name="referenceRange" maxlength="200" value="${escape(values.referenceRange)}"></label>
          <label>Turnaround time (minutes)<input name="turnaroundMinutes" inputmode="numeric" maxlength="6" value="${escape(values.turnaroundMinutes)}"></label>
          <label>Description<textarea name="description" maxlength="600">${escape(values.description)}</textarea></label>
          <label>Price effective date (EAT)<input type="date" name="effectiveOn" min="${today}" value="${escape(values.effectiveOn || today)}" required></label>
          <label>Price (TZS)<input name="price" inputmode="decimal" value="${escape(price)}" maxlength="13" required></label>
          ${editing ? `<label class="checkbox"><input name="active" type="checkbox" value="yes" ${values.active !== false ? 'checked' : ''}>Test active</label>` : ''}
          <div class="form-actions"><button class="button primary">Save test</button>
            ${editing ? '<a class="button secondary" href="/lab-tests">Cancel</a>' : ''}</div>
        </form>
        ${values.priceHistory?.length ? `<h2>Price history</h2><ul>${[...values.priceHistory].reverse().map(entry =>
          `<li>TZS ${formatPrice(entry.priceMinor)} from ${escape(entry.effectiveOn)} · ${escape(entry.actorName)}</li>`).join('')}</ul>` : ''}
      </section>
      <section class="panel list-panel">
        <form class="search-form list-search" action="/lab-tests" method="get">
          <label>Find a test<input name="q" type="search" maxlength="120" value="${escape(q)}" placeholder="Test name, code or category"></label>
          <label>Status<select name="status"><option value="">All statuses</option><option value="active" ${active === 'active' ? 'selected' : ''}>Active</option><option value="inactive" ${active === 'inactive' ? 'selected' : ''}>Inactive</option></select></label>
          <button class="button secondary">Search</button>
        </form>
        ${items ? `<div class="table-scroll manage-table" tabindex="0" role="region" aria-label="Laboratory tests"><table>
          <thead><tr><th scope="col">Test</th><th scope="col">Code</th><th scope="col">Price (TZS)</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
          <tbody>${items}</tbody></table></div>` : '<p class="empty">No laboratory tests found.</p>'}
        ${pageLinks('/lab-tests', page, hasNext, q, { status: active })}
      </section>
    </div>` });
}

export function labQueuePage(context, { rows, status, q, page, hasNext }) {
  const queueUrl = number => escape('/laboratory?' + new URLSearchParams({ q, status, page: number }));
  const items = rows.map(record => `<tr role="row">
    <td role="cell" data-label="Patient"><strong>${escape(record.patientName)}</strong><span class="cell-meta patient-number">${patientNumber(record.patientId, record.patientNumber)}</span></td>
    <td role="cell" data-label="Test">${escape(record.orders.testName)}</td>
    <td role="cell" data-label="Ordered">${visitDateTime.format(new Date(record.orders.orderedAt))} EAT</td>
    <td role="cell" data-label="Status">${labBadge(record.orders.status)}</td>
    <td role="cell" data-label="Action"><a class="button compact secondary" href="/laboratory/${record._id}/${record.orders._id}">Open order</a></td>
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
      ${items ? `<div class="table-scroll queue-table" tabindex="0" role="region" aria-label="Laboratory queue"><table role="table">
        <thead role="rowgroup"><tr role="row"><th scope="col">Patient</th><th scope="col">Test</th><th scope="col">Ordered</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
        <tbody role="rowgroup">${items}</tbody></table></div>` : '<p class="empty">No laboratory orders found.</p>'}
      ${page > 1 || hasNext ? `<nav class="pagination" aria-label="Laboratory pages">
        ${page > 1 ? `<a class="button secondary" href="${queueUrl(page - 1)}">Previous</a>` : ''}
        <span>Page ${page}</span>
        ${hasNext ? `<a class="button secondary" href="${queueUrl(page + 1)}">Next</a>` : ''}
      </nav>` : ''}
    </section>` });
}

export function labDetailPage(context, { visit, order }, { notice, error, paymentBlock, values = {} } = {}) {
  const path = '/laboratory/' + visit._id + '/' + order._id;
  const fields = csrfField(context.csrf) + '<input type="hidden" name="revision" value="' + order.revision + '">';
  const form = (action, contents, label, secondary = false) => `<form class="stack" method="post" action="${path}">
    ${fields}
    ${contents}<div><button class="button ${secondary ? 'secondary' : 'primary'}" name="action" value="${action}"
      ${paymentBlock && ['accept','collect','enter'].includes(action) ? 'disabled' : ''}>${label}</button></div>
  </form>`;
  const verify = order.status === 'entered' && can(context.user, 'laboratory.verify');
  const publish = order.status === 'verified' && can(context.user, 'laboratory.publish');
  const amend = order.results.length > 0;
  return layout({ ...context, title: 'Laboratory order', active: '/laboratory', content: `
    ${titleBlock(escape(order.testName), escape(visit.patientName) + ' · ' + patientNumber(visit.patientId, visit.patientNumber),
      '<a class="button secondary" href="/laboratory">Back to laboratory</a>')}
    ${flash(notice, error || paymentBlock)}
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

function prescriptionBadge(item) {
  if (item.status === 'dispensed') return '<span class="badge approved">Dispensed</span>';
  return '<span class="badge pending">' + (item.dispensedQuantity ? 'Partially dispensed' : 'Awaiting dispensing') + '</span>';
}

function prescriptionDirections(item) {
  return `<dl class="demographics">
    <div><dt>Dosage</dt><dd>${escape(item.dosage)}</dd></div>
    <div><dt>Frequency</dt><dd>${escape(item.frequency)}</dd></div>
    <div><dt>Duration</dt><dd>${escape(item.duration)}</dd></div>
    <div><dt>Dispensed</dt><dd>${item.dispensedQuantity} of ${item.quantity} ${escape(item.stockUnit)}</dd></div>
  </dl>${item.instructions ? `<p class="assessment-observations"><strong>Instructions.</strong> ${escape(item.instructions)}</p>` : ''}`;
}

function consultationPrescriptions(context, record, products, prescriptionId) {
  const history = record.visit.prescriptions || [];
  const canOrder = record.visit.status !== 'closed' && can(context.user, 'prescriptions.issue');
  return `<section class="panel form-panel nursing-history">
    <h2>Prescriptions</h2>
    ${canOrder ? `<details class="lab-result-form">
      <summary>Prescribe medicine</summary>
      <form method="post" action="/visits/${record._id}/prescriptions" class="form-grid prescription-form" data-prescription-price>
        ${csrfField(context.csrf)}
        <input type="hidden" name="prescriptionId" value="${escape(prescriptionId)}">
        <label class="wide">Find a medicine<input type="search" data-medicine-search placeholder="Name, generic name or brand"></label>
        <label class="wide">Medicine<select name="medicineId" required>
          <option value="">${products.length ? 'Select a medicine' : 'No active medicines available'}</option>
          ${products.map(item => `<option value="${item._id}" data-price-minor="${item.priceMinor}" data-available="${item.available}" data-search="${escape([item.genericName, item.brandName].join(' '))}">
            ${escape(item.name + ' · ' + item.strength + ' · ' + item.dosageForm + ' · ' + item.stockUnit)} · TZS ${formatPrice(item.priceMinor)} · ${item.available ? item.available + ' available' : 'out of stock'}</option>`).join('')}
        </select></label>
        <label>Dosage<input name="dosage" maxlength="100" required></label>
        <label>Frequency<input name="frequency" maxlength="100" required></label>
        <label>Duration<input name="duration" maxlength="100" required></label>
        <label>Quantity in stock units<input name="quantity" type="number" min="1" max="9999999" step="1" required></label>
        <p class="wide" data-medicine-availability aria-live="polite">Select a medicine to check stock.</p>
        <label class="wide">Additional instructions (optional)<textarea name="instructions" rows="2" maxlength="500"></textarea></label>
        <p class="wide">Estimated subtotal <output data-medicine-subtotal aria-live="polite">TZS 0.00</output></p>
        <div class="form-actions wide"><button class="button primary" ${products.length ? '' : 'disabled'}>Issue prescription</button></div>
      </form>
    </details>` : ''}
    ${history.length ? `<ol class="assessment-history">${[...history].reverse().map(item => `<li>
      <h3>${escape(item.medicineName)} · ${escape(item.strength)} · ${escape(item.dosageForm)}</h3>
      ${prescriptionBadge(item)}
      ${prescriptionDirections(item)}
    </li>`).join('')}</ol>` : '<p>No medicines prescribed.</p>'}
  </section>`;
}

export function medicinePage(context, { rows, stock, q, page, hasNext, editing, today, values, error, notice }) {
  const manage = can(context.user, 'medicines.manage');
  const inventory = can(context.user, 'pharmacy.inventory');
  const balances = new Map(stock.map(item => [item._id.toString(), item]));
  const displayRows = rows.map(item => {
    const { available = 0, expired = 0 } = balances.get(item._id.toString()) || {};
    const name = escape(item.name);
    const price = item.currentPrice == null ? '' : formatPrice(item.currentPrice);
    return {
      name, price, code: escape(item.code), stock: available + ' ' + escape(item.stockUnit),
      detail: escape(item.strength) + ' · ' + escape(item.dosageForm), status: accountStatus(item.active),
      low: item.active && available <= item.reorderLevel ? '<span class="badge stock-warning">Low stock</span>' : '',
      expired: expired ? `<span class="cell-meta">${expired} expired</span>` : '',
      actions: `${manage ? `<a class="button compact secondary" href="/medicines/${item._id}/edit" aria-label="Edit ${name}">Edit</a>` : ''}
        ${inventory ? `<a class="button compact secondary" href="/medicines/${item._id}/stock" aria-label="Stock for ${name}">Stock</a>` : ''}`,
    };
  });
  const items = displayRows.map(item => `<tr>
    <td><strong>${item.name}</strong><span class="cell-meta">${item.detail}</span></td>
    <td class="medicine-code">${item.code}</td><td>${item.price || 'Scheduled'}</td>
    <td>${item.stock}${item.low ? `<div>${item.low}</div>` : ''}${item.expired}</td>
    <td>${item.status}</td><td><div class="row-actions">${item.actions}</div></td>
  </tr>`).join('');
  const cards = displayRows.map(item => {
    const [whole, decimals] = item.price.split('.');
    const formattedPrice = item.price
      ? 'TZS ' + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (decimals === '00' ? '' : '.' + decimals)
      : 'Scheduled';
    return `<li class="medicine-card">
      <div class="medicine-card-top"><div><h2>${item.name}</h2><p class="cell-meta">${item.detail}</p></div>${item.status}</div>
      <dl class="medicine-card-values">
        <div><dt>Code</dt><dd class="medicine-code">${item.code}</dd></div>
        <div><dt>Price</dt><dd>${formattedPrice}</dd></div>
        <div><dt>Stock</dt><dd>${item.stock}</dd></div>
      </dl>
      <div class="medicine-card-bottom"><div>${item.low}${item.expired}</div><div class="row-actions">${item.actions}</div></div>
    </li>`;
  }).join('');
  const price = values.price ?? (values.currentPrice == null ? '' : formatPrice(values.currentPrice));
  const editor = manage ? `<section class="panel form-panel medicine-editor" id="medicine-editor">
        <h2>${editing ? 'Edit medicine' : 'Add medicine'}</h2>
        <form class="stack" method="post" action="/medicines${editing ? '/' + editing : ''}">
          ${csrfField(context.csrf)}
          ${editing ? `<input type="hidden" name="revision" value="${escape(values.revision)}">` : ''}
          <label>Medicine name<input name="name" maxlength="120" value="${escape(values.name)}" required></label>
          <label>Medicine code<input name="code" minlength="2" maxlength="24" value="${escape(values.code)}" required></label>
          <label>Generic name<input name="genericName" maxlength="120" value="${escape(values.genericName)}"></label>
          <label>Brand name<input name="brandName" maxlength="120" value="${escape(values.brandName)}"></label>
          <label>Category<input name="category" maxlength="100" value="${escape(values.category)}"></label>
          <label>Description<textarea name="description" maxlength="600">${escape(values.description)}</textarea></label>
          <label>Strength<input name="strength" maxlength="60" value="${escape(values.strength)}" required></label>
          <label>Dosage form<input name="dosageForm" maxlength="60" value="${escape(values.dosageForm)}" required></label>
          <label>Stock unit<input name="stockUnit" maxlength="30" value="${escape(values.stockUnit)}" ${editing ? 'readonly' : 'required'}></label>
          <label>Selling price (TZS per stock unit)<input name="price" inputmode="decimal" maxlength="13" value="${escape(price)}" required></label>
          <label>Price effective date (EAT)<input type="date" name="effectiveOn" min="${today}" value="${escape(values.effectiveOn || today)}" required></label>
          <label>Low-stock threshold<input name="reorder" type="number" min="0" max="9999999" value="${escape(values.reorder ?? values.reorderLevel ?? 0)}" required></label>
          ${editing ? `<label class="checkbox"><input name="active" type="checkbox" value="yes" ${values.active !== false ? 'checked' : ''}>Medicine active</label>` : ''}
          <div class="form-actions"><button class="button primary">Save medicine</button>
            ${editing ? '<a class="button secondary" href="/medicines">Cancel</a>' : ''}</div>
        </form>
        ${values.priceHistory?.length ? `<h2>Price history</h2><ul>${[...values.priceHistory].reverse().map(entry =>
          `<li>TZS ${formatPrice(entry.priceMinor)} from ${escape(entry.effectiveOn)} · ${escape(entry.actorName)}</li>`).join('')}</ul>` : ''}
      </section>` : '';
  return layout({ ...context, title: 'Medicines', active: '/medicines', staffLayout: 'medicines', content: `
    ${titleBlock('Medicines', manage ? 'Maintain medicine details and selling prices.' : 'Review available stock and manage medicine batches.',
      manage && !editing ? '<a class="button primary" href="#medicine-editor">Add medicine</a>' : '')}
    ${flash(notice, error)}
    <div class="medicine-layout${manage ? ' has-editor' : ''}">
      ${editing || error ? editor : ''}
      <section class="panel list-panel medicine-results" aria-label="Medicine list">
        <form class="search-form list-search medicine-search" method="get" action="/medicines">
          <label>Find a medicine<input type="search" name="q" value="${escape(q)}" maxlength="120" placeholder="Medicine name or code"></label>
          <button class="button secondary">Search</button>
        </form>
        ${items ? `<div class="table-scroll manage-table medicine-table" tabindex="0" role="region" aria-label="Medicines"><table>
          <thead><tr><th scope="col">Medicine</th><th scope="col">Code</th><th scope="col">Price (TZS)</th><th scope="col">Stock</th>
            <th scope="col">Status</th><th scope="col">Action</th></tr></thead><tbody>${items}</tbody></table></div>
          <ul class="medicine-cards" aria-label="Medicines">${cards}</ul>` :
          '<p class="empty">No medicines found.</p>'}
        ${pageLinks('/medicines', page, hasNext, q)}
      </section>
      ${!editing && !error ? editor : ''}
    </div>` });
}

function pharmacyMovements(movements, unit, label) {
  return movements.length ? `<div class="table-scroll manage-table" tabindex="0" role="region" aria-label="${label}"><table>
    <thead><tr><th scope="col">Recorded at</th><th scope="col">Action</th><th scope="col">Batch</th>
      <th scope="col">Quantity</th><th scope="col">Recorded by</th></tr></thead>
    <tbody>${movements.map(movement => `<tr>
      <td>${visitDateTime.format(new Date(movement.createdAt))} EAT</td>
      <td>${movement.type === 'receipt' ? 'Received' : 'Dispensed'}${movement.reference ? `<span class="cell-meta">${escape(movement.reference)}</span>` : ''}
        ${movement.supplier ? `<span class="cell-meta">${escape(movement.supplier)}</span>` : ''}
        ${movement.purchasePriceMinor != null ? `<span class="cell-meta">Purchase: TZS ${formatPrice(movement.purchasePriceMinor)} per unit</span>` : ''}</td>
      <td>${escape(movement.batchNumber)}</td><td>${movement.quantity} ${escape(unit)}</td><td>${escape(movement.staffName)}</td>
    </tr>`).join('')}</tbody></table></div>` : '<p class="empty">No stock movements recorded.</p>';
}

export function stockPage(context, { medicine, batches, movements, page, today, hasNext, values, error, receiptId, notice }) {
  const path = '/medicines/' + medicine._id + '/stock';
  return layout({ ...context, title: 'Medicine stock', active: '/medicines', content: `
    ${titleBlock(escape(medicine.name), escape(medicine.code + ' · ' + medicine.strength + ' · ' + medicine.dosageForm),
      '<a class="button secondary" href="/medicines">Back to medicines</a>')}
    ${flash(notice, error)}
    <div class="management-grid">
      <section class="panel form-panel">
        <h2>Receive stock</h2>
        ${medicine.active ? `<form method="post" action="${path}" class="stack">
          ${csrfField(context.csrf)}
          <input type="hidden" name="receiptId" value="${escape(receiptId)}">
          <label>Batch number<input name="batchNumber" maxlength="80" value="${escape(values.batchNumber)}" required></label>
          <label>Expiry date<input name="expiresOn" type="date" min="${today}" value="${escape(values.expiresOn)}" required></label>
          <label>Quantity (${escape(medicine.stockUnit)})<input name="quantity" type="number" min="1" max="9999999" step="1" value="${escape(values.quantity)}" required></label>
          <label>Delivery reference (optional)<input name="reference" maxlength="120" value="${escape(values.reference)}"></label>
          <label>Supplier (optional)<input name="supplier" maxlength="120" value="${escape(values.supplier)}"></label>
          <label>Purchase price (TZS per unit, optional)<input name="purchasePrice" inputmode="decimal" maxlength="13" value="${escape(values.purchasePrice)}"></label>
          <div><button class="button primary">Record receipt</button></div>
        </form>` : '<p>This medicine is inactive. Existing batches remain visible.</p>'}
      </section>
      <section class="panel list-panel patient-history">
        <h2>Medicine batches</h2>
        ${batches.length ? `<div class="table-scroll manage-table" tabindex="0" role="region" aria-label="Medicine batches"><table>
          <thead><tr><th scope="col">Batch</th><th scope="col">Expires</th><th scope="col">Received</th><th scope="col">On hand</th><th scope="col">Status</th></tr></thead>
          <tbody>${batches.map(batch => `<tr><td>${escape(batch.batchNumber)}</td><td>${formatDate(batch.expiresOn)}</td>
            <td>${batch.quantityReceived ?? '—'}</td>
            <td>${batch.quantity} ${escape(medicine.stockUnit)}</td><td>${batch.expiresOn < today ? '<span class="badge cancelled">Expired</span>' :
              batch.quantity > 0 ? '<span class="badge approved">Available</span>' : 'Out of stock'}</td></tr>`).join('')}</tbody></table></div>` :
          '<p class="empty">No batches recorded.</p>'}
        ${pageLinks(path, page, hasNext)}
      </section>
    </div>
    <section class="panel list-panel patient-history nursing-history">
      <h2>Recent stock movements</h2>${pharmacyMovements(movements, medicine.stockUnit, 'Stock movements')}
    </section>` });
}

export function pharmacyQueuePage(context, { rows, q, page, status, hasNext }) {
  const link = number => escape('/pharmacy?' + new URLSearchParams({ q, status, page: number }));
  return layout({ ...context, title: 'Pharmacy', active: '/pharmacy', content: `
    ${titleBlock('Pharmacy', 'Review prescriptions and dispense them from available batches.',
      '<a class="button secondary" href="/medicines">View medicine stock</a>')}
    <section class="panel list-panel">
      <form class="search-form list-search" method="get" action="/pharmacy">
        <label>Find a patient<input name="q" type="search" value="${escape(q)}" maxlength="120" placeholder="Name or patient number"></label>
        <label>Status<select name="status">
          <option value="issued" ${status === 'issued' ? 'selected' : ''}>Awaiting or partially dispensed</option>
          <option value="dispensed" ${status === 'dispensed' ? 'selected' : ''}>Fully dispensed</option>
        </select></label>
        <button class="button secondary">Search</button>
      </form>
      ${rows.length ? `<div class="table-scroll queue-table" tabindex="0" role="region" aria-label="Dispensing queue"><table role="table">
        <thead role="rowgroup"><tr role="row"><th scope="col">Patient</th><th scope="col">Medicine</th><th scope="col">Doctor</th><th scope="col">Status</th>
          <th scope="col">Action</th></tr></thead>
        <tbody role="rowgroup">${rows.map(row => `<tr role="row">
          <td role="cell" data-label="Patient"><strong>${escape(row.patientName)}</strong><span class="cell-meta patient-number">${patientNumber(row.patientId, row.patientNumber)}</span></td>
          <td role="cell" data-label="Medicine">${escape(row.prescriptions.medicineName)} · ${escape(row.prescriptions.strength)}</td><td role="cell" data-label="Doctor">${escape(row.doctorName)}</td>
          <td role="cell" data-label="Status">${prescriptionBadge(row.prescriptions)}</td>
          <td role="cell" data-label="Action"><a class="button compact secondary" href="/pharmacy/${row._id}/${row.prescriptions._id}">Open prescription</a></td>
        </tr>`).join('')}</tbody></table></div>` : '<p class="empty">No prescriptions found.</p>'}
      ${page > 1 || hasNext ? `<nav class="pagination" aria-label="Pharmacy pages">
        ${page > 1 ? `<a class="button secondary" href="${link(page - 1)}">Previous</a>` : ''}
        <span>Page ${page}</span>
        ${hasNext ? `<a class="button secondary" href="${link(page + 1)}">Next</a>` : ''}
      </nav>` : ''}
    </section>` });
}

function prescriptionReservation(context, visit, prescription, { batches, reservation, invoice, batchDate, key, paymentBlock }) {
  const remaining = prescription.quantity - prescription.dispensedQuantity;
  const path = '/pharmacy/' + visit._id + '/' + prescription._id + '/reservation';
  const available = batches.reduce((total, batch) => total + batch.quantity, 0);
  if (reservation) {
    const paid = invoice?.status === 'paid';
    const expiredBatch = reservation.allocations.some(batch => batch.expiresOn < batchDate);
    return `<div class="stack">
      <p><strong>${reservation.quantity} reserved.</strong> ${paid ? 'Medicine invoice settled.'
        : 'Billing can charge this quantity until ' + visitDateTime.format(new Date(reservation.expiresAt)) + ' EAT.'}</p>
      ${reservation.quantity < remaining ? '<p>The rest of this prescription remains open.</p>' : ''}
      <ul>${reservation.allocations.map(batch => `<li>${escape(batch.batchNumber)} · ${batch.quantity} · Expires ${formatDate(batch.expiresOn)}</li>`).join('')}</ul>
      ${paid && expiredBatch ? '<p class="notice error">A paid batch has expired. Refer this to Pharmacy and Billing for resolution before handover.</p>' : ''}
      <form class="form-actions" method="post" action="${path}">
        ${csrfField(context.csrf)}<input type="hidden" name="reservationId" value="${reservation._id}">
        ${paid ? `<button class="button primary" name="action" value="hand-over" ${expiredBatch || paymentBlock ? 'disabled' : ''}>Confirm medicine handover</button>`
          : '<button class="button secondary" name="action" value="release">Release reservation</button>'}
      </form>
    </div>`;
  }
  return remaining > 0 ? `<form class="stack" method="post" action="${path}">
    ${csrfField(context.csrf)}<input type="hidden" name="reservationId" value="${escape(key)}">
    <p>${available ? available + ' units available across unexpired batches.' : 'Out of stock. No medicine can be billed yet.'}</p>
    ${available && available < remaining ? '<p>Confirm a smaller quantity only if the patient agrees. Billing will charge that quantity.</p>' : ''}
    <label>Quantity to reserve (${escape(prescription.stockUnit)})<input name="quantity" type="number" min="1" max="${Math.min(remaining, available)}"
      step="1" value="${available >= remaining ? remaining : ''}" required ${available ? '' : 'disabled'}></label>
    <div><button class="button primary" name="action" value="reserve" ${available ? '' : 'disabled'}>Confirm and reserve stock</button></div>
  </form>` : '';
}

export function prescriptionPage(context, { visit, prescription }, { batches, movements, values, error, notice, dispenseId, paymentBlock, reservation, invoice, batchDate }) {
  const remaining = prescription.quantity - prescription.dispensedQuantity;
  return layout({ ...context, title: 'Dispense prescription', active: '/pharmacy', content: `
    ${titleBlock(escape(prescription.medicineName), escape(visit.patientName) + ' · ' + patientNumber(visit.patientId, visit.patientNumber),
      '<a class="button secondary" href="/pharmacy">Back to pharmacy</a>')}
    ${flash(notice, error || ((!prescription.stockConfirmation || invoice?.status === 'paid') ? paymentBlock : ''))}
    <section class="panel form-panel">
      <h2>Prescription</h2>
      <div class="consultation-meta">${prescriptionBadge(prescription)}<span>${escape(prescription.strength)} · ${escape(prescription.dosageForm)}</span></div>
      ${prescriptionDirections(prescription)}
      <p>Unit price at prescribing <strong>TZS ${formatPrice(prescription.priceMinor)}</strong></p>
      ${prescription.stockConfirmation ? prescriptionReservation(context, visit, prescription,
        { batches, reservation, invoice, batchDate, key: dispenseId, paymentBlock })
        : remaining > 0 ? `<form class="stack" action="/pharmacy/${visit._id}/${prescription._id}" method="post">
        ${csrfField(context.csrf)}
        <input type="hidden" name="dispenseId" value="${escape(dispenseId)}">
        <label>Batch<select name="batchId" required>
          <option value="">${batches.length ? 'Select a batch' : 'No unexpired stock available'}</option>
          ${options(batches, values.batchId, item => item.batchNumber + ' · Expires ' + formatDate(item.expiresOn) + ' · ' + item.quantity + ' available')}
        </select></label>
        <label>Quantity (${escape(prescription.stockUnit)})<input name="quantity" type="number" min="1" max="${remaining}" step="1"
          value="${escape(values.quantity)}" required></label>
        <div><button class="button primary" ${batches.length && !paymentBlock ? '' : 'disabled'}>Record dispensing</button></div>
      </form>` : ''}
    </section>
    <section class="panel list-panel patient-history nursing-history">
      <h2>Dispensing history</h2>${pharmacyMovements(movements, prescription.stockUnit, 'Dispensing history')}
    </section>` });
}

const tzMoney = amount => 'TZS ' + formatPrice(amount);
const invoiceBadge = status => '<span class="badge ' + (status === 'paid' ? 'approved' : status === 'cancelled' ? 'cancelled' : 'pending') + '">' +
  escape(invoiceLabels[status]) + '</span>';

export function serviceCataloguePage(context, { rows, q, page, hasNext, editing, values, error, notice, today, units }) {
  const price = values.price ?? (values.currentPrice == null ? '' : formatPrice(values.currentPrice));
  const items = rows.map(service => `<tr>
    <td><strong>${escape(service.name)}</strong></td><td>${escape(service.code)}</td><td>${escape(service.category)}</td>
    <td>${service.currentPrice == null ? 'Scheduled' : formatPrice(service.currentPrice)}</td><td>${accountStatus(service.active)}</td>
    <td><a class="button compact secondary" href="/services/${service._id}/edit" aria-label="Edit ${escape(service.name)}">Edit</a></td>
  </tr>`).join('');
  return layout({ ...context, title: 'Service prices', active: '/services', content: `
    ${titleBlock('Service prices', 'Set charges for consultations and other hospital services.')}
    ${flash(notice, error)}
    <div class="management-grid">
      <section class="panel form-panel">
        <h2>${editing ? 'Edit service' : 'Add service'}</h2>
        <form class="stack" method="post" action="/services${editing ? '/' + editing : ''}">
          ${csrfField(context.csrf)}
          ${editing ? `<input type="hidden" name="revision" value="${escape(values.revision)}">` : ''}
          <label>Service name<input name="name" maxlength="120" value="${escape(values.name)}" required></label>
          <label>Service code<input name="code" minlength="2" maxlength="24" value="${escape(values.code)}" required></label>
          <label>Category<input name="category" maxlength="80" value="${escape(values.category)}" required></label>
          <label>Department (optional)<select name="departmentId"><option value="">Any department</option>
            ${options(units.filter(unit => unit.active !== false || unit._id.toString() === values.departmentId), values.departmentId, unit => unit.name)}
          </select></label>
          <label>Description<textarea name="description" maxlength="600">${escape(values.description)}</textarea></label>
          <label>Price (TZS)<input inputmode="decimal" name="price" maxlength="13" value="${escape(price)}" required></label>
          <label>Price effective date (EAT)<input type="date" name="effectiveOn" min="${today}"
            value="${escape(values.effectiveOn || today)}" required></label>
          ${editing ? `<label class="checkbox"><input type="checkbox" name="active" value="yes" ${values.active !== false ? 'checked' : ''}>Service active</label>` : ''}
          <div class="form-actions"><button class="button primary">Save service</button>
            ${editing ? '<a class="button secondary" href="/services">Cancel</a>' : ''}</div>
        </form>
      </section>
      <section class="panel list-panel">
        <form class="search-form list-search" action="/services" method="get">
          <label>Find a service<input type="search" name="q" value="${escape(q)}" maxlength="120" placeholder="Service, category or code"></label>
          <button class="button secondary">Search</button>
        </form>
        ${items ? `<div class="table-scroll manage-table" role="region" aria-label="Service price list" tabindex="0"><table>
          <thead><tr><th scope="col">Service</th><th scope="col">Code</th><th scope="col">Category</th>
            <th scope="col">Price (TZS)</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
          <tbody>${items}</tbody></table></div>` : '<p class="empty">No services found.</p>'}
        ${pageLinks('/services', page, hasNext, q)}
      </section>
    </div>` });
}

function invoiceRows(rows) {
  return `<div class="table-scroll manage-table" role="region" aria-label="Invoices" tabindex="0"><table>
    <thead><tr><th scope="col">Invoice</th><th scope="col">Patient</th><th scope="col">Total</th><th scope="col">Outstanding</th>
      <th scope="col">Status</th></tr></thead>
    <tbody>${rows.map(invoice => `<tr>
      <td><strong><a class="patient-number" href="/billing/invoices/${invoice._id}">${invoiceNumber(invoice._id)}</a></strong>
        <span class="cell-meta">${visitDateTime.format(new Date(invoice.createdAt))} EAT</span></td>
      <td>${escape(invoice.patientName)}</td>
      <td>${tzMoney(invoice.totalMinor)}</td><td>${tzMoney(invoice.status === 'cancelled' ? 0 : invoice.totalMinor - invoice.paidMinor)}</td>
      <td>${invoiceBadge(invoice.status)}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

export function billingListPage(context, { rows, q, page, status, mode, hasNext }) {
  const visits = mode === 'visits';
  const toPage = target => escape('/billing?' + new URLSearchParams({ mode, q, status, page: target }));
  return layout({ ...context, title: 'Billing', active: '/billing', content: `
    ${titleBlock('Billing', visits ? 'Find a patient visit to issue an invoice.' : 'Review invoices and record payments.',
      visits ? '<a class="button secondary" href="/billing">View invoices</a>' : '<a class="button primary" href="/billing?mode=visits">Create invoice</a>')}
    <section class="panel list-panel">
      <form action="/billing" method="get" class="search-form list-search">
        <input type="hidden" name="mode" value="${mode}">
        <label>${visits ? 'Find a patient visit' : 'Find an invoice'}<input type="search" name="q" value="${escape(q)}"
          maxlength="120" placeholder="${visits ? 'Patient name or number' : 'Patient name, patient number or invoice number'}"></label>
        ${visits ? '' : `<label>Status<select name="status"><option value="">All statuses</option>
          ${Object.entries(invoiceLabels).map(([value, label]) => `<option value="${value}" ${status === value ? 'selected' : ''}>${label}</option>`).join('')}
        </select></label>`}
        <button class="button secondary">Search</button>
      </form>
      ${rows.length ? visits ? `<div class="table-scroll" role="region" aria-label="Billable visits" tabindex="0"><table>
        <thead><tr><th scope="col">Patient</th><th scope="col">Doctor</th><th scope="col">Checked in</th>
          <th scope="col">Status</th><th scope="col">Action</th></tr></thead>
        <tbody>${rows.map(visit => `<tr>
          <td><strong>${escape(visit.patientName)}</strong><span class="cell-meta patient-number">${patientNumber(visit.patientId, visit.patientNumber)}</span></td>
          <td>${escape(visit.doctorName)}</td><td>${visitDateTime.format(new Date(visit.visit.openedAt))} EAT</td>
          <td>${visitBadge(visit.visit.status)}</td>
          <td><a class="button compact secondary" href="/billing/visits/${visit._id}">View charges</a></td>
        </tr>`).join('')}</tbody></table></div>` : invoiceRows(rows) :
        `<p class="empty">No ${visits ? 'visits' : 'invoices'} found.</p>`}
      ${page > 1 || hasNext ? `<nav class="pagination" aria-label="Billing pages">
        ${page > 1 ? `<a class="button secondary" href="${toPage(page - 1)}">Previous</a>` : ''}
        <span>Page ${page}</span>
        ${hasNext ? `<a class="button secondary" href="${toPage(page + 1)}">Next</a>` : ''}
      </nav>` : ''}
    </section>` });
}

export function billingVisitPage(context, { visit, charges, issued, reservations = [], error, invoiceId }) {
  const groups = { service: 'Hospital services', lab: 'Laboratory tests', dispense: 'Dispensed medicines' };
  const consultation = charges.filter(item => item.key.startsWith('consultation:'));
  const totalFor = items => items.reduce((total, item) => total + BigInt(item.amountMinor), 0n);
  const baseTotal = totalFor(consultation);
  const clinicalTotal = totalFor(charges.filter(item => /^(consultation|lab|dispense):/.test(item.key)));
  return layout({ ...context, title: 'Visit charges', active: '/billing', content: `
    ${titleBlock('Visit charges', escape(visit.patientName) + ' · ' + patientNumber(visit.patientId, visit.patientNumber),
      '<a class="button secondary" href="/billing?mode=visits">Back to visits</a>')}
    ${flash(null, error)}
    ${reservations.length ? `<section class="panel form-panel">
      <h2>Medicines confirmed by Pharmacy</h2>
      ${reservations.map(hold => `<form class="stack" method="post" action="/billing/visits/${visit._id}/medicine/${hold._id}">
        ${csrfField(context.csrf)}
        <p><strong>${escape(hold.medicineName)} · ${escape(hold.strength)}</strong><br>
        ${hold.quantity} × ${tzMoney(hold.unitPriceMinor)} · Held until ${visitDateTime.format(new Date(hold.expiresAt))} EAT</p>
        <div><button class="button primary">Issue reserved medicine invoice</button></div>
      </form>`).join('')}
    </section>` : ''}
    <section class="panel form-panel invoice-builder">
      <h2>Build an invoice</h2>
      ${charges.length ? `<p>Select charges to include. Any consultation fee due is included automatically.</p>
      <form method="post" action="/billing/visits/${visit._id}" class="stack" data-invoice-builder
        data-base-total="${baseTotal}" data-clinical-total="${clinicalTotal}">
        ${csrfField(context.csrf)}<input type="hidden" name="invoiceId" value="${escape(invoiceId)}">
        ${consultation.map(item =>
          `<p><strong>Automatically included:</strong> ${escape(item.description)} · ${tzMoney(item.amountMinor)}</p>`).join('')}
        ${Object.entries(groups).map(([key, label]) => {
          const items = charges.filter(item => item.key.startsWith(key + ':'));
          return items.length ? `<fieldset><legend>${label}</legend><div class="choices">
            ${items.map(item => `<label class="invoice-choice"><input type="checkbox" name="charges" value="${escape(item.key)}" data-amount="${item.amountMinor}">
              <span>${escape(item.description)}<small>${item.quantity} × ${tzMoney(item.unitPriceMinor)}</small></span>
              <strong>${tzMoney(item.amountMinor)}</strong></label>`).join('')}
          </div></fieldset>` : '';
        }).join('')}
        <div class="invoice-builder-actions">
          <div><output data-invoice-total aria-live="polite">${tzMoney(baseTotal)}</output><button class="button primary" name="mode" value="selected">Invoice selected charges</button></div>
          <div><output data-invoice-clinical aria-live="polite">${tzMoney(clinicalTotal)}</output><button class="button secondary" name="mode" value="automatic">Invoice all clinical charges</button></div>
        </div>
        <p class="field-help">All clinical charges includes unbilled lab tests and dispensed medicines. Add other services by selecting them above.</p>
      </form>` : '<p>There are no unbilled charges for this visit.</p>'}
    </section>
    <section class="panel list-panel patient-history nursing-history"><h2>Invoices for this visit</h2>
      ${issued.length ? invoiceRows(issued) : '<p class="empty">No invoices issued.</p>'}</section>` });
}

export function billingInvoicePage(context, { invoice, recorded, error, values, paymentId, notice }) {
  const outstanding = invoice.status === 'cancelled' ? 0 : invoice.totalMinor - invoice.paidMinor;
  return layout({ ...context, title: 'Invoice', active: '/billing', content: `
    <div class="invoice-controls form-actions">
      <a class="button secondary" href="/billing">Back to billing</a>
      <button class="button primary" type="button" data-print>Print invoice</button>
    </div>
    ${flash(notice, error)}
    ${invoice.status === 'cancelled' ? '<p class="notice error">The unpaid medicine reservation was released. Do not collect payment for this invoice.</p>' : ''}
    ${invoice.medicineReservationId && outstanding > 0
      ? `<p class="notice pending">Medicine stock is held until ${visitDateTime.format(new Date(invoice.reservationExpiresAt))} EAT. Collect the full payment before that time.</p>`
      : ''}
    <article class="panel invoice-document">
      <header class="invoice-document-header">
        <img src="/assets/salvare-hospital.png" alt="Salvare Hospital" width="887" height="443">
        <div><h1>Invoice</h1><span class="patient-number">${invoiceNumber(invoice._id)}</span></div>
      </header>
      <dl class="invoice-document-details">
        <div><dt>Patient</dt><dd>${escape(invoice.patientName)}${invoice.patientId ? `<span class="cell-meta patient-number">${patientNumber(invoice.patientId, invoice.patientNumber)}</span>` : ''}</dd></div>
        ${invoice.createdAt ? `<div><dt>Issued</dt><dd>${visitDateTime.format(new Date(invoice.createdAt))} EAT</dd></div>` : ''}
        <div><dt>Status</dt><dd>${invoiceBadge(invoice.status)}</dd></div>
      </dl>
      <h2>Invoice items</h2>
      <div class="table-scroll manage-table" tabindex="0" role="region" aria-label="Invoice items"><table>
        <thead><tr><th scope="col">Charge</th><th scope="col">Quantity</th><th scope="col">Unit price (TZS)</th><th scope="col">Amount (TZS)</th></tr></thead>
        <tbody>${invoice.items.map(item => `<tr><td>${escape(item.description)}</td><td>${item.quantity}</td>
          <td>${formatPrice(item.unitPriceMinor)}</td><td>${formatPrice(item.amountMinor)}</td></tr>`).join('')}</tbody>
      </table></div>
      <dl class="invoice-document-totals">
        <div><dt>Invoice total</dt><dd>${tzMoney(invoice.totalMinor)}</dd></div>
        <div><dt>Payments received</dt><dd>${tzMoney(invoice.paidMinor)}</dd></div>
        <div><dt>Outstanding balance</dt><dd>${tzMoney(outstanding)}</dd></div>
      </dl>
    </article>
    ${outstanding > 0 && can(context.user, 'payments.receive') ? `<section class="panel form-panel nursing-history">
      <h2>Record payment</h2>
      <form method="post" action="/billing/invoices/${invoice._id}/payments" class="form-grid">
        ${csrfField(context.csrf)}<input type="hidden" name="paymentId" value="${escape(paymentId)}">
        <label>Amount (TZS)<input inputmode="decimal" name="amount" maxlength="13"
          value="${escape(invoice.medicineReservationId ? formatPrice(outstanding) : values.amount)}" ${invoice.medicineReservationId ? 'readonly' : ''} required></label>
        <label>Payment method<select name="method" required><option value="">Select a method</option>
          ${Object.entries(paymentMethods).map(([value, label]) =>
            `<option value="${value}" ${values.method === value ? 'selected' : ''}>${label}</option>`).join('')}
        </select></label>
        <label class="wide">Transaction reference (required for non-cash)<input name="reference" maxlength="120" value="${escape(values.reference)}"></label>
        <div class="form-actions wide"><button class="button primary">Record payment</button></div>
      </form>
    </section>` : ''}
    <section class="panel list-panel patient-history nursing-history"><h2>Payment history</h2>
      ${recorded.length ? `<div class="table-scroll manage-table" role="region" aria-label="Payments" tabindex="0"><table>
        <thead><tr><th scope="col">Receipt</th><th scope="col">Received</th><th scope="col">Method</th><th scope="col">Amount</th></tr></thead>
        <tbody>${recorded.map(payment => `<tr>
          <td><a class="patient-number" href="/billing/receipts/${payment._id}">${receiptNumber(payment._id)}</a></td>
          <td>${visitDateTime.format(new Date(payment.createdAt))} EAT</td>
          <td>${escape(paymentMethods[payment.method])}</td><td>${tzMoney(payment.amountMinor)}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<p class="empty">No payments received.</p>'}
    </section>` });
}

export function receiptPage(context, invoice, payment) {
  return layout({ ...context, title: 'Payment receipt', active: '/billing', content: `
    <div class="receipt-actions form-actions">
      <button type="button" class="button primary" data-print>Print receipt</button>
      <a class="button secondary" href="/billing/invoices/${invoice._id}">Back to invoice</a>
    </div>
    <section class="panel form-panel receipt">
      <h1>Payment receipt</h1><p>${receiptNumber(payment._id)}</p>
      <dl class="demographics">
        <div><dt>Patient</dt><dd>${escape(invoice.patientName)}</dd></div>
        <div><dt>Patient number</dt><dd>${patientNumber(invoice.patientId, invoice.patientNumber)}</dd></div>
        <div><dt>Invoice</dt><dd>${invoiceNumber(invoice._id)}</dd></div>
        <div><dt>Received</dt><dd>${visitDateTime.format(new Date(payment.createdAt))} EAT</dd></div>
        <div><dt>Payment method</dt><dd>${escape(paymentMethods[payment.method])}</dd></div>
        <div><dt>Received by</dt><dd>${escape(payment.receivedByName)}</dd></div>
        ${payment.reference ? `<div><dt>Transaction reference</dt><dd>${escape(payment.reference)}</dd></div>` : ''}
        <div><dt>Amount received</dt><dd><strong>${tzMoney(payment.amountMinor)}</strong></dd></div>
        <div><dt>Total paid at receipt</dt><dd>${tzMoney(payment.paidAfterMinor)}</dd></div>
        <div><dt>Balance at receipt</dt><dd>${tzMoney(payment.balanceAfterMinor)}</dd></div>
      </dl>
    </section>` });
}

export function reportsPage(context, { key, options, definition, from, to, period, rows, page, hasNext, error }) {
  const path = '/reports/' + key;
  const params = definition.dated ? { from, to } : {};
  const query = definition.dated ? '?' + new URLSearchParams(params) : '';
  const pageUrl = value => escape(path + '?' + new URLSearchParams({ ...params, page: value }));
  const filterGroup = permission => options.filter(([, item]) => item.permission === permission);
  return layout({ ...context, title: definition.title, active: '/reports', content: `
    ${titleBlock('Reports', 'Review hospital activity and download the reports available to you.')}
    <div class="reports-grid">
      <nav class="panel report-menu" aria-label="Available reports">
        ${[['reports.operations','Operations'],['reports.finance','Finance']].map(([permission, label]) => {
          const available = filterGroup(permission);
          return available.length ? `<section><h2>${label}</h2>
            ${available.map(([name, report]) => `<a href="/reports/${name}" ${name === key ? 'aria-current="page"' : ''}>${escape(report.title)}</a>`).join('')}
          </section>` : '';
        }).join('')}
      </nav>
      <section class="panel list-panel report-panel">
        <div class="report-heading"><h2>${escape(definition.title)}</h2>
          <p>${escape(definition.description)}</p>
          ${period ? `<p class="cell-meta">${escape(period)}</p>` : ''}
          ${error ? '' : `<div class="form-actions">
            <a class="button secondary" href="${escape(path + '/export/pdf' + query)}">Download PDF</a>
            <a class="button secondary" href="${escape(path + '/export/xlsx' + query)}">Download Excel</a>
          </div>`}
          ${flash(null, error)}
          ${definition.dated ? `<form class="search-form report-filter" action="${path}" method="get">
            <label>From date<input type="date" name="from" value="${escape(from)}" required></label>
            <label>To date<input type="date" name="to" value="${escape(to)}" required></label>
            <button class="button primary">Apply dates</button>
          </form>` : ''}
        </div>
        ${error ? '' : rows.length ? `<div class="table-scroll report-table" tabindex="0" role="region" aria-label="${escape(definition.title)}">
          <table><thead><tr>${definition.columns.map(({ title, type }) => `<th scope="col" class="${type !== 'text' ? 'numeric' : ''}">${escape(title)}</th>`).join('')}</tr></thead>
          <tbody>${rows.map(row => '<tr>' + row.map((value, index) => {
            const type = definition.columns[index].type;
            return `<td class="${type !== 'text' ? 'numeric' : ''}">${escape(reportCell(value, type))}</td>`;
          }).join('') + '</tr>').join('')}</tbody></table>
        </div>` : '<p class="empty">No records for this report.</p>'}
        ${page > 1 || hasNext ? `<nav class="pagination" aria-label="Report pages">
          ${page > 1 ? `<a class="button secondary" href="${pageUrl(page - 1)}">Previous</a>` : ''}
          <span>Page ${page}</span>
          ${hasNext ? `<a class="button secondary" href="${pageUrl(page + 1)}">Next</a>` : ''}
        </nav>` : ''}
      </section>
    </div>` });
}

export function auditPage(context, { rows, action, page, hasNext }) {
  const toPage = target => escape('/audit?' + new URLSearchParams({ action, page: target }));
  return layout({ ...context, title: 'Audit log', active: '/audit', content: `
    ${titleBlock('Audit log', 'Review recorded staff actions and their timestamps.')}
    <section class="panel list-panel">
      <form class="search-form list-search" method="get" action="/audit">
        <label>Action<select name="action"><option value="">All actions</option>
          ${Object.entries(auditActions).map(([key, label]) =>
            `<option value="${key}" ${action === key ? 'selected' : ''}>${escape(label)}</option>`).join('')}
        </select></label>
        <button class="button secondary">Filter</button>
      </form>
      ${rows.length ? `<div class="table-scroll manage-table" role="region" aria-label="Audit events" tabindex="0"><table>
        <thead><tr><th scope="col">Date and time</th><th scope="col">Staff member</th>
          <th scope="col">Action</th><th scope="col">Record reference</th></tr></thead>
        <tbody>${rows.map(event => `<tr>
          <td>${visitDateTime.format(new Date(event.createdAt))} EAT</td><td>${escape(event.actorName)}</td>
          <td>${escape(auditActions[event.action] || event.action)}</td><td>${escape(event.target)}</td>
        </tr>`).join('')}</tbody></table></div>` : '<p class="empty">No audit events found.</p>'}
      ${page > 1 || hasNext ? `<nav class="pagination" aria-label="Audit pages">
        ${page > 1 ? `<a class="button secondary" href="${toPage(page - 1)}">Previous</a>` : ''}
        <span>Page ${page}</span>
        ${hasNext ? `<a class="button secondary" href="${toPage(page + 1)}">Next</a>` : ''}
      </nav>` : ''}
    </section>` });
}

export function consultationFeesPage(context, { rows, q, page, hasNext, units, editing, values, today, error, message }) {
  const names = new Map(units.map(unit => [unit._id.toString(), unit.name]));
  const list = rows.map(fee => `<tr><td><strong>${escape(fee.name)}</strong></td>
    <td>${escape(names.get(fee.departmentId.toString()) || 'Department unavailable')}</td>
    <td>${fee.currentPrice == null ? 'Scheduled' : tzMoney(fee.currentPrice)}</td><td>${accountStatus(fee.active)}</td>
    <td><a class="button compact secondary" href="/consultation-fees/${fee._id}/edit">Edit</a></td>
  </tr>`).join('');
  return layout({ ...context, title: 'Consultation fees', active: '/consultation-fees', content: `
    ${titleBlock('Consultation fees', 'Set the fees for each consultation type and department.')}
    ${flash(message, error)}
    <div class="management-grid">
      <section class="panel form-panel">
        <h2>${editing ? 'Edit consultation fee' : 'Add consultation fee'}</h2>
        <form class="stack" action="/consultation-fees${editing ? '/' + editing : ''}" method="post">
          ${csrfField(context.csrf)}
          ${editing ? `<input type="hidden" name="revision" value="${escape(values.revision)}">` : ''}
          <label>Consultation type<input name="name" value="${escape(values.name)}" maxlength="120" required></label>
          <label>Department<select name="departmentId" required><option value="">Select department</option>
            ${options(units.filter(unit => unit.active !== false || unit._id.toString() === values.departmentId),
              values.departmentId, unit => unit.name)}
          </select></label>
          <label>Description<textarea name="description" maxlength="600" rows="3">${escape(values.description)}</textarea></label>
          <label>Fee (TZS)<input name="price" inputmode="decimal" maxlength="13" required
            value="${escape(values.priceInput ?? (values.price == null ? '' : formatPrice(values.price)))}"></label>
          <label>Effective date (EAT)<input name="effectiveOn" type="date" min="${today}"
            value="${escape(values.effectiveOn || today)}" required></label>
          ${editing ? `<label class="checkbox"><input type="checkbox" name="active" value="yes" ${values.active ? 'checked' : ''}>Active fee</label>` : ''}
          <div class="form-actions"><button class="button primary">Save fee</button>
            ${editing ? '<a class="button secondary" href="/consultation-fees">Cancel</a>' : ''}</div>
        </form>
        ${values.priceHistory?.length ? `<h2>Price history</h2><ul>${[...values.priceHistory].reverse().map(entry =>
          `<li>${tzMoney(entry.priceMinor)} from ${escape(entry.effectiveOn)} · ${escape(entry.actorName)}</li>`).join('')}</ul>` : ''}
      </section>
      <section class="panel list-panel">
        <form class="search-form list-search" method="get" action="/consultation-fees">
          <label>Find a consultation type<input type="search" name="q" maxlength="120" value="${escape(q)}"></label>
          <button class="button secondary">Search</button>
        </form>
        ${list ? `<div class="table-scroll manage-table" role="region" aria-label="Consultation fees" tabindex="0"><table>
          <thead><tr><th scope="col">Type</th><th scope="col">Department</th><th scope="col">Current fee</th>
          <th scope="col">Status</th><th scope="col">Action</th></tr></thead><tbody>${list}</tbody></table></div>` :
          '<p class="empty">No consultation fees recorded.</p>'}
        ${pageLinks('/consultation-fees', page, hasNext, q)}
      </section>
    </div>` });
}

export function billingRulesPage(context, rules, saved) {
  return layout({ ...context, title: 'Billing rules', active: '/billing-rules', content: `
    ${titleBlock('Billing rules', 'Choose which services require payment before work begins.')}
    ${flash(saved ? 'Billing rules saved.' : '')}
    <section class="panel form-panel">
      <form class="stack" method="post" action="/billing-rules">
        ${csrfField(context.csrf)}<input type="hidden" name="revision" value="${rules.revision}">
        <label class="checkbox"><input name="laboratory" type="checkbox" value="yes" ${rules.laboratoryPrepayment ? 'checked' : ''}>
          Require payment of the lab test invoice before laboratory work</label>
        <p class="field-help">Tests priced at zero can proceed without payment.</p>
        <label class="checkbox"><input name="pharmacy" type="checkbox" value="yes" ${rules.pharmacyPrepayment ? 'checked' : ''}>
          Require settled visit invoices before pharmacy dispenses</label>
        <p class="field-help">This rule covers other visit balances. Newly prescribed medicines are reserved and paid before handover.</p>
        <div><button class="button primary">Save rules</button></div>
      </form>
    </section>` });
}

export function priceManagementPage(context, { sources, rows, q, kind, number, hasNext, today }) {
  const toPage = page => escape('/price-management?' + new URLSearchParams({ q, kind, page }));
  return layout({ ...context, title: 'Price management', active: '/price-management', content: `
    ${titleBlock('Price management', 'Review recorded and scheduled price changes across the hospital catalogue.')}
    <div class="reports-grid">
      <nav class="panel report-menu" aria-label="Hospital configuration">
        <h2>Hospital configuration</h2>
        ${Object.values(sources).map(source => `<a href="${source.path}">${escape(source.label)}</a>`).join('')}
        <a href="/billing-rules">Billing rules</a><a href="/price-management" aria-current="page">Price history</a>
      </nav>
      <section class="panel list-panel">
        <form class="search-form list-search" method="get" action="/price-management">
          <label>Find a catalogue item<input type="search" name="q" maxlength="120" value="${escape(q)}" placeholder="Name or code"></label>
          <label>Catalogue<select name="kind"><option value="">All catalogues</option>
            ${Object.entries(sources).map(([key, source]) =>
              `<option value="${key}" ${key === kind ? 'selected' : ''}>${escape(source.label)}</option>`).join('')}
          </select></label>
          <button class="button secondary">Search</button>
        </form>
        ${rows.length ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Price history"><table>
          <thead><tr><th scope="col">Catalogue item</th><th scope="col">Previous price</th><th scope="col">Recorded price</th>
            <th scope="col">Effective date (EAT)</th><th scope="col">Recorded by</th><th scope="col">Recorded at (EAT)</th></tr></thead>
          <tbody>${rows.map(row => `<tr>
            <td><strong><a href="${sources[row.kind].path}/${row._id}/edit">${escape(row.name)}</a></strong><span class="cell-meta">${escape(sources[row.kind].label)}</span></td>
            <td>${row.entries.previousPriceMinor == null ? '—' : tzMoney(row.entries.previousPriceMinor)}</td>
            <td>${tzMoney(row.entries.priceMinor)}</td>
            <td>${escape(row.entries.effectiveOn === '1900-01-01' ? 'Not recorded' : row.entries.effectiveOn || 'Not recorded')}
              ${row.entries.effectiveOn > today ? '<span class="cell-meta">Scheduled</span>' : ''}</td>
            <td>${escape(row.entries.actorName || 'Not recorded')}</td>
            <td>${row.entries.recordedAt ? visitDateTime.format(new Date(row.entries.recordedAt)) : 'Not recorded'}</td>
          </tr>`).join('')}</tbody></table></div>` : '<p class="empty">No matching prices recorded.</p>'}
        ${number > 1 || hasNext ? `<nav class="pagination" aria-label="Price history pages">
          ${number > 1 ? `<a class="button secondary" href="${toPage(number - 1)}">Previous</a>` : ''}
          <span>Page ${number}</span>${hasNext ? `<a class="button secondary" href="${toPage(number + 1)}">Next</a>` : ''}
        </nav>` : ''}
      </section>
    </div>` });
}
