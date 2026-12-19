import { ExternalLink, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

/** Caderno do TEC aberto dentro da Mentoria, num quadro grande (aluno e mentor). */
export function TecFrameDialog({ open, onOpenChange, src, external, title, onLog }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Endereço para incorporar (`tecEmbedUrl`). */
  src: string;
  /** Link original, para abrir no site do TEC. */
  external: string;
  title: string;
  onLog?: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={
          // Celular: tela inteira. Tablet: quase tudo, com uma margem. Computador: largo, até 1600px.
          'top-0 left-0 flex h-dvh max-h-none w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden ' +
          'rounded-none border-0 p-0 sm:top-1/2 sm:left-1/2 sm:h-[96dvh] sm:w-[calc(100vw-1.5rem)] sm:-translate-x-1/2 ' +
          'sm:-translate-y-1/2 sm:rounded-lg sm:border lg:h-[94dvh] lg:w-[calc(100vw-4rem)] lg:max-w-[1600px]'
        }
      >
        <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border px-3 py-1.5 pr-10 sm:py-2">
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-sm font-semibold">{title}</DialogTitle>
            <DialogDescription className="hidden text-[11px] text-muted-foreground sm:block">
              Caderno do TEC. Se pedir login, entre na sua conta do TEC aqui mesmo.
            </DialogDescription>
          </div>
          <Button asChild size="xs" variant="outline">
            <a href={external} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-3 w-3" aria-hidden="true" /> Abrir no TEC
            </a>
          </Button>
          {onLog ? (
            <Button size="xs" onClick={onLog}>
              <Plus className="h-3 w-3" aria-hidden="true" /> Registrar sessão
            </Button>
          ) : null}
        </div>
        <iframe
          src={src}
          title={`Caderno do TEC: ${title}`}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
          className="block min-h-0 w-full flex-1 bg-white"
        />
      </DialogContent>
    </Dialog>
  );
}
