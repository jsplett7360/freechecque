# Item 6: Encrypted employer accounts (PLAN, waiting for approval)

Branch: backup/item-6 (from backup/item-5; main 4eb8805 is live). Nothing is built, created or deployed yet.
Tests at start: 179 pass.

## 1. What the owner gets

- An optional account (email and password) at a new page, **freechecque.com/account/**.
- After sign-in the page shows the same calculator, plus **Save business details**: business name, address and
  default state. Item 7 adds employees and pay periods on top of this.
- These details are encrypted in the browser before upload. The server stores only scrambled data.
- The main page **freechecque.com/** stays exactly as it is today: no account, no requests, nothing stored.
  Its only change is a plain "Sign in / create account" link.

## 2. Threat model

| Threat | Protection | Left over (said on the site) |
| --- | --- | --- |
| Database leak or stolen backup | Saved data and the data key are encrypted with a key only the browser has. Login proofs are hashed with a server secret. | An attacker with the database AND the server secret can try to guess passwords offline. Each guess costs 600,000 PBKDF2 rounds, and the 15-character minimum makes that slow. |
| Us, Cloudflare staff, a subpoena | The server never gets the password, the keys or plain data. | We can see each email address, sign-up and last-login dates, and how many saved records there are and how big they are. |
| Someone steals the session cookie | HttpOnly, Secure, SameSite=Strict, `__Host-` prefix. Sessions end after 30 minutes idle and 12 hours at most. | A stolen cookie returns only scrambled data, never the key. |
| Cross-site request forgery | SameSite=Strict, an Origin check, a required custom header, and JSON-only requests. | None known. |
| Password guessing online | Turnstile check, a per-IP rate limit, and a 15-minute lock after 5 failures per account. | Turnstile and the rate limit are approximate (Cloudflare says so). |
| Finding out who has an account | Every sign-up, login, recovery and reset reply looks the same. An unknown email gets a fake but stable salt. | Small timing differences are possible. Tests check the replies are the same. |
| Someone else reads one employer's records | Every query is filtered by the signed-in user's ID. Each record's encryption is bound to its owner and record ID, so a record copied to another account fails to decrypt. | Tested route by route (section 9). |
| freechecque.com itself is changed to send out keys | The strict CSP allows requests only to freechecque.com. The code is public. | **Not protected:** you trust the page's code each visit, as with any web app. |
| Malware or another person on the computer | Auto-lock after 15 minutes idle. Keys live only in page memory: reloading the page locks it. | **Not protected.** |
| Lost password AND lost recovery key | Not possible to recover, by design. | **The data is gone.** Email reset can only delete the account and start over. Shown before sign-up and at recovery-key download. |

## 3. Crypto design (all in the browser, WebCrypto only, no new libraries)

OWASP Password Storage Cheat Sheet (read 2026-12-07): "PBKDF2-HMAC-SHA256: 600,000 iterations (recommended)".
Argon2id is OWASP's first choice, but browsers' WebCrypto does not offer it. It would need a WebAssembly library
or hand-written code, and this project has zero runtime dependencies. So I use PBKDF2 at OWASP's figure. Every
record stores the method and iteration count, so a later item can raise them as each user signs in.

1. **Password rules.** At least 15 characters, with no other rules. A strength meter is shown, and a short list
   of common passwords is refused. The password is normalized (NFKC) before use.
2. **Salt.** 16 random bytes per account, kept on the server and handed out before login.
3. **Master key** = PBKDF2-HMAC-SHA256(password, salt, 600,000 rounds, 256 bits). This runs in the browser, about
   0.3–1 s once per login.
4. **HKDF-SHA256 splits it into two keys** that cannot be turned back into each other:
   - **Wrap key** (info "freechecque v1 wrap"): an AES-256-GCM key that never leaves the browser.
   - **Login proof** (info "freechecque v1 auth"): 32 bytes, the only thing sent at login. The server stores
     HMAC-SHA256(server secret, login proof), never the proof itself.
5. **Data key.** 32 random bytes made in the browser, used with AES-256-GCM. It is kept as a non-extractable
   CryptoKey in memory only.
   - It is stored on the server twice, both times encrypted: once wrapped by the wrap key, and once wrapped by the
     **recovery key**.
   - Each wrap is AES-GCM with a fresh 12-byte IV, and its extra data names the user ID and purpose.
6. **Recovery key.** 160 random bits, shown once as 8 groups of 4 letters and numbers, with a "Download as
   text file" button.
   - HKDF splits it into a recovery wrap key and a recovery proof. It is random, so no slow KDF is needed.
   - It is single-use: after a recovery the browser makes a new one.
7. **Each saved record.** AES-256-GCM with a fresh 12-byte IV. The extra data is
   "freechecque v1 | user ID | record ID | kind | version".
8. **Password change** (signed in, current password re-typed): new salt, new master key, the same data key
   re-wrapped, and a new login proof. All other sessions end, and a notice email is sent.
9. **Recovery** (forgot password, has the recovery key): the recovery proof is checked, then the server returns
   the recovery-wrapped data key. The browser unwraps it, sets the new password, and makes and re-wraps a new
   recovery key. A notice email is sent.
10. **Lost both.** "Delete my account and start over" sends a link by email. It deletes everything.
11. **Server secret.** One random 32-byte Cloudflare secret. The login-proof HMAC key and the fake-salt HMAC
    key are derived from it with HKDF.
    - **If it is lost or changed, nobody can log in.**
    - The owner keeps a copy in your password manager.
    - The server only does HMAC and SHA-256, which fits Workers Free's 10 ms CPU per request. All slow work
      happens in the browser.

## 4. Database schema (Cloudflare D1, SQLite; owner creates the database after approval)

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,                -- random UUID made in the browser at sign-up
  email TEXT NOT NULL UNIQUE,         -- lower-cased; the only plain personal field
  email_verified_at INTEGER,
  kdf TEXT NOT NULL,                  -- 'pbkdf2-sha256'
  kdf_iterations INTEGER NOT NULL,    -- 600000
  salt BLOB NOT NULL,
  auth_hash BLOB NOT NULL,            -- HMAC(server secret, login proof)
  dk_pw BLOB NOT NULL,                -- data key wrapped by the password (IV + ciphertext)
  recovery_hash BLOB NOT NULL,        -- HMAC(server secret, recovery proof)
  dk_rec BLOB NOT NULL,               -- data key wrapped by the recovery key
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash BLOB PRIMARY KEY,        -- SHA-256 of the cookie value
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL
);
CREATE TABLE email_tokens (
  token_hash BLOB PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,              -- 'verify' | 'delete'
  expires_at INTEGER NOT NULL
);
CREATE TABLE records (
  id TEXT PRIMARY KEY,                -- random UUID
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                 -- 'business' (Item 7 adds 'employee', 'pay-period')
  version INTEGER NOT NULL,           -- for edit conflicts
  blob BLOB NOT NULL,                 -- IV + AES-GCM ciphertext, max 64 KB
  updated_at INTEGER NOT NULL
);
CREATE INDEX records_user ON records(user_id);
```

- No IP addresses, user agents or names are stored.
- Expired sessions and tokens are deleted when they're next seen, plus a cleanup on each login.
- There's a cap of 500 records per account.

## 5. Routes (Worker code runs only for /api/*; every other path stays static files)

All requests are POST with a JSON body, except GET /api/records. Every state-changing route checks
`Origin: https://freechecque.com` and the header `X-FreeChecque: 1`.

| Route | Needs | Does |
| --- | --- | --- |
| /api/prelogin | email | Returns the method, iteration count and salt (a fake but stable salt for unknown emails). |
| /api/signup | Turnstile, email, user ID, salt, login proof, both wrapped keys, recovery proof | Creates an unverified account and emails a link. The reply is always "check your email". If the email is taken, its owner gets a "someone tried to sign up" notice instead. |
| /api/verify | token from the link | Marks the email verified. |
| /api/login | Turnstile, email, login proof | Sets the session cookie and returns the user ID and password-wrapped data key. Failures all get one generic message. |
| /api/logout | session | Ends the session. |
| GET /api/records | session | Returns this user's encrypted records. |
| /api/records/put | session, id, kind, version, blob | Creates or updates a record. Refused if it belongs to someone else or the version is stale. |
| /api/records/delete | session, id | Deletes one of this user's records. |
| /api/password | session, current proof, new salt, new proof, new wrapped key | Password change. |
| /api/recovery/start | Turnstile, email, recovery proof | Returns the recovery-wrapped data key and a 10-minute recovery token (generic failure). |
| /api/recovery/finish | recovery token, new password material, new recovery material | Completes recovery. |
| /api/export | session | Returns all the user's encrypted rows. The browser decrypts them and saves a readable JSON file. |
| /api/account/delete | session, current proof | Deletes everything (cascade) and sends a notice email. |
| /api/reset/request | Turnstile, email | If the account exists, emails a "delete and start over" link. Same reply either way. |
| /api/reset/confirm | token | Deletes the account. |

- **Verification link:** `https://freechecque.com/account/#verify=<token>`. The token sits after "#", so it never
  reaches the server, logs or Referer. The page posts it to the server.
- **Tokens:** 256-bit random. Only their SHA-256 is stored. Verify links last 24 hours, delete links 1 hour.
- **Email:** only these messages: verify, sign-up attempt, password changed, recovery used, account deleted,
  delete link. No names, amounts or form data.

## 6. Email provider options (choose one; Workers Free cannot send to any address)

Workers Free only sends to the owner's own verified addresses (Cloudflare Email Service pricing page,
2026-11-24).

| Option | Cost | Limits | Privacy and setup |
| --- | --- | --- | --- |
| **A. Cloudflare Email Service on Workers Paid (recommended)** | **$5/month** (Workers Paid), includes 3,000 emails/month, then $0.35 per 1,000 | Also raises Workers and D1 limits | No new company sees users' emails. No API key: the Worker sends through a binding. DNS records are added in the same dashboard. |
| B. Resend Free | $0 | 3,000/month, **100/day** (a busy day could block sign-ups) | A new company receives every user's email address. Needs an API key (named below) and DNS records on a subdomain. |
| C. Amazon SES | About $0.16 per 1,000 (new-account default) | Starts in sandbox; you must apply to AWS to send to anyone | Third company, AWS account, IAM keys. Most steps for you. |

DNS: SPF `-all` and DMARC `reject` stay strict. Mail is signed (DKIM) for the sending domain. I'll give you each
record one at a time and check it before the next.

## 7. Pages and CSP: how guest mode stays network-free

- **Two separate pages from one codebase:**
  - **/** (guest): the CSP stays byte-for-byte the same, including `connect-src 'none'`. The browser itself
    blocks any request from this page.
  - **/account/:**
    `default-src 'none'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src 'self'; style-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'`.
    Turnstile loads only on this page, and only when a sign-up, login or recovery form is shown.
