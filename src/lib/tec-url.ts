// Endereços do espelho do TEC (teste só do mentor). Usado no Worker (worker/tec-proxy.ts) e na tela.
export const TEC_PREFIX = '/tec';
export const TEC_ORIGIN = 'https://www.tecconcursos.com.br';
export const TEC_HOSTS = ['www.tecconcursos.com.br', 'tecconcursos.com.br'];
/** Canal (BroadcastChannel) em que a página espelhada avisa a tela "TEC (teste)". */
export const TEC_CHANNEL = 'tec-proxy';

/** Converte um endereço do TEC (absoluto ou começando com /) para o caminho do espelho. */
export function toProxyUrl(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('//')) {
    const proxied = toProxyUrl(`https:${trimmed}`);
    return proxied.startsWith(TEC_PREFIX) ? proxied : value;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (!TEC_HOSTS.includes(url.host)) return value;
      return `${TEC_PREFIX}${url.pathname}${url.search}${url.hash}`;
    } catch {
      return value;
    }
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith(`${TEC_PREFIX}/`) && trimmed !== TEC_PREFIX) {
    return `${TEC_PREFIX}${trimmed}`;
  }
  return value;
}
