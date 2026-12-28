import crypto from 'node:crypto';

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
    rating: int(input.rating, 1, 5),
    reason: str(input.reason, 1000),
    note: /^https:\/\/[^\s]+$/.test(note) ? note : '', // https only: blocks javascript: links
  };
  if (!book.title) throw new Error('title is required');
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

export async function loadBooks() {
  const ref = await ghJson(`/git/ref/heads/${branch()}`);
  const head = ref.object.sha;
  const r = await gh(`/contents/books.json?ref=${head}`, { raw: true });
  if (!r.ok) throw Object.assign(new Error(`GitHub ${r.status} reading books.json`), { status: r.status });
  return { books: await r.json(), head };
}

// files: [{ path, base64 } | { path, delete: true }]
export async function commitBooks(books, head, message, files = []) {
  const { tree } = await ghJson(`/git/commits/${head}`);
  const entries = [{ path: 'books.json', mode: '100644', type: 'blob', content: JSON.stringify(books, null, 2) + '\n' }];
  for (const f of files) {
    if (f.delete) { entries.push({ path: f.path, mode: '100644', type: 'blob', sha: null }); continue; }
    const blob = await ghJson('/git/blobs', { method: 'POST', body: JSON.stringify({ content: f.base64, encoding: 'base64' }) });
    entries.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const newTree = await ghJson('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: tree.sha, tree: entries }) });
  const commit = await ghJson('/git/commits', { method: 'POST', body: JSON.stringify({ message, tree: newTree.sha, parents: [head] }) });
  // force:false = fails if someone else committed since we read; the dashboard then asks you to retry instead of losing that change.
  await ghJson(`/git/refs/heads/${branch()}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: false }) });
}

// Only ever builds the URL from a numeric Open Library cover id, so the server can't be pointed at arbitrary URLs.
export async function fetchCover(coverId) {
  if (!/^\d{1,12}$/.test(String(coverId))) throw new Error('bad cover id');
  const r = await fetch(`https://covers.openlibrary.org/b/id/${coverId}-M.jpg?default=false`, {
    headers: { 'User-Agent': 'book-tracker/1.0' },
  });
  if (!r.ok || !(r.headers.get('content-type') || '').startsWith('image/jpeg')) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  return buf.length < 2_000_000 ? buf.toString('base64') : null;
}
