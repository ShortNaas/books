import crypto from 'node:crypto';
import { send } from './auth.js';

// Errors caused by bad input: shown to you as 400s, not "save failed".
export const bad = (message) => Object.assign(new Error(message), { bad: true });

export const STATUSES = ['reading', 'read', 'want', 'abandoned'];

const str = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const int = (v, min, max) => {
  const n = parseInt(v, 10);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') && !isNaN(Date.parse(v)) ? v : '');

// Everything from the dashboard is untrusted: whitelist fields, cap lengths, validate types.
export function cleanBook(input, existing = {}) {
  const authors = (Array.isArray(input.authors) ? input.authors : str(input.authors, 1000).split(','))
    .map((a) => str(a, 200)).filter(Boolean).slice(0, 10);
  const note = str(input.note, 500);
  const book = {
    id: existing.id || crypto.randomUUID(),
    title: str(input.title),
    authors,
    cover: existing.cover || '',
    pages: int(input.pages, 1, 100000),
    year: int(input.year, -3000, 3000),
    isbn: str(input.isbn, 20).replace(/[^0-9Xx]/g, ''),
    genre: str(input.genre, 100),
    status: STATUSES.includes(input.status) ? input.status : 'want',
    start: date(input.start),
    end: date(input.end),
    // Past reads of the same book; start/end above is always the current/latest read.
    earlier: (Array.isArray(input.earlier) ? input.earlier : [])
      .map((r) => ({ start: date(r?.start), end: date(r?.end) }))
      .filter((r) => r.start || r.end).slice(0, 50)
      .sort((a, b) => (a.end || a.start).localeCompare(b.end || b.start)),
    rating: int(input.rating, 1, 5),
    reason: str(input.reason, 1000),
    note: /^https:\/\/[^\s]+$/.test(note) ? note : '', // https only: blocks javascript: links
  };
  if (!book.title) throw bad('title is required');
  return book;
}

// --- GitHub as the database: read books.json, write it (and a cover) back as ONE commit.
const API = 'https://api.github.com';

function gh(path, opts = {}) {
  const { GITHUB_TOKEN, GITHUB_REPO } = process.env;
  if (!GITHUB_TOKEN || !GITHUB_REPO) throw new Error('GITHUB_TOKEN / GITHUB_REPO not set');
  return fetch(`${API}/repos/${GITHUB_REPO}${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: opts.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
}

async function ghJson(path, opts) {
  const r = await gh(path, opts);
  if (!r.ok) throw Object.assign(new Error(`GitHub ${r.status} on ${path}`), { status: r.status });
  return r.json();
}

const branch = () => process.env.GITHUB_BRANCH || 'main';

async function readFile(path, head, fallback) {
  const r = await gh(`/contents/${path}?ref=${head}`, { raw: true });
  if (r.status === 404 && fallback !== undefined) return fallback;
  if (!r.ok) throw Object.assign(new Error(`GitHub ${r.status} reading ${path}`), { status: r.status });
  return r.json();
}

// goals.json is optional ({"2026": 20}); books.json must exist.
export async function loadData() {
  const ref = await ghJson(`/git/ref/heads/${branch()}`);
  const head = ref.object.sha;
  const [books, goals] = await Promise.all([readFile('books.json', head), readFile('goals.json', head, {})]);
  return { books, goals, head };
}

// files: [{ path, json } | { path, base64 } | { path, delete: true }], all in ONE commit.
export async function commit(head, message, files) {
  const { tree } = await ghJson(`/git/commits/${head}`);
  const entries = [];
  for (const f of files) {
    if (f.json !== undefined) { entries.push({ path: f.path, mode: '100644', type: 'blob', content: JSON.stringify(f.json, null, 2) + '\n' }); continue; }
    if (f.delete) { entries.push({ path: f.path, mode: '100644', type: 'blob', sha: null }); continue; }
    const blob = await ghJson('/git/blobs', { method: 'POST', body: JSON.stringify({ content: f.base64, encoding: 'base64' }) });
    entries.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const newTree = await ghJson('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: tree.sha, tree: entries }) });
  const commit = await ghJson('/git/commits', { method: 'POST', body: JSON.stringify({ message, tree: newTree.sha, parents: [head] }) });
  // force:false = fails if someone else committed since we read; the dashboard then asks you to retry instead of losing that change.
  await ghJson(`/git/refs/heads/${branch()}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: false }) });
}

// Uploaded covers are shrunk + re-encoded to JPEG in the browser; still verify it really is a small JPEG.
export function checkUpload(base64) {
  const buf = Buffer.from(String(base64), 'base64');
  if (buf.length < 100 || buf.length > 1_000_000 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) throw bad('cover must be a JPEG under 1 MB');
  return buf.toString('base64');
}

// Only ever builds the URL from a numeric Open Library cover id, so the server can't be pointed at arbitrary URLs.
export async function fetchCover(coverId) {
  if (!/^\d{1,12}$/.test(String(coverId))) throw bad('bad cover id');
  const r = await fetch(`https://covers.openlibrary.org/b/id/${coverId}-M.jpg?default=false`, {
    headers: { 'User-Agent': 'book-tracker/1.0' },
  });
  if (!r.ok || !(r.headers.get('content-type') || '').startsWith('image/jpeg')) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  return buf.length < 2_000_000 ? buf.toString('base64') : null;
}

// Only you (logged in) see these, so name the real cause.
export function sendError(req, res, e) {
  console.error(e.message);
  if (e.status === 422) return send(res, 409, { error: 'books changed in the meantime, reload and try again' });
  const hint = {
    401: 'GitHub rejected the token (wrong or expired GITHUB_TOKEN)',
    403: 'GitHub token lacks permission (needs Contents: Read and write on this repo)',
    404: 'GitHub repo, branch or books.json not found: check GITHUB_REPO is "owner/name", GITHUB_BRANCH matches your branch, books.json is pushed, and the token was given access to this repo',
  }[e.status] || e.message;
  send(res, 500, { error: req.method === 'GET' ? hint : `${hint}. Nothing was changed.` });
}
