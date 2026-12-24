import { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, Clock, EyeOff, Info, Layers, NotebookPen, Plus, Trophy } from 'lucide-react';
import { MockExamDialog } from '@/components/shared/mock-exams';
import { RankBadge } from '@/components/shared/rank-badge';
import { Button } from '@/components/ui/button';
import { mockExamsApi } from '@/lib/mock-exams-api';
import { rankingApi } from '@/lib/ranking-api';
import type { RankingResult, RankingRow } from '@/lib/ranking';
import { cn } from '@/lib/utils';

const fmt = (n: number) => n.toLocaleString('pt-BR');

/** Horas no formato do cartão de rank: 7h58, 3h, 45min. */
function formatHours(total: number): string {
  const m = Math.max(0, Math.round(total));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return rest === 0 ? '0h' : `${rest}min`;
  return rest === 0 ? `${h}h` : `${h}h${String(rest).padStart(2, '0')}`;
}

/**
 * Ranking geral da mentoria (questões, horas, flashcards, redações e simulados, sem % de acerto).
 * O aluno vê os colegas pelo nome curto; o mentor vê os nomes completos e tira/põe alunos no ranking.
 */
export function RankingPage({ isMentor }: { isMentor: boolean }) {
  const [data, setData] = useState<RankingResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [mockOpen, setMockOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await rankingApi.get());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar o ranking.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (row: RankingRow) => {
    if (!row.student_id) return;
    setSaving(row.student_id);
    try {
      await rankingApi.setHidden(row.student_id, !row.hidden);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.');
    } finally {
      setSaving(null);
    }
  };

  const ranked = data?.rows.filter((r) => r.position !== null) ?? [];
  const outside = data?.rows.filter((r) => r.position === null) ?? [];
  const me = ranked.find((r) => r.is_me);
  const perHour = data?.points_per_hour ?? 10;
  const perQuestion = data?.points_per_question ?? 5;
  const perFlashcard = data?.points_per_flashcard ?? 3;
  const perEssay = data?.points_per_essay ?? 500;
  const perMock = data?.points_per_mock_exam ?? 500;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <Trophy className="h-5 w-5 text-amber-500" /> Ranking da mentoria
          </h1>
          <p className="text-xs text-muted-foreground">Ranking geral, desde o começo da mentoria · questões, horas, flashcards, redações e simulados</p>
        </div>
        {!isMentor ? (
          <Button size="sm" onClick={() => setMockOpen(true)}>
            <Plus className="h-4 w-4" /> Cadastrar simulado
          </Button>
        ) : null}
      </div>

      {error ? (
        <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
          {error}
        </p>
      ) : null}
      {!data && !error ? <p className="text-sm text-muted-foreground">Carregando...</p> : null}

      {data ? (
        <>
          {isMentor ? (
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              <Kpi label="Alunos no ranking" value={`${ranked.length} de ${data.rows.length}`} />
              <Kpi label="Questões da turma" value={fmt(ranked.reduce((s, r) => s + r.questions, 0))} />
              <Kpi label="Horas da turma" value={formatHours(ranked.reduce((s, r) => s + r.minutes, 0))} />
            </div>
          ) : null}

          {ranked.length > 0 ? (
            <div className="rounded-xl border border-border bg-card p-3 shadow-sm sm:p-4">
              <Podium rows={ranked.slice(0, 3)} />
            </div>
          ) : (
            <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
              Ninguém no ranking ainda.
            </p>
          )}

          {me ? <MyPosition me={me} above={ranked[(me.position ?? 1) - 2]} perHour={perHour} perQuestion={perQuestion} /> : null}

          {ranked.length > 0 || outside.length > 0 ? (
            <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
              <div
                className={cn(
                  'hidden items-center gap-2 border-b border-border px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground xl:grid',
                  isMentor ? 'grid-cols-[3rem_1fr_5.5rem_5rem_5.5rem_5.5rem_5.5rem_5.5rem_7rem]' : 'grid-cols-[3rem_1fr_5.5rem_5rem_5.5rem_5.5rem_5.5rem_5.5rem]',
                )}
              >
                <span>#</span>
                <span>Aluno</span>
                <span className="text-right">Questões</span>
                <span className="text-right">Horas</span>
                <span className="text-right">Flashcards</span>
                <span className="text-right">Redações</span>
                <span className="text-right">Simulados</span>
                <span className="text-right">Pontos</span>
                {isMentor ? <span className="text-right">No ranking</span> : null}
              </div>
              {[...ranked, ...outside].map((r, i) => (
                <div
                  key={r.student_id ?? `${r.position}-${i}`}
                  className={cn(
                    'grid grid-cols-[2.5rem_1fr_auto] items-center gap-2 border-b border-border px-3 py-2.5 last:border-0 sm:px-4',
                    isMentor ? 'xl:grid-cols-[3rem_1fr_5.5rem_5rem_5.5rem_5.5rem_5.5rem_5.5rem_7rem]' : 'xl:grid-cols-[3rem_1fr_5.5rem_5rem_5.5rem_5.5rem_5.5rem_5.5rem]',
                    r.is_me && 'bg-accent/70',
                    r.hidden && 'bg-muted/40 text-muted-foreground',
                  )}
                >
                  <span className="text-sm font-bold tabular-nums">{r.position ? `${r.position}º` : '–'}</span>
                  <span className="flex min-w-0 items-center gap-2">
                    {r.hidden ? <EyeOff className="h-4 w-4 shrink-0" /> : <RankBadge rank={r.rank} size={30} />}
                    <span className="min-w-0">
                      <span className={cn('block truncate text-sm', r.is_me ? 'font-semibold' : 'font-medium')}>
                        {r.is_me ? 'Você' : r.name}
                        {r.hidden ? (
                          <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal">fora do ranking</span>
                        ) : null}
                      </span>
                      <span className="block text-[11px] text-muted-foreground">
                        {r.group ? <GroupTag group={r.group} /> : null}
                        <span className="xl:hidden">
                          {fmt(r.questions)} questões · <Clock className="inline h-3 w-3" /> {formatHours(r.minutes)} ·{' '}
                          <Layers className="inline h-3 w-3" /> {fmt(r.flashcards)}
                          {r.essays > 0 ? (
                            <>
                              {' '}
                              · <span className="whitespace-nowrap"><NotebookPen className="inline h-3 w-3" /> {fmt(r.essays)} {r.essays === 1 ? 'redação' : 'redações'}</span>
                            </>
                          ) : null}
                          {r.mock_exams > 0 ? (
                            <>
                              {' '}
                              · <span className="whitespace-nowrap"><ClipboardCheck className="inline h-3 w-3" /> {fmt(r.mock_exams)} {r.mock_exams === 1 ? 'simulado' : 'simulados'}</span>
                            </>
                          ) : null}
                        </span>
                      </span>
                    </span>
                  </span>
                  <span className="hidden text-right text-sm tabular-nums xl:block">{fmt(r.questions)}</span>
                  <span className="hidden text-right text-sm tabular-nums xl:block">{formatHours(r.minutes)}</span>
                  <span className="hidden text-right text-sm tabular-nums xl:block">{fmt(r.flashcards)}</span>
                  <span className="hidden text-right text-sm tabular-nums xl:block">{fmt(r.essays)}</span>
                  <span className="hidden text-right text-sm tabular-nums xl:block">{fmt(r.mock_exams)}</span>
                  <span className={cn('flex items-center justify-end gap-2 text-right text-sm font-bold tabular-nums', !r.hidden && 'text-primary')}>
                    <span>
                      {fmt(r.points)}
                      <span className="text-[10px] font-medium text-muted-foreground xl:hidden"> pts</span>
                    </span>
                    {isMentor ? (
                      <span className="xl:hidden">
                        <Toggle on={!r.hidden} busy={saving === r.student_id} onClick={() => void toggle(r)} name={r.name} />
                      </span>
                    ) : null}
                  </span>
                  {isMentor ? (
                    <span className="hidden justify-end xl:flex">
                      <Toggle on={!r.hidden} busy={saving === r.student_id} onClick={() => void toggle(r)} name={r.name} />
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground sm:p-4">
            <p className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Info className="h-4 w-4 text-primary" /> Como contam os pontos
            </p>
            <ul className="grid gap-1 sm:grid-cols-3">
              <li>
                <b className="text-foreground">{perQuestion} pontos</b> por questão resolvida (plano semanal e banco de questões)
              </li>
              <li>
                <b className="text-foreground">{perHour} pontos</b> por hora de estudo registrada nas sessões
              </li>
              <li>
                <b className="text-foreground">{perFlashcard} pontos</b> por flashcard estudado
              </li>
              <li>
                <b className="text-foreground">{perEssay} pontos</b> por redação da meta marcada como entregue
              </li>
              <li>
                <b className="text-foreground">{perMock} pontos</b> por simulado cadastrado, seja qual for a nota
              </li>
            </ul>
            {isMentor ? (
              <p className="mt-2">Os alunos veem os colegas pelo primeiro nome e a inicial do sobrenome. Quem está fora do ranking não aparece para eles.</p>
            ) : null}
          </div>
        </>
      ) : null}

      {!isMentor ? (
        <MockExamDialog
          open={mockOpen}
          onOpenChange={setMockOpen}
          onSave={async (input) => {
            await mockExamsApi.save(input);
            await load();
          }}
        />
      ) : null}
    </div>
  );
}

/** Turma do aluno (sigla do concurso do plano). */
function GroupTag({ group }: { group: string }) {
  return (
    <span className="mr-1.5 inline-block rounded bg-muted px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-foreground/80">
      {group}
    </span>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3 shadow-sm">
      <p className="text-[11px] text-muted-foreground sm:text-xs">{label}</p>
      <p className="text-lg font-bold tabular-nums sm:text-2xl">{value}</p>
    </div>
  );
}

const MEDAL = ['from-amber-300 to-amber-500', 'from-slate-200 to-slate-400', 'from-orange-300 to-orange-600'];
const STAND = ['from-amber-400/25 to-amber-400/5', 'from-slate-400/25 to-slate-400/5', 'from-orange-500/20 to-orange-500/5'];
const STAND_HEIGHT = ['h-24 sm:h-28', 'h-16 sm:h-20', 'h-12 sm:h-14'];

/** Pódio com os 3 primeiros (2º, 1º, 3º da esquerda para a direita). */
function Podium({ rows }: { rows: RankingRow[] }) {
  const order = [rows[1], rows[0], rows[2]];
  return (
    <div className="grid grid-cols-3 items-end gap-2 px-1 pt-2 sm:gap-4 sm:px-8">
      {order.map((r, i) => {
        if (!r) return <div key={`vazio-${i}`} />;
        const place = (r.position ?? 1) - 1;
        return (
          <div key={r.student_id ?? r.position} className="flex min-w-0 flex-col items-center text-center">
            <div className="relative">
              <RankBadge rank={r.rank} size={place === 0 ? 76 : 60} />
              <span
                className={cn(
                  'absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-b text-xs font-bold text-slate-900 shadow ring-2 ring-card',
                  MEDAL[place],
                )}
              >
                {r.position}
              </span>
            </div>
            <p className={cn('mt-2 w-full truncate font-semibold', place === 0 ? 'text-sm sm:text-base' : 'text-xs sm:text-sm')}>
              {r.is_me ? 'Você' : r.name}
            </p>
            {r.group ? (
              <p className="text-[11px] text-muted-foreground">
                <GroupTag group={r.group} />
              </p>
            ) : null}
            <p className="text-[11px] text-muted-foreground">
              {fmt(r.questions)} questões · {formatHours(r.minutes)}
            </p>
            <p className="text-[11px] text-muted-foreground">{fmt(r.flashcards)} flashcards</p>
            {r.essays + r.mock_exams > 0 ? (
              <p className="text-[11px] text-muted-foreground">
                {[
                  r.essays > 0 ? `${fmt(r.essays)} ${r.essays === 1 ? 'redação' : 'redações'}` : null,
                  r.mock_exams > 0 ? `${fmt(r.mock_exams)} ${r.mock_exams === 1 ? 'simulado' : 'simulados'}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : null}
            <p className="text-sm font-bold tabular-nums text-primary">{fmt(r.points)} pts</p>
            <div
              className={cn(
                'mt-2 flex w-full items-start justify-center rounded-t-lg border border-b-0 border-border bg-gradient-to-b pt-2',
                STAND[place],
                STAND_HEIGHT[place],
              )}
            >
              {place === 0 ? <Trophy className="h-5 w-5 text-amber-500" /> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MyPosition({ me, above, perHour, perQuestion }: { me: RankingRow; above?: RankingRow; perHour: number; perQuestion: number }) {
  const gap = above ? above.points - me.points + 1 : 0;
  // Uma hora de estudo com questões: umas 30 questões + os pontos da hora.
  const hours = Math.max(1, Math.ceil(gap / (30 * perQuestion + perHour)));
  return (
    <div className="flex items-center gap-3 rounded-xl border border-primary/40 bg-accent p-3 sm:p-4">
      <p className="w-12 shrink-0 text-center text-2xl font-bold tabular-nums">{me.position}º</p>
      <RankBadge rank={me.rank} size={44} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Sua posição no ranking</p>
        <p className="text-xs text-muted-foreground">
          <b className="text-foreground">{fmt(me.points)} pts</b>
          {above ? (
            <>
              {' '}
              · faltam <b className="text-foreground">{fmt(gap)} pts</b> para passar {above.name} (umas {hours} {hours > 1 ? 'horas' : 'hora'} de estudo com questões)
            </>
          ) : (
            ' · você está em primeiro! Agora é manter o ritmo.'
          )}
        </p>
      </div>
    </div>
  );
}

function Toggle({ on, busy, onClick, name }: { on: boolean; busy: boolean; onClick: () => void; name: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`${name} no ranking`}
      disabled={busy}
      onClick={onClick}
      className={cn(
        'inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors disabled:opacity-50',
        on ? 'bg-primary' : 'bg-input',
      )}
    >
      <span className={cn('h-4 w-4 rounded-full bg-white shadow transition-transform', on && 'translate-x-4')} />
    </button>
  );
}
