const TEC_ORIGIN = 'https://www.tecconcursos.com.br';
const TEC_HOSTS = ['www.tecconcursos.com.br', 'tecconcursos.com.br'];

export interface TecScore {
  total: number;
  correct: number;
  wrong: number;
}

export function tecLink(value: string): URL | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'https:' && TEC_HOSTS.includes(url.host) && !url.username && !url.password) return url;
  } catch {
    // The user may still be typing.
  }
  return null;
}

/** Accept TEC workbook URLs and the src from its official embed code. */
export function tecEmbedUrl(value: string): string | null {
  const src = value.match(/<iframe\b[^>]*\s+src\s*=\s*["']([^"']+)["']/i)?.[1] ?? value;
  const url = tecLink(src);
  const code = url?.pathname.match(/^\/(?:s|caderno)\/([a-z\d]+)\/?$/i)?.[1];
  if (code) return TEC_ORIGIN + '/caderno/' + code;
  const workbook = url?.pathname.match(/^\/questoes\/cadernos\/([1-9]\d*)\/?$/)?.[1];
  return workbook ? TEC_ORIGIN + '/questoes/cadernos/' + workbook : null;
}

export function parseTecScore(text: string): TecScore | null {
  const compact = text.toLowerCase().replace(/\s+/g, '');
  const match = compact.match(/(?<![\d/])(\d+)resolvidas?[,;|]*(\d+)acertos?[,;|]*(?:e)?(\d+)erros?/);
  if (!match) return null;
  const [, total, correct, wrong] = match.map(Number);
  if (!Number.isSafeInteger(total) || correct + wrong !== total) return null;
  return { total, correct, wrong };
}

export function scoreDifference(baseline: TecScore, current: TecScore): TecScore | null {
  const total = current.total - baseline.total;
  const correct = current.correct - baseline.correct;
  const wrong = current.wrong - baseline.wrong;
  return total >= 0 && correct >= 0 && wrong >= 0 ? { total, correct, wrong } : null;
}
