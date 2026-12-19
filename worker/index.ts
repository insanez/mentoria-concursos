// Worker da Mentoria Rank S: serve o app (assets estáticos de dist/) e a API em /api/*.
import { handleApi, type AppEnv } from './app';
import { handleTecProxy, TEC_PREFIX } from './tec-proxy';

interface Env extends Omit<AppEnv, 'DB'> {
  DB: D1Database;
  ASSETS: Fetcher;
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApi(request, env as unknown as AppEnv);
    }
    // Espelho do TEC (teste só do mentor, worker/tec-proxy.ts).
    if (url.pathname === TEC_PREFIX || url.pathname.startsWith(`${TEC_PREFIX}/`)) {
      return handleTecProxy(request, env.DB as unknown as AppEnv['DB']);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
