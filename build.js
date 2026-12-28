// Vercel runs this on every commit: books.json + goals.json -> dist/ (index, year pages, RSS feed).
import fs from 'node:fs';
import { yearOf, yearRange, today } from './calendar.js';

const MAIN_SITE = 'https://naas.work';
const SITE = 'https://books.naas.work';
const SECTIONS = [
  ['reading', 'Reading'],
  ['read', 'Read'],
  ['want', 'Want to read'],
  ['abandoned', 'Gave up'],
];

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const fmt = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const num = (n) => n.toLocaleString('en-GB');
const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
export const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
const by = (b) => (b.authors?.length ? ` by ${b.authors.join(', ')}` : '');

// Every read of every book (earlier reads + the current one).
// done = finished; a read counts for the reading year (Sep–Aug, see calendar.js) it was finished in.
export function reads(books) {
  const out = [];
  for (const b of books) {
    for (const r of b.earlier || []) out.push({ book: b, start: r.start, end: r.end, done: !!r.end });
    if (b.start || b.end) out.push({ book: b, start: b.start, end: b.end, done: b.status === 'read' && !!b.end, gaveUp: b.status === 'abandoned' });
  }
  return out;
}

export function bookHtml(b) {
  const title = b.note ? `<a href="${esc(b.note)}">${esc(b.title)}</a>` : esc(b.title);
  const meta = [b.genre, b.year, b.pages && `${num(b.pages)} pages`].filter(Boolean).map(esc).join(' · ');
  let when = '';
  if (b.status === 'abandoned') {
    if (b.end) when = `gave up ${fmt(b.end)}` + (b.start ? `, after ${days(b.start, b.end)} days` : '');
    else if (b.start) when = `started ${fmt(b.start)}`;
  } else if (b.start && b.end) when = `${fmt(b.start)} – ${fmt(b.end)} · ${days(b.start, b.end)} days`;
  else if (b.start) when = `since ${fmt(b.start)}`;
  else if (b.end) when = `finished ${fmt(b.end)}`;
  const before = (b.earlier || []).map((r) => (r.end || r.start).slice(0, 4));
  // data-* feed the search/filter script; the page works without it.
  const q = [b.title, ...(b.authors || [])].join(' ').toLowerCase();
  return `<li class="book" data-q="${esc(q)}" data-genre="${esc(b.genre)}">
  ${b.cover ? `<img src="/${esc(b.cover)}" alt="" width="80" height="120" loading="lazy">` : '<div class="nocover"></div>'}
  <div>
    <h3>${title}</h3>
    <p>${esc((b.authors || []).join(', '))}</p>
    ${meta ? `<p class="dim">${meta}</p>` : ''}
    ${when ? `<p class="dim">${esc(when)}</p>` : ''}
    ${before.length ? `<p class="dim">also read ${esc(before.join(', '))}</p>` : ''}
    ${b.rating ? `<p class="stars" role="img" aria-label="${b.rating} out of 5">${stars(b.rating)}</p>` : ''}
    ${b.status === 'abandoned' && b.reason ? `<p class="reason">${esc(b.reason)}</p>` : ''}
  </div>
</li>`;
}

