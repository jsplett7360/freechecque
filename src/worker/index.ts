/**
 * Worker entry. Only /api/* reaches this code (wrangler.jsonc assets.run_worker_first); every other
 * path is served straight from the static files, as before Item 6.
 */
import { handleApi } from './api.ts';
import type { Env } from './types.ts';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === '/api' || path.startsWith('/api/')) {
      return handleApi(request, env, { now: () => Date.now(), fetch: (input, init) => fetch(input, init) });
    }
    return env.ASSETS.fetch(request);
  },
};
