import { useCallback, useEffect, useRef, useState } from 'react';
import { Bold, Eraser, Italic, List, ListOrdered, Strikethrough, Underline } from 'lucide-react';
import { cardHtmlToText, HIGHLIGHT_COLORS, sanitizeCardHtml, TEXT_COLORS } from '@/lib/card-html';
import { cn } from '@/lib/utils';

/** Conteúdo formatado de um card (o HTML vem higienizado do Worker e é higienizado de novo aqui). */
export function CardHtml({ html, className }: { html: string; className?: string }) {
  return <div className={cn('card-html', className)} dangerouslySetInnerHTML={{ __html: sanitizeCardHtml(html) }} />;
}

type Command = 'bold' | 'italic' | 'underline' | 'strikeThrough' | 'insertUnorderedList' | 'insertOrderedList';

const TOGGLES: { cmd: Command; label: string; icon: typeof Bold; key?: string }[] = [
  { cmd: 'bold', label: 'Negrito (Ctrl+B)', icon: Bold },
  { cmd: 'italic', label: 'Itálico (Ctrl+I)', icon: Italic },
  { cmd: 'underline', label: 'Sublinhado (Ctrl+U)', icon: Underline },
  { cmd: 'strikeThrough', label: 'Tachado', icon: Strikethrough },
];
const LISTS: { cmd: Command; label: string; icon: typeof Bold }[] = [
  { cmd: 'insertUnorderedList', label: 'Lista com marcadores', icon: List },
  { cmd: 'insertOrderedList', label: 'Lista numerada', icon: ListOrdered },
];

function exec(cmd: string, value?: string) {
  if (typeof document.execCommand !== 'function') return;
  try {
    document.execCommand('styleWithCSS', false, 'true');
  } catch {
    // Navegador sem styleWithCSS: segue com o padrão.
  }
  document.execCommand(cmd, false, value);
}

function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Editor simples com barra de formatação: negrito, itálico, sublinhado, tachado,
 * marca-texto, cor da letra, listas e limpar. Texto colado é higienizado na hora.
 */
