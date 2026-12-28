import crypto from 'node:crypto';

export const SESSION_HOURS = 25;
const COOKIE = '__Host-session'; // __Host- = browser only sends it to books.naas.work, never other subdomains
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

const scrypt = (pw, salt) =>
  new Promise((ok, fail) => crypto.scrypt(pw, salt, 32, SCRYPT, (e, k) => (e ? fail(e) : ok(k))));

// Stored as "scrypt$<salt b64>$<hash b64>" in the PASSWORD_HASH env var.
export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${(await scrypt(pw, salt)).toString('base64')}`;
}

export async function checkPassword(pw, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash || typeof pw !== 'string') return false;
  const want = Buffer.from(hash, 'base64');
  const got = await scrypt(pw, Buffer.from(salt, 'base64'));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

// --- TOTP (RFC 6238: SHA-1, 30s, 6 digits), works with Aegis, 2FAS, etc.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf) {
  let bits = '', out = '';
  for (const b of buf) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
}

function base32Decode(s) {
  let bits = '';
  for (const c of s.toUpperCase().replace(/[\s=]/g, '')) {
    const v = B32.indexOf(c);
    if (v < 0) throw new Error('bad base32');
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function totp(secretB32, time = Date.now(), digits = 6) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.floor(time / 1000 / 30)));
  const h = crypto.createHmac('sha1', base32Decode(secretB32)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}

// Accepts the previous/next 30s step for clock drift.
// shortcut: a code can be reused within its ~90s window (no storage to remember used codes); add a KV store if that matters.
export function checkTotp(code, secretB32, now = Date.now()) {
  if (!/^\d{6}$/.test(String(code || '')) || !secretB32) return false;
  return [-1, 0, 1].some((s) =>
    crypto.timingSafeEqual(Buffer.from(totp(secretB32, now + s * 30000)), Buffer.from(code)));
}

// --- Session: cookie value "<expiry ms>.<hmac>", nothing stored server-side.
// Rotating SESSION_SECRET in Vercel logs out every session at once.
const sign = (exp, secret) => crypto.createHmac('sha256', secret).update(String(exp)).digest('base64url');

export function makeSession(secret, now = Date.now()) {
  const exp = now + SESSION_HOURS * 3600 * 1000;
  return `${exp}.${sign(exp, secret)}`;
}

export function checkSession(value, secret, now = Date.now()) {
  const [exp, mac] = String(value || '').split('.');
  if (!secret || !/^\d+$/.test(exp || '') || !mac) return false;
  const want = Buffer.from(sign(exp, secret)), got = Buffer.from(mac);
  return want.length === got.length && crypto.timingSafeEqual(want, got) && Number(exp) > now;
}

export const sessionCookie = (value) =>
  `${COOKIE}=${value}; Path=/; Max-Age=${SESSION_HOURS * 3600}; HttpOnly; Secure; SameSite=Strict`;
export const clearCookie = () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

export function readCookie(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)__Host-session=([^;]+)/);
  return m ? m[1] : '';
}

// --- Request helpers shared by the API functions.
export function send(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}

// Blocks other sites from making your browser call the API (on top of SameSite=Strict).
export function sameOrigin(req) {
  const host = req.headers.host || '';
  const origin = req.headers.origin;
  return origin === `https://${host}` || (host.startsWith('localhost:') && origin === `http://${host}`);
}

export const loggedIn = (req) => checkSession(readCookie(req), process.env.SESSION_SECRET);

export async function readJson(req, limit = 100_000) {
  if (req.body && typeof req.body === 'object') return req.body; // Vercel already parsed it
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) throw new Error('body too large');
  }
  return raw ? JSON.parse(raw) : {};
}
