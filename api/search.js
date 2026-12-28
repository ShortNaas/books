import { send, loggedIn } from '../lib/auth.js';

// Logged-in only, so strangers can't use this as a free Open Library proxy.
export default async function handler(req, res) {
  if (!loggedIn(req)) return send(res, 401, { error: 'not logged in' });
  const q = String(new URL(req.url, 'http://x').searchParams.get('q') || '').trim().slice(0, 200);
  if (!q) return send(res, 400, { error: 'empty search' });

  const url = 'https://openlibrary.org/search.json?limit=10&fields=title,author_name,first_publish_year,isbn,cover_i,number_of_pages_median&q='
    + encodeURIComponent(q);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'book-tracker/1.0' } });
    if (!r.ok) throw new Error(`Open Library ${r.status}`);
    const { docs = [] } = await r.json();
    const isbns = (d) => d.isbn || [];
    send(res, 200, docs.map((d) => ({
      title: d.title || '',
      authors: d.author_name || [],
      year: d.first_publish_year || null,
      pages: d.number_of_pages_median || null,
      isbn: isbns(d).find((i) => i.length === 13) || isbns(d)[0] || '',
      coverId: d.cover_i || null,
    })));
  } catch (e) {
    console.error(e.message);
    send(res, 502, { error: 'Open Library did not answer, try again' });
  }
}
