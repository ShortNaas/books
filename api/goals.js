import { send, loggedIn, sameOrigin, readJson } from '../lib/auth.js';
import { loadData, commit, sendError } from '../lib/books.js';

// GET: {"25": 20, ...} keyed by reading year (Sep–Aug, see calendar.js).  POST {year, goal}: set a yearly goal (goal 0 removes it).
export default async function handler(req, res) {
  if (!loggedIn(req)) return send(res, 401, { error: 'not logged in' });
  if (req.method !== 'GET' && !sameOrigin(req)) return send(res, 403, { error: 'bad origin' });

  try {
    const { goals, head } = await loadData();
    if (req.method === 'GET') return send(res, 200, goals);
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });

    const { year, goal } = await readJson(req, 1000);
    const y = parseInt(year, 10), g = parseInt(goal, 10);
    if (!(y >= 1 && y <= 999) || !(g >= 0 && g <= 1000)) return send(res, 400, { error: 'year 1–999 (Year 25 = Sep 2026–Aug 2027), goal 0–1000' });
    for (const k of Object.keys(goals)) if (Number(k) > 999) delete goals[k]; // drop goals saved under old calendar years
    if (g) goals[y] = g; else delete goals[y];
    await commit(head, `Goal ${y}: ${g || 'removed'}`, [{ path: 'goals.json', json: goals }]);
    send(res, 200, goals);
  } catch (e) {
    sendError(req, res, e);
  }
}
