// Worker da Mentoria Rank S: serve o app (assets estáticos de dist/) e a API em /api/*.
import { handleApi, type AppEnv } from './app';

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
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
