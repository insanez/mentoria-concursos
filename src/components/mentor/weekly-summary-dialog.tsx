// Resumo da semana do aluno, pronto para colar no WhatsApp, com comentário sugerido pela IA.
import { useEffect, useState } from 'react';
import { Copy, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { summaryPeriod, weeklySummaryText, type WeeklySummaryData } from '@/lib/mentor-tools';
import { mentorToolsApi } from '@/lib/mentor-tools-api';
import { todayInZone } from '@/lib/plan-calc';
import { selectClass } from '@/components/plans/plan-form-utils';

type Period = 'last7' | 'prevweek';

export function WeeklySummaryDialog({
  open,
  onOpenChange,
  students,
  initialStudentId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  students: { id: string; full_name: string }[];
  initialStudentId: string | null;
}) {
  const [studentId, setStudentId] = useState<string>('');
  const [period, setPeriod] = useState<Period>('last7');
  const [data, setData] = useState<WeeklySummaryData | null>(null);
  const [comment, setComment] = useState('');
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) setStudentId(initialStudentId ?? students[0]?.id ?? '');
  }, [open, initialStudentId, students]);

  const range = summaryPeriod(period, todayInZone());

  useEffect(() => {
    if (!open || !studentId) return;
    let alive = true;
    setLoading(true);
    setError(null);
    setComment('');
    setCopied(false);
    mentorToolsApi
      .weeklySummary(studentId, range.start, range.end)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setText(weeklySummaryText(d));
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Não foi possível montar o resumo.'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [open, studentId, range.start, range.end]);

  const suggest = async () => {
    setThinking(true);
    setError(null);
    try {
      const r = await mentorToolsApi.weeklySummaryComment(studentId, range.start, range.end);
      setComment(r.comment);
      if (data) setText(weeklySummaryText(data, r.comment));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'A IA não respondeu agora.');
    } finally {
      setThinking(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError('Não foi possível copiar. Selecione o texto e copie à mão.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Resumo da semana</DialogTitle>
          <DialogDescription>
            Pronto para colar no WhatsApp. Você pode mudar o texto antes de copiar.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="ws-student">Aluno</Label>
              <select id="ws-student" className={selectClass} value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="ws-period">Período</Label>
              <select id="ws-period" className={selectClass} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
                <option value="last7">Últimos 7 dias</option>
                <option value="prevweek">Semana passada (seg a dom)</option>
              </select>
            </div>
          </div>
          <Textarea
            rows={12}
            value={loading ? 'Montando o resumo...' : text}
            onChange={(e) => {
              setText(e.target.value);
              setCopied(false);
            }}
            aria-label="Texto do resumo"
            className="font-mono text-xs"
            disabled={loading}
          />
          {comment ? <p className="text-[11px] text-muted-foreground">Comentário da IA incluído no fim. Confira antes de mandar.</p> : null}
          {error ? <p className="text-xs text-rose-600">{error}</p> : null}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={loading || thinking || !data} onClick={() => void suggest()}>
            <Sparkles className="h-3.5 w-3.5" /> {thinking ? 'Pensando...' : comment ? 'Outro comentário' : 'Sugerir comentário (IA)'}
          </Button>
          <Button disabled={loading || !text} onClick={() => void copy()}>
            <Copy className="h-3.5 w-3.5" /> {copied ? 'Copiado!' : 'Copiar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
