import { useEffect, useState } from 'react';
import { BookOpenText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/** Texto fixo das Orientações Gerais do método (aprovado pelo mentor). */
function GuidelinesContent() {
  return (
    <div className="space-y-4 text-sm leading-relaxed">
      <section className="space-y-1">
        <h3 className="font-semibold">1. Como estudamos</h3>
        <p>
          Nosso método é baseado em questões. A teoria vem dos comentários: depois de resolver cada questão, leia com
          atenção o comentário do professor ou da comunidade.
        </p>
      </section>
      <section className="space-y-1">
        <h3 className="font-semibold">2. Construindo seus flashcards (durante a resolução)</h3>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Toda questão que você <strong>errar</strong> ou responder <strong>com dúvida</strong> vira um flashcard aqui na plataforma (aba Flashcards).
          </li>
          <li>No card, coloque a questão e o comentário que você achou mais relevante.</li>
          <li>Faça isso na hora: errou, já cria o flashcard e segue para a próxima. Ao registrar uma sessão com erros, o plano já oferece criar os cards.</li>
        </ul>
      </section>
      <section className="space-y-1">
        <h3 className="font-semibold">3. Revisões</h3>
        <p>Nas revisões do plano, faça primeiro os flashcards daquele assunto (botão “Fazer flashcards deste assunto”). Só depois volte a resolver novas questões.</p>
      </section>
    </div>
  );
}

const seenKey = (userId: string) => `mentoria:orientacoes-vistas:${userId}`;

/**
 * Botão "Orientações gerais". Para o aluno, abre sozinho na primeira vez que
 * ele entra no plano; depois fica disponível a qualquer momento no botão.
 */
export function GeneralGuidelinesButton({ userId, autoOpen }: { userId: string; autoOpen: boolean }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!autoOpen) return;
    try {
      if (!window.localStorage.getItem(seenKey(userId))) setOpen(true);
    } catch {
      // Sem localStorage (modo privado restrito): o botão continua disponível.
    }
  }, [autoOpen, userId]);

  const close = (next: boolean) => {
    setOpen(next);
    if (!next && autoOpen) {
      try {
        window.localStorage.setItem(seenKey(userId), new Date().toISOString());
      } catch {
        // ignora
      }
    }
  };

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <BookOpenText className="h-3.5 w-3.5" /> Orientações gerais
      </Button>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Orientações Gerais</DialogTitle>
            <DialogDescription>Leia antes de começar. Você pode abrir de novo a qualquer momento.</DialogDescription>
          </DialogHeader>
          <GuidelinesContent />
          <DialogFooter>
            <Button onClick={() => close(false)}>Entendi</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
