// Espelho do TEC Concursos (TESTE, só para o mentor; pedido do Pedro com autorização do TEC).
//
// /tec/<caminho> busca https://www.tecconcursos.com.br/<caminho> e devolve como se fosse da
// Mentoria. Como a página passa a ter a nossa origem, o script injetado (TEC_AGENT_SCRIPT)
// consegue ver as respostas que o TEC devolve e avisar a tela "TEC (teste)" (BroadcastChannel).
// A página "TEC (teste)" mostra o espelho num quadro (iframe) da própria Mentoria, a pedido do
// Pedro. Por ser a mesma origem, o JS do TEC consegue alcançar a janela da Mentoria e a API com o
// login do mentor; aceitável só como teste. Para alunos, servir o espelho num subdomínio separado.
//
// Cuidados:
// - Só mentor logado entra (cookie da Mentoria); o cookie da Mentoria nunca vai para o TEC.
// - Os cookies do TEC ficam presos em Path=/tec/ e sem Domain.
// - O HTML espelhado recebe CSP que só deixa o JS da página chamar /tec/ (e o CDN do TEC),
//   para o código do TEC, que roda na nossa origem, não alcançar /api/.
import { getSessionUser, SESSION_COOKIE } from './auth';
import type { Db } from './db';
import { TEC_CHANNEL, TEC_HOSTS as TEC_HOST_LIST, TEC_ORIGIN, TEC_PREFIX, toProxyUrl } from '../src/lib/tec-url';

export { TEC_PREFIX, toProxyUrl };

const TEC_HOSTS = new Set(TEC_HOST_LIST);

/** Ajusta um Set-Cookie do TEC para valer só no espelho. */
export function rewriteSetCookie(cookie: string): string {
  const parts = cookie.split(';').map((p) => p.trim()).filter(Boolean);
  const [pair, ...attrs] = parts;
  const kept = attrs.filter((a) => !/^(domain|path)=/i.test(a));
  return [pair, `Path=${TEC_PREFIX}/`, ...kept].join('; ');
}

/** Cookies enviados ao TEC: todos menos o da Mentoria. */
export function tecCookieHeader(header: string | null): string | null {
  if (!header) return null;
  const kept = header
    .split(';')
    .map((c) => c.trim())
    .filter((c) => c && !c.startsWith(`${SESSION_COOKIE}=`));
  return kept.length ? kept.join('; ') : null;
}

/**
 * Script injetado no topo de cada página espelhada:
 * - reescreve para /tec/ as chamadas fetch/XHR com caminho absoluto do TEC;
 * - observa as respostas JSON de envio de resposta e conta acertos/erros;
 * - avisa a página "TEC (teste)" pelo BroadcastChannel 'tec-proxy'.
 * Os nomes dos campos do TEC ainda não são conhecidos: por isso também manda um registro
 * curto de cada chamada POST, para ajustar a contagem depois do primeiro teste com login.
 */
export const TEC_AGENT_SCRIPT = `(() => {
  if (window.__tecAgent) return; window.__tecAgent = true;
  const P = ${JSON.stringify(TEC_PREFIX)};
  const HOSTS = ${JSON.stringify([...TEC_HOSTS])};
  const fix = (u) => {
    try {
      if (typeof u !== 'string') return u;
      if (u.startsWith('//')) u = 'https:' + u;
      if (/^https?:/i.test(u)) { const x = new URL(u); return HOSTS.includes(x.host) ? P + x.pathname + x.search + x.hash : u; }
      if (u.startsWith('/') && !u.startsWith(P + '/')) return P + u;
    } catch (e) {}
    return u;
  };
  let chan = null; try { chan = new BroadcastChannel(${JSON.stringify(TEC_CHANNEL)}); } catch (e) {}
  const send = (msg) => { try { if (chan) chan.postMessage(msg); } catch (e) {} };
  const CORRECT_KEYS = ['acertou', 'correta', 'certa', 'acerto', 'respostaCorreta', 'correct', 'isCorrect'];
  const verdict = (data, depth) => {
    if (!data || typeof data !== 'object' || depth > 4) return null;
    for (const k of CORRECT_KEYS) if (typeof data[k] === 'boolean') return data[k];
    for (const v of Object.values(data)) { const r = verdict(v, depth + 1); if (r !== null) return r; }
    return null;
  };
  const inspect = (method, url, status, text) => {
    if (String(method).toUpperCase() === 'GET') return;
    let data = null; try { data = JSON.parse(text); } catch (e) {}
    const correct = verdict(data, 0);
    send({ type: 'request', method: String(method).toUpperCase(), url: String(url), status, correct, sample: String(text || '').slice(0, 600) });
    if (correct !== null) send({ type: 'answer', correct, url: String(url) });
  };
  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    let req = input;
    if (typeof input === 'string') req = fix(input);
    else if (input instanceof Request) { const f = fix(input.url.replace(location.origin, '')); if (f !== input.url) req = new Request(f, input); }
    const method = (init && init.method) || (input instanceof Request ? input.method : 'GET');
    return origFetch.call(this, req, init).then((res) => {
      try { res.clone().text().then((t) => inspect(method, res.url, res.status, t)); } catch (e) {}
      return res;
    });
  };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    const args = Array.prototype.slice.call(arguments); args[1] = fix(url);
    this.__tec = { method, url: args[1] };
    this.addEventListener('load', () => { try { inspect(this.__tec.method, this.__tec.url, this.status, this.responseType === '' || this.responseType === 'text' ? this.responseText : ''); } catch (e) {} });
    return open.apply(this, args);
  };
  // Bloqueios de CSP aparecem na lista "O que o espelho viu", para achar o que falta liberar.
  document.addEventListener('securitypolicyviolation', (e) => {
    send({ type: 'request', method: 'BLOQUEADO', url: String(e.blockedURI || ''), status: 0, correct: null, sample: 'CSP ' + e.violatedDirective });
  });
  send({ type: 'page', url: location.pathname + location.search });
})();`;

