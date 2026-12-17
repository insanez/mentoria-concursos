// Higienização do HTML dos flashcards (sem DOM, roda no Worker e no navegador).
//
// Só passam formatações simples: negrito, itálico, sublinhado, tachado, marca-texto e cor
// da letra (apenas as cores da paleta), listas, parágrafos e quebras de linha. As tags são
// reconstruídas do zero, sem nenhum atributo além do style da paleta, então nada de script,
// link ou evento passa. Estilos de texto colado (Google Docs, Word, sites) viram tags simples.

export const HIGHLIGHT_COLORS = [
  { id: 'yellow', label: 'Amarelo', value: '#fef08a' },
  { id: 'green', label: 'Verde', value: '#bbf7d0' },
  { id: 'pink', label: 'Rosa', value: '#fbcfe8' },
  { id: 'blue', label: 'Azul', value: '#bae6fd' },
] as const;

export const TEXT_COLORS = [
  { id: 'red', label: 'Vermelho', value: '#dc2626' },
  { id: 'blue', label: 'Azul', value: '#2563eb' },
  { id: 'green', label: 'Verde', value: '#16a34a' },
] as const;

const HIGHLIGHTS = new Set<string>(HIGHLIGHT_COLORS.map((c) => c.value));
const TEXTS = new Set<string>(TEXT_COLORS.map((c) => c.value));

/** Tags que viram elas mesmas (sem atributos). */
const SIMPLE: Record<string, string> = {
  b: 'b',
  strong: 'b',
  i: 'i',
  em: 'i',
  u: 'u',
  ins: 'u',
  s: 's',
  strike: 's',
  del: 's',
  sub: 'sub',
  sup: 'sup',
  p: 'p',
  div: 'div',
  ul: 'ul',
  ol: 'ol',
  li: 'li',
  blockquote: 'blockquote',
  h1: 'p',
  h2: 'p',
  h3: 'p',
  h4: 'p',
  h5: 'p',
  h6: 'p',
};


/** Tags descartadas com tudo o que têm dentro. */
const DROP = new Set(['script', 'style', 'head', 'title', 'iframe', 'object', 'embed', 'template', 'svg', 'math', 'textarea', 'select', 'noscript', 'button', 'input', 'video', 'audio', 'canvas', 'xml', 'meta', 'link', 'img', 'picture', 'source', 'form']);
const BLOCKISH = new Set(['tr', 'table', 'dt', 'dd', 'figure', 'section', 'article', 'header', 'footer', 'pre']);

export function normalizeColor(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  let m = v.match(/^#([0-9a-f]{3})$/);
  if (m) return '#' + m[1].split('').map((c) => c + c).join('');
  m = v.match(/^#([0-9a-f]{6})$/);
  if (m) return v;
  m = v.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([\d.]+)\s*)?\)$/);
  if (m) {
    if (m[4] !== undefined && Number(m[4]) === 0) return null;
    return '#' + [m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('');
  }
  return null;
}

interface StyleInfo {
  bold?: boolean;
  notBold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  background?: string;
}

function parseStyle(attrs: string): StyleInfo {
  const m = attrs.match(/\bstyle\s*=\s*("([^"]*)"|'([^']*)')/i);
  if (!m) return {};
  const css = (m[2] ?? m[3] ?? '').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const info: StyleInfo = {};
  for (const decl of css.split(';')) {
    const idx = decl.indexOf(':');
    if (idx < 0) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const value = decl.slice(idx + 1).trim().toLowerCase().replace(/\s*!important$/, '');
    if (prop === 'font-weight') {
      const n = Number(value);
      if (value === 'bold' || value === 'bolder' || (Number.isFinite(n) && n >= 600)) info.bold = true;
      if (value === 'normal' || value === 'lighter' || (Number.isFinite(n) && n > 0 && n < 600)) info.notBold = true;
    } else if (prop === 'font-style') {
      if (value === 'italic' || value === 'oblique') info.italic = true;
    } else if (prop === 'text-decoration' || prop === 'text-decoration-line') {
      if (value.includes('underline')) info.underline = true;
      if (value.includes('line-through')) info.strike = true;
    } else if (prop === 'color') {
      const c = normalizeColor(value);
      if (c && TEXTS.has(c)) info.color = c;
    } else if (prop === 'background-color' || prop === 'background') {
      const c = normalizeColor(value);
      if (c && HIGHLIGHTS.has(c)) info.background = c;
    }
  }
  return info;
}

