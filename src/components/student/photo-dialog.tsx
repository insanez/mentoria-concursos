import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Move, Trash2, ZoomIn } from 'lucide-react';
import { badgePhotoSide, RankBadge } from '@/components/shared/rank-badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { clampCrop, cropSide, initialCrop, PHOTO_MAX_ZOOM, PHOTO_SIZE, type Crop } from '@/lib/photo';
import { photosApi } from '@/lib/photos-api';
import type { Rank } from '@/lib/rank';

const BADGE_SIZE = 230;
/** Foto de celular é enorme: reduz antes, para arrastar sem travar. */
const WORK_SIZE = 1280;

/** Abre o arquivo já na posição certa (o navegador gira conforme a câmera) e reduzido. */
async function loadPhoto(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Não consegui abrir esse arquivo. Escolha uma foto JPG ou PNG.'));
      img.src = url;
    });
    const scale = Math.min(1, WORK_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Recorte pronto, em JPEG. Redesenhar a imagem também tira os dados da câmera (local, aparelho). */
function renderCrop(source: HTMLCanvasElement, crop: Crop): string {
  const side = cropSide(source, crop.zoom);
  const canvas = document.createElement('canvas');
  canvas.width = PHOTO_SIZE;
  canvas.height = PHOTO_SIZE;
  const ctx = canvas.getContext('2d')!;
  // PNG transparente ficaria com fundo preto no JPEG.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
  ctx.drawImage(source, crop.x - side / 2, crop.y - side / 2, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
  return canvas.toDataURL('image/jpeg', 0.85);
}

/** Aluno: escolher, ajustar, salvar ou tirar a foto do brasão. */
export function PhotoDialog({
  open,
  onOpenChange,
  rank,
  photo,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rank: Rank;
  /** Foto atual, se houver. */
  photo?: string;
  onChanged: () => Promise<void> | void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const [crop, setCrop] = useState<Crop | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) return;
    setSource(null);
    setCrop(null);
    setPreview(null);
    setError(null);
  }, [open]);
  useEffect(() => {
    if (source && crop) setPreview(renderCrop(source, crop));
  }, [source, crop]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const loaded = await loadPhoto(file);
      setSource(loaded);
      setCrop(initialCrop(loaded));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui abrir a foto.');
    }
  };

  /** Arrasta a foto em pixels da tela. */
  const move = (dx: number, dy: number) => {
    if (!source) return;
    setCrop((c) => {
      if (!c) return c;
      const ratio = cropSide(source, c.zoom) / badgePhotoSide(rank, BADGE_SIZE);
      return clampCrop(source, { ...c, x: c.x - dx * ratio, y: c.y - dy * ratio });
    });
  };

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar a foto.');
    } finally {
      setBusy(false);
    }
  };

  const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] };

  return (
    <Dialog open={open} onOpenChange={(o) => (busy ? undefined : onOpenChange(o))}>
      <DialogContent className="max-w-sm" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Sua foto no brasão</DialogTitle>
          <DialogDescription>
            {source ? 'Arraste a foto para encaixar o rosto e use a barra para aproximar.' : 'Ela aparece no seu plano e no ranking, para os colegas e o mentor.'}
          </DialogDescription>
        </DialogHeader>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label="Arquivo da foto"
          tabIndex={-1}
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            // Permite escolher o mesmo arquivo de novo.
            e.target.value = '';
          }}
        />

        <div className="flex justify-center pt-1 pb-4">
          {source ? (
            <div
              role="group"
              tabIndex={0}
              aria-label="Foto no brasão: arraste ou use as setas para mover"
              className="cursor-grab touch-none rounded-lg focus-visible:outline-2 focus-visible:outline-primary active:cursor-grabbing"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d || d.id !== e.pointerId) return;
                move(e.clientX - d.x, e.clientY - d.y);
                drag.current = { id: d.id, x: e.clientX, y: e.clientY };
              }}
              onPointerUp={() => (drag.current = null)}
              onPointerCancel={() => (drag.current = null)}
              onKeyDown={(e) => {
                const step = ARROWS[e.key];
                if (!step) return;
                e.preventDefault();
                move(...step);
              }}
            >
              <RankBadge rank={rank} photo={preview ?? undefined} size={BADGE_SIZE} className="pointer-events-none" />
            </div>
          ) : (
            <RankBadge rank={rank} photo={photo} size={BADGE_SIZE} />
          )}
        </div>

        {source && crop ? (
          <div className="space-y-2">
            <label className="flex items-center gap-3 text-xs text-muted-foreground">
              <ZoomIn className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="sr-only">Aproximar a foto</span>
              <input
                type="range"
                min={1}
                max={PHOTO_MAX_ZOOM}
                step={0.05}
                value={crop.zoom}
                onChange={(e) => setCrop(clampCrop(source, { ...crop, zoom: Number(e.target.value) }))}
                className="h-6 w-full cursor-pointer accent-primary"
              />
            </label>
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Move className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> A letra do rank cobre a ponta: deixe o rosto mais para cima.
            </p>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
            {error}
          </p>
        ) : null}

        <DialogFooter>
          {source ? (
            <>
              <Button variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
                Escolher outra
              </Button>
              <Button disabled={busy || !preview} onClick={() => void run(() => photosApi.save(preview!.split(',')[1]))}>
                {busy ? 'Salvando...' : 'Salvar foto'}
              </Button>
            </>
          ) : (
            <>
              {photo ? (
                <Button variant="outline" disabled={busy} onClick={() => void run(() => photosApi.remove())}>
                  <Trash2 className="h-4 w-4" /> Tirar foto do brasão
                </Button>
              ) : null}
              <Button disabled={busy} onClick={() => fileRef.current?.click()}>
                <ImagePlus className="h-4 w-4" /> {photo ? 'Trocar foto' : 'Escolher foto'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
