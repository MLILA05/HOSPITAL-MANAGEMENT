const escape = (value = '') => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

const csrfField = csrf => '<input type="hidden" name="csrf" value="' + escape(csrf) + '">';
const roleName = role => ({ admin: 'Administrator', receptionist: 'Receptionist', doctor: 'Doctor' })[role];
const flash = (message, error) => error || message
  ? '<p class="notice ' + (error ? 'error" role="alert">' : 'success" role="status">') + escape(error || message) + '</p>'
  : '';

function navLink(path, label, active) {
  return '<a href="' + path + '"' + (active === path ? ' aria-current="page"' : '') + '>' + label + '</a>';
}

function layout({ title, active, user, csrf, content }) {
  const nav = user ? `
    <nav aria-label="Main navigation">
      ${navLink('/appointments', 'Appointments', active)}
      ${user.role !== 'doctor' ? navLink('/patients/new', 'Register patient', active) : ''}
    </nav>
    <div class="account"><div><strong>${escape(user.name)}</strong><span>${roleName(user.role)}</span></div>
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

export function loginPage({ username = '', error, csrf }) {
  return layout({ title: 'Staff sign in', content: `
    <section class="panel login-panel">
      <h1>Staff sign in</h1><p>Sign in to manage patient records and appointments.</p>
      ${flash(null, error)}
      <form class="stack" method="post" action="/login">
        ${csrfField(csrf)}
        <label>Username<input name="username" value="${escape(username)}" autocomplete="username" required maxlength="40"></label>
        <label>Password<input type="password" name="password" autocomplete="current-password" maxlength="128" required></label>
        <button class="button primary">Sign in</button>
      </form>
    </section>` });
}

export function patientPage(context, { values = {}, error, today } = {}) {
  return layout({ ...context, title: 'Register patient', active: '/patients/new', content: `
    ${titleBlock('Register patient', 'Create a patient record before booking an appointment.')}
    <section class="panel form-panel">
      ${flash(null, error)}
      <form method="post" action="/patients" class="form-grid">
        ${csrfField(context.csrf)}
        <label class="wide">Full name<input name="name" value="${escape(values.name)}" maxlength="120" required></label>
        <label>Date of birth<input type="date" name="dateOfBirth" value="${escape(values.dateOfBirth)}" min="1900-01-01" max="${today}" required></label>
        <label>Telephone number<input name="phone" type="tel" value="${escape(values.phone)}" maxlength="25" placeholder="e.g. 0712 345 678" required></label>
        <div class="form-actions wide"><button class="button primary">Save patient</button><a class="button secondary" href="/appointments">Cancel</a></div>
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
        <label>Find a patient<input type="search" name="patientSearch" value="${escape(query)}" placeholder="Patient name or telephone number" maxlength="120"></label>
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

function appointmentActions(item, context) {
  if (context.user.role === 'doctor' || item.status === 'cancelled') return '';
  return `<form class="row-actions" action="/appointments/${item._id}/status" method="post">
    ${csrfField(context.csrf)}
    ${item.status === 'pending' ? '<button class="button compact secondary" name="status" value="approved">Approve</button>' : ''}
    <button class="button compact text-button" name="status" value="cancelled" data-confirm="Cancel this appointment?">Cancel</button>
  </form>`;
}

export function appointmentList(context, { items, query, status, page, hasNext, notice, error }) {
  const pageUrl = target => '/appointments?' + new URLSearchParams({ q: query, status, page: target });
  const labels = { pending: 'Pending', approved: 'Approved', cancelled: 'Cancelled' };
  const editable = context.user.role !== 'doctor';
  const rows = items.map(item => `<tr>
    <td><strong>${escape(item.patientName)}</strong></td>
    <td>${escape(item.doctorName)}</td>
    <td><strong>${dateFormat.format(new Date(item.date + 'T00:00:00Z'))}</strong><span class="cell-meta">${escape(item.time)} EAT</span></td>
    <td class="reason">${escape(item.reason)}</td>
    <td><span class="badge ${item.status}">${labels[item.status]}</span></td>
    ${editable ? '<td>' + appointmentActions(item, context) + '</td>' : ''}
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