export function RichTextEditor({
  value,
  onChange,
  placeholder,
  minHeight = 72,
  compact = false,
  id,
  ariaLabel,
}: {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeight?: number;
  /** Barra menor (alternativas da múltipla escolha). */
  compact?: boolean;
  id?: string;
  ariaLabel?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const lastEmitted = useRef<string | null>(null);
  const [active, setActive] = useState<Record<string, boolean>>({});
  const [focused, setFocused] = useState(false);
  const [empty, setEmpty] = useState(!cardHtmlToText(value));

  // Valor vindo de fora (abrir outro card, limpar o formulário).
  useEffect(() => {
    const el = ref.current;
    if (!el || value === lastEmitted.current) return;
    el.innerHTML = sanitizeCardHtml(value);
    lastEmitted.current = value;
    setEmpty(!cardHtmlToText(value));
  }, [value]);

  const emit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const html = el.innerHTML;
    lastEmitted.current = html;
    setEmpty(!cardHtmlToText(html));
    onChange(html);
  }, [onChange]);

  const refreshActive = useCallback(() => {
    if (typeof document.queryCommandState !== 'function') return;
    const next: Record<string, boolean> = {};
    for (const t of [...TOGGLES, ...LISTS]) {
      try {
        next[t.cmd] = document.queryCommandState(t.cmd);
      } catch {
        next[t.cmd] = false;
      }
    }
    setActive(next);
  }, []);

  useEffect(() => {
    if (!focused) return;
    document.addEventListener('selectionchange', refreshActive);
    return () => document.removeEventListener('selectionchange', refreshActive);
  }, [focused, refreshActive]);

  const run = (cmd: string, val?: string) => {
    ref.current?.focus();
    exec(cmd, val);
    emit();
    refreshActive();
  };

  const btn =
    'inline-flex h-9 min-w-9 sm:h-7 sm:min-w-7 shrink-0 items-center justify-center rounded px-1 text-foreground/80 hover:bg-accent hover:text-accent-foreground touch-manipulation';
  const keep = (e: React.SyntheticEvent) => e.preventDefault(); // não tira a seleção do texto (mouse e toque)

  return (
    <div
      className={cn(
        'min-w-0 rounded-md border border-input bg-background transition-colors',
        focused && 'ring-2 ring-ring',
      )}
    >
      {!compact || focused ? (
      <div
        role="toolbar"
        aria-label="Formatação"
        className="flex flex-wrap items-center gap-0.5 border-b border-border bg-muted/50 px-1.5 py-1 rounded-t-md"
      >
        {TOGGLES.map(({ cmd, label, icon: Icon }) => (
          <button
            key={cmd}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={active[cmd] ?? false}
            className={cn(btn, active[cmd] && 'bg-accent text-accent-foreground')}
            onMouseDown={keep}
            onPointerDown={keep}
            onClick={() => run(cmd)}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        ))}
        <span className="mx-1 h-4 w-px shrink-0 bg-border" />
        <span className="hidden sm:inline text-[11px] text-muted-foreground mr-0.5">Marca</span>
        {HIGHLIGHT_COLORS.map((c) => (
          <button
            key={c.id}
            type="button"
            title={`Marca-texto ${c.label.toLowerCase()}`}
            aria-label={`Marca-texto ${c.label.toLowerCase()}`}
            className="h-7 w-7 sm:h-5 sm:w-5 shrink-0 rounded border border-black/10 hover:scale-110 transition-transform touch-manipulation"
            style={{ backgroundColor: c.value }}
            onMouseDown={keep}
            onPointerDown={keep}
            onClick={() => run('hiliteColor', c.value)}
          />
        ))}
        {!compact ? (
          <>
            <span className="mx-1 h-4 w-px shrink-0 bg-border" />
            {TEXT_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                title={`Letra ${c.label.toLowerCase()}`}
                aria-label={`Letra ${c.label.toLowerCase()}`}
                className={cn(btn, 'font-bold text-sm')}
                style={{ color: c.value }}
                onMouseDown={keep}
                onPointerDown={keep}
                onClick={() => run('foreColor', c.value)}
              >
                A
              </button>
            ))}
            <span className="mx-1 h-4 w-px shrink-0 bg-border" />
            {LISTS.map(({ cmd, label, icon: Icon }) => (
              <button
                key={cmd}
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={active[cmd] ?? false}
                className={cn(btn, active[cmd] && 'bg-accent text-accent-foreground')}
                onMouseDown={keep}
                onPointerDown={keep}
                onClick={() => run(cmd)}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            ))}
          </>
        ) : null}
        <span className="mx-1 h-4 w-px shrink-0 bg-border" />
        <button
          type="button"
          title="Limpar formatação do trecho selecionado"
          aria-label="Limpar formatação"
          className={cn(btn, 'gap-1 text-xs')}
          onMouseDown={keep}
          onPointerDown={keep}
          onClick={() => {
            run('removeFormat');
            run('hiliteColor', 'transparent');
          }}
        >
          <Eraser className="h-3.5 w-3.5" />
          {!compact ? 'Limpar' : null}
        </button>
      </div>
      ) : null}
      <div
        ref={ref}
        id={id}
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel}
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        data-empty={empty ? 'true' : 'false'}
        className={cn('rich-editor card-html px-3 py-2 text-base sm:text-sm outline-none', compact && !focused ? 'rounded-md' : 'rounded-b-md')}
        style={{ minHeight }}
        onInput={emit}
        onFocus={() => {
          setFocused(true);
          refreshActive();
        }}
        onBlur={() => setFocused(false)}
        onKeyUp={refreshActive}
        onPaste={(e) => {
          const html = e.clipboardData.getData('text/html');
          const text = e.clipboardData.getData('text/plain');
          if (!html && !text) return;
          e.preventDefault();
          const clean = html ? sanitizeCardHtml(html) : escapeHtml(text).replace(/\r?\n/g, '<br>');
          exec('insertHTML', clean);
          emit();
        }}
      />
    </div>
  );
}
