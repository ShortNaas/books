// Public page search + filter. Progressive: without JS the full list still shows.
const form = document.getElementById('filter');
if (form) {
  form.hidden = false;
  const apply = () => {
    const q = form.elements.q.value.trim().toLowerCase();
    const status = form.elements.status.value;
    const genre = form.elements.genre?.value || '';
    let any = false;
    for (const section of document.querySelectorAll('section[data-status]')) {
      let shown = 0;
      for (const li of section.querySelectorAll('li.book')) {
        li.hidden = !(li.dataset.q.includes(q) && (!genre || li.dataset.genre === genre));
        if (!li.hidden) shown++;
      }
      section.hidden = !shown || (status && section.dataset.status !== status);
      any ||= !section.hidden;
    }
    document.getElementById('nomatch').hidden = any;
  };
  form.addEventListener('input', apply);
  form.addEventListener('submit', (e) => e.preventDefault());
}
