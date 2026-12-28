// node test.js — self-check: crypto, validation, escaping, and the login + save flows against a fake GitHub.
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { totp, checkTotp, base32Encode, hashPassword, checkPassword, makeSession, checkSession } from './lib/auth.js';
import { cleanBook } from './lib/books.js';
import { pageHtml, days } from './build.js';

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
assert.ok(html.includes('10 days') && html.includes('Gave up'));
assert.equal(days('2026-03-01', '2026-03-01'), 1);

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
globalThis.fetch = async (url, opts = {}) => {
  calls.push(`${opts.method || 'GET'} ${url.replace('https://api.github.com/repos/me/books', '')}`);
  const json = (d, status = 200) => ({ ok: status < 300, status, json: async () => d, headers: new Headers({ 'content-type': 'application/json' }) });
  if (url.includes('covers.openlibrary.org')) return { ok: true, headers: new Headers({ 'content-type': 'image/jpeg' }), arrayBuffer: async () => new ArrayBuffer(10) };
  if (url.endsWith('/git/ref/heads/main')) return globalThis.missing ? json({}, 404) : json({ object: { sha: 'head1' } });
  if (url.includes('/contents/books.json')) return json(stored);
  if (url.endsWith('/git/commits/head1')) return json({ tree: { sha: 'tree1' } });
  if (url.endsWith('/git/blobs')) return json({ sha: 'blob1' });
  if (url.endsWith('/git/trees')) { const t = JSON.parse(opts.body).tree; stored = JSON.parse(t[0].content); calls.push(t.map((e) => `${e.path}:${e.sha === null ? 'del' : 'add'}`).join(',')); return json({ sha: 'tree2' }); }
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

globalThis.conflict = true;
r = await call(books, { method: 'POST', cookie, body: { title: 'Race' } });
assert.equal(r.status, 409, 'concurrent edit refused, not overwritten');

globalThis.missing = true;
r = await call(books, { cookie });
assert.equal(r.status, 500);
assert.match(r.body.error, /^GitHub repo, branch or books.json not found/, 'GET names the real cause');
r = await call(books, { method: 'POST', cookie, body: { title: 'x' } });
assert.match(r.body.error, /Nothing was changed\.$/);

console.log('all checks passed');
