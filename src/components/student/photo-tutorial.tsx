import { useState } from 'react';
import { Camera, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Guardado no aparelho: o aluno vê o tutorial uma vez em cada navegador. */
const PHOTO_TUTORIAL_KEY = 'mentoria:tutorial-foto';

function readSeen(): boolean {
  try {
    return Boolean(window.localStorage.getItem(PHOTO_TUTORIAL_KEY));
  } catch {
    // Sem localStorage (modo privado restrito): não insiste no tutorial.
    return true;
  }
}

const STEPS = [
  { title: 'Abra o Plano', text: 'Seu brasão fica no cartão do topo da tela.' },
  { title: 'Toque no brasão', text: 'Ou em "Colocar foto", embaixo dele.' },
  { title: 'Escolha, ajuste e salve', text: 'Arraste para encaixar o rosto e toque em "Salvar foto".' },
];

/** Mini tutorial da foto no brasão: fica no plano do aluno até ele fechar ou ir colocar a foto. */
export function PhotoTutorial({ onOpenPhoto }: { onOpenPhoto: () => void }) {
  const [open, setOpen] = useState(() => !readSeen());
  if (!open) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(PHOTO_TUTORIAL_KEY, new Date().toISOString());
    } catch {
      // ignora
    }
    setOpen(false);
  };

  return (
    <section aria-label="Novidade: foto no brasão" className="relative rounded-lg border border-primary/40 bg-accent/60 p-3 text-xs shadow-sm">
      <button
        type="button"
        onClick={dismiss}
        aria-label="Fechar tutorial da foto"
        className="absolute top-2 right-2 rounded p-1 text-muted-foreground hover:bg-background/60 hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <p className="flex items-center gap-1.5 pr-6 text-sm font-semibold text-primary">
        <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" /> Novidade: sua foto dentro do brasão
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
      <p className="mt-2 text-muted-foreground">É opcional. A foto aparece para os colegas no ranking, e você pode trocar ou tirar quando quiser.</p>
      <div className="mt-3 flex flex-wrap justify-end gap-1.5">
        <Button size="xs" variant="ghost" onClick={dismiss}>
          Agora não
        </Button>
        <Button
          size="xs"
          onClick={() => {
            dismiss();
            onOpenPhoto();
          }}
        >
          <Camera className="h-3 w-3" aria-hidden="true" /> Colocar minha foto
        </Button>
      </div>
    </section>
  );
}
