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
      <DialogContent className="flex h-[92vh] max-h-[92vh] w-[calc(100%-1rem)] max-w-6xl flex-col gap-2 overflow-hidden p-0 sm:w-[calc(100%-2rem)]">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 pr-10">
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-sm font-semibold">{title}</DialogTitle>
            <DialogDescription className="text-[11px] text-muted-foreground">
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
