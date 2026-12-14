// Keep the full native select available without JavaScript.
for (const input of document.querySelectorAll('[data-filter]')) {
  const select = document.getElementById(input.dataset.filter);
  const options = Array.from(select.options);
  const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  input.addEventListener('input', () => {
    const query = fold(input.value.trim());
    const selected = select.value;
    const matches = options.filter(option => fold(option.textContent).includes(query));
    select.replaceChildren(...matches);
    select.value = matches.find(option => option.value === selected)?.value ?? matches[0]?.value ?? '';
    if (!matches.length) select.add(new Option('No matches', ''));
  });
}
