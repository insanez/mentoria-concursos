// Foto de perfil dentro do brasão: endereço da imagem e conta do recorte. Sem efeito colateral: o Worker também usa.

/** Lado da foto enviada, em pixels. */
export const PHOTO_SIZE = 320;
/** Tamanho máximo do JPEG em base64 (o app envia bem menos que isso). */
export const PHOTO_MAX_BASE64 = 200_000;
export const PHOTO_MAX_ZOOM = 4;

export function photoUrl(photoId: string | null | undefined): string | undefined {
  return photoId ? `/api/photos/${photoId}` : undefined;
}

/** Recorte: centro em pixels da imagem original e aproximação (1 = o maior quadrado que cabe). */
export interface Crop {
  x: number;
  y: number;
  zoom: number;
}

export interface ImageSize {
  width: number;
  height: number;
}

/** Lado do quadrado recortado, em pixels da imagem. */
export const cropSide = (img: ImageSize, zoom: number) => Math.min(img.width, img.height) / zoom;

/** Mantém a aproximação no limite e o quadrado dentro da imagem. */
export function clampCrop(img: ImageSize, crop: Crop): Crop {
  const zoom = Math.min(PHOTO_MAX_ZOOM, Math.max(1, crop.zoom));
  const half = cropSide(img, zoom) / 2;
  const clamp = (v: number, size: number) => Math.min(size - half, Math.max(half, v));
  return { x: clamp(crop.x, img.width), y: clamp(crop.y, img.height), zoom };
}

/** Começo: meio da largura e, em foto em pé, mais para cima, onde costuma estar o rosto. */
export function initialCrop(img: ImageSize): Crop {
  return clampCrop(img, { x: img.width / 2, y: img.height * 0.4, zoom: 1 });
}