function shell(title, body, { script = false } = {}) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="/style.css">
<link rel="alternate" type="application/rss+xml" title="Books" href="/feed.xml">
${script ? '<script src="/filter.js" defer></script>\n' : ''}</head>
<body>
${body}
<footer class="dim">My personal book tracker: what I'm reading, what I've read, what I want to read, and what I gave up on. More of me at <a href="${MAIN_SITE}">naas.work</a> · <a href="/feed.xml">RSS</a></footer>
</body>
</html>
`;
}

export function yearStats(books, year) {
  const all = reads(books);
  const done = all.filter((r) => r.done && yearOf(r.end) === year);
  const timed = done.filter((r) => r.start).map((r) => ({ ...r, days: days(r.start, r.end) }));
  const rated = done.filter((r) => r.book.rating);
  const genres = {};
  for (const r of done) if (r.book.genre) genres[r.book.genre] = (genres[r.book.genre] || 0) + 1;
  return {
    done,
    pages: done.reduce((n, r) => n + (r.book.pages || 0), 0),
    gaveUp: all.filter((r) => r.gaveUp && r.end && yearOf(r.end) === year).length,
    rating: rated.length ? rated.reduce((n, r) => n + r.book.rating, 0) / rated.length : null,
    avgDays: timed.length ? Math.round(timed.reduce((n, r) => n + r.days, 0) / timed.length) : null,
    fastest: timed.sort((a, b) => a.days - b.days)[0],
    longest: done.filter((r) => r.book.pages).sort((a, b) => b.book.pages - a.book.pages)[0],
    genres: Object.entries(genres).sort((a, b) => b[1] - a[1]).slice(0, 5),
  };
}

// Reading years (numbers, newest first) that have a finished read or a goal.
export function years(books, goals = {}) {
  const ys = new Set(reads(books).filter((r) => r.done).map((r) => yearOf(r.end)));
  for (const k of Object.keys(goals)) if (/^\d{1,3}$/.test(k)) ys.add(Number(k)); // ignores old calendar-year keys like "2026"
  return [...ys].sort((a, b) => b - a);
}

const countText = (count, goal) => goal
  ? `${count} of ${goal} books${count >= goal ? ' ✓' : ''}`
  : `${count} ${count === 1 ? 'book' : 'books'}`;
const bar = (count, goal) => `<progress value="${Math.min(count, goal)}" max="${goal}"></progress>`;
const goalHtml = (year, count, goal) => goal
  ? `<p class="goal"><label>Year ${year} goal: ${countText(count, goal)}${bar(count, goal)}</label></p>`
  : '';
const rangeText = (y) => yearRange(y).map(fmt).join(' – ');

export function pageHtml(books, goals = {}, thisYear = yearOf(today())) {
  const sorted = (s) => books.filter((b) => b.status === s)
    .sort((a, b) => (b.end || b.start || '').localeCompare(a.end || a.start || ''));
  const sections = SECTIONS.map(([s, name]) => {
    const list = sorted(s);
    return list.length ? `<section data-status="${s}"><h2>${name} <span class="dim">${list.length}</span></h2><ul>${list.map(bookHtml).join('')}</ul></section>` : '';
  }).join('\n');
  const genres = [...new Set(books.map((b) => b.genre).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const filter = books.length < 2 ? '' : `<form id="filter" role="search" hidden>
  <label>Search <input name="q" type="search" placeholder="title or author"></label>
  <label>Status <select name="status"><option value="">All</option>${SECTIONS.map(([s, n]) => `<option value="${s}">${n}</option>`).join('')}</select></label>
  ${genres.length ? `<label>Genre <select name="genre"><option value="">All</option>${genres.map((g) => `<option>${esc(g)}</option>`).join('')}</select></label>` : ''}
</form>
<p id="nomatch" class="dim" hidden>No books match.</p>`;
  const ys = years(books, goals);
  return shell('Books', `<header><h1>Books</h1></header>
${goalHtml(thisYear, yearStats(books, thisYear).done.length, goals[thisYear])}
${filter}
<main>
${sections || '<p class="dim">Nothing here yet.</p>'}
${ys.length ? `<section class="years"><h2>Year in books</h2><ul>${ys.map((y) => {
    const n = yearStats(books, y).done.length, g = goals[y];
    return `<li><label><a href="/year/${y}">Year ${y}</a> <span class="dim">${countText(n, g)} · ${rangeText(y)}</span>${g ? bar(n, g) : ''}</label></li>`;
  }).join('')}</ul></section>` : ''}
