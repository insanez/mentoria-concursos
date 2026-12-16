import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  computeAccuracyPercent,
  computeCorrectQuestions,
  formatAccuracy,
  getTodayKey,
} from '@/lib/domain';
import { useMentoria } from '@/lib/mentoria-context';
import type { StudyActivity, StudyLog } from '@/types/database';

interface QuickLogDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activity: StudyActivity | null;
  editingLog?: StudyLog | null;
  subjectName: string;
  topicTitle: string;
  alreadyLoggedQuestions?: number;
}

export function QuickLogDialog({
  open,
  onOpenChange,
  activity,
  editingLog = null,
  subjectName,
  topicTitle,
  alreadyLoggedQuestions = 0,
}: QuickLogDialogProps) {
  const { createStudyLog, updateStudyLog, updateActivity } = useMentoria();

  const [totalStr, setTotalStr] = useState('');
  const [wrongStr, setWrongStr] = useState('0');
  const [blankStr, setBlankStr] = useState('0');
  const [notes, setNotes] = useState('');
  const [loggedDate, setLoggedDate] = useState(getTodayKey());
  const [markCompleted, setMarkCompleted] = useState(true);
  const [completedTouched, setCompletedTouched] = useState(false);
  const [markTheoryDone, setMarkTheoryDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setCompletedTouched(false);
    if (editingLog) {
      setTotalStr(String(editingLog.total_questions));
      setWrongStr(String(editingLog.wrong_questions));
      setBlankStr(String(editingLog.blank_questions));
      setNotes(editingLog.notes);
      setLoggedDate(editingLog.logged_date);
      setMarkCompleted(activity?.is_completed ?? true);
      setMarkTheoryDone(editingLog.marks_theory_done);
    } else {
      const remaining =
        activity?.target_questions != null
          ? Math.max(0, activity.target_questions - alreadyLoggedQuestions)
          : '';
      setTotalStr(remaining !== '' && remaining > 0 ? String(remaining) : '');
      setWrongStr('0');
      setBlankStr('0');
      setNotes('');
      setLoggedDate(getTodayKey());
      setMarkCompleted(true);
      setMarkTheoryDone(activity?.activity_type === 'teoria');
    }
  }, [open, editingLog, activity, alreadyLoggedQuestions]);

  const handleTotalChange = (val: string) => {
    setTotalStr(val);
    if (
      !completedTouched &&
      !editingLog &&
      activity?.target_questions != null &&
      activity.target_questions > 0
    ) {
      const nextTotal = Number.parseInt(val || '0', 10) || 0;
      setMarkCompleted(
        alreadyLoggedQuestions + nextTotal >= activity.target_questions,
      );
    }
  };

  const total = Number.parseInt(totalStr || '0', 10) || 0;
  const wrong = Number.parseInt(wrongStr || '0', 10) || 0;
  const blank = Number.parseInt(blankStr || '0', 10) || 0;
  const invalidCounts =
    total < 0 || wrong < 0 || blank < 0 || wrong + blank > total;
  const correct = invalidCounts
    ? 0
    : computeCorrectQuestions(total, wrong, blank);
  const accuracy = invalidCounts
    ? null
    : computeAccuracyPercent(total, correct);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activity && !editingLog) return;

    if (total <= 0 && !notes.trim() && !markTheoryDone) {
      setFormError('Informe a quantidade de questões ou uma observação.');
      return;
    }
    if (invalidCounts) {
      setFormError(
        'A soma de erradas e em branco não pode ser maior que o total de questões.',
      );
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      if (editingLog) {
        await updateStudyLog(editingLog.id, {
          total_questions: total,
          wrong_questions: wrong,
          blank_questions: blank,
          notes: notes.trim(),
          logged_date: loggedDate,
          marks_theory_done: markTheoryDone,
        });
      } else if (activity) {
        await createStudyLog({
          activity_id: activity.id,
          topic_id: activity.topic_id,
          logged_date: loggedDate,
          total_questions: total,
          wrong_questions: wrong,
          blank_questions: blank,
          notes: notes.trim(),
          marks_theory_done: markTheoryDone,
        });
      }

      if (activity) {
        const shouldMarkCompleted =
          markCompleted ||
          (activity.target_questions != null &&
            alreadyLoggedQuestions + (editingLog ? 0 : total) >=
              activity.target_questions);
        if (
          shouldMarkCompleted !== activity.is_completed ||
          (markTheoryDone && !activity.theory_marked_studied)
        ) {
          await updateActivity(activity.id, {
            is_completed: shouldMarkCompleted,
            theory_marked_studied:
              activity.theory_marked_studied || markTheoryDone,
          });
        }
      }

      onOpenChange(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Erro ao salvar registro.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editingLog ? 'Corrigir registro' : 'Registrar estudo'}
          </DialogTitle>
          <DialogDescription>
            {subjectName} — {topicTitle}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <Label htmlFor="log-total">Questões</Label>
              <Input
                id="log-total"
                type="number"
                min={0}
                inputMode="numeric"
                autoFocus
                placeholder="50"
                value={totalStr}
                onChange={(e) => handleTotalChange(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="log-wrong">Erradas</Label>
              <Input
                id="log-wrong"
                type="number"
                min={0}
                inputMode="numeric"
                placeholder="10"
                value={wrongStr}
                onChange={(e) => setWrongStr(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="log-blank">Em branco (opc.)</Label>
              <Input
                id="log-blank"
                type="number"
                min={0}
                inputMode="numeric"
                placeholder="0"
                value={blankStr}
                onChange={(e) => setBlankStr(e.target.value)}
              />
            </div>
          </div>

          <div className="rounded-md border border-border bg-muted/50 px-3 py-2 flex items-center justify-between text-xs">
            <span>
              Acertos:{' '}
              <strong className="text-emerald-600 dark:text-emerald-400">
                {invalidCounts ? '—' : correct}
              </strong>
            </span>
            <span>
              Aproveitamento:{' '}
              <strong
                className={
                  accuracy === null
                    ? 'text-muted-foreground'
                    : accuracy >= 75
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : accuracy >= 65
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                }
              >
                {formatAccuracy(accuracy)}
              </strong>
            </span>
          </div>

          <div className="space-y-1">
            <Label htmlFor="log-date">Data do estudo</Label>
            <Input
              id="log-date"
              type="date"
              value={loggedDate}
              onChange={(e) => setLoggedDate(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="log-notes">Observação / Dúvidas (opcional)</Label>
            <Textarea
              id="log-notes"
              rows={2}
              placeholder="Anote dificuldades, artigos para revisar ou dúvidas para o mentor..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          {activity ? (
            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <Checkbox
                  checked={markCompleted}
                  onCheckedChange={(v) => {
                    setCompletedTouched(true);
                    setMarkCompleted(Boolean(v));
                  }}
                />
                <span>
                  Marcar meta como concluída (desmarque se for registro parcial)
                </span>
              </label>

              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <Checkbox
                  checked={markTheoryDone}
                  onCheckedChange={(v) => setMarkTheoryDone(Boolean(v))}
                />
                <span>
                  Marcar teoria/conteúdo deste assunto como estudado no edital
                </span>
              </label>
            </div>
          ) : null}

          {formError ? (
            <p className="text-xs text-rose-600 dark:text-rose-400">
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar registro'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