const ATTRS = ['href', 'src', 'action', 'data-url', 'data-href', 'formaction'];

class AttrRewriter implements HTMLRewriterElementContentHandlers {
  element(el: Element) {
    for (const attr of ATTRS) {
      const value = el.getAttribute(attr);
      if (value) {
        const next = toProxyUrl(value);
        if (next !== value) el.setAttribute(attr, next);
      }
    }
    // Os scripts de integridade (SRI) do TEC não batem depois de reescritos: tira a checagem.
    if (el.hasAttribute('integrity')) el.removeAttribute('integrity');
  }
}

class HeadInjector implements HTMLRewriterElementContentHandlers {
  element(el: Element) {
    el.prepend(`<script>${TEC_AGENT_SCRIPT}</script>`, { html: true });
  }
}

// Hosts que as páginas do TEC usam além dele mesmo: CDN, fontes e o reCAPTCHA do login.
const TEC_EXTRA_HOSTS = [
  'https://*.tecconcursos.com.br',
  'wss://*.tecconcursos.com.br',
  'https://*.googleapis.com',
  'https://fonts.gstatic.com',
  'https://www.google.com',
  'https://www.gstatic.com',
  'https://www.recaptcha.net',
  'https://recaptcha.net',
];

export function proxiedCsp(origin: string): string {
  const extra = TEC_EXTRA_HOSTS.join(' ');
  return [
    // Sem o host da Mentoria inteiro: só /tec/, para o JS do TEC não chamar /api/.
    `connect-src ${origin}${TEC_PREFIX}/ ${extra}`,
    `form-action ${origin}${TEC_PREFIX}/`,
    `frame-src ${origin}${TEC_PREFIX}/ ${extra} https://www.youtube.com`,
    `frame-ancestors 'self'`,
  ].join('; ');
}

function forbidden(message: string, status = 403) {
  return new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

export async function handleTecProxy(request: Request, db: Db, fetcher: typeof fetch = fetch): Promise<Response> {
  const user = await getSessionUser(db, request);
  if (!user || user.role !== 'mentor') {
    return forbidden('O espelho do TEC é um teste só do mentor. Entre na Mentoria como mentor.');
  }
  const url = new URL(request.url);
  const rest = url.pathname.slice(TEC_PREFIX.length) || '/';
  const target = new URL(`${rest}${url.search}`, TEC_ORIGIN);

  const headers = new Headers();
  for (const name of ['accept', 'accept-language', 'content-type', 'user-agent', 'x-requested-with', 'cache-control', 'pragma']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const cookie = tecCookieHeader(request.headers.get('cookie'));
  if (cookie) headers.set('cookie', cookie);
  const referer = request.headers.get('referer');
  if (referer) {
    try {
      const ref = new URL(referer);
      if (ref.origin === url.origin && ref.pathname.startsWith(`${TEC_PREFIX}/`)) {
        headers.set('referer', `${TEC_ORIGIN}${ref.pathname.slice(TEC_PREFIX.length)}${ref.search}`);
      }
    } catch {
      /* referer inválido: não manda */
    }
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') headers.set('origin', TEC_ORIGIN);

  const upstream = await fetcher(target.toString(), {
    method: request.method,
    headers,
    body: request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer(),
    redirect: 'manual',
  });

  const out = new Headers();
  upstream.headers.forEach((value, name) => {
    const lower = name.toLowerCase();
    if (['set-cookie', 'content-length', 'content-encoding', 'transfer-encoding', 'content-security-policy', 'x-frame-options', 'strict-transport-security', 'location'].includes(lower)) return;
    out.set(name, value);
  });
  const setCookies = typeof upstream.headers.getSetCookie === 'function' ? upstream.headers.getSetCookie() : [];
  for (const c of setCookies) out.append('Set-Cookie', rewriteSetCookie(c));
  const location = upstream.headers.get('location');
  if (location) out.set('Location', toProxyUrl(new URL(location, target).toString()));
  out.set('Cache-Control', 'no-store');
  out.set('X-Robots-Tag', 'noindex');

  const type = upstream.headers.get('content-type') ?? '';
  if (/text\/html/i.test(type)) {
    out.set('Content-Security-Policy', proxiedCsp(url.origin));
    const shaped = new Response(upstream.body, { status: upstream.status, headers: out });
    return new HTMLRewriter()
      .on('head', new HeadInjector())
      .on('a, link, script, img, iframe, form, input, button, source', new AttrRewriter())
      .transform(shaped);
  }
  if (/text\/css/i.test(type)) {
    const css = (await upstream.text()).replace(/url\((['"]?)\/(?!\/)/g, `url($1${TEC_PREFIX}/`);
    return new Response(css, { status: upstream.status, headers: out });
  }
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
