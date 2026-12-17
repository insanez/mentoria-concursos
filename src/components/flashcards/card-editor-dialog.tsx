import { useEffect, useId, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cardHtmlToText } from '@/lib/card-html';
import type { Flashcard, FlashcardInput, FlashcardKind, FlashcardOrigin } from '@/lib/flashcard-types';
import { flashcardsApi } from '@/lib/flashcards-api';
import { cn } from '@/lib/utils';
import { RichTextEditor } from './rich-text-editor';

export interface SubjectSuggestion {
  subject: string;
  topics: string[];
}

export interface CardDefaults {
  subject?: string;
  topic?: string | null;
  origin?: FlashcardOrigin | null;
}

const KIND_LABELS: Record<FlashcardKind, string> = {
  ce: 'Certo ou Errado',
  mc: 'Múltipla escolha',
  open: 'Pergunta aberta',
};
const KIND_SHORT: Record<FlashcardKind, string> = { ce: 'Certo/Errado', mc: 'Múltipla', open: 'Aberta' };
const LETTERS = 'ABCDE';

interface FormState {
  kind: FlashcardKind;
  subject: string;
  topic: string;
  front: string;
  back: string;
  comment: string;
  options: string[];
  answer: string | null;
  origin: FlashcardOrigin | null;
}

function initialState(card: Flashcard | null, defaults: CardDefaults | undefined, keep?: FormState): FormState {
  if (card) {
    return {
      kind: card.kind,
      subject: card.subject,
      topic: card.topic ?? '',
      front: card.front_html,
      back: card.back_html,
      comment: card.comment_html,
      options: card.kind === 'mc' ? card.options : ['', '', '', '', ''],
      answer: card.answer,
      origin: card.origin,
    };
  }
  return {
    kind: keep?.kind ?? 'ce',
    subject: keep?.subject ?? defaults?.subject ?? '',
    topic: keep?.topic ?? defaults?.topic ?? '',
    front: '',
    back: '',
    comment: '',
    options: ['', '', '', '', ''],
    answer: null,
    origin: keep?.origin ?? defaults?.origin ?? 'wrong',
  };
}

