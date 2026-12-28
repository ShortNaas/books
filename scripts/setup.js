// Run once: generates a strong password + all secrets for the Vercel env vars. Nothing is saved to disk.
import crypto from 'node:crypto';
import { hashPassword, base32Encode } from '../lib/auth.js';

const password = crypto.randomBytes(18).toString('base64url'); // 24 random chars
const totp = base32Encode(crypto.randomBytes(20));

console.log(`
Save this password in your password manager (shown only once):

  ${password}

Add this to your authenticator app (Aegis, 2FAS, ...) as a time-based (TOTP) key, SHA1, 6 digits, 30s:

  ${totp}
  (or as a link: otpauth://totp/books?secret=${totp}&issuer=books)

Vercel → Project → Settings → Environment Variables (mark each one "Sensitive"):

  PASSWORD_HASH   ${await hashPassword(password)}
  SESSION_SECRET  ${crypto.randomBytes(32).toString('hex')}
  TOTP_SECRET     ${totp}
  GITHUB_TOKEN    <fine-grained token: only this repo, Contents: Read and write>
  GITHUB_REPO     <your-user>/<repo-name>
  GITHUB_BRANCH   main   (optional, main is the default)
`);
