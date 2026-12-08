-- Item 6: encrypted employer accounts (schema from docs/PLAN-ITEM-6.md section 4).
-- The server only ever holds ciphertext, salts and hashes; never passwords or plaintext records.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  email_verified_at INTEGER,
  kdf TEXT NOT NULL,
  kdf_iterations INTEGER NOT NULL,
  salt BLOB NOT NULL,
  auth_hash BLOB NOT NULL,
  dk_pw BLOB NOT NULL,
  recovery_hash BLOB NOT NULL,
  dk_rec BLOB NOT NULL,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash BLOB PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
-- purpose: 'verify' (24 h), 'delete' (1 h), 'recovery' (10 min)
CREATE TABLE email_tokens (
  token_hash BLOB PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify', 'delete', 'recovery')),
  expires_at INTEGER NOT NULL
);
CREATE TABLE records (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  version INTEGER NOT NULL,
  blob BLOB NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX records_user ON records(user_id);
