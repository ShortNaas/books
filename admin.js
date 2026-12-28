// Dashboard. Builds DOM with textContent only (never innerHTML), so book data can't inject markup.
const $ = (s) => document.querySelector(s);
const msg = (t) => ($('#msg').textContent = t);
let books = [];

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k != null));
  return n;
}

async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json' } });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/api/login') showLogin();
  if (!r.ok) throw Object.assign(new Error(data.error || `error ${r.status}`), { status: r.status });
  return data;
}

function showLogin() {
  $('#app').hidden = true;
  $('#login').hidden = false;
}

// One list row, used for both search results and the library.
function row(b, coverSrc, onPick) {
  const li = el('li', { className: 'book pick', tabIndex: 0 },
    coverSrc ? el('img', { src: coverSrc, alt: '', width: 40, height: 60 }) : el('div', { className: 'nocover' }),
    el('div', {},
      el('h3', { textContent: b.title }),
      el('p', { className: 'dim', textContent: [b.authors.join(', '), b.year].filter(Boolean).join(' · ') })));
  li.addEventListener('click', onPick);
  li.addEventListener('keydown', (e) => e.key === 'Enter' && onPick());
  return li;
}

function renderLibrary() {
  const groups = { reading: 'Reading', want: 'Want to read', read: 'Read', abandoned: 'Gave up' };
  $('#library').replaceChildren(...Object.entries(groups).map(([s, name]) => {
    const list = books.filter((b) => b.status === s);
    return el('section', {}, el('h2', { textContent: `${name} (${list.length})` }),
      el('ul', {}, ...list.map((b) => row(b, b.cover && `/${b.cover}`, () => openForm(b)))));
  }));
  const genres = [...new Set(books.map((b) => b.genre).filter(Boolean))].sort();
  $('#genres').replaceChildren(...genres.map((g) => el('option', { value: g })));
}

function openForm(b = {}) {
  const f = $('#edit');
  f.reset();
  f.elements.id.value = f.elements.coverId.value = ''; // reset() doesn't clear hidden inputs
  for (const [k, v] of Object.entries(b)) if (f.elements[k] && v != null) f.elements[k].value = Array.isArray(v) ? v.join(', ') : v;
  $('#edit-title').textContent = b.id ? 'Edit book' : 'New book';
  $('#delete').hidden = !b.id;
  f.hidden = false;
  toggleReason();
  f.elements.title.focus();
}

const toggleReason = () => ($('#reason-field').hidden = $('#edit').elements.status.value !== 'abandoned');

async function load() {
  try {
    books = await api('/api/books');
    $('#login').hidden = true;
    $('#app').hidden = false;
    renderLibrary();
  } catch (e) {
    if (e.status === 401) return; // not logged in: api() already showed the login form
    $('#login').hidden = true; // logged in, but loading failed: say why
    msg(e.message);
  }
}

$('#login').addEventListener('submit', async (e) => {
  e.preventDefault();
  msg('Checking…');
  try {
    await api('/api/login', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
    e.target.reset();
    msg('');
    load();
  } catch (err) { msg(err.message); }
});

$('#logout').addEventListener('click', async () => {
  await api('/api/login', { method: 'DELETE' }).catch(() => {});
  showLogin();
  msg('Logged out.');
});

$('#search').addEventListener('submit', async (e) => {
  e.preventDefault();
  msg('Searching…');
  try {
    const found = await api(`/api/search?q=${encodeURIComponent(e.target.elements.q.value)}`);
    msg(found.length ? 'Pick one:' : 'Nothing found. Try other words or add it manually.');
    $('#results').replaceChildren(...found.map((r) =>
      row(r, r.coverId && `https://covers.openlibrary.org/b/id/${r.coverId}-S.jpg`, () => {
        $('#results').replaceChildren();
        msg('');
        openForm(r);
      })));
  } catch (err) { msg(err.message); }
});

$('#manual').addEventListener('click', () => openForm());
$('#cancel').addEventListener('click', () => ($('#edit').hidden = true));
$('#edit').elements.status.addEventListener('change', toggleReason);

$('#edit').addEventListener('submit', async (e) => {
  e.preventDefault();
  msg('Saving…');
  try {
    books = await api('/api/books', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
    e.target.hidden = true;
    renderLibrary();
    msg('Saved. Live on the site in about 30 seconds.');
  } catch (err) { msg(err.message); }
});

$('#delete').addEventListener('click', async () => {
  const f = $('#edit');
  if (!confirm(`Delete "${f.elements.title.value}"?`)) return;
  msg('Deleting…');
  try {
    books = await api(`/api/books?id=${encodeURIComponent(f.elements.id.value)}`, { method: 'DELETE' });
    f.hidden = true;
    renderLibrary();
    msg('Deleted.');
  } catch (err) { msg(err.message); }
});

load();