- **Network code:** all of it is in one module (`src/account/api.ts`) imported only by the account page.
- **check-bundle:**
  - It reads Vite's build manifest. The guest page and everything it imports must still contain no fetch, storage,
    cookies and so on, and the guest CSP must still say `connect-src 'none'`.
  - The account page may use `fetch` only to `/api/`, and still no localStorage, sessionStorage, IndexedDB or
    document.cookie.
- **_headers:** a separate rule for `/account/*`. Responses from `/api/*` are `Cache-Control: no-store`.
- **wrangler.jsonc:** adds `main` (the Worker), `run_worker_first: ["/api/*"]`, the D1 binding, the rate-limit
  binding and (option A) the email binding. `workers_dev` and preview URLs stay off.

## 8. What is NOT saved, and what changes on the site

- **Not saved in Item 6:** bank routing and account numbers, signatures, check numbers and pay details.
  Bank numbers stay never-stored unless you decide otherwise later.
- **Saved:** business name, address and default state only, all encrypted.
- **Privacy policy and terms:** I need the lawyer-approved text from you. Please paste it, or save it as files in
  the project folder.
  - I'll publish it word for word at /privacy/ and /terms/.
  - Before publishing, I'll list anything in it that differs from what's built (for example: email
    provider named or not, what is stored in plain text, cookie use, deletion timing). I won't change the wording.
