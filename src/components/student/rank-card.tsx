import { useMemo, useState } from 'react';
import { Camera } from 'lucide-react';
import { RankBadge } from '@/components/shared/rank-badge';
import { isLocalDevMode } from '@/lib/api';
import { getTodayKey } from '@/lib/domain';
import { useMentoria } from '@/lib/mentoria-context';
import { photoUrl } from '@/lib/photo';
import { photosApi } from '@/lib/photos-api';
import { computeStudentRank, computeStudyTime, rankInput } from '@/lib/rank';
import { computeStreak } from '@/lib/streak';
import { computeDailyStudy, formatHours } from '@/lib/daily-study';
import { cn } from '@/lib/utils';
import { PhotoDialog } from './photo-dialog';
import { PhotoTutorial } from './photo-tutorial';
import { StreakStrip } from './streak-strip';
import { TodayStrip } from './today-strip';

function joinPt(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}

/**
 * Cartão do topo com rank, questões, horas e dias seguidos.
 * O aluno vê o próprio; o mentor (`studentName`) vê o do aluno ativo, com os mesmos números.
 */
export function StudentRankCard({
  studentName,
  onStudyFlashcards,
}: {
  studentName?: string;
  /** Aluno: abre a sessão com os flashcards de hoje. */
  onStudyFlashcards?: () => void;
} = {}) {
  const { session, activeStudentId, logs, activities, topics, planStudy, rankSettings, photos, refreshData } = useMentoria();
  const [photoOpen, setPhotoOpen] = useState(false);
  const photo = photoUrl(activeStudentId ? photos[activeStudentId] : null);
  // A foto é do aluno: o mentor só pode tirar. Sem Worker não há onde guardar.
  const ownPhoto = !studentName && !isLocalDevMode;
  // Registros avulsos + sessões e blocos do plano semanal.
  const study = useMemo(
    () => rankInput(activeStudentId, { logs, activities, topics }, planStudy),
    [activeStudentId, logs, activities, topics, planStudy],
  );
  const result = useMemo(
    () => computeStudentRank(study.logs, study.activities, study.topics, getTodayKey(), rankSettings),
    [study, rankSettings],
  );
  const streak = useMemo(() => computeStreak(study.logs, getTodayKey(), rankSettings.streakDailyMin), [study.logs, rankSettings.streakDailyMin]);
  const time = useMemo(
    () => computeStudyTime(activeStudentId, study.logs, planStudy, getTodayKey(), rankSettings.windowDays),
    [activeStudentId, study.logs, planStudy, rankSettings.windowDays],
  );
  const daily = useMemo(() => computeDailyStudy(activeStudentId, study.logs, planStudy, getTodayKey()), [activeStudentId, study.logs, planStudy]);
  if (!session) return null;
  const firstName = session.profile.full_name.split(' ')[0] || session.profile.full_name;
  const { stats } = result;
  const days = rankSettings.windowDays;
  // Anel de questões: quanto do mínimo de questões do próximo rank já foi feito.
  const nextMin = result.next ? rankSettings.criteria[result.next as keyof typeof rankSettings.criteria]?.minQuestions ?? 0 : 0;
  const questionsLeft = Math.max(0, nextMin - stats.questions);
  const questionsRing = nextMin > 0 ? Math.min(1, stats.questions / nextMin) : 1;
  const questionsHint = !result.next ? (
    'rank máximo'
  ) : questionsLeft > 0 ? (
    <>
      <b className="text-foreground">{questionsLeft.toLocaleString('pt-BR')}</b> para o rank {result.next}
    </>
  ) : (
    `questões do rank ${result.next} batidas`
  );

  return (
    <>
      {ownPhoto && !photo ? <PhotoTutorial onOpenPhoto={() => setPhotoOpen(true)} /> : null}
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="flex items-center gap-4">
          {ownPhoto ? (
            <button
              type="button"
              onClick={() => setPhotoOpen(true)}
              aria-label={`Rank ${result.rank}: ${photo ? 'trocar foto' : 'colocar foto'}`}
              className="group flex shrink-0 cursor-pointer flex-col items-center gap-2 rounded-lg"
            >
              <RankBadge rank={result.rank} photo={photo} size={104} />
              <span className="flex items-center gap-1 text-[11px] font-medium text-primary group-hover:underline">
                <Camera className="h-3 w-3" aria-hidden="true" /> {photo ? 'Trocar foto' : 'Colocar foto'}
              </span>
            </button>
          ) : (
            <div className="flex shrink-0 flex-col items-center gap-2">
              <RankBadge rank={result.rank} photo={photo} size={104} />
              {studentName && photo && activeStudentId ? <RemovePhoto studentId={activeStudentId} onRemoved={refreshData} /> : null}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold truncate">{studentName ? `Rank de ${studentName}` : `Olá, ${firstName}`}</h1>
            <p className="text-xs text-muted-foreground">
              {studentName ? 'Como o aluno vê' : 'Seu rank'} nos últimos {days} dias
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2 text-center">
              <Stat value={`${Math.floor(stats.accuracy)}%`} label="de acerto" />
              <Stat value={`${Math.floor(stats.goalsPercent)}%`} label="das metas" />
            </div>
          </div>
        </div>

        <TodayStrip daily={daily} onStudyFlashcards={onStudyFlashcards} />

        <div className="mt-3 grid grid-cols-2 gap-2">
          <RingStat
            tone="questions"
            fraction={questionsRing}
            label={`Questões em ${days} dias`}
            value={stats.questions.toLocaleString('pt-BR')}
            hint={questionsHint}
          />
          <RingStat
            tone="hours"
            fraction={days > 0 ? time.activeDays / days : 0}
            label={`Horas em ${days} dias`}
            value={formatHours(time.minutes)}
            hint={
              <>
                estudou em <b className="text-foreground">{time.activeDays} de {days}</b> dias
              </>
            }
          />
        </div>

        <StreakStrip streak={streak} />

        <div className="mt-4 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            {result.next ? (
              <>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${Math.max(3, result.progressToNext)}%` }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Para o próximo rank faltam: <span className="text-foreground font-medium">{joinPt(result.missing.map((m) => m.label))}</span>
                </p>
              </>
            ) : (
              <p className="text-sm font-medium">Rank máximo! Agora é manter o ritmo até a prova.</p>
            )}
          </div>
          {result.next ? (
            <div className="flex flex-col items-center text-[10px] text-muted-foreground">
              <RankBadge rank={result.next} size={46} />
              próximo
            </div>
          ) : null}
        </div>
      </div>
      {ownPhoto ? (
        <PhotoDialog open={photoOpen} onOpenChange={setPhotoOpen} rank={result.rank} photo={photo} onChanged={refreshData} />
      ) : null}
    </>
  );
}

/** Mentor: tira uma foto imprópria, com confirmação no próprio link. */
function RemovePhoto({ studentId, onRemoved }: { studentId: string; onRemoved: () => Promise<void> }) {
  const [step, setStep] = useState<'idle' | 'confirm' | 'busy' | 'error'>('idle');
  const remove = async () => {
    setStep('busy');
    try {
      await photosApi.remove(studentId);
      await onRemoved();
    } catch {
      setStep('error');
    }
  };
  return (
    <button
      type="button"
      disabled={step === 'busy'}
      onClick={() => (step === 'confirm' ? void remove() : setStep('confirm'))}
      onBlur={() => setStep((s) => (s === 'confirm' ? 'idle' : s))}
      className="cursor-pointer text-[11px] text-muted-foreground hover:underline"
    >
      {step === 'confirm' ? 'Confirmar remoção' : step === 'busy' ? 'Removendo...' : step === 'error' ? 'Não deu, tentar de novo' : 'Remover foto'}
    </button>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-md bg-muted/50 px-1 py-1.5">
      <p className="text-base font-semibold leading-tight">{value}</p>
      <p className="text-[10px] text-muted-foreground">{label}</p>
    </div>
  );
}

const RING_TONE = {
  questions: 'text-blue-600 dark:text-blue-400',
  hours: 'text-amber-600 dark:text-amber-400',
} as const;

/** Total em destaque com um anel de progresso ao lado (empilha no celular). */
function RingStat({
  tone,
  fraction,
  label,
  value,
  hint,
}: {
  tone: keyof typeof RING_TONE;
  fraction: number;
  label: string;
  value: string;
  hint: React.ReactNode;
}) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const f = Math.max(0, Math.min(1, fraction));
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg bg-muted/50 px-2 py-3 text-center sm:flex-row sm:gap-4 sm:px-4 sm:text-left">
      <div className="relative h-16 w-16 shrink-0 sm:h-[72px] sm:w-[72px]">
        <svg viewBox="0 0 76 76" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="38" cy="38" r={r} fill="none" strokeWidth="8" className="stroke-muted" />
          <circle
            cx="38"
            cy="38"
            r={r}
            fill="none"
            strokeWidth="8"
            strokeLinecap="round"
            stroke="currentColor"
            strokeDasharray={`${c * f} ${c}`}
            className={cn('transition-all', RING_TONE[tone])}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-sm font-bold tabular-nums">
          {Math.round(f * 100)}%
        </span>
      </div>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-2xl font-bold leading-tight tabular-nums sm:text-3xl">{value}</p>
        <p className="text-[11px] text-muted-foreground">{hint}</p>
      </div>
    </div>
  );
}
