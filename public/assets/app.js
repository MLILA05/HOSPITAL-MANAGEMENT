document.addEventListener('submit', event => {
  const confirmation = event.submitter?.dataset.confirm;
  if (confirmation && !window.confirm(confirmation)) event.preventDefault();
});
