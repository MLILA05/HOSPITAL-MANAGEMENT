import { Router } from 'express';

const departments = [
  ['outpatient', 'Outpatient Department (OPD)', 'Consultations and treatment for patients who do not need to stay in hospital.', 'A patient speaking with a doctor'],
  ['inpatient', 'Inpatient Department (IPD)', 'Care and monitoring for patients admitted to hospital.', 'Hospital bed beside a window'],
  ['nursing', 'Nursing Department', 'Nursing support, patient observations and help during your visit.', 'A nurse assisting a patient in a hospital corridor'],
  ['laboratory', 'Laboratory', 'Diagnostic tests and investigations requested by your healthcare team.', 'A laboratory technologist looking through a microscope'],
  ['pharmacy', 'Pharmacy', 'Dispensing prescribed medicines and guidance on how to use them.', 'A pharmacist working beside medicine shelves'],
  ['reception', 'Reception', 'Help with registration, appointments and finding the right department.', 'A receptionist and a healthcare worker speaking at a reception desk'],
];

const services = [
  ['general-consultation', 'General consultation', 'Discuss your health concerns with a clinician.'],
  ['specialist-consultation', 'Specialist consultation', 'Arrange a visit with the relevant specialist.'],
  ['laboratory-investigations', 'Laboratory investigations', 'Ask about investigations requested by your clinician.'],
  ['medical-testing', 'Medical testing', 'Find out how to prepare for a requested test.'],
  ['pharmacy', 'Pharmacy services', 'Collect prescribed medicines and ask about their use.'],
  ['inpatient', 'Inpatient care', 'Receive care and monitoring during a hospital stay.'],
  ['outpatient', 'Outpatient care', 'Get advice and treatment without an overnight stay.'],
  ['nursing', 'Nursing services', 'Get nursing support and help with follow-up care.'],
];

const navigation = [['home', 'Home'], ['about', 'About Us'], ['departments', 'Departments'], ['services', 'Services'], ['team', 'Our Doctors'], ['contact', 'Contact']];
const escape = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const asset = name => '/assets/hospital/' + name;
const env = name => process.env['HOSPITAL_PUBLIC_' + name]?.trim() || '';
const hospitalName = 'Salvare Hospital';

function publicUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

function photo(file, alt, extra = '') {
  return `<img src="${asset(file + '.webp')}" alt="${escape(alt)}" ${extra || 'loading="lazy" decoding="async"'}>`;
}

function links(items) {
  return items.map(([href, name]) => `<a href="${escape(href)}">${escape(name)}</a>`).join('');
}

function publicDetails() {
  const email = env('EMAIL');
  const phone = env('PHONE');
  const address = env('ADDRESS');
  const publishedServices = env('SERVICES').split(',').map(item => item.trim());
  const siteUrl = publicUrl(env('SITE_URL'));
  return {
    name: env('NAME') || hospitalName,
    description: env('DESCRIPTION') || 'Find information about hospital departments, preparing for a visit and arranging an appointment.',
    email: /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(email) ? email : '',
    phone: /^\+?[\d ().-]{5,30}$/.test(phone) ? phone : '',
    address,
    hours: env('HOURS'),
    maps: publicUrl(env('MAPS_URL')),
    portal: publicUrl(env('PATIENT_PORTAL_URL')),
    privacy: publicUrl(env('PRIVACY_URL')),
    terms: publicUrl(env('TERMS_URL')),
    social: ['Facebook', 'Instagram', 'LinkedIn'].flatMap(name => {
      const url = publicUrl(env(name.toUpperCase() + '_URL'));
      return url ? [[url, name]] : [];
    }),
    origin: siteUrl ? new URL(siteUrl).origin : '',
    services: services.filter(([key]) => publishedServices.includes(key)),
  };
}

function appointmentForm(today) {
  return `<form id="appointment-form" class="public-form" aria-describedby="booking-status">
    <label>Full name<input autocomplete="name" required maxlength="120"></label>
    <label>Phone number<input type="tel" autocomplete="tel" required maxlength="30" pattern="[+0-9 .\\(\\)\\-]*[0-9][+0-9 .\\(\\)\\-]*" minlength="5"></label>
    <label>Email address <small>(optional)</small><input type="email" autocomplete="email" maxlength="254"></label>
    <label>Department<select required><option value="">Select a department</option>${departments.map(([key, title]) => `<option value="${key}">${title}</option>`).join('')}</select></label>
    <label>Preferred date<input type="date" min="${today}" required></label>
    <label>Preferred time<input type="time" required></label>
    <label class="span-all">Reason for visit<textarea required maxlength="300" rows="3" placeholder="Keep this brief. Leave out medical records and other sensitive details."></textarea></label>
    <p class="form-note span-all" id="booking-status" role="status">Online booking is currently unavailable. Please arrange your visit through Reception.</p>
    <button class="button span-all" type="submit" disabled>Request appointment</button>
  </form>`;
}

