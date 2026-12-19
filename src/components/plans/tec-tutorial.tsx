import { useState } from 'react';
import { MonitorPlay, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Guardado no aparelho: o aluno vê o tutorial uma vez em cada navegador. */
export const TEC_TUTORIAL_KEY = 'mentoria:tutorial-resolver-aqui';

function readSeen(): boolean {
  try {
    return Boolean(window.localStorage.getItem(TEC_TUTORIAL_KEY));
  } catch {
    // Sem localStorage (modo privado restrito): não insiste no tutorial.
    return true;
  }
}

function markSeen() {
  try {
    window.localStorage.setItem(TEC_TUTORIAL_KEY, new Date().toISOString());
  } catch {
    // ignora
  }
}

/**
 * Controla o mini tutorial do "Resolver aqui": aparece sozinho na primeira vez
 * que o aluno abre um bloco com caderno do TEC; depois só pelo "Como funciona?".
 */
export function useTecTutorial(enabled: boolean) {
  const [open, setOpen] = useState(() => enabled && !readSeen());
  return {
    open: enabled && open,
    show: () => setOpen(true),
    dismiss: () => {
      markSeen();
      setOpen(false);
    },
  };
}

const STEPS = [
  {
    title: 'Toque em "Resolver aqui"',
    text: 'O caderno do TEC abre num quadro grande, sem sair da Mentoria. Ele se ajusta ao celular, tablet e computador.',
  },
  {
    title: 'Entre no TEC uma vez',
    text: 'Se o quadro pedir login, entre com a sua conta do TEC ali mesmo. Se algo não abrir, use "Abrir no TEC".',
  },
  {
    title: 'Terminou? Registre a sessão',
    text: 'O botão "Registrar sessão" fica no topo do quadro. Lance acertos e erros e o bloco já conta na meta.',
  },
];

/** Cartão do tutorial, mostrado no pop-up do bloco logo acima dos cadernos. */
export function TecTutorialCard({ onTry, onDismiss }: { onTry: () => void; onDismiss: () => void }) {
  return (
    <section
      aria-label="Novidade: Resolver aqui"
      className="relative rounded-lg border border-primary/40 bg-accent/60 p-3 text-xs shadow-sm"
    >
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Fechar tutorial"
        className="absolute top-2 right-2 rounded p-1 text-muted-foreground hover:bg-background/60 hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <p className="flex items-center gap-1.5 pr-6 text-sm font-semibold text-primary">
        <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" /> Novidade: resolva o caderno aqui dentro
      </p>
      <ol className="mt-2 space-y-2">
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
      <div className="mt-3 flex flex-wrap justify-end gap-1.5">
        <Button size="xs" variant="ghost" onClick={onDismiss}>
          Entendi
        </Button>
        <Button size="xs" onClick={onTry}>
          <MonitorPlay className="h-3 w-3" aria-hidden="true" /> Experimentar agora
        </Button>
      </div>
    </section>
  );
}
