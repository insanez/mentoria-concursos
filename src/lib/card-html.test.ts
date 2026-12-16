import { describe, expect, it } from 'vitest';
import { cardHtmlToText, sanitizeCardHtml } from './card-html';

describe('sanitizeCardHtml', () => {
  it('mantém a formatação simples', () => {
    expect(sanitizeCardHtml('<b>a</b> <i>b</i> <u>c</u> <s>d</s><ul><li>x</li></ul>')).toBe(
      '<b>a</b> <i>b</i> <u>c</u> <s>d</s><ul><li>x</li></ul>',
    );
    expect(sanitizeCardHtml('<strong>a</strong><em>b</em>')).toBe('<b>a</b><i>b</i>');
  });

  it('mantém só as cores da paleta', () => {
    expect(sanitizeCardHtml('<span style="background-color: rgb(254, 240, 138);">x</span>')).toBe(
      '<span style="background-color:#fef08a">x</span>',
    );
    expect(sanitizeCardHtml('<span style="color:#DC2626">x</span>')).toBe('<span style="color:#dc2626">x</span>');
    expect(sanitizeCardHtml('<span style="color: rgb(0,0,0); background: white">x</span>')).toBe('x');
  });

  it('remove scripts, eventos, links e imagens', () => {
    expect(sanitizeCardHtml('<script>alert(1)</script>ok')).toBe('ok');
    expect(sanitizeCardHtml('<img src=x onerror="alert(1)">ok')).toBe('ok');
    expect(sanitizeCardHtml('<b onclick="alert(1)">a</b>')).toBe('<b>a</b>');
    expect(sanitizeCardHtml('<a href="javascript:alert(1)">link</a>')).toBe('link');
    expect(sanitizeCardHtml('<style>b{}</style><iframe src="x"></iframe>t')).toBe('t');
    expect(sanitizeCardHtml('<span title="a>b" onmouseover=alert(1)>c</span>')).toBe('c');
  });

  it('escapa texto e fecha tags abertas', () => {
    expect(sanitizeCardHtml('1 < 2 & 3 > 2')).toBe('1 &lt; 2 &amp; 3 &gt; 2');
    expect(sanitizeCardHtml('<b>aberto')).toBe('<b>aberto</b>');
    expect(sanitizeCardHtml('</i>x')).toBe('x');
  });

  it('converte estilos de texto colado (Google Docs)', () => {
    const docs =
      '<b style="font-weight:normal;" id="docs-internal-guid-1"><span style="font-weight:700;">Peculato</span><span style="font-style:italic;text-decoration:underline;"> art. 312</span></b>';
    expect(sanitizeCardHtml(docs)).toBe('<b>Peculato</b><i><u> art. 312</u></i>');
  });

  it('texto puro', () => {
    expect(cardHtmlToText('<b>a</b>&nbsp;&amp; <br>b')).toBe('a & b');
    expect(cardHtmlToText('<div><br></div>')).toBe('');
  });
});
