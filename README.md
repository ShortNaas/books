# books.naas.work

Minimal public reading list. No framework, no dependencies, no trackers.

- `books.json` + `covers/` + `goals.json`: the data. The dashboard commits to this repo; Vercel rebuilds (~30s).
- `build.js`: builds `dist/`: the main page, `/year/<year>` (year in books), `/feed.xml` (RSS). `filter.js` adds search/filter (the page still works without JS).
- `calendar.js`: the reading year (1 Sep – 31 Aug; Year 25 = Sep 2026 – Aug 2027). Change it there if you ever want a different calendar.
- `/admin`: dashboard (password + 6-digit code, login lasts 25h).
- `api/`: login, Open Library search, save/delete (commits via the GitHub API).

## Setup (once)

1. Push this folder to a **new GitHub repo** (private is fine).
2. `node scripts/setup.js` → prints a password, a 2FA key and the secret values.
   Save the password in your password manager; add the 2FA key to Aegis/2FAS.
3. GitHub → Settings → Developer settings → **Fine-grained token**:
   only this repo, permission **Contents: Read and write**, nothing else.
4. Vercel → New Project → import the repo (preset "Other", nothing to change).
   Add the env vars printed in step 2 (mark them Sensitive), then redeploy.
5. Vercel → Domains → add `books.naas.work`, add the DNS record it shows.
6. Keep Vercel **Web Analytics** and **Speed Insights** off.

## Notes

- Log out everywhere: change `SESSION_SECRET` in Vercel and redeploy.
- Lost your 2FA device: run setup again and replace `TOTP_SECRET` (and the password if you like).
- Failed logins are logged in Vercel → Logs ("failed login").
- `npm test` runs the self-check.
