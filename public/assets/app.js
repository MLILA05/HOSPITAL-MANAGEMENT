document.addEventListener('submit', event => {
  const confirmation = event.submitter?.dataset.confirm;
  if (confirmation && !window.confirm(confirmation)) event.preventDefault();
});

document.addEventListener('click', event => {
  if (event.target.closest('[data-print]')) window.print();
});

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
  form.addEventListener('input', () => {
    const price = BigInt(medicine.selectedOptions[0]?.dataset.priceMinor || 0);
    const amount = /^\d{1,7}$/.test(quantity.value) ? price * BigInt(quantity.value) : 0n;
    output.value = 'TZS ' + (amount / 100n) + '.' + String(amount % 100n).padStart(2, '0');
  });
  form.querySelector('[data-medicine-search]').addEventListener('input', event => {
    const query = event.target.value.trim().toLowerCase();
    for (const item of medicine.options) {
      item.hidden = Boolean(item.value) && !item.selected &&
        !(item.textContent + ' ' + item.dataset.search).toLowerCase().includes(query);
    }
  });
}
