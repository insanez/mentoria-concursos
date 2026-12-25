import { useState } from 'react';
import { ClipboardCheck, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RANKING_POINTS_PER_MOCK_EXAM } from '@/lib/ranking';

/** Guardado no aparelho: o aluno vê o tutorial uma vez em cada navegador. */
const MOCK_EXAM_TUTORIAL_KEY = 'mentoria:tutorial-simulado';

function readSeen(): boolean {
  try {
    return Boolean(window.localStorage.getItem(MOCK_EXAM_TUTORIAL_KEY));
  } catch {
    // Sem localStorage (modo privado restrito): não insiste no tutorial.
    return true;
  }
}

const STEPS = [
  { title: 'Abra o Ranking', text: 'No celular, o menu fica embaixo da tela; no computador, do lado esquerdo.' },
  { title: 'Toque em "Cadastrar simulado"', text: 'O botão fica no começo da tela do Ranking.' },
  {
    title: 'Preencha e salve',
    text: 'Nome, tipo de prova, certas e erradas. A nota é calculada sozinha, e você pode trocar pela do resultado.',
  },
];

/** Mini tutorial do cadastro de simulados: aparece no plano do aluno até ele fechar ou ir cadastrar. */
export function MockExamTutorial({ onOpenRanking }: { onOpenRanking: () => void }) {
  const [open, setOpen] = useState(() => !readSeen());
  if (!open) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(MOCK_EXAM_TUTORIAL_KEY, new Date().toISOString());
    } catch {
      // ignora
    }
    setOpen(false);
  };

  return (
    <section
      aria-label="Novidade: cadastrar simulado"
      className="relative rounded-lg border border-primary/40 bg-accent/60 p-3 text-xs shadow-sm"
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="Fechar tutorial do simulado"
        className="absolute top-2 right-2 rounded p-1 text-muted-foreground hover:bg-background/60 hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <p className="flex items-center gap-1.5 pr-6 text-sm font-semibold text-primary">
        <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" /> Fez um simulado? Ele vale {RANKING_POINTS_PER_MOCK_EXAM} pontos
      </p>
      <ol className="mt-2 grid gap-2 lg:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-2">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
              {i + 1}
            </span>
            <span className="min-w-0">
              <strong className="block text-[13px] leading-tight">{s.title}</strong>
              <span className="text-muted-foreground">{s.text}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-muted-foreground">Para ver ou corrigir seus simulados depois, abra "Meu desempenho" (no celular, "Evolução").</p>
      <div className="mt-3 flex flex-wrap justify-end gap-1.5">
        <Button size="xs" variant="ghost" onClick={dismiss}>
          Entendi
        </Button>
        <Button
          size="xs"
          onClick={() => {
            dismiss();
            onOpenRanking();
          }}
        >
          <ClipboardCheck className="h-3 w-3" aria-hidden="true" /> Ir para o Ranking
        </Button>
      </div>
    </section>
  );
}
