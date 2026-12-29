// node test.js — self-check: crypto, validation, escaping, and the login + save flows against a fake GitHub.
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { totp, checkTotp, base32Encode, hashPassword, checkPassword, makeSession, checkSession } from './lib/auth.js';
import { cleanBook } from './lib/books.js';
import { pageHtml, days, yearStats, yearHtml, feedXml, years } from './build.js';
import { yearOf, yearRange } from './calendar.js';

// Reading year runs 1 Sep – 31 Aug; Year 25 = Sep 2026 – Aug 2027.
assert.deepEqual(['2026-09-01', '2027-08-31', '2026-08-31', '2027-01-15'].map(yearOf), [25, 25, 24, 25]);
assert.deepEqual(yearRange(25), ['2026-09-01', '2027-08-31']);
import { cleanSubjects } from './api/search.js';

// TOTP: RFC 6238 SHA-1 test vectors (secret "12345678901234567890").
const rfc = base32Encode(Buffer.from('12345678901234567890'));
assert.equal(totp(rfc, 59_000, 8), '94287082');
assert.equal(totp(rfc, 1111111109_000, 8), '07081804');
assert.equal(totp(rfc, 1111111109_000), '081804');
assert.ok(checkTotp(totp(rfc, 1e12 - 30000), rfc, 1e12), 'previous step accepted');
assert.ok(!checkTotp(totp(rfc, 1e12 - 90000), rfc, 1e12), 'old code rejected');
assert.ok(!checkTotp('12345', rfc) && !checkTotp(undefined, rfc));

// Password hash.
const h = await hashPassword('correct horse');
assert.ok(await checkPassword('correct horse', h));
assert.ok(!(await checkPassword('wrong', h)));
assert.ok(!(await checkPassword('x', 'garbage')));

// Session: valid for 25h, then dead; forged/other-secret cookies rejected.
const s = makeSession('secret', 0);
assert.ok(checkSession(s, 'secret', 25 * 3600 * 1000 - 1));
assert.ok(!checkSession(s, 'secret', 25 * 3600 * 1000));
assert.ok(!checkSession(s, 'other', 1));
assert.ok(!checkSession(`${Date.now() + 1e9}.${s.split('.')[1]}`, 'secret'), 'extended expiry rejected');

// Validation.
const b = cleanBook({ title: ' Dune ', authors: 'Frank Herbert, ', status: 'hacked', rating: 9, note: 'javascript:alert(1)', start: 'nope', pages: '412' });
assert.deepEqual([b.title, b.authors, b.status, b.rating, b.note, b.start, b.pages], ['Dune', ['Frank Herbert'], 'want', null, '', '', 412]);
assert.throws(() => cleanBook({ title: '  ' }));
assert.equal(cleanBook({ title: 'x' }, { id: 'keep', cover: 'covers/1.jpg' }).id, 'keep');

// Public page escapes everything and computes days.
const html = pageHtml([{ ...b, title: '<script>x</script>', status: 'abandoned', reason: '"boring"', start: '2026-01-01', end: '2026-01-10' }]);
assert.ok(!html.includes('<script>x') && html.includes('&#60;script&#62;') && html.includes('&#34;boring&#34;'));
assert.ok(html.includes('gave up 10 Jan 2026, after 10 days') && html.includes('Gave up'));
assert.ok(html.includes('href="https://naas.work"') && !html.includes('id="filter"'), 'footer link; no filter for 1 book');
const two = pageHtml([{ ...b, genre: 'Dystopian' }, { ...b, title: 'Other', genre: '<b>' }]);
assert.ok(two.includes('id="filter"') && two.includes('<option>Dystopian</option>') && two.includes('<option>&#60;b&#62;</option>'));
assert.ok(two.includes('data-q="dune frank herbert"') && two.includes('data-status="want"'));

// Open Library subject cleanup.
assert.deepEqual(cleanSubjects(['Fiction', 'Dystopian fiction', 'dystopian fiction', 'nyt:x=1', 'Large type books', 'Fiction, science fiction, general', 'Misogyny']),
  ['Dystopian fiction', 'Misogyny']);
assert.equal(days('2026-03-01', '2026-03-01'), 1);

// Re-reads: cleaned, sorted, empty rows dropped.
const rr = cleanBook({ title: 'Earthsea', earlier: [{ start: '2020-01-01', end: '2020-02-01' }, { start: '', end: '' }, { start: '2010-05-01', end: 'bad' }, 'junk'] });
assert.deepEqual(rr.earlier, [{ start: '2010-05-01', end: '' }, { start: '2020-01-01', end: '2020-02-01' }]);