/** Criar ou editar um card: tipo, matéria/assunto, enunciado, gabarito e comentário. */
export function CardEditorDialog({
  open,
  onOpenChange,
  card,
  defaults,
  suggestions,
  onSave,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Card para editar; null cria um novo. */
  card: Flashcard | null;
  defaults?: CardDefaults;
  suggestions: SubjectSuggestion[];
  /** Mentor editando o card de um aluno: troca a gravação e mostra "Cancelar". Padrão: o aluno edita o próprio card. */
  onSave?: (id: string, input: FlashcardInput) => Promise<Flashcard>;
  onSaved: (card: Flashcard) => void;
}) {
  const uid = useId();
  const [form, setForm] = useState<FormState>(() => initialState(card, defaults));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState(0);

  useEffect(() => {
    if (!open) return;
    setForm(initialState(card, defaults));
    setError(null);
    setSavedCount(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao abrir
  }, [open, card]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const topicsFor =
    suggestions.find((s) => s.subject.toLocaleLowerCase('pt-BR') === form.subject.trim().toLocaleLowerCase('pt-BR'))
      ?.topics ?? [];

  const toInput = (): FlashcardInput | string => {
    if (!form.subject.trim()) return 'Informe a matéria.';
    if (!cardHtmlToText(form.front)) return 'Preencha o enunciado.';
    const base = {
      subject: form.subject.trim(),
      topic: form.topic.trim() || null,
      kind: form.kind,
      front_html: form.front,
      comment_html: form.comment,
      origin: form.origin,
    };
    if (form.kind === 'ce') {
      if (form.answer !== 'C' && form.answer !== 'E') return 'Marque o gabarito: Certo ou Errado.';
      return { ...base, answer: form.answer };
    }
    if (form.kind === 'mc') {
      // Alternativas vazias no fim são ignoradas; no meio, não.
      const opts = [...form.options];
      while (opts.length > 0 && !cardHtmlToText(opts[opts.length - 1])) opts.pop();
      if (opts.length < 2) return 'Preencha pelo menos 2 alternativas.';
      const emptyIdx = opts.findIndex((o) => !cardHtmlToText(o));
      if (emptyIdx >= 0) return `Preencha a alternativa ${LETTERS[emptyIdx]} ou apague-a.`;
      const idx = Number(form.answer);
      if (form.answer === null || !Number.isInteger(idx) || idx >= opts.length) return 'Marque a alternativa correta.';
      return { ...base, options: opts, answer: String(idx) };
    }
    if (!cardHtmlToText(form.back)) return 'Preencha a resposta.';
    return { ...base, back_html: form.back };
  };

  const save = async (another: boolean) => {
    const input = toInput();
    if (typeof input === 'string') {
      setError(input);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = card ? await (onSave ?? flashcardsApi.update)(card.id, input) : await flashcardsApi.create(input);
      onSaved(saved);
      if (another && !card) {
        setForm((f) => initialState(null, defaults, f));
        setSavedCount((n) => n + 1);
      } else {
        onOpenChange(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const optionCount = Math.max(2, form.options.length);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-sm:inset-0 max-sm:top-0 max-sm:left-0 max-sm:translate-x-0 max-sm:translate-y-0 max-sm:w-full max-sm:max-w-none max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:rounded-none max-sm:border-0 max-sm:p-4 max-sm:pb-0 content-start grid-cols-[minmax(0,1fr)]">
        <DialogHeader>
          <DialogTitle>{card ? 'Editar card' : 'Novo card'}</DialogTitle>
          <DialogDescription>Cole a questão e o comentário mais relevante. Use a barra para destacar o que importa.</DialogDescription>
        </DialogHeader>

        <div role="radiogroup" aria-label="Tipo de questão" className="flex gap-1 rounded-lg border border-border bg-muted p-1">
          {(Object.keys(KIND_LABELS) as FlashcardKind[]).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={form.kind === k}
              onClick={() => setForm((f) => ({ ...f, kind: k, answer: f.kind === k ? f.answer : null }))}
              className={cn(
                'flex-1 rounded-md px-2 py-2 sm:py-1.5 text-sm transition-colors cursor-pointer touch-manipulation',
                form.kind === k ? 'bg-card text-primary font-semibold shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="hidden sm:inline">{KIND_LABELS[k]}</span>
              <span className="sm:hidden">{KIND_SHORT[k]}</span>
            </button>
          ))}
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor={`${uid}-subject`}>Matéria</Label>
            <Input
              id={`${uid}-subject`}
              list={`${uid}-subjects`}
              value={form.subject}
              onChange={(e) => set('subject', e.target.value)}
              placeholder="Ex.: Direito Penal"
              className="h-10 sm:h-9 text-base sm:text-sm"
            />
            <datalist id={`${uid}-subjects`}>
              {suggestions.map((s) => (
                <option key={s.subject} value={s.subject} />
              ))}
            </datalist>
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${uid}-topic`}>Assunto (opcional)</Label>
            <Input
              id={`${uid}-topic`}
              list={`${uid}-topics`}
              value={form.topic}
              onChange={(e) => set('topic', e.target.value)}
              placeholder="Ex.: Crimes contra a administração pública"
              className="h-10 sm:h-9 text-base sm:text-sm"
            />
            <datalist id={`${uid}-topics`}>
              {topicsFor.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>
        </div>

        <div className="space-y-1">
          <Label htmlFor={`${uid}-front`}>{form.kind === 'open' ? 'Frente (pergunta)' : 'Enunciado'}</Label>
          <RichTextEditor
            id={`${uid}-front`}
            ariaLabel="Enunciado"
            value={form.front}
            onChange={(v) => set('front', v)}
            placeholder="Cole aqui a questão..."
            minHeight={80}
          />
        </div>

        {form.kind === 'ce' ? (
          <div className="space-y-1">
            <Label>Gabarito</Label>
            <div className="grid grid-cols-2 gap-2 max-w-xs">
              {(['C', 'E'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={form.answer === v}
                  onClick={() => set('answer', v)}
                  className={cn(
                    'rounded-md border-2 px-3 py-2.5 sm:py-2 text-sm font-semibold transition-colors cursor-pointer touch-manipulation',
                    v === 'C'
                      ? 'text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900'
                      : 'text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900',
                    form.answer === v &&
                      (v === 'C'
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50'
                        : 'border-rose-600 bg-rose-50 dark:bg-rose-950/50'),
                  )}
                >
                  {v === 'C' ? 'Certo' : 'Errado'}
                  {form.answer === v ? ' ✓' : ''}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {form.kind === 'mc' ? (
          <div className="space-y-1.5">
            <Label>
              Alternativas <span className="font-normal text-muted-foreground">· marque a correta</span>
            </Label>
            {form.options.slice(0, optionCount).map((opt, idx) => (
              <div key={idx} className="flex items-start gap-2">
                <button
                  type="button"
                  aria-label={`Marcar ${LETTERS[idx]} como correta`}
                  aria-pressed={form.answer === String(idx)}
                  onClick={() => set('answer', String(idx))}
                  className={cn(
                    'mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold cursor-pointer touch-manipulation',
                    form.answer === String(idx)
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-border text-muted-foreground hover:border-emerald-500',
                  )}
                >
                  {LETTERS[idx]}
                </button>
                <div className="flex-1 min-w-0">
                  <RichTextEditor
                    compact
                    ariaLabel={`Alternativa ${LETTERS[idx]}`}
                    value={opt}
                    minHeight={34}
                    onChange={(v) =>
                      setForm((f) => {
                        const options = [...f.options];
                        options[idx] = v;
                        return { ...f, options };
                      })
                    }
                  />
                </div>
                {form.options.length > 2 ? (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="mt-1"
                    aria-label={`Apagar alternativa ${LETTERS[idx]}`}
                    onClick={() =>
                      setForm((f) => {
                        const options = f.options.filter((_, i) => i !== idx);
                        const ans = f.answer === null ? null : Number(f.answer);
                        const answer = ans === null || ans === idx ? null : String(ans > idx ? ans - 1 : ans);
                        return { ...f, options, answer };
                      })
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                ) : null}
              </div>
            ))}
            {form.options.length < 5 ? (
              <Button type="button" size="xs" variant="ghost" onClick={() => set('options', [...form.options, ''])}>
                <Plus className="h-3 w-3" /> Alternativa
              </Button>
            ) : null}
          </div>
        ) : null}

        {form.kind === 'open' ? (
          <div className="space-y-1">
            <Label htmlFor={`${uid}-back`}>Verso (resposta)</Label>
            <RichTextEditor id={`${uid}-back`} ariaLabel="Resposta" value={form.back} onChange={(v) => set('back', v)} minHeight={60} />
          </div>
        ) : null}

        <div className="space-y-1">
          <Label htmlFor={`${uid}-comment`}>Comentário (por que errei / o que lembrar)</Label>
          <RichTextEditor
            id={`${uid}-comment`}
            ariaLabel="Comentário"
            value={form.comment}
            onChange={(v) => set('comment', v)}
            placeholder="O comentário mais relevante da questão..."
            minHeight={64}
          />
        </div>

        <div className="space-y-1">
          <Label>Por que virou card?</Label>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['wrong', 'Errei'],
                ['doubt', 'Acertei com dúvida'],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={form.origin === v}
                onClick={() => set('origin', form.origin === v ? null : v)}
                className={cn(
                  'rounded-full border px-3 py-1.5 sm:py-1 text-xs cursor-pointer touch-manipulation',
                  form.origin === v ? 'border-primary/40 bg-accent text-accent-foreground font-medium' : 'border-border text-muted-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {error ? <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p> : null}
        {savedCount > 0 && !error ? (
          <p className="text-xs text-emerald-700 dark:text-emerald-400">
            {savedCount === 1 ? '1 card salvo.' : `${savedCount} cards salvos.`} Pode criar o próximo.
          </p>
        ) : null}

        <DialogFooter className="sticky bottom-0 z-10 -mx-5 -mb-5 mt-1 flex-row justify-between gap-2 border-t border-border bg-card px-5 py-3 max-sm:-mx-4 max-sm:-mb-0 max-sm:px-4 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {!card ? (
            <Button type="button" variant="outline" disabled={saving} onClick={() => void save(true)}>
              <span className="sm:hidden">Salvar + outro</span>
              <span className="hidden sm:inline">Salvar e criar outro</span>
            </Button>
          ) : onSave ? (
            <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
          ) : (
            <span />
          )}
          <Button type="button" disabled={saving} onClick={() => void save(false)}>
            {saving ? 'Salvando...' : 'Salvar card'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
