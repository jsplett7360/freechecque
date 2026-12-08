/**
 * The small slice of the Cloudflare runtime the Worker uses, typed structurally so the Node test
 * stand-in (tests/worker/d1.ts) fits too. Shapes from Cloudflare's docs (D1 Worker API, Rate Limiting,
 * Email Service send_email binding), read 2026-12-07.
 */
export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: { changes: number };
}
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<D1Result>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}
export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  /** One transaction: all statements succeed or none do. */
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>;
}
export interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}
export interface EmailMessage {
  to: string;
  from: string;
  subject: string;
  text: string;
}
export interface SendEmail {
  send(message: EmailMessage): Promise<unknown>;
}
export interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  EMAIL: SendEmail;
  /** Per-IP limit for sign-up, login, recovery and reset routes. */
  AUTH_LIMIT: RateLimit;
  /** Per-session limit for signed-in routes. */
  API_LIMIT: RateLimit;
  /** e.g. https://freechecque.com (exact Origin every request must carry). */
  APP_ORIGIN: string;
  MAIL_FROM: string;
  TURNSTILE_SITE_KEY: string;
  /** Hostname Turnstile must report (freechecque.com; Cloudflare's test secret reports example.com). */
  TURNSTILE_HOSTNAME: string;
  FREECHECQUE_CLOUDFLARE_SERVER_HMAC_SECRET?: string;
  FREECHECQUE_CLOUDFLARE_TURNSTILE_SECRET_KEY?: string;
}