function escapeText(text: string): string {
  return text
    .replace(/&(?!(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});)/gi, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const TOKEN = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^>]*>?|<\?[^>]*>?|<\/?[a-zA-Z](?:[^>"']|"[^"]*"|'[^']*')*>?/g;

/** Devolve um HTML seguro e simples a partir de qualquer HTML (do editor ou colado). */
export function sanitizeCardHtml(input: unknown): string {
  if (typeof input !== 'string' || input === '') return '';
  const html = input.length > 200_000 ? input.slice(0, 200_000) : input;
  let out = '';
  const stack: { tag: string; close: string }[] = [];
  let dropDepth = 0;
  let dropTag = '';
  let last = 0;

  const emitText = (text: string) => {
    if (dropDepth > 0 || !text) return;
    out += escapeText(text);
  };

  for (const match of html.matchAll(TOKEN)) {
    emitText(html.slice(last, match.index));
    last = match.index + match[0].length;
    const token = match[0];
    const tagMatch = token.match(/^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([\s\S]*?)\/?>?$/);
    if (!tagMatch) continue; // comentário, doctype etc.
    const closing = tagMatch[1] === '/';
    const name = tagMatch[2].toLowerCase();
    const attrs = tagMatch[3] ?? '';

    if (dropDepth > 0) {
      if (name === dropTag) dropDepth += closing ? -1 : 1;
      continue;
    }
    if (DROP.has(name)) {
      if (!closing && !/\/\s*>?$/.test(token) && !['img', 'meta', 'link', 'source', 'input', 'embed'].includes(name)) {
        dropDepth = 1;
        dropTag = name;
      }
      continue;
    }
    if (name === 'br') {
      if (!closing) out += '<br>';
      continue;
    }

    if (closing) {
      const idx = stack.map((s) => s.tag).lastIndexOf(name);
      if (idx < 0) continue;
      while (stack.length > idx) out += stack.pop()!.close;
      if (BLOCKISH.has(name)) out += '<br>';
      continue;
    }

    // Abertura: tag simples + formatações vindas do style.
    const style = parseStyle(attrs);
    let open = '';
    let close = '';
    const wrap = (tag: string, attr = '') => {
      open += `<${tag}${attr}>`;
      close = `</${tag}>` + close;
    };
    const simple = SIMPLE[name];
    // Tags fora de SIMPLE (span, a, tabelas, desconhecidas) somem e o texto fica.
    if (simple && !(simple === 'b' && style.notBold)) wrap(simple);
    if (style.background || style.color) {
      const css = [style.background ? `background-color:${style.background}` : '', style.color ? `color:${style.color}` : '']
        .filter(Boolean)
        .join(';');
      wrap('span', ` style="${css}"`);
    }
    if (style.bold && simple !== 'b') wrap('b');
    if (style.italic && simple !== 'i') wrap('i');
    if (style.underline && simple !== 'u') wrap('u');
    if (style.strike && simple !== 's') wrap('s');
    out += open;
    stack.push({ tag: name, close });
  }
  emitText(html.slice(last));
  while (stack.length) out += stack.pop()!.close;

  return tidy(out);
}

/** Remove formatações vazias e quebras sobrando no começo e no fim. */
function tidy(html: string): string {
  let prev = '';
  let s = html;
  while (prev !== s) {
    prev = s;
    s = s.replace(/<(b|i|u|s|sub|sup|span)(?: [^>]*)?><\/\1>/g, '');
  }
  s = s.replace(/^(?:\s|<br>|<div><br><\/div>|<p><br><\/p>|&nbsp;)+/, '');
  s = s.replace(/(?:\s|<br>|<div><br><\/div>|<p><br><\/p>|&nbsp;)+$/, '');
  return s;
}

/** Enunciado em texto puro para a lista do mentor (uma linha, cortado). */
export function cardRowText(html: string): string {
  return cardHtmlToText(html).slice(0, 200);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Texto puro (para conferir se está vazio e para listas). */
export function cardHtmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>|<\/(p|div|li)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}
