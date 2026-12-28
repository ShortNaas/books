import { send, loggedIn, sameOrigin, readJson } from '../lib/auth.js';
import { cleanBook, loadBooks, commitBooks, fetchCover } from '../lib/books.js';

// GET: list (fresh from GitHub, not the possibly-30s-old site).  POST: add/update one book.  DELETE ?id=: remove one.
export default async function handler(req, res) {
  if (!loggedIn(req)) return send(res, 401, { error: 'not logged in' });
  if (req.method !== 'GET' && !sameOrigin(req)) return send(res, 403, { error: 'bad origin' });

  try {
    const { books, head } = await loadBooks();
    if (req.method === 'GET') return send(res, 200, books);

    if (req.method === 'POST') {
      const input = await readJson(req);
      const i = books.findIndex((b) => b.id === input.id);
      const book = cleanBook(input, i >= 0 ? books[i] : {});
      const files = [];
      if (input.coverId && book.cover !== `covers/${input.coverId}.jpg`) {
        const base64 = await fetchCover(input.coverId);
        if (base64) {
          book.cover = `covers/${input.coverId}.jpg`;
          files.push({ path: book.cover, base64 });
        }
      }
      if (i >= 0) books[i] = book; else books.push(book);
      await commitBooks(books, head, `${i >= 0 ? 'Update' : 'Add'}: ${book.title}`, files);
      return send(res, 200, books);
    }

    if (req.method === 'DELETE') {
      const id = new URL(req.url, 'http://x').searchParams.get('id');
      const book = books.find((b) => b.id === id);
      if (!book) return send(res, 404, { error: 'no such book' });
      const rest = books.filter((b) => b !== book);
      const orphan = book.cover && !rest.some((b) => b.cover === book.cover);
      await commitBooks(rest, head, `Remove: ${book.title}`, orphan ? [{ path: book.cover, delete: true }] : []);
      return send(res, 200, rest);
    }

    send(res, 405, { error: 'method not allowed' });
  } catch (e) {
    console.error(e.message);
    if (e.message === 'title is required') return send(res, 400, { error: e.message });
    if (e.status === 422) return send(res, 409, { error: 'books changed in the meantime, reload and try again' });
    // Only you (logged in) see this, so name the real cause.
    const hint = {
      401: 'GitHub rejected the token (wrong or expired GITHUB_TOKEN)',
      403: 'GitHub token lacks permission (needs Contents: Read and write on this repo)',
      404: 'GitHub repo, branch or books.json not found: check GITHUB_REPO is "owner/name", GITHUB_BRANCH matches your branch, books.json is pushed, and the token was given access to this repo',
    }[e.status] || e.message;
    send(res, 500, { error: req.method === 'GET' ? hint : `${hint}. Nothing was changed.` });
  }
}
