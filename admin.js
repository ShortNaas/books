import { yearOf, yearRange, today } from '/calendar.js';

// Dashboard. Builds DOM with textContent only (never innerHTML), so book data can't inject markup.
const $ = (s) => document.querySelector(s);
const msg = (t) => ($('#msg').textContent = t);
let books = [];
let goals = {};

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
}

// --- Genres: yours are remembered (most used first); Open Library subjects are offered as extra suggestions.
const clean = (g) => g.toLowerCase().replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const noFiction = (g) => clean(clean(g).replace(/\bfiction\b/g, ''));

function myGenres() {
  const count = {};
  for (const b of books) if (b.genre) count[b.genre] = (count[b.genre] || 0) + 1;
  return Object.keys(count).sort((a, b) => count[b] - count[a] || a.localeCompare(b));
}

// "Dystopian" matches subjects "Dystopian fiction" / "Fiction, dystopian"; "Science fiction" does not match "Science".
function guessGenre(subjects) {
  return myGenres().find((g) => subjects.some((s) => clean(g) === clean(s) || clean(g) === noFiction(s)));
}

function genreOptions(subjects = []) {
  const mine = myGenres();
  const known = new Set(mine.map(clean));
  const extra = subjects.filter((s) => !known.has(clean(s)));
  $('#genres').replaceChildren(...[...mine, ...extra].map((g) => el('option', { value: g })));
}

function openForm(b = {}) {
  const f = $('#edit');
  f.reset();
  f.elements.id.value = f.elements.coverId.value = ''; // reset() doesn't clear hidden inputs
  for (const [k, v] of Object.entries(b)) if (f.elements[k] && v != null) f.elements[k].value = Array.isArray(v) ? v.join(', ') : v;
  $('#earlier').replaceChildren(...(b.earlier || []).map(earlierRow));
  showCover(b.cover ? `/${b.cover}` : b.coverId ? `https://covers.openlibrary.org/b/id/${b.coverId}-M.jpg` : '');
  $('#read-again').hidden = !b.id;
  genreOptions(b.subjects);
  if (!b.genre && b.subjects) f.elements.genre.value = guessGenre(b.subjects) || '';
  $('#edit-title').textContent = b.id ? 'Edit book' : 'New book';
  $('#delete').hidden = !b.id;
  f.hidden = false;
  toggleReason();
  f.elements.title.focus();
}

// --- Cover: preview, and your own image shrunk to 400px JPEG in the browser (also strips photo metadata like GPS).
function showCover(src) {
  const img = $('#cover-preview');
  img.hidden = !src;
  if (src) img.src = src; else img.removeAttribute('src');
}

$('#cover-file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) showCover(URL.createObjectURL(file));
});

async function shrinkCover(file) {
  let img;
  try { img = await createImageBitmap(file); } catch { throw new Error("Couldn't read that image, try a JPEG or PNG"); }
  const w = Math.min(400, img.width), h = Math.round((img.height * w) / img.width);
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);
  const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
  const dataUrl = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
  return dataUrl.split(',')[1];
}

// --- Re-reads: each earlier read is a row of two unnamed date inputs (kept out of FormData, collected on save).
function earlierRow(r = {}) {
  const li = el('li', { className: 'row' },
    el('label', { textContent: 'Started' }, el('input', { type: 'date', value: r.start || '', className: 'e-start' })),
    el('label', { textContent: 'Finished' }, el('input', { type: 'date', value: r.end || '', className: 'e-end' })),
    el('button', { type: 'button', textContent: 'Remove' }));
  li.querySelector('button').addEventListener('click', () => li.remove());
  return li;
}

const earlierReads = () => [...$('#earlier').children].map((li) =>
  ({ start: li.querySelector('.e-start').value, end: li.querySelector('.e-end').value }));

$('#add-earlier').addEventListener('click', () => $('#earlier').append(earlierRow()));

// Moves the current read into "earlier" and starts a new one today; nothing is saved until you press Save.
$('#read-again').addEventListener('click', () => {
  const f = $('#edit').elements;
  if (f.start.value || f.end.value) $('#earlier').append(earlierRow({ start: f.start.value, end: f.end.value }));
  f.start.value = today();
  f.end.value = '';
  f.status.value = 'reading';
  toggleReason();
  msg('New read started today. Press Save to keep it.');
});

// --- Yearly reading goal.
function showGoal() {
  const f = $('#goal').elements;
  f.goal.value = goals[f.year.value] || '';
  const y = Number(f.year.value);
  $('#goal-range').textContent = y >= 1 && y <= 999 ? yearRange(y).join(' to ') : '';
}
$('#goal').elements.year.addEventListener('input', showGoal);
$('#goal').addEventListener('submit', async (e) => {
  e.preventDefault();
  msg('Saving goal…');
  try {
    goals = await api('/api/goals', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
    msg('Goal saved. Live on the site in about 30 seconds.');
  } catch (err) { msg(err.message); }
});

const toggleReason = () => ($('#reason-field').hidden = $('#edit').elements.status.value !== 'abandoned');

async function load() {
  try {
    [books, goals] = await Promise.all([api('/api/books'), api('/api/goals')]);
    $('#goal').elements.year.value = yearOf(today());
    showGoal();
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
    const file = $('#cover-file').files[0];
    const coverUpload = file ? await shrinkCover(file) : undefined;
    books = await api('/api/books', { method: 'POST', body: JSON.stringify({ ...Object.fromEntries(new FormData(e.target)), earlier: earlierReads(), coverUpload }) });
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
