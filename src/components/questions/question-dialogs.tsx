import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type {
  GenerateResult,
  Question,
  QuestionAnswer,
  QuestionBlockOption,
  QuestionEdit,
  QuestionLaw,
  QuestionLawInput,
} from '@/lib/question-types';
import { questionsApi } from '@/lib/questions-api';

/** O Select do Radix não aceita valor vazio. */
const NONE = 'nenhum';
const EMPTY_LAW: QuestionLawInput = { name: '', reference: '', template_id: null, block_id: null, law_text: '' };

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function ErrorText({ children }: { children: string | null }) {
  return children ? <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{children}</p> : null;
}

/** Cadastra ou edita uma lei: nome, texto e o bloco do plano a que ela pertence. */
export function LawDialog({ lawId, onClose, onSaved }: { /** null = lei nova */ lawId: string | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<QuestionLawInput | null>(lawId ? null : EMPTY_LAW);
  const [blocks, setBlocks] = useState<QuestionBlockOption[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    const load = async () => {
      try {
        const [options, law] = await Promise.all([questionsApi.blocks(), lawId ? questionsApi.law(lawId) : null]);
        if (stale) return;
        setBlocks(options);
        if (law) {
          const { name, reference, template_id, block_id, law_text } = law;
          setForm({ name, reference, template_id, block_id, law_text });
        }
      } catch (err) {
        if (!stale) setError(message(err));
      }
    };
    void load();
    return () => {
      stale = true;
    };
  }, [lawId]);

  const set = (patch: Partial<QuestionLawInput>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const save = async () => {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      await (lawId ? questionsApi.updateLaw(lawId, form) : questionsApi.createLaw(form));
      onSaved();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };

  const templates = [...new Map((blocks ?? []).map((b) => [b.template_id, b.template_name]))];
  const templateBlocks = (blocks ?? []).filter((b) => b.template_id === form?.template_id);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{lawId ? 'Texto da lei' : 'Nova lei'}</DialogTitle>
          <DialogDescription>
            Cole o texto atualizado (ex.: do Planalto). A IA só usa o que estiver aqui, e cada questão precisa citar um trecho literal.
          </DialogDescription>
        </DialogHeader>
        {form && blocks ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="law-name">Nome</Label>
                <Input id="law-name" value={form.name} maxLength={200} onChange={(e) => set({ name: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="law-reference">Número</Label>
                <Input
                  id="law-reference"
                  value={form.reference}
                  maxLength={200}
                  placeholder="Lei 5.346/1992"
                  onChange={(e) => set({ reference: e.target.value })}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="law-template">Concurso</Label>
                <Select
                  value={form.template_id ?? NONE}
                  onValueChange={(v) => set({ template_id: v === NONE ? null : v, block_id: null })}
                >
                  <SelectTrigger id="law-template">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Nenhum</SelectItem>
                    {form.template_id && !templates.some(([id]) => id === form.template_id) ? (
                      <SelectItem value={form.template_id}>Modelo ainda não importado</SelectItem>
                    ) : null}
                    {templates.map(([id, name]) => (
                      <SelectItem key={id} value={id}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="law-block">Bloco do plano</Label>
                <Select
                  value={form.block_id ?? NONE}
                  disabled={!form.template_id}
                  onValueChange={(v) => set({ block_id: v === NONE ? null : v })}
                >
                  <SelectTrigger id="law-block">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-w-[calc(100vw-2rem)]">
                    <SelectItem value={NONE}>Nenhum</SelectItem>
                    {form.block_id && !templateBlocks.some((b) => b.id === form.block_id) ? (
                      <SelectItem value={form.block_id}>Bloco ainda não importado</SelectItem>
                    ) : null}
                    {templateBlocks.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {`${b.discipline_name}: ${b.topic}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="law-text">Texto da lei</Label>
              <Textarea
                id="law-text"
                className="min-h-64 font-mono text-xs"
                value={form.law_text}
                placeholder="Art. 1º ..."
                onChange={(e) => set({ law_text: e.target.value })}
              />
              <p className="text-[11px] text-muted-foreground">{form.law_text.length.toLocaleString('pt-BR')} caracteres</p>
            </div>
          </>
        ) : error ? null : (
          <p className="text-sm text-muted-foreground">Carregando...</p>
        )}
        <ErrorText>{error}</ErrorText>
        <DialogFooter>
          <Button size="sm" disabled={busy || !form?.name.trim()} onClick={() => void save()}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Pede questões à IA. Tudo entra como "aguardando revisão". */
export function GenerateDialog({ law, onClose, onDone }: { law: QuestionLaw; onClose: () => void; onDone: (r: GenerateResult) => void }) {
  const [count, setCount] = useState('10');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = Number(count);
  const valid = Number.isInteger(n) && n >= 1 && n <= 20;
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone(await questionsApi.generate(law.id, n));
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Gerar questões com IA</DialogTitle>
          <DialogDescription>
            {law.name}. Cada geração usa o trecho seguinte da lei, até percorrer o texto todo. As questões entram como aguardando revisão.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="generate-count">Quantidade (até 20)</Label>
          <Input id="generate-count" type="number" min={1} max={20} value={count} onChange={(e) => setCount(e.target.value)} />
        </div>
        {busy ? <p role="status" className="text-xs text-muted-foreground">Gerando. Pode levar até um minuto...</p> : null}
        <ErrorText>{error}</ErrorText>
        <DialogFooter>
          <Button size="sm" disabled={busy || !valid} onClick={() => void run()}>
            Gerar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const TEXT_FIELDS: { key: Exclude<keyof QuestionEdit, 'answer' | 'article'>; label: string; max: number }[] = [
  { key: 'intro', label: 'Comando', max: 500 },
  { key: 'statement', label: 'Enunciado', max: 2000 },
  { key: 'law_excerpt', label: 'Trecho da lei', max: 5000 },
  { key: 'explanation', label: 'Explicação', max: 2000 },
];

export function EditQuestionDialog({ question, onClose, onSaved }: { question: Question; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<QuestionEdit>(() => {
    const { article, intro, statement, answer, law_excerpt, explanation } = question;
    return { article, intro, statement, answer, law_excerpt, explanation };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<QuestionEdit>) => setForm((f) => ({ ...f, ...patch }));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await questionsApi.update(question.id, form);
      onSaved();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Editar questão #{question.id}</DialogTitle>
          <DialogDescription>{question.law_name}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="question-article">Artigo</Label>
            <Input id="question-article" value={form.article} maxLength={200} onChange={(e) => set({ article: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="question-answer">Gabarito</Label>
            <Select value={form.answer} onValueChange={(v) => set({ answer: v as QuestionAnswer })}>
              <SelectTrigger id="question-answer">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="C">Certo</SelectItem>
                <SelectItem value="E">Errado</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {TEXT_FIELDS.map((f) => (
          <div key={f.key} className="space-y-1">
            <Label htmlFor={`question-${f.key}`}>{f.label}</Label>
            <Textarea
              id={`question-${f.key}`}
              value={form[f.key]}
              maxLength={f.max}
              onChange={(e) => set({ [f.key]: e.target.value })}
            />
          </div>
        ))}
        <ErrorText>{error}</ErrorText>
        <DialogFooter>
          <Button size="sm" disabled={busy} onClick={() => void save()}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
