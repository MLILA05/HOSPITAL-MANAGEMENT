document.addEventListener('submit', event => {
  const confirmation = event.submitter?.dataset.confirm;
  if (confirmation && !window.confirm(confirmation)) event.preventDefault();
});

document.addEventListener('click', event => {
  if (event.target.closest('[data-print]')) window.print();
});
