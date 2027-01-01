import { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, Pencil, Plus, Trash2 } from 'lucide-react';
import { DurationField, durationMinutes, splitMinutes } from '@/components/shared/duration-field';
import { selectClass } from '@/components/plans/plan-form-utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatDateBr } from '@/lib/domain';
import { MOCK_EXAM_KIND_LABEL, MOCK_EXAM_KINDS, suggestedScore, type MockExam, type MockExamInput, type MockExamKind } from '@/lib/mock-exams';
import { mockExamsApi } from '@/lib/mock-exams-api';
import { formatMinutes, PLAN_TIMEZONE, todayInZone } from '@/lib/plan-calc';
import { RANKING_POINTS_PER_HOUR, RANKING_POINTS_PER_MOCK_EXAM } from '@/lib/ranking';
import { useStudyRegistered } from '@/lib/study-timer';

const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const toInt = (v: string) => (v.trim() === '' ? 0 : Number(v));
/** Aceita vírgula ou ponto decimal ("72,5"). */
const toDecimal = (v: string) => (v.trim() === '' ? NaN : Number(v.trim().replace(',', '.')));

/** Cadastrar ou corrigir um simulado. A nota vem calculada pelo gabarito e pode ser trocada. */
export function MockExamDialog({
  open,
  onOpenChange,
  exam = null,
  initialMinutes = null,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exam?: MockExam | null;
  /** Tempo marcado no cronômetro do topo. */
  initialMinutes?: number | null;
  onSave: (input: MockExamInput) => Promise<void>;
}) {
  const today = todayInZone(PLAN_TIMEZONE);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<MockExamKind>('certo_errado');
  const [examDate, setExamDate] = useState(today);
  const [correct, setCorrect] = useState('');
  const [wrong, setWrong] = useState('');
  const [blank, setBlank] = useState('');
  // null = segue a nota calculada; texto = nota digitada (prova com peso ou outra regra).
  const [score, setScore] = useState<string | null>(null);
  const [maxScore, setMaxScore] = useState<string | null>(null);
  const [time, setTime] = useState(splitMinutes(null));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(exam?.title ?? '');
    setKind(exam?.kind ?? 'certo_errado');
    setExamDate(exam?.exam_date ?? today);
    setCorrect(exam ? String(exam.correct) : '');
    setWrong(exam ? String(exam.wrong) : '');
    setBlank(exam?.blank ? String(exam.blank) : '');
    const total = exam ? exam.correct + exam.wrong + exam.blank : 0;
    setScore(exam && exam.score !== suggestedScore(exam.kind, exam.correct, exam.wrong) ? String(exam.score).replace('.', ',') : null);
    setMaxScore(exam && exam.max_score !== total ? String(exam.max_score).replace('.', ',') : null);
    setTime(splitMinutes(exam ? exam.duration_minutes : initialMinutes));
    setError(null);
  }, [open, exam, today, initialMinutes]);

  const [c, w, b] = [correct, wrong, blank].map(toInt);
  const valid = [c, w, b].every((n) => Number.isInteger(n) && n >= 0);
  const filled = valid && c + w > 0;
  const scoreText = score ?? (filled ? String(suggestedScore(kind, c, w)) : '');
  const maxText = maxScore ?? (filled ? String(c + w + b) : '');

  const submit = async () => {
    if (!title.trim()) return setError('Informe o nome do simulado.');
    if (!filled) return setError('Informe quantas questões acertou e errou, em números inteiros.');
    const [s, max] = [toDecimal(scoreText), toDecimal(maxText)];
    if (!Number.isFinite(s) || !Number.isFinite(max) || max <= 0) return setError('Informe a nota e a nota máxima.');
    if (s > max) return setError('A nota não pode passar da nota máxima.');
    const duration = durationMinutes(time);
    if (duration === undefined) return setError('Tempo inválido: use horas e minutos inteiros, até 24 horas.');
    setSaving(true);
    setError(null);
    try {
      await onSave({
        ...(exam ? { id: exam.id } : {}),
        title: title.trim(),
        kind,
        exam_date: examDate,
        correct: c,
        wrong: w,
        blank: b,
        score: s,
        max_score: max,
        duration_minutes: duration,
      });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{exam ? 'Editar simulado' : 'Cadastrar simulado'}</DialogTitle>
          <DialogDescription>Cada simulado vale {RANKING_POINTS_PER_MOCK_EXAM} pontos no ranking, seja qual for a nota, mais {RANKING_POINTS_PER_HOUR} pontos por hora.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="me-title">Nome do simulado</Label>
            <Input id="me-title" maxLength={120} placeholder="Ex.: 1º simulado PMAL" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="me-kind">Tipo de prova</Label>
              <select id="me-kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value as MockExamKind)}>
                {MOCK_EXAM_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {MOCK_EXAM_KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="me-date">Data</Label>
              <Input id="me-date" type="date" required max={today} value={examDate} onChange={(e) => setExamDate(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label htmlFor="me-correct">Certas</Label>
              <Input id="me-correct" inputMode="numeric" value={correct} onChange={(e) => setCorrect(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="me-wrong">Erradas</Label>
              <Input id="me-wrong" inputMode="numeric" value={wrong} onChange={(e) => setWrong(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="me-blank">Em branco</Label>
              <Input id="me-blank" inputMode="numeric" value={blank} onChange={(e) => setBlank(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="me-score">Nota</Label>
              <Input id="me-score" value={scoreText} onChange={(e) => setScore(e.target.value === '' ? null : e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="me-max">Nota máxima</Label>
              <Input id="me-max" value={maxText} onChange={(e) => setMaxScore(e.target.value === '' ? null : e.target.value)} />
            </div>
          </div>
          <DurationField id="me-time" label="Tempo que levou (opcional)" value={time} onChange={setTime} />
          <p className="text-[11px] text-muted-foreground">
            A nota é calculada sozinha: {kind === 'certo_errado' ? 'certas menos erradas' : '1 ponto por questão certa'}. Se a prova tiver
            outra regra, digite a nota que saiu no resultado.
          </p>
          {error ? <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p> : null}
          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : exam ? 'Salvar alterações' : 'Salvar simulado'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Lista de simulados do aluno (tela Desempenho). O aluno muda só os que ele cadastrou; o mentor muda todos. */
export function MockExamsCard({ isMentor, studentId }: { isMentor: boolean; studentId?: string }) {
  const [exams, setExams] = useState<MockExam[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ exam: MockExam | null } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setExams(await mockExamsApi.list(studentId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar os simulados.');
    }
  }, [studentId]);

  useEffect(() => {
    void load();
  }, [load]);
  useStudyRegistered(load);

  const remove = async (id: string) => {
    setConfirming(null);
    try {
      await mockExamsApi.remove(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível apagar.');
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-1.5 text-sm">
              <ClipboardCheck className="h-4 w-4 text-primary" /> Simulados{exams && exams.length > 0 ? ` (${exams.length})` : ''}
            </CardTitle>
            <p className="text-[11px] text-muted-foreground">
              Cada simulado vale {RANKING_POINTS_PER_MOCK_EXAM} pontos no ranking, seja qual for a nota.
            </p>
          </div>
          <Button size="xs" onClick={() => setDialog({ exam: null })}>
            <Plus className="h-3 w-3" /> Cadastrar simulado
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {error ? <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p> : null}
        {!exams && !error ? <p className="text-xs text-muted-foreground">Carregando...</p> : null}
        {exams?.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum simulado cadastrado ainda.</p> : null}
        <ul className="divide-y divide-border">
          {exams?.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-xs">
              <div className="min-w-0 flex-1 basis-40">
                <p className="break-words font-medium">{e.title}</p>
                <p className="text-[11px] text-muted-foreground">
                  {formatDateBr(e.exam_date)} · {MOCK_EXAM_KIND_LABEL[e.kind]} · {e.correct} certas, {e.wrong} erradas
                  {e.blank > 0 ? `, ${e.blank} em branco` : ''}
                  {e.duration_minutes ? ` · ${formatMinutes(e.duration_minutes)}` : ''}
                  {e.created_by_mentor ? ' · cadastrado pelo mentor' : ''}
                </p>
              </div>
              <p className="whitespace-nowrap text-muted-foreground">
                <span className="text-sm font-bold tabular-nums text-foreground">{fmt(e.score)}</span> de {fmt(e.max_score)}
              </p>
              {isMentor || !e.created_by_mentor ? (
                confirming === e.id ? (
                  <span className="flex items-center gap-1.5">
                    Apagar?
                    <Button size="xs" variant="destructive" onClick={() => void remove(e.id)}>
                      Sim
                    </Button>
                    <Button size="xs" variant="ghost" onClick={() => setConfirming(null)}>
                      Não
                    </Button>
                  </span>
                ) : (
                  <span className="flex items-center">
                    <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Editar ${e.title}`} onClick={() => setDialog({ exam: e })}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Apagar ${e.title}`} onClick={() => setConfirming(e.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </span>
                )
              ) : null}
            </li>
          ))}
        </ul>
      </CardContent>
      <MockExamDialog
        open={dialog !== null}
        onOpenChange={(open) => (open ? null : setDialog(null))}
        exam={dialog?.exam ?? null}
        onSave={async (input) => {
          await mockExamsApi.save(studentId ? { ...input, student_id: studentId } : input);
          await load();
        }}
      />
    </Card>
  );
}