// Year in books: re-reads count again, gave-up counted separately, unfinished reads ignored.
const lib = [
  { id: '1', title: 'A', authors: ['X'], pages: 100, rating: 4, genre: 'Sci-fi', status: 'read', start: '2026-01-01', end: '2026-01-03', earlier: [{ start: '2025-03-01', end: '2025-03-20' }, { start: '2026-05-01', end: '2026-05-10' }] },
  { id: '2', title: 'B', authors: [], pages: 900, rating: 2, genre: 'Fantasy', status: 'read', start: '', end: '2026-07-01', earlier: [] },
  { id: '3', title: 'C', authors: [], pages: 300, status: 'abandoned', start: '2026-02-01', end: '2026-02-11', reason: 'meh', earlier: [] },
  { id: '4', title: 'D', authors: [], status: 'reading', start: '2026-12-01', end: '', earlier: [] },
];
// All 2026-Jan..Aug dates below fall in Year 24; 2025-03-20 is Year 23.
const y = yearStats(lib, 24);
assert.equal(y.done.length, 3, 'A twice + B');
assert.equal(y.pages, 1100);
assert.equal(y.gaveUp, 1);
assert.equal(y.fastest.days, 3);
assert.equal(y.longest.book.title, 'B');
assert.equal(y.rating.toFixed(2), '3.33');
assert.deepEqual(y.genres, [['Sci-fi', 2], ['Fantasy', 1]]);
assert.equal(yearStats(lib, 23).done.length, 1);
assert.deepEqual(years(lib, { 22: 10, 2026: 5 }), [24, 23, 22], 'old calendar-year goal keys ignored');
const yh = yearHtml(lib, 24, 5);
assert.ok(yh.includes('3 books · 1,100 pages') && yh.includes('Year 24 goal: 3 of 5 books') && yh.includes('Fastest: A (3 days)'));
assert.ok(yh.includes('Year 24 in books') && yh.includes('1 Sept 2025 – 31 Aug 2026'));
const main = pageHtml(lib, { 24: 2, 23: 4 }, 24);
assert.ok(main.includes('Year 24 goal: 3 of 2 books ✓'), 'current goal on top');
assert.ok(main.includes('href="/year/23">Year 23</a> <span class="dim">1 of 4 books') && main.includes('max="4"'), 'previous year goal + bar listed');
assert.ok(pageHtml(lib, {}, 24).includes('also read 2025, 2026'));

// RSS: well-formed items, newest first, escaped.
const feed = feedXml([...lib, { id: '5', title: 'Q&A <x>', authors: [], status: 'read', start: '', end: '2026-12-20', rating: 5, earlier: [] }]);
const titles = [...feed.matchAll(/<item>\n<title>(.*?)<\/title>/g)].map((m) => m[1]);
assert.equal(titles[0], 'Finished: Q&#38;A &#60;x&#62;');
assert.equal(titles[1], 'Started reading: D');
assert.ok(titles.includes('Gave up on: C') && titles.includes('Finished: A by X'));
assert.equal(titles.length, 11, 'A: 3 starts + 3 finishes, B: 1, C: start + gave up, D: start, Q: 1');

// --- Handlers with fake req/res.
function call(handler, { method = 'GET', url = '/', body, cookie = '', origin = 'https://books.test' } = {}) {
  const req = Readable.from(body ? [JSON.stringify(body)] : []);
  Object.assign(req, { method, url, headers: { host: 'books.test', origin, cookie } });
  return new Promise((done) => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; },
      end(data) { done({ status: this.statusCode, headers: this.headers, body: JSON.parse(data) }); } };
    handler(req, res);
  });
}

const secret = 'base32secretbase32secret'.toUpperCase().replace(/[^A-Z2-7]/g, '');
Object.assign(process.env, { PASSWORD_HASH: h, TOTP_SECRET: secret, SESSION_SECRET: 'sess', GITHUB_TOKEN: 't', GITHUB_REPO: 'me/books' });
const login = (await import('./api/login.js')).default;

let r = await call(login, { method: 'POST', body: { password: 'correct horse', code: '000000' } });
assert.equal(r.status, 401);
r = await call(login, { method: 'POST', body: { password: 'correct horse', code: totp(secret) }, origin: 'https://evil.test' });
assert.equal(r.status, 403);
r = await call(login, { method: 'POST', body: { password: 'correct horse', code: totp(secret) } });
assert.equal(r.status, 200);
const cookie = r.headers['Set-Cookie'].split(';')[0];
assert.match(r.headers['Set-Cookie'], /^__Host-session=.*Max-Age=90000; HttpOnly; Secure; SameSite=Strict$/);

