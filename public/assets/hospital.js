const toggle = document.querySelector('.menu-button');
const drawer = document.querySelector('#mobile-navigation');
const desktop = matchMedia('(min-width: 63.001rem)');

toggle.hidden = false;
toggle.addEventListener('click', () => {
  drawer.showModal();
  toggle.setAttribute('aria-expanded', 'true');
});
drawer.querySelector('[data-close-menu]').addEventListener('click', () => drawer.close());
drawer.addEventListener('close', () => toggle.setAttribute('aria-expanded', 'false'));
drawer.addEventListener('click', event => {
  const target = event.target.closest('a');
  if (target) drawer.close();
});
desktop.addEventListener('change', event => {
  if (event.matches && drawer.open) drawer.close();
});

const form = document.querySelector('#appointment-form');
form.addEventListener('submit', event => event.preventDefault());
for (const link of document.querySelectorAll('[data-department]')) {
  link.addEventListener('click', () => {
    form.querySelector('select').value = link.dataset.department;
  });
}

const contact = document.querySelector('.contact-form');
if (contact) {
  const email = document.querySelector('[data-contact-email]');
  const subject = contact.querySelector('input');
  const message = contact.querySelector('textarea');
  contact.addEventListener('submit', event => {
    event.preventDefault();
    location.href = email.href + '?subject=' + encodeURIComponent(subject.value.trim())
      + '&body=' + encodeURIComponent(message.value.trim());
  });
  contact.hidden = false;
}