function contactSection(details) {
  const { phone, email, address, hours, maps } = details;
  const rows = [
    ['Phone', phone && `<a href="tel:${phone.replace(/[^+\d]/g, '')}">${escape(phone)}</a>`],
    ['Email', email && `<a href="mailto:${escape(email)}">${escape(email)}</a>`],
    ['Address', escape(address)],
    ['Opening hours', escape(hours)],
  ].filter(([, value]) => value);
  return `<section class="section wrap split contact" id="contact">
    <div class="photo-frame contact-photo">${photo('exterior', 'Exterior of a hospital building')}</div>
    <div class="section-copy"><p class="eyebrow">Contact</p><h2>Plan your visit</h2>
      ${rows.length ? `<dl>${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>` : '<p>Reception can help with registration, appointment enquiries and directions to hospital departments.</p>'}
      ${maps ? `<a class="button outline" href="${escape(maps)}">Open in Google Maps <span aria-hidden="true">↗</span></a>` : ''}
      <details class="contact-enquiry"><summary>Send an enquiry</summary>
        ${email ? `<p id="contact-guidance">For general enquiries only. Please leave out medical records and sensitive details.</p>
          <form class="public-form contact-form" aria-describedby="contact-guidance" hidden>
            <label class="span-all">Subject<input required maxlength="100"></label>
            <label class="span-all">Message<textarea required maxlength="500" rows="3"></textarea></label>
            <button class="button span-all" type="submit">Open email draft <span aria-hidden="true">↗</span></button>
          </form>
          <a class="text-link" data-contact-email href="mailto:${escape(email)}">Email Reception <span aria-hidden="true">↗</span></a>` : '<p>Online enquiries are currently unavailable.</p>'}
      </details>
    </div>
  </section>`;
}

function landingPage(details, today) {
  const { name, description, origin, portal, privacy, terms, social } = details;
  const brand = name === hospitalName
    ? `<img class="brand-logo" src="/assets/salvare-hospital.png" alt="${hospitalName}" width="887" height="443">`
    : `<span>${escape(name)}</span>`;
  const navLinks = links(navigation.map(([id, label]) => ['#' + id, label]));
  const portalLink = portal ? `<a href="${escape(portal)}">Patient Login</a>` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#123b5d">
<link rel="icon" type="image/png" href="/assets/hospital/icon.png">
<title>${escape(name)} | Hospital Departments and Appointments</title>
<meta name="description" content="${escape(description)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${escape(name)}">
<meta property="og:description" content="${escape(description)}">
${origin ? `<link rel="canonical" href="${escape(origin)}/"><meta property="og:url" content="${escape(origin)}/"><meta property="og:image" content="${escape(origin + asset('hero.webp'))}"><meta property="og:image:alt" content="A clinician talking with a patient">` : ''}
<link rel="stylesheet" href="/assets/hospital.css">
<script src="/assets/hospital.js" defer></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap header-row">
    <a class="brand" href="#home">${brand}</a>
    <nav class="desktop-nav" aria-label="Main navigation">${navLinks}${portalLink}</nav>
    <a class="button header-book" href="#appointment">Book appointment</a>
    <button class="menu-button" type="button" aria-expanded="false" aria-controls="mobile-navigation" hidden><span class="hamburger" aria-hidden="true"></span> Menu</button>
    <dialog id="mobile-navigation" class="mobile-menu" aria-labelledby="menu-title">
      <div class="drawer-header"><strong id="menu-title">Navigation</strong><button type="button" data-close-menu>Close</button></div>
      <nav aria-label="Mobile navigation">${navLinks}${portalLink}<a href="/login">Staff sign in</a><a class="button" href="#appointment">Book appointment</a></nav>
    </dialog>
  </div>
</header>
<main id="main">
  <section class="hero" id="home">
    <div class="wrap hero-grid">
      <div class="hero-copy"><h1>Your health,<br> our priority.</h1>
        <p>Find the right department, prepare for your visit and learn how to arrange an appointment.</p>
        <div class="actions"><a class="button" href="#appointment">Book an appointment <span aria-hidden="true">↗</span></a>
          <a class="button outline" href="${portal ? escape(portal) : '#departments'}">${portal ? 'Patient portal' : 'Explore departments'}</a></div>
        <ul class="hero-links" aria-label="At a glance"><li><a href="#outpatient">Consultations</a></li><li><a href="#laboratory">Laboratory</a></li><li><a href="#pharmacy">Pharmacy</a></li></ul>
      </div>
      <div class="hero-photo">${photo('hero', 'A clinician talking with a patient while holding a tablet', `srcset="${asset('hero-small.webp')} 760w, ${asset('hero.webp')} 1440w" sizes="(max-width: 760px) 94vw, 54vw" fetchpriority="high"`)}</div>
    </div>
  </section>
  <section class="section wrap split" id="about">
    <div class="photo-frame">${photo('interior', 'A clinician walking through a hospital corridor')}</div>
    <div class="section-copy"><p class="eyebrow">About us</p><h2>Committed to better healthcare</h2><p>${escape(details.description)}</p><p>Start at Reception for registration and help finding the right department for your visit.</p><a class="text-link" href="#departments">Find your department <span aria-hidden="true">→</span></a></div>
  </section>
  <section class="section tinted" id="departments"><div class="wrap">
    <div class="section-heading"><p class="eyebrow">Departments</p><h2>Find the right department</h2></div>
    <div class="department-grid">${departments.map(([key, title, description, alt]) => `<article class="department-card" id="${key}">${photo(key, alt)}<div><h3>${title}</h3><p>${description}</p><a class="text-link" href="#appointment" data-department="${key}" aria-label="Appointment information for ${title}">Appointment information <span aria-hidden="true">→</span></a></div></article>`).join('')}</div>
  </div></section>
  <section class="section wrap" id="services">
    <div class="section-heading"><p class="eyebrow">Medical services</p><h2>Healthcare services designed around you</h2></div>
    ${details.services.length ? `<ul class="service-grid">${details.services.map(([, name, copy]) => `<li><span aria-hidden="true">+</span><div><h3>${name}</h3><p>${copy}</p></div></li>`).join('')}</ul>` : '<p>Ask Reception which services are available, whether you need a referral and what to bring to your visit.</p><a class="text-link" href="#contact">Contact information <span aria-hidden="true">→</span></a>'}
  </section>
  <section class="section tinted" id="team"><div class="wrap split">
    <div class="section-copy"><p class="eyebrow">Our medical team</p><h2>Meet our healthcare professionals</h2><p>During your visit, Reception, clinicians and nurses each play a role. Reception helps you find the right department. Your clinician discusses your care with you, and the nursing team supports you during treatment or a hospital stay.</p></div>
    <figure class="team-photo"><div class="photo-frame">${photo('team', 'A doctor and nurses talking together at a hospital desk')}</div><figcaption>Illustrative healthcare team photograph</figcaption></figure>
  </div></section>
  <section class="section wrap"><div class="section-heading"><p class="eyebrow">Your visit</p><h2>What to expect</h2></div>
    <div class="service-grid visit-grid">
      <article><span aria-hidden="true">+</span><div><h3>Start at Reception</h3><p>Ask about registration, appointments and where to go next.</p></div></article>
      <article><span aria-hidden="true">+</span><div><h3>Discuss your care</h3><p>Bring your referral or previous test results if you have them, and ask your clinician about next steps.</p></div></article>
      <article><span aria-hidden="true">+</span><div><h3>Prepare for follow-up</h3><p>Ask when to collect any results, where to get your medicines and whether you need to return.</p></div></article>
      <article><span aria-hidden="true">+</span><div><h3>Find your way around</h3><p>Ask Reception where to go and whether assistance is available during your visit.</p></div></article>
      <article><span aria-hidden="true">+</span><div><h3>Get ready for a test</h3><p>Check with the laboratory whether you need to prepare before coming in.</p></div></article>
      <article><span aria-hidden="true">+</span><div><h3>Speak to the nursing team</h3><p>Ask your nurse what to expect during treatment and what to do when you go home.</p></div></article>
    </div>
  </section>
  <section class="section booking" id="appointment"><div class="wrap booking-grid">
    <div><p class="eyebrow">Appointments</p><h2>Book your appointment</h2><p>Contact Reception to arrange your consultation and confirm the date and time of your visit.</p><a class="text-link" href="#contact">Contact Reception <span aria-hidden="true">→</span></a></div>
    ${appointmentForm(today)}
  </div></section>
  ${portal ? `<section class="section tinted"><div class="wrap"><h2>Manage your healthcare with ease</h2><p>Sign in to use the hospital’s digital patient services.</p><a class="button" href="${escape(portal)}">Patient login</a></div></section>` : ''}
  ${contactSection(details)}
</main>
<footer class="site-footer"><div class="wrap">
  <div class="footer-grid">
    <div><a class="brand" href="#home">${brand}</a><p>${escape(description)}</p></div>
    <nav aria-label="Footer navigation"><h2>Quick links</h2>${links([['#about','About us'], ['#appointment','Appointments'], ['#contact','Contact'], ['/login','Staff sign in']])}</nav>
    <nav aria-label="Department links"><h2>Departments</h2>${links(departments.map(([key, title]) => ['#' + key, title]))}</nav>
    ${social.length || details.phone || details.email || details.address ? `<div class="footer-contact"><h2>Contact</h2>${details.phone ? `<a href="tel:${details.phone.replace(/[^+\d]/g, '')}">${escape(details.phone)}</a>` : ''}${details.email ? `<a href="mailto:${escape(details.email)}">${escape(details.email)}</a>` : ''}${details.address ? `<p>${escape(details.address)}</p>` : ''}${links(social)}</div>` : ''}
  </div>
  <div class="footer-bottom"><span>© ${today.slice(0, 4)} ${escape(name)}</span><div>${links([[privacy || '/privacy', 'Privacy Policy'], [terms || '/terms', 'Terms and Conditions'], ['/photo-credits', 'Photo credits']])}</div></div>
</div></footer>
</body>
</html>`;
}

function informationPage(title, content) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><link rel="icon" type="image/png" href="/assets/hospital/icon.png"><link rel="stylesheet" href="/assets/hospital.css"></head><body><main class="wrap section info-page"><a class="text-link" href="/">← Back to the hospital website</a><h1>${title}</h1>${content}</main></body></html>`;
}

export function publicHospitalRoutes(today) {
  const router = Router();
  router.get('/', (_req, res) => res.send(landingPage(publicDetails(), today())));
  router.get('/privacy', (_req, res) => {
    const { privacy } = publicDetails();
    if (privacy) return res.redirect(302, privacy);
    res.send(informationPage('Privacy Policy', '<p>The public appointment form does not send your details to the hospital. Please keep medical records and other sensitive information out of general enquiries.</p><p>Contact Reception to ask about the hospital’s privacy policy and how patient information is handled.</p>'));
  });
  router.get('/terms', (_req, res) => {
    const { terms } = publicDetails();
    if (terms) return res.redirect(302, terms);
    res.send(informationPage('Terms and Conditions', '<p>This website provides general information about finding hospital departments and preparing for a visit. Confirm availability and appointment times with Reception.</p>'));
  });
  router.get('/photo-credits', (_req, res) => res.send(informationPage('Photo credits', `<p>These illustrative photographs show healthcare settings and are used under the <a href="https://www.pexels.com/license/">Pexels licence</a>.</p><ul>${[
    [4266934, 'Consultation'], [8442619, 'Hospital corridor'], [9741531, 'Hospital exterior'],
    [5214997, 'Outpatient consultation'], [14267571, 'Inpatient room'], [33932453, 'Nursing'],
    [9574348, 'Laboratory'], [14797854, 'Pharmacy'], [4269274, 'Reception'], [6129159, 'Healthcare team'],
  ].map(([id, title]) => `<li><a href="https://www.pexels.com/photo/${id}/">${title}</a></li>`).join('')}</ul>`)));
  router.get('/robots.txt', (_req, res) => {
    const { origin } = publicDetails();
    res.type('text/plain').send('User-agent: *\nAllow: /$\nAllow: /assets/\nDisallow: /\n' + (origin ? `Sitemap: ${origin}/sitemap.xml\n` : ''));
  });
  router.get('/sitemap.xml', (_req, res) => {
    const { origin } = publicDetails();
    if (!origin) return res.sendStatus(404);
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${escape(origin)}/</loc></url></urlset>`);
  });
  return router;
}