// Fake GitHub + Open Library.
let stored = [{ id: 'a', title: 'Old', authors: [], cover: 'covers/7.jpg', status: 'read' }];
const calls = [];
let goals = null; // no goals.json yet
globalThis.fetch = async (url, opts = {}) => {
  calls.push(`${opts.method || 'GET'} ${url.replace('https://api.github.com/repos/me/books', '')}`);
  const json = (d, status = 200) => ({ ok: status < 300, status, json: async () => d, headers: new Headers({ 'content-type': 'application/json' }) });
  if (url.includes('covers.openlibrary.org')) return { ok: true, headers: new Headers({ 'content-type': 'image/jpeg' }), arrayBuffer: async () => new ArrayBuffer(10) };
  if (url.endsWith('/git/ref/heads/main')) return globalThis.missing ? json({}, 404) : json({ object: { sha: 'head1' } });
  if (url.includes('/contents/books.json')) return json(stored);
  if (url.includes('/contents/goals.json')) return goals ? json(goals) : json({}, 404);
  if (url.endsWith('/git/commits/head1')) return json({ tree: { sha: 'tree1' } });
  if (url.endsWith('/git/blobs')) return json({ sha: 'blob1' });
  if (url.endsWith('/git/trees')) { const t = JSON.parse(opts.body).tree; for (const e of t) { if (e.path === 'books.json') stored = JSON.parse(e.content); if (e.path === 'goals.json') goals = JSON.parse(e.content); } calls.push(t.map((e) => `${e.path}:${e.sha === null ? 'del' : 'add'}`).join(',')); return json({ sha: 'tree2' }); }
  if (url.endsWith('/git/commits')) return json({ sha: 'commit2' });
  if (url.endsWith('/git/refs/heads/main')) return json({}, globalThis.conflict ? 422 : 200);
  throw new Error('unexpected fetch ' + url);
};

const books = (await import('./api/books.js')).default;
assert.equal((await call(books, {})).status, 401, 'no cookie, no access');
assert.equal((await call(books, { method: 'POST', cookie, origin: 'https://evil.test', body: { title: 'x' } })).status, 403);

r = await call(books, { method: 'POST', cookie, body: { title: 'Dune', authors: 'Frank Herbert', coverId: 123, status: 'reading' } });
assert.equal(r.status, 200);
assert.equal(stored.length, 2);
assert.equal(stored[1].cover, 'covers/123.jpg');
assert.ok(calls.includes('books.json:add,covers/123.jpg:add'), 'one commit with data + cover');

r = await call(books, { method: 'DELETE', url: '/api/books?id=a', cookie });
assert.equal(r.status, 200);
assert.deepEqual(stored.map((x) => x.title), ['Dune']);
assert.ok(calls.includes('books.json:add,covers/7.jpg:del'), 'orphan cover removed');

// Own cover upload: must be a real JPEG; replaces (and deletes) the old cover in the same commit.
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]).toString('base64');
const dune = stored[0];
r = await call(books, { method: 'POST', cookie, body: { ...dune, coverUpload: jpeg } });
assert.equal(r.status, 200);
assert.match(stored[0].cover, /^covers\/u-[0-9a-f-]{36}\.jpg$/);
assert.ok(calls.includes(`books.json:add,${stored[0].cover}:add,covers/123.jpg:del`), 'upload + old cover deleted in one commit');
r = await call(books, { method: 'POST', cookie, body: { ...dune, coverUpload: Buffer.from('<svg onload=alert(1)>'.repeat(10)).toString('base64') } });
assert.deepEqual([r.status, r.body.error], [400, 'cover must be a JPEG under 1 MB']);
assert.equal((await call(books, { method: 'POST', cookie, body: { title: 'x', coverId: '../etc' } })).status, 400);

globalThis.conflict = true;
r = await call(books, { method: 'POST', cookie, body: { title: 'Race' } });
assert.equal(r.status, 409, 'concurrent edit refused, not overwritten');

globalThis.missing = true;
r = await call(books, { cookie });
assert.equal(r.status, 500);
assert.match(r.body.error, /^GitHub repo, branch or books.json not found/, 'GET names the real cause');
r = await call(books, { method: 'POST', cookie, body: { title: 'x' } });
assert.match(r.body.error, /Nothing was changed\.$/);

// Goals: missing goals.json reads as {}, set + remove, validation.
const goalsApi = (await import('./api/goals.js')).default;
globalThis.missing = false; globalThis.conflict = false;
r = await call(goalsApi, { cookie });
assert.deepEqual(r.body, {});
goals = { 2026: 12 }; // old calendar-year key gets cleaned up on save
r = await call(goalsApi, { method: 'POST', cookie, body: { year: '25', goal: '20' } });
assert.deepEqual([r.status, goals], [200, { 25: 20 }]);
assert.equal((await call(goalsApi, { method: 'POST', cookie, body: { year: '2026', goal: 5 } })).status, 400);
r = await call(goalsApi, { method: 'POST', cookie, body: { year: '25', goal: '0' } });
assert.deepEqual(goals, {});
assert.equal((await call(goalsApi, { method: 'POST', cookie, body: { year: 'x', goal: 5 } })).status, 400);
assert.equal((await call(goalsApi, { method: 'POST', cookie, origin: 'https://evil.test', body: { year: 25, goal: 5 } })).status, 403);

console.log('all checks passed');