</main>`, { script: true });
}

export function yearHtml(books, year, goal) {
  const s = yearStats(books, year);
  const stats = [
    s.rating && `Average rating ${s.rating.toFixed(1)} ★`,
    s.avgDays && `About ${s.avgDays} days per book`,
    s.fastest && `Fastest: ${s.fastest.book.title} (${s.fastest.days} ${s.fastest.days === 1 ? 'day' : 'days'})`,
    s.longest && `Longest: ${s.longest.book.title} (${num(s.longest.book.pages)} pages)`,
    s.genres.length && `Top genres: ${s.genres.map(([g, n]) => `${g} ${n}`).join(' · ')}`,
    s.gaveUp && `Gave up on ${s.gaveUp}`,
  ].filter(Boolean);
  const list = [...s.done].sort((a, b) => b.end.localeCompare(a.end))
    .map((r) => bookHtml({ ...r.book, start: r.start, end: r.end, status: 'read' }));
  return shell(`Year ${year} in books`, `<header><h1>Year ${year} in books</h1><a href="/">all books</a></header>
<main>
<p class="dim">${rangeText(year)}</p>
<p class="big">${s.done.length} ${s.done.length === 1 ? 'book' : 'books'} · ${num(s.pages)} pages</p>
${goalHtml(year, s.done.length, goal)}
${stats.length ? `<ul class="stats">${stats.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
${list.length ? `<section><h2>Finished</h2><ul>${list.join('')}</ul></section>` : ''}
</main>`);
}

// RSS 2.0: started / finished / gave up, newest 50.
export function feedXml(books) {
  const items = [];
  for (const r of reads(books)) {
    const b = r.book;
    if (r.start) items.push({ date: r.start, kind: 'start', title: `Started reading: ${b.title}${by(b)}`, b, desc: '' });
    if (r.end && (r.done || r.gaveUp)) {
      const desc = [b.rating && r.done && stars(b.rating), r.start && `${days(r.start, r.end)} days`, r.gaveUp && b.reason].filter(Boolean).join(' · ');
      items.push({ date: r.end, kind: r.gaveUp ? 'gaveup' : 'end', title: `${r.gaveUp ? 'Gave up on' : 'Finished'}: ${b.title}${by(b)}`, b, desc });
    }
  }
  items.sort((a, b) => b.date.localeCompare(a.date));
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>Books</title>
<link>${SITE}/</link>
<description>What I'm reading, what I finished, and what I gave up on.</description>
<atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml"/>
${items.slice(0, 50).map((i) => `<item>
<title>${esc(i.title)}</title>
<link>${esc(i.b.note || `${SITE}/`)}</link>
<guid isPermaLink="false">${esc(`${i.b.id}-${i.kind}-${i.date}`)}</guid>
<pubDate>${new Date(i.date + 'T12:00:00Z').toUTCString()}</pubDate>
${i.desc ? `<description>${esc(i.desc)}</description>\n` : ''}</item>`).join('\n')}
</channel>
</rss>
`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const books = JSON.parse(fs.readFileSync('books.json', 'utf8'));
  const goals = fs.existsSync('goals.json') ? JSON.parse(fs.readFileSync('goals.json', 'utf8')) : {};
  fs.rmSync('dist', { recursive: true, force: true });
  fs.mkdirSync('dist/year', { recursive: true });
  // shortcut: "this year" (goal bar) is fixed at build time; after 1 Sep it updates on your next save.
  fs.writeFileSync('dist/index.html', pageHtml(books, goals));
  for (const y of years(books, goals)) fs.writeFileSync(`dist/year/${y}.html`, yearHtml(books, y, goals[y]));
  fs.writeFileSync('dist/feed.xml', feedXml(books));
  for (const f of ['style.css', 'admin.html', 'admin.js', 'filter.js', 'calendar.js']) fs.copyFileSync(f, `dist/${f}`);
  fs.cpSync('covers', 'dist/covers', { recursive: true });
  console.log(`built ${books.length} books, ${years(books, goals).length} year pages, feed`);
}
