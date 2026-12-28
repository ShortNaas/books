// Vercel runs this on every commit: books.json -> dist/index.html (plain HTML, no JavaScript).
import fs from 'node:fs';

const MAIN_SITE = 'https://naas.work';
const SECTIONS = [
  ['reading', 'Reading'],
  ['read', 'Read'],
  ['want', 'Want to read'],
  ['abandoned', 'Gave up'],
];

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const fmt = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;

export function bookHtml(b) {
  const title = b.note ? `<a href="${esc(b.note)}">${esc(b.title)}</a>` : esc(b.title);
  const meta = [b.genre, b.year, b.pages && `${b.pages} pages`].filter(Boolean).map(esc).join(' · ');
  let when = '';
  if (b.start && b.end) when = `${fmt(b.start)} – ${fmt(b.end)} · ${days(b.start, b.end)} days`;
  else if (b.start) when = `since ${fmt(b.start)}`;
  else if (b.end) when = `finished ${fmt(b.end)}`;
  return `<li class="book">
  ${b.cover ? `<img src="/${esc(b.cover)}" alt="" width="80" height="120" loading="lazy">` : '<div class="nocover"></div>'}
  <div>
    <h3>${title}</h3>
    <p>${esc((b.authors || []).join(', '))}</p>
    ${meta ? `<p class="dim">${meta}</p>` : ''}
    ${when ? `<p class="dim">${esc(when)}</p>` : ''}
    ${b.rating ? `<p class="stars" role="img" aria-label="${b.rating} out of 5">${'★'.repeat(b.rating)}${'☆'.repeat(5 - b.rating)}</p>` : ''}
    ${b.status === 'abandoned' && b.reason ? `<p class="reason">${esc(b.reason)}</p>` : ''}
  </div>
</li>`;
}

export function pageHtml(books) {
  const sorted = (s) => books.filter((b) => b.status === s)
    .sort((a, b) => (b.end || b.start || '').localeCompare(a.end || a.start || ''));
  const sections = SECTIONS.map(([s, name]) => {
    const list = sorted(s);
    return list.length ? `<section><h2>${name} <span class="dim">${list.length}</span></h2><ul>${list.map(bookHtml).join('')}</ul></section>` : '';
  }).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Books</title>
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header><h1>Books</h1><a href="${MAIN_SITE}">naas.work</a></header>
<main>
${sections || '<p class="dim">Nothing here yet.</p>'}
</main>
</body>
</html>
`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const books = JSON.parse(fs.readFileSync('books.json', 'utf8'));
  fs.rmSync('dist', { recursive: true, force: true });
  fs.mkdirSync('dist');
  fs.writeFileSync('dist/index.html', pageHtml(books));
  for (const f of ['style.css', 'admin.html', 'admin.js']) fs.copyFileSync(f, `dist/${f}`);
  fs.cpSync('covers', 'dist/covers', { recursive: true });
  console.log(`built ${books.length} books`);
}
