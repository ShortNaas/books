import { send, loggedIn, sameOrigin, readJson } from '../lib/auth.js';
import crypto from 'node:crypto';
import { cleanBook, loadData, commit, fetchCover, checkUpload, sendError } from '../lib/books.js';

// GET: list (fresh from GitHub, not the possibly-30s-old site).  POST: add/update one book.  DELETE ?id=: remove one.
export default async function handler(req, res) {
  if (!loggedIn(req)) return send(res, 401, { error: 'not logged in' });
  if (req.method !== 'GET' && !sameOrigin(req)) return send(res, 403, { error: 'bad origin' });

  try {
    const { books, head } = await loadData();
    if (req.method === 'GET') return send(res, 200, books);

    if (req.method === 'POST') {
      const input = await readJson(req, 1_500_000); // room for an uploaded cover
      const i = books.findIndex((b) => b.id === input.id);
      const book = cleanBook(input, i >= 0 ? books[i] : {});
      const files = [];
      // New cover: your own upload wins over an Open Library pick.
      let cover = null;
      if (input.coverUpload) cover = { path: `covers/u-${crypto.randomUUID()}.jpg`, base64: checkUpload(input.coverUpload) };
      else if (input.coverId && book.cover !== `covers/${input.coverId}.jpg`) {
        const base64 = await fetchCover(input.coverId);
        if (base64) cover = { path: `covers/${input.coverId}.jpg`, base64 };
      }
      if (cover) {
        const old = book.cover;
        book.cover = cover.path;
        files.push(cover);
        if (old && !books.some((b, j) => j !== i && b.cover === old)) files.push({ path: old, delete: true });
      }
      if (i >= 0) books[i] = book; else books.push(book);
      await commit(head, `${i >= 0 ? 'Update' : 'Add'}: ${book.title}`, [{ path: 'books.json', json: books }, ...files]);
      return send(res, 200, books);
    }

    if (req.method === 'DELETE') {
      const id = new URL(req.url, 'http://x').searchParams.get('id');
      const book = books.find((b) => b.id === id);
      if (!book) return send(res, 404, { error: 'no such book' });
      const rest = books.filter((b) => b !== book);
      const orphan = book.cover && !rest.some((b) => b.cover === book.cover);
      await commit(head, `Remove: ${book.title}`, [{ path: 'books.json', json: rest }, ...(orphan ? [{ path: book.cover, delete: true }] : [])]);
      return send(res, 200, rest);
    }

    send(res, 405, { error: 'method not allowed' });
  } catch (e) {
    if (e.bad) return send(res, 400, { error: e.message });
    sendError(req, res, e);
  }
}

