import { checkPassword, checkTotp, makeSession, sessionCookie, clearCookie, send, sameOrigin, readJson } from '../lib/auth.js';

const MIN_MS = 1000; // every attempt takes at least 1s, right or wrong: slows guessing, hides timing

export default async function handler(req, res) {
  if (!sameOrigin(req)) return send(res, 403, { error: 'bad origin' });

  if (req.method === 'DELETE') return send(res, 200, { ok: true }, { 'Set-Cookie': clearCookie() });
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });

  const started = Date.now();
  let ok = false;
  try {
    const { password, code } = await readJson(req, 2000);
    const { PASSWORD_HASH, TOTP_SECRET, SESSION_SECRET } = process.env;
    if (!PASSWORD_HASH || !TOTP_SECRET || !SESSION_SECRET) throw new Error('auth env vars not set');
    // Check both so a wrong code doesn't reveal whether the password was right.
    const [pwOk, codeOk] = [await checkPassword(password, PASSWORD_HASH), checkTotp(code, TOTP_SECRET)];
    ok = pwOk && codeOk;
  } catch (e) {
    console.error('login error:', e.message);
  }
  await new Promise((r) => setTimeout(r, Math.max(0, MIN_MS - (Date.now() - started))));

  if (!ok) {
    console.warn('failed login'); // shows in Vercel logs
    return send(res, 401, { error: 'wrong password or code' });
  }
  return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(makeSession(process.env.SESSION_SECRET)) });
}
