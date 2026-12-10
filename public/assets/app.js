document.addEventListener('submit', event => {
  const confirmation = event.submitter?.dataset.confirm;
  if (confirmation && !window.confirm(confirmation)) event.preventDefault();
});

document.addEventListener('click', event => {
  if (event.target.closest('[data-print]')) window.print();
});

const registration = document.querySelector('[data-patient-registered]');
if (registration && typeof registration.showModal === 'function') {
  const field = registration.querySelector('[data-registered-number]');
  const copy = registration.querySelector('[data-copy-patient-number]');
  const status = registration.querySelector('[role="status"]');
  registration.showModal();
  document.querySelector('[data-registration-fallback]').hidden = true;
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      status.textContent = 'Patient number copied.';
      copy.textContent = 'Copied';
    } catch {
      field.focus();
      field.select();
      status.textContent = 'The number is selected. Copy it using your device.';
    }
  });
  registration.addEventListener('close', () => {
    const url = new URL(location.href);
    url.searchParams.delete('notice');
    history.replaceState(null, '', url);
  });
}

const invoiceBuilder = document.querySelector('[data-invoice-builder]');
if (invoiceBuilder) {
  const money = amount => 'TZS ' + (amount / 100n).toLocaleString('en-TZ') + '.' + String(amount % 100n).padStart(2, '0');
  const choices = [...invoiceBuilder.querySelectorAll('input[name="charges"]')];
  const selected = invoiceBuilder.querySelector('[data-invoice-total]');
  const all = invoiceBuilder.querySelector('[data-invoice-clinical]');
  function showInvoiceTotals() {
    let selectedTotal = BigInt(invoiceBuilder.dataset.baseTotal);
    let allTotal = BigInt(invoiceBuilder.dataset.clinicalTotal);
    for (const choice of choices) {
      if (!choice.checked) continue;
      const amount = BigInt(choice.dataset.amount);
      selectedTotal += amount;
      if (choice.value.startsWith('service:')) allTotal += amount;
    }
    selected.value = money(selectedTotal);
    all.value = money(allTotal);
  }
  invoiceBuilder.addEventListener('change', showInvoiceTotals);
  showInvoiceTotals();
}

const passwordToggle = document.querySelector('.sign-in-password-toggle');
if (passwordToggle) {
  const password = document.getElementById(passwordToggle.getAttribute('aria-controls'));
  passwordToggle.hidden = false;
  passwordToggle.addEventListener('click', () => {
    const show = password.type === 'password';
    password.type = show ? 'text' : 'password';
    passwordToggle.textContent = show ? 'Hide' : 'Show';
  });
}

for (const form of document.querySelectorAll('[data-lab-order]')) {
  const filter = form.querySelector('[data-test-filter]');
  const choices = [...form.querySelectorAll('[data-test-choice]')];
  const output = form.querySelector('[data-test-total]');
  form.addEventListener('change', () => {
    const total = choices.reduce((sum, choice) => {
      const input = choice.querySelector('input');
      return sum + (input.checked ? BigInt(input.dataset.priceMinor) : 0n);
    }, 0n);
    output.value = 'TZS ' + (total / 100n) + '.' + String(total % 100n).padStart(2, '0');
  });
  filter.addEventListener('input', () => {
    const query = filter.value.trim().toLowerCase();
    for (const choice of choices) {
      choice.hidden = !choice.querySelector('input').checked && !choice.textContent.toLowerCase().includes(query);
    }
  });
}

for (const form of document.querySelectorAll('[data-prescription-price]')) {
  const medicine = form.elements.medicineId;
  const quantity = form.elements.quantity;
  const output = form.querySelector('[data-medicine-subtotal]');
  const stock = form.querySelector('[data-medicine-availability]');
  function updatePrescription() {
    const option = medicine.selectedOptions[0];
    const price = BigInt(option?.dataset.priceMinor || 0);
    const amount = /^\d{1,7}$/.test(quantity.value) ? price * BigInt(quantity.value) : 0n;
    output.value = 'TZS ' + (amount / 100n) + '.' + String(amount % 100n).padStart(2, '0');
    if (stock) {
      const available = Number(option?.dataset.available || 0);
      stock.textContent = !option?.value ? 'Select a medicine to check stock.'
        : available === 0 ? 'Out of stock. Pharmacy cannot confirm this medicine until stock is available.'
        : Number(quantity.value) > available ? available + ' of ' + quantity.value + ' requested units available.'
        : available + ' units available for Pharmacy to confirm.';
    }
  }
  form.addEventListener('input', updatePrescription);
  updatePrescription();
  form.querySelector('[data-medicine-search]').addEventListener('input', event => {
    const query = event.target.value.trim().toLowerCase();
    for (const item of medicine.options) {
      item.hidden = Boolean(item.value) && !item.selected &&
        !(item.textContent + ' ' + item.dataset.search).toLowerCase().includes(query);
    }
  });
}

const staffMenu = document.querySelector('#staff-menu');
if (staffMenu) {
  const triggers = [...document.querySelectorAll('[aria-controls="staff-menu"]')];
  const sidebar = document.querySelector('.dashboard-sidebar');
  const drawerLinks = staffMenu.querySelector('[data-staff-drawer]');
  const navigation = drawerLinks.querySelector('nav');
  const desktop = window.matchMedia('(min-width: 768px)');
  let opener;

  function placeNavigation() {
    if (sidebar && navigation) {
      const destination = desktop.matches && !staffMenu.open ? sidebar : drawerLinks;
      if (navigation.parentElement !== destination) destination.append(navigation);
    }
  }

  for (const trigger of triggers) {
    trigger.addEventListener('click', () => {
      opener = trigger;
      if (sidebar && navigation) drawerLinks.append(navigation);
      staffMenu.showModal();
      for (const button of triggers) button.setAttribute('aria-expanded', 'true');
    });
  }
  staffMenu.addEventListener('click', event => {
    if (event.target.closest('a[href]')) staffMenu.close();
    if (event.target === staffMenu && event.clientX < staffMenu.getBoundingClientRect().left) staffMenu.close();
  });
  staffMenu.addEventListener('close', () => {
    placeNavigation();
    for (const button of triggers) button.setAttribute('aria-expanded', 'false');
    (opener?.getClientRects().length ? opener : triggers[0]).focus();
  });
  desktop.addEventListener('change', placeNavigation);
  placeNavigation();
}