- **"How your data is protected"** on /account/: a plain-language version of section 2, including the
  "not protected" rows and the lost-password-and-recovery-key warning.
- **Footer:** the line saying nothing is stored becomes "The calculator page stores nothing. Optional accounts
  store encrypted data", with links.

## 9. Test plan

Worker tests run in Vitest against a small D1 stand-in built on Node's own SQLite (node:sqlite, already in
Node 24). That means no new test libraries.

- **Crypto:** round trip; a wrong password fails both login and unwrap; a tampered blob fails; a record copied to
  another user or another record ID fails (the extra-data binding); password change keeps the data readable;
  recovery works once and the old recovery key stops working; the fake salt is stable and unknown emails look
  like real ones.
- **Cross-account:** for every session route, user A's session cannot read, change, delete or export user B's
  rows. A record ID that belongs to B is refused even with a valid blob.
- **Auth:** login before verification is refused; expired and idle sessions are refused; logout ends the session;
  a password change ends other sessions; a deleted account leaves zero rows in every table.
- **Rate limit and lockout:** the 6th failure within 15 minutes locks the account; the rate-limit binding (fake)
  returns 429; Turnstile failure is refused (Cloudflare's published test keys are used locally).
- **CSRF:** a missing header, wrong Origin or non-JSON body is refused.
- **Generic replies:** sign-up, login, recovery and reset bodies are the same for existing and unknown emails.
- **Guest page:** check-bundle (above), plus a browser check that / makes zero requests after load, as today.
- **Browser QA:** run locally with `wrangler dev` (local D1, Turnstile test keys, email written to the console
  instead of sent):
  - sign up, verify, save, reload (locked), unlock, change password, recover, export, delete;
  - 375 px and 1280 px;
  - a dump of the local database to show it holds only ciphertext and hashes.
- **Security review** of the whole diff before asking to deploy.

New dev dependencies, pinned:
- `wrangler`, for local dev and the D1 types. I'll measure its size and tell you if node_modules goes over
  200 MB.
- `@cloudflare/workers-types` (small).
- Nothing new at runtime.

## 10. Your steps (after approval, one at a time, each checked before the next)

1. Choose the email option (A recommended; A costs $5/month).
2. Approve creating the D1 database. You create **freechecque-accounts** in the dashboard and tell me its ID
   (the ID is not a secret).
3. Create a Turnstile widget for freechecque.com. Its site key is public; its secret key is named below.
4. Add Worker secrets in the dashboard. I give each exact name at that step, with that day's date:
   - `freechecque-cloudflare-server-hmac-secret-MM-DD-YY` → env `FREECHECQUE_CLOUDFLARE_SERVER_HMAC_SECRET`.
     You make it in Terminal with one command that copies it to the clipboard without showing it. Save it in
     your password manager too: losing it locks everyone out.
   - `freechecque-cloudflare-turnstile-secret-key-MM-DD-YY` → `FREECHECQUE_CLOUDFLARE_TURNSTILE_SECRET_KEY`.
   - Option B only: `freechecque-resend-sending-api-key-MM-DD-YY` → `FREECHECQUE_RESEND_SENDING_API_KEY`.
   - Each one gets a names-only line in KEYS.md.
5. Email DNS records, one at a time.
6. Paste the schema (`migrations/0001_init.sql`) into the D1 console.
7. Send the approved privacy policy and terms text.
8. Deploy approval. I check the live site after.

## 11. Size, cost and risks

- **Size:** XL. About 15 new source files plus tests. The account page bundle is maybe 30–50 KB more. The guest
  page stays near today's 119 KB.
- **Workers Free:** 100,000 requests/day and 10 ms CPU per request; the design fits. D1 Free: 5 million rows
  read and 100,000 written per day, 5 GB. These are far above expected use. If a daily limit is hit, accounts
  stop working until midnight UTC; the guest page is unaffected.
- **Open risks:**
  - PBKDF2 instead of Argon2id.
  - The site's own code is trusted on each visit.
  - Turnstile and rate limits are approximate.
  - Losing the server secret locks out all users.
  - If the email provider or its DNS isn't set up, sign-ups wait.
- **Not in this item:** employees and pay history (Item 7), changing the account email, two-factor login,
  payments and team logins.
