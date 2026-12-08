/**
 * The account page's only network code. It talks to this site's own /api/* and nothing else
 * (the /account/ CSP allows connect-src 'self' only). Binary fields travel as base64url.
 */
import { API_HEADER } from '../shared/account.ts';

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  /** Fixed error code from the server ('login-failed', 'bot-check', 'slow-down', ...), or 'network'. */
  error?: string;
  data?: T;
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: Record<string, unknown>): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { [API_HEADER]: '1' };
  if (body) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    return { ok: false, status: 0, error: 'network' };
  }
  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    // keep {}
  }
  if (res.ok && json.ok === true) return { ok: true, status: res.status, data: json as T };
  return { ok: false, status: res.status, error: typeof json.error === 'string' ? json.error : 'server' };
}

export const apiGet = <T>(path: string): Promise<ApiResult<T>> => call<T>('GET', path);
export const apiPost = <T>(path: string, body: Record<string, unknown>): Promise<ApiResult<T>> => call<T>('POST', path, body);

export interface Prelogin { kdf: string; iterations: number; salt: string }
export interface LoginReply { userId: string; dkPw: string }
export interface RecoveryStartReply { userId: string; dkRec: string; token: string }
export interface RecordOut { id: string; kind: string; version: number; blob: string; updatedAt: number }
export interface RecordsReply { records: RecordOut[] }
export interface PutReply { id: string; version: number; updatedAt: number }
export interface ExportReply { email: string; createdAt: number; records: RecordOut[] }
export interface ConfigReply { turnstileSiteKey: string }
