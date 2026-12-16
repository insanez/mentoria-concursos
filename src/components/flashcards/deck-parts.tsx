import type { ReactNode } from 'react';
import { BarChart3, Layers3 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import type { DeckCounts } from '@/lib/flashcard-deck';
import { cn } from '@/lib/utils';

// Partes da página de flashcards usadas pelo aluno (flashcards-page) e pelo mentor (mentor-flashcards-page).

export function SectionTabs({ current, onChange }: { current: string; onChange: (k: 'decks' | 'stats') => void }) {
  return (
    <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1" role="tablist" aria-label="Seções dos flashcards">
      {(
        [
          ['decks', 'Baralhos', Layers3],
          ['stats', 'Estatísticas', BarChart3],
        ] as const
      ).map(([k, label, Icon]) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={current === k}
          onClick={() => onChange(k)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm cursor-pointer touch-manipulation transition-colors',
            current === k ? 'bg-card font-semibold text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon className="h-4 w-4" /> {label}
        </button>
      ))}
    </div>
  );
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
      {children}
    </div>
  );
}

export function DeckTableHeader() {
  return (
    <div className="hidden lg:grid grid-cols-[minmax(0,1fr)_64px_64px_110px_120px] gap-2 border-b border-border px-3 py-2 text-[11px] font-medium text-muted-foreground">
      <span>Matéria / assunto</span>
      <span className="text-center">Novos</span>
      <span className="text-center">Hoje</span>
      <span>Aprendidos</span>
      <span />
    </div>
  );
}

export function Kpi({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <Card>
      <CardContent className="p-3">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={cn('text-2xl font-semibold', className)}>{value}</p>
      </CardContent>
    </Card>
  );
}

export function DeckRow({
  title,
  counts,
  strong,
  indent,
  onOpen,
  action,
}: {
  title: string;
  counts: DeckCounts;
  strong?: boolean;
  indent?: boolean;
  onOpen: () => void;
  /** Botão da direita: "Estudar" para o aluno, "Ver cards" para o mentor. */
  action: ReactNode;
}) {
  const learnedPct = counts.total ? Math.round((counts.learned / counts.total) * 100) : 0;
  return (
    <div className={cn('grid grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_64px_64px_110px_120px] items-center gap-2 px-3 py-2', indent && 'pl-6 lg:pl-8')}>
      <button type="button" onClick={onOpen} className="min-w-0 text-left cursor-pointer hover:underline py-1">
        <span className={cn('text-sm', strong && 'font-semibold', !strong && 'line-clamp-2')} title={title}>
          {title}
        </span>
        <span className="text-xs text-muted-foreground"> · {counts.total} {counts.total === 1 ? 'card' : 'cards'}</span>
        <span className="lg:hidden block text-[11px] text-muted-foreground">
          {counts.fresh} {counts.fresh === 1 ? 'novo' : 'novos'} · {counts.due} {counts.due === 1 ? 'revisão' : 'revisões'} hoje · {learnedPct}% aprendidos
        </span>
      </button>
      <span className="hidden lg:block text-center text-sm">{counts.fresh}</span>
      <span className={cn('hidden lg:block text-center text-sm font-semibold', counts.due ? 'text-sky-600 dark:text-sky-400' : 'text-emerald-600')}>
        {counts.due}
      </span>
      <div className="hidden lg:flex items-center gap-1.5" title={`${counts.learned} de ${counts.total} já em revisão`}>
        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary">
          <div className="h-full bg-primary" style={{ width: `${learnedPct}%` }} />
        </div>
        <span className="text-[11px] text-muted-foreground">{learnedPct}%</span>
      </div>
      <div className="flex justify-end">{action}</div>
    </div>
  );
}
